import tzLookup from "@photostructure/tz-lookup";
import { simplify } from "@turf/simplify";
import {
  approximateTimes,
  bestBoxes,
  parseOverpass,
  shortlist,
  venueQuery,
  venuesInZone,
  type OverpassElement,
  type VenueQuery,
} from "./engine/candidates";
import { areaBbox, type Bbox } from "./engine/grid";
import { rankVenues, scoreTimes } from "./engine/rank";
import { openInfo, type OpenInfo } from "./engine/score";
import { transitSeconds } from "./engine/transit";
import { BUDGETS_MIN, estimatedArea, fairCentre, findFairZone, intersectAll, transitArea, type TransitStop } from "./engine/zones";
import { centroid, estimateSeconds } from "./geo";
import { fromWallClock, shiftWallClock, toWallClock } from "./time";
import type { Area, LatLon, Mode, ScoredVenue, SearchEvent, SearchRequest, Venue } from "./types";

export type RoutedMode = Exclude<Mode, "transit">;

/** Everything that talks to the network. Injected so the engine is testable and swappable. */
export interface Providers {
  /** One polygon per budget, same order as `budgetsMin`. */
  isochrones(origin: LatLon, mode: RoutedMode, budgetsMin: readonly number[]): Promise<(Area | null)[]>;
  transitStops(origin: LatLon, departAt: string, maxMin: number): Promise<TransitStop[]>;
  /** Places with all their details; can be slow. */
  venues(q: VenueQuery): Promise<OverpassElement[]>;
  /** Names and kinds only, but fast: for a first look, and when the full answer does not come. */
  quickVenues(q: VenueQuery): Promise<OverpassElement[]>;
  /** Seconds, rows = sources, cols = targets, null = no route. */
  matrix(sources: LatLon[], targets: LatLon[], mode: RoutedMode): Promise<(number | null)[][]>;
}

export type SearchOptions = {
  now?: Date;
  /** Aborted when nobody is waiting any more: no further provider is asked. */
  signal?: AbortSignal;
  /** Stop widening after this long and answer with what there is. */
  softLimitMs?: number;
};

/** Below this many venues we widen the search, and hold back the preview. */
export const MIN_VENUES = 8;
/** How many venues get exact times (matrix size). */
export const SHORTLIST = 40;
/** How long to wait for places from the quick source once the detailed answer is in. */
const EXTRA_WAIT_MS = 700;
const MAX_BUDGET = BUDGETS_MIN[BUDGETS_MIN.length - 1];
/** How much longer than the ideal the longest trip may be, for groups that are far apart. */
const CENTRE_SLACK = [1.1, 1.3, 1.6];
/** Planned meetings ask for the timetable this long before, when people are actually on their way. */
const LEAD_MIN = 45;

/** Fewer corners for the wire: a tolerance of about one part in 700 is invisible at the zoom that shows the area. */
function slim(a: Area | null): Area | null {
  if (!a) return null;
  const [w, s, e, n] = areaBbox(a);
  const out = simplify(a, { tolerance: Math.max(0.0002, Math.max(e - w, n - s) / 700), highQuality: false });
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  const ring = (r: number[][]) => r.map(([x, y]) => [round(x), round(y)]);
  return out.geometry.type === "Polygon"
    ? { ...out, geometry: { type: "Polygon", coordinates: out.geometry.coordinates.map(ring) } }
    : { ...out, geometry: { type: "MultiPolygon", coordinates: out.geometry.coordinates.map((p) => p.map(ring)) } };
}

function zoneOf(p: LatLon): string {
  try {
    return tzLookup(p.lat, p.lon);
  } catch {
    return "UTC";
  }
}

export async function* runSearch(req: SearchRequest, providers: Providers, opts: SearchOptions = {}): AsyncGenerator<SearchEvent> {
  const { signal, softLimitMs = 30_000 } = opts;
  const now = opts.now ?? new Date();
  const started = Date.now();
  const people = req.people;
  const estimatedPeople = new Set<number>();
  const stops: (TransitStop[] | null)[] = people.map(() => null);

  const timeZone = zoneOf(centroid(people.map((p) => p.point)));
  const planned = req.when !== "";
  const at = planned ? fromWallClock(req.when, timeZone) : now;
  const departAt = (planned ? new Date(Math.max(now.getTime(), at.getTime() - LEAD_MIN * 60_000)) : now).toISOString();

  // 1. Reachable areas per person, per budget.
  yield { type: "stage", stage: "areas" };
  const areasByPerson = await Promise.all(
    people.map(async (p, i): Promise<(Area | null)[]> => {
      try {
        if (p.mode === "transit") {
          const s = await providers.transitStops(p.point, departAt, MAX_BUDGET);
          stops[i] = s;
          return BUDGETS_MIN.map((b) => transitArea(p.point, s, b));
        }
        return await providers.isochrones(p.point, p.mode, BUDGETS_MIN);
      } catch {
        estimatedPeople.add(i);
        return BUDGETS_MIN.map((b) => estimatedArea(p.point, p.mode, b));
      }
    }),
  );
  if (signal?.aborted) return;
  const areasByBudget = BUDGETS_MIN.map((_, b) => areasByPerson.map((a) => a[b] ?? null));
  // Someone who will only travel 30 minutes keeps their 30-minute area at every larger budget.
  const withLimits = BUDGETS_MIN.map((budget) =>
    people.map((p, i) => areasByPerson[i][BUDGETS_MIN.indexOf(p.maxMin && p.maxMin < budget ? p.maxMin : budget)] ?? null),
  );

  // 2. Smallest budget where everyone overlaps; without the personal limits if they rule everything out.
  yield { type: "stage", stage: "zone" };
  let areas = withLimits;
  let found = findFairZone(areas);
  let limitsBroken = false;
  if (!found && people.some((p) => p.maxMin)) {
    areas = areasByBudget;
    found = findFairZone(areas);
    limitsBroken = !!found;
  }
  const farApart = !found;
  // Steps to widen through when there are too few venues, smallest first.
  const steps: { budgetMin: number; areas: (Area | null)[]; zone: () => Area | null }[] = found
    ? BUDGETS_MIN.slice(found.budgetIndex).map((budgetMin, k) => {
        const row = areas[(found?.budgetIndex ?? 0) + k];
        return { budgetMin, areas: row, zone: () => (k === 0 ? (found?.zone ?? null) : intersectAll(row)) };
      })
    : CENTRE_SLACK.map((slack) => ({ budgetMin: MAX_BUDGET, areas: areas[areas.length - 1], zone: () => fairCentre(people, slack) }));

  /** Puts times next to places and works out what they mean for the group. */
  const score = (places: Venue[], times: number[][], estimated: boolean[][], info: Map<string, OpenInfo>): ScoredVenue[] =>
    places.map((v, k) => {
      const ts = people.map((_, i) => Math.round(times[i][k]));
      return {
        ...v,
        ...scoreTimes(ts),
        times: ts,
        estimated: people.map((_, i) => estimated[i][k]),
        // Two minutes of tolerance: areas and exact times come from different calculations.
        over: people.some((p, i) => p.maxMin != null && ts[i] > (p.maxMin + 2) * 60),
        ...(info.get(v.id) ?? { open: "unknown", changesAt: null }),
      };
    });
  const answer = (scored: ScoredVenue[], limited: boolean, preview: boolean): SearchEvent => ({
    type: "result", preview, venues: rankVenues(scored, "fair"), limited, timeZone, at: at.toISOString(), planned,
  });
  const guess = (places: Venue[]) => approximateTimes(places.map((v) => v.point), people, areasByBudget, stops);

  // 3. Venues inside the zone, widening while there are too few.
  let venues: Venue[] = [];
  let limited = false;
  let previewed = false;
  // Judge opening hours at the time people get there, not when they leave.
  const arrivalWithin = (minutes: number) => (planned ? req.when : shiftWallClock(toWallClock(now, timeZone), minutes));
  let info = new Map<string, OpenInfo>();
  // Whether a place has step-free access or Wi-Fi is only in the full answer: a preview would promise too much.
  const canPreview = req.filters.every((f) => f === "open");

  /** Looks in some boxes. Answers with a preview first when the quick source is ahead of the full one. */
  async function* look(boxes: Bbox[], zone: Area, minutes: number): AsyncGenerator<SearchEvent> {
    const q = venueQuery(boxes, req.categories, req.text, req.filters);
    const failed = (e: unknown) => {
      // The user gets the next best answer; whoever runs this should still be able to see that it was not the best.
      console.warn("venue source failed:", e instanceof Error ? e.message : e);
      return null;
    };
    const askQuick = () => providers.quickVenues(q).catch(failed);
    const full = providers.venues(q).catch(failed);
    const quick = canPreview ? askQuick() : null;
    if (quick && !previewed) {
      const first = await Promise.race([full.then(() => null), quick]);
      const seen = first ? venuesInZone(parseOverpass(first), zone) : [];
      if (seen.length >= MIN_VENUES && !signal?.aborted) {
        previewed = true;
        const picked = shortlist(seen, guess(seen), SHORTLIST);
        yield answer(score(picked, guess(picked), people.map((p, i) => picked.map(() => p.mode !== "transit" || !stops[i])), new Map()), true, true);
      }
    }
    const detailed = await full;
    // Both lists are cut off somewhere, at different places: a dense area has good spots only one of them mentions.
    // Details win where both know a place (parseOverpass keeps the first), and nobody waits long for the extra ones.
    const extra = detailed && quick ? await Promise.race([quick, new Promise<null>((r) => setTimeout(r, EXTRA_WAIT_MS, null))]) : null;
    const elements = detailed ? [...detailed, ...(extra ?? [])] : await (quick ?? askQuick());
    if (!elements) throw new Error("no venue source answered");
    limited = !detailed;
    venues = venuesInZone(parseOverpass(elements), zone);
    info = new Map(venues.map((v) => [v.id, openInfo(v, arrivalWithin(minutes))]));
  }

  for (const [k, step] of steps.entries()) {
    if (signal?.aborted) return;
    // Places that will be closed are no choice, so they do not count.
    const enough = () => venues.filter((v) => info.get(v.id)?.open !== "closed").length >= MIN_VENUES || Date.now() - started > softLimitMs;
    if (k > 0 && enough()) break;
    const zone = step.zone();
    if (!zone) continue;
    try {
      yield {
        type: "zone",
        budgetMin: step.budgetMin,
        zone: slim(zone) as Area,
        areas: step.areas.map(slim),
        farApart,
        limitsBroken,
        estimatedPeople: [...estimatedPeople],
      };
      if (k === 0) yield { type: "stage", stage: "venues" };
      // The best part of the zone first; all of it if that is not enough.
      const core = bestBoxes(zone, (points) => approximateTimes(points, people, areasByBudget, stops));
      if (core) yield* look(core, zone, step.budgetMin);
      if (signal?.aborted) return;
      if (!core || !enough()) yield* look([areaBbox(zone)], zone, step.budgetMin);
    } catch {
      if (venues.length > 0) break; // the wider step failed: answer with the narrower one
      yield { type: "error", code: "providers_down" };
      return;
    }
  }

  const allowed = req.filters.includes("open") ? venues.filter((v) => info.get(v.id)?.open !== "closed") : venues;
  if (signal?.aborted) return;
  if (allowed.length === 0) {
    yield answer([], limited, false);
    return;
  }

  // 4. Exact times: one matrix call per routed mode, transit from the stops we already have.
  yield { type: "stage", stage: "times" };
  const approx = guess(allowed);
  // Places closed on arrival only fill the list when there is nothing better.
  const usable = allowed.filter((v) => info.get(v.id)?.open !== "closed");
  const index = new Map(allowed.map((v, i) => [v.id, i]));
  const approxFor = (vs: Venue[]) => approx.map((row) => vs.map((v) => row[index.get(v.id) as number]));
  const open = shortlist(usable, approxFor(usable), SHORTLIST);
  const closed = open.length < MIN_VENUES ? allowed.filter((v) => info.get(v.id)?.open === "closed") : [];
  const picked = [...open, ...shortlist(closed, approxFor(closed), SHORTLIST - open.length)];

  const targets = picked.map((v) => v.point);
  const times: number[][] = people.map((p) => targets.map((t) => estimateSeconds(p.point, t, p.mode)));
  const estimated: boolean[][] = people.map(() => targets.map(() => true));

  const byMode = new Map<RoutedMode, number[]>();
  people.forEach((p, i) => {
    if (p.mode !== "transit") byMode.set(p.mode, [...(byMode.get(p.mode) ?? []), i]);
  });
  await Promise.all(
    [...byMode].map(async ([mode, idx]) => {
      try {
        const rows = await providers.matrix(idx.map((i) => people[i].point), targets, mode);
        idx.forEach((i, r) =>
          targets.forEach((_, k) => {
            const s = rows[r]?.[k];
            // No route (e.g. car into a pedestrian zone): the estimate stays rather than dropping the venue.
            if (s != null) {
              times[i][k] = s;
              estimated[i][k] = false;
            }
          }),
        );
      } catch {} // estimates stay
    }),
  );
  if (signal?.aborted) return;
  people.forEach((p, i) => {
    const known = stops[i];
    if (p.mode !== "transit" || !known) return;
    // Far-apart groups can be beyond the reach of the timetable we asked for; there the estimate is the better guess.
    transitSeconds(p.point, known, targets).forEach((s, k) => {
      const trust = s <= MAX_BUDGET * 60 || s < times[i][k];
      if (trust) times[i][k] = s;
      estimated[i][k] = !trust;
    });
  });

  // 5. Score and rank.
  yield answer(score(picked, times, estimated, info), limited, false);
}
