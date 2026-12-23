import { z } from "zod";
import { buildOverpassQuery, photonTags, type OverpassElement, type VenueQuery } from "../engine/candidates";
import type { Bbox } from "../engine/grid";
import { compactStops, type TransitStop } from "../engine/zones";
import { decodeLine, encodeLine } from "../polyline";
import type { RoutedMode } from "../search";
import type { Area, LatLon, Route, RouteLeg } from "../types";
import { endpoint, fetchJson, hedge, ProviderError } from "./http";

// Each provider is one URL: point it at a self-hosted instance to scale.
const VALHALLA = endpoint("VALHALLA_URL", "https://valhalla1.openstreetmap.de");
const TRANSITOUS = endpoint("TRANSITOUS_URL", "https://api.transitous.org");
const PHOTON = endpoint("PHOTON_URL", "https://photon.komoot.io");
/** Asked in this order: each one only when those before it are slow or down. */
const OVERPASS = endpoint("OVERPASS_URLS", "https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter")
  .split(",").map((u) => u.trim()).filter(Boolean);
// The public Overpass server is sometimes minutes behind; past this we answer from Photon instead.
const OVERPASS_BUDGET_S = 7;
const OVERPASS_HEDGE_MS = 2500;

const COSTING: Record<RoutedMode, string> = { car: "auto", walk: "pedestrian", bike: "bicycle" };
// Public Valhalla allows ~1 request/second per client.
const VALHALLA_GAP_MS = 1100;

const isoSchema = z.object({
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: z.object({ contour: z.number() }).loose(),
      geometry: z.object({ type: z.enum(["Polygon", "MultiPolygon"]), coordinates: z.array(z.any()) }),
    }),
  ),
});

export async function valhallaIsochrones(origin: LatLon, mode: RoutedMode, budgetsMin: readonly number[]): Promise<(Area | null)[]> {
  const body = {
    locations: [{ lat: origin.lat, lon: origin.lon }],
    costing: COSTING[mode],
    contours: budgetsMin.map((time) => ({ time })),
    polygons: true,
    denoise: 0.5,
    generalize: 40,
  };
  const d = await fetchJson(`${VALHALLA}/isochrone`, isoSchema, {
    provider: "valhalla",
    gapMs: VALHALLA_GAP_MS,
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
  return budgetsMin.map((b) => {
    const f = d.features.find((x) => x.properties.contour === b);
    return f ? ({ type: "Feature", properties: {}, geometry: f.geometry } as Area) : null;
  });
}

const matrixSchema = z.object({
  sources_to_targets: z.array(z.array(z.object({ time: z.number().nullable() }))),
});

export async function valhallaMatrix(sources: LatLon[], targets: LatLon[], mode: RoutedMode): Promise<(number | null)[][]> {
  const body = {
    sources: sources.map((p) => ({ lat: p.lat, lon: p.lon })),
    targets: targets.map((p) => ({ lat: p.lat, lon: p.lon })),
    costing: COSTING[mode],
  };
  const d = await fetchJson(`${VALHALLA}/sources_to_targets`, matrixSchema, {
    provider: "valhalla",
    gapMs: VALHALLA_GAP_MS,
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    timeoutMs: 20_000,
  });
  return d.sources_to_targets.map((row) => row.map((c) => c.time));
}

const oneToAllSchema = z.object({
  all: z.array(z.object({ place: z.object({ lat: z.number(), lon: z.number() }), duration: z.number() })),
});

export async function transitousStops(origin: LatLon, departAt: string, maxMin: number): Promise<TransitStop[]> {
  const u = new URL(`${TRANSITOUS}/api/v6/one-to-all`);
  u.searchParams.set("one", `${origin.lat},${origin.lon}`);
  u.searchParams.set("time", departAt);
  u.searchParams.set("maxTravelTime", String(maxMin));
  const d = await fetchJson(u.toString(), oneToAllSchema, { provider: "transitous", gapMs: 500, timeoutMs: 15_000 });
  return compactStops(d.all.map((s) => ({ lat: s.place.lat, lon: s.place.lon, durationMin: s.duration })));
}

const routeSchema = z.object({
  trip: z.object({
    summary: z.object({ time: z.number(), length: z.number() }),
    legs: z.array(z.object({ shape: z.string() })).min(1),
  }),
});

/** One door-to-door route for car, walk or bike. */
export async function valhallaRoute(from: LatLon, to: LatLon, mode: RoutedMode): Promise<Route> {
  const d = await fetchJson(`${VALHALLA}/route`, routeSchema, {
    provider: "valhalla",
    gapMs: VALHALLA_GAP_MS,
    method: "POST",
    body: JSON.stringify({ locations: [from, to], costing: COSTING[mode], units: "kilometers", directions_type: "none" }),
    headers: { "Content-Type": "application/json" },
  });
  const seconds = Math.round(d.trip.summary.time);
  return {
    seconds,
    start: null,
    end: null,
    legs: [{
      mode, seconds, metres: Math.round(d.trip.summary.length * 1000), line: d.trip.legs[0].shape,
      from: "", to: "", start: null, end: null, route: null, headsign: null, colour: null, stops: null,
    }],
  };
}

const stopSchema = z.object({ name: z.string().nullish() });
const legSchema = z.object({
  mode: z.string(),
  from: stopSchema,
  to: stopSchema,
  duration: z.number(),
  startTime: z.string(),
  endTime: z.string(),
  distance: z.number().nullish(),
  displayName: z.string().nullish(),
  routeShortName: z.string().nullish(),
  routeColor: z.string().nullish(),
  headsign: z.string().nullish(),
  intermediateStops: z.array(z.unknown()).nullish(),
  legGeometry: z.object({ points: z.string(), precision: z.number().nullish() }).nullish(),
});
const itinerarySchema = z.object({ duration: z.number(), startTime: z.string(), endTime: z.string(), legs: z.array(legSchema) });
const planSchema = z.object({ itineraries: z.array(itinerarySchema), direct: z.array(itinerarySchema).nullish() });

/** MOTIS has two dozen modes; travellers care about these. */
function legMode(mode: string): RouteLeg["mode"] {
  if (mode === "WALK") return "walk";
  if (mode === "BIKE") return "bike";
  if (mode === "CAR") return "car";
  if (/SUBWAY|METRO/.test(mode)) return "metro";
  if (/TRAM/.test(mode)) return "tram";
  if (/BUS|COACH/.test(mode)) return "bus";
  if (/FERRY/.test(mode)) return "ferry";
  if (/RAIL|SUBURBAN|LONG_DISTANCE/.test(mode)) return "rail";
  return "other";
}

// The router names the two ends of a trip START and END.
const stopName = (n: string | null | undefined) => (!n || n === "START" || n === "END" ? "" : n);

/** Some networks append the town to every stop. When all of a trip's stops share it, it says nothing. */
export function withoutTown(names: string[]): (name: string) => string {
  const town = /\s*\([^()]+\)$/;
  const [first, ...rest] = names.filter(Boolean).map((n) => town.exec(n)?.[0]);
  return first && rest.length && rest.every((t) => t === first) ? (n) => n.replace(town, "") : (n) => n;
}

function toRoute(it: z.infer<typeof itinerarySchema>): Route {
  const short = withoutTown(it.legs.flatMap((l) => [stopName(l.from.name), stopName(l.to.name)]));
  return {
    seconds: it.duration,
    start: it.startTime,
    end: it.endTime,
    legs: it.legs.map((l): RouteLeg => {
      const g = l.legGeometry;
      return {
        mode: legMode(l.mode),
        seconds: l.duration,
        metres: l.distance != null ? Math.round(l.distance) : null,
        line: !g ? "" : (g.precision ?? 6) === 6 ? g.points : encodeLine(decodeLine(g.points, g.precision ?? 6)),
        from: short(stopName(l.from.name)),
        to: short(stopName(l.to.name)),
        start: l.startTime,
        end: l.endTime,
        route: l.displayName || l.routeShortName || null,
        headsign: l.headsign || null,
        colour: l.routeColor && /^[0-9a-f]{6}$/i.test(l.routeColor) ? `#${l.routeColor}` : null,
        stops: l.intermediateStops ? l.intermediateStops.length + 1 : null,
      };
    }),
  };
}

/** The transit trip that leaves last and still arrives by `arriveBy`; walking if that is no slower. */
export async function transitousPlan(from: LatLon, to: LatLon, arriveBy: string): Promise<Route> {
  const u = new URL(`${TRANSITOUS}/api/v6/plan`);
  u.searchParams.set("fromPlace", `${from.lat},${from.lon}`);
  u.searchParams.set("toPlace", `${to.lat},${to.lon}`);
  u.searchParams.set("time", arriveBy);
  u.searchParams.set("arriveBy", "true");
  u.searchParams.set("numItineraries", "3");
  const d = await fetchJson(u.toString(), planSchema, { provider: "transitous", gapMs: 500, timeoutMs: 15_000 });
  const deadline = Date.parse(arriveBy) + 60_000;
  const leaves = (it: { startTime: string }) => Date.parse(it.startTime);
  const best = d.itineraries
    .filter((it) => Date.parse(it.endTime) <= deadline)
    .sort((a, b) => leaves(b) - leaves(a) || a.legs.length - b.legs.length)[0];
  const walk = (d.direct ?? []).toSorted((a, b) => a.duration - b.duration)[0];
  if (walk && (!best || walk.duration <= Date.parse(arriveBy) / 1000 - leaves(best) / 1000)) return toRoute(walk);
  if (!best) throw new ProviderError("transitous", "no itinerary");
  return toRoute(best);
}

const overpassSchema = z.object({
  /** Overpass reports running out of time or memory here, with HTTP 200 and whatever it had found so far. */
  remark: z.string().optional(),
  elements: z.array(
    z.object({
      type: z.string(),
      id: z.number(),
      lat: z.number().optional(),
      lon: z.number().optional(),
      center: z.object({ lat: z.number(), lon: z.number() }).optional(),
      tags: z.record(z.string(), z.string()).optional(),
    }),
  ),
});

async function overpassVenues(q: VenueQuery, seconds: number): Promise<OverpassElement[]> {
  const ask = (url: string) => async (signal: AbortSignal) => {
    const d = await fetchJson(url, overpassSchema, {
      provider: url,
      gapMs: 500,
      method: "POST",
      body: new URLSearchParams({ data: buildOverpassQuery(q, seconds) }),
      timeoutMs: seconds * 1000,
      signal,
    });
    if (d.remark && /error/i.test(d.remark)) throw new ProviderError("overpass", d.remark);
    return d.elements;
  };
  return hedge(OVERPASS.map(ask), OVERPASS_HEDGE_MS);
}

const photonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z.object({ osm_type: z.string(), osm_id: z.number(), osm_key: z.string(), osm_value: z.string(), name: z.string().optional() }).loose(),
    }),
  ),
});

const OSM_TYPE: Record<string, string> = { N: "node", W: "way", R: "relation" };

/** Fast but shallow: names and category only, no detail tags (hours, wheelchair...). Max 50 results per box. */
async function photonVenues(q: VenueQuery): Promise<OverpassElement[]> {
  const found = await Promise.allSettled(q.boxes.map((b) => photonBox(q, b)));
  const ok = found.flatMap((f) => (f.status === "fulfilled" ? [f.value] : []));
  if (ok.length === 0) throw new ProviderError("photon", "no answer");
  return ok.flat();
}

async function photonBox(q: VenueQuery, [w, s, e, n]: Bbox): Promise<OverpassElement[]> {
  const u = new URL(q.text ? `${PHOTON}/api` : `${PHOTON}/reverse`);
  if (q.text) {
    u.searchParams.set("q", q.text);
    u.searchParams.set("bbox", `${w},${s},${e},${n}`);
  } else {
    const lat = (s + n) / 2, lon = (w + e) / 2;
    u.searchParams.set("lat", String(lat));
    u.searchParams.set("lon", String(lon));
    // half the bbox diagonal, in km
    u.searchParams.set("radius", String(Math.max(0.3, Math.hypot((n - s) * 111, (e - w) * 111 * Math.cos((lat * Math.PI) / 180)) / 2)));
  }
  u.searchParams.set("limit", "50");
  for (const t of photonTags(q.categories)) u.searchParams.append("osm_tag", t);
  const d = await fetchJson(u.toString(), photonSchema, { provider: "photon", gapMs: 150, timeoutMs: 8000 });
  return d.features.map((f) => ({
    type: OSM_TYPE[f.properties.osm_type] ?? "node",
    id: f.properties.osm_id,
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    tags: { ...(f.properties.name ? { name: f.properties.name } : {}), [f.properties.osm_key]: f.properties.osm_value },
  }));
}

/** After a failure, give Overpass less time for a while: a widening search asks several times, and people are waiting. */
let shakyUntil = 0;
const SHAKY_MS = 2 * 60_000;

/** Overpass (rich tags) first; Photon if Overpass is slow or down. `limited` = no detail tags. */
export async function fetchVenues(q: VenueQuery): Promise<{ elements: OverpassElement[]; limited: boolean }> {
  try {
    const elements = await overpassVenues(q, Date.now() < shakyUntil ? 3 : OVERPASS_BUDGET_S);
    shakyUntil = 0;
    return { elements, limited: false };
  } catch {
    shakyUntil = Date.now() + SHAKY_MS;
    return { elements: await photonVenues(q), limited: true };
  }
}
