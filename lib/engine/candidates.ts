import { estimateSeconds, haversine } from "../geo";
import { CATEGORIES, type Area, type Category, type Filter, type LatLon, type Person, type Venue } from "../types";
import { areaBbox, insideTest, makeGrid, metresPerDegLon, M_PER_DEG_LAT, rasterize, type Bbox } from "./grid";
import { transitSeconds } from "./transit";
import { BUDGETS_MIN, type TransitStop } from "./zones";

/** OSM tags for each category: [key, values] pairs, any one matches. */
const CATEGORY_TAGS: Record<Category, [string, string[]][]> = {
  cafe: [["amenity", ["cafe"]]],
  restaurant: [["amenity", ["restaurant"]]],
  bar: [["amenity", ["bar", "pub", "biergarten"]]],
  fast_food: [["amenity", ["fast_food", "food_court"]]],
  dessert: [["amenity", ["ice_cream"]], ["shop", ["pastry", "confectionery", "chocolate"]]],
  park: [["leisure", ["park", "garden"]]],
  museum: [["tourism", ["museum", "gallery"]]],
  cinema: [["amenity", ["cinema", "theatre"]]],
  library: [["amenity", ["library", "coworking_space"]], ["office", ["coworking"]]],
  shopping: [["shop", ["mall", "department_store"]], ["amenity", ["marketplace"]]],
  fun: [["leisure", ["bowling_alley", "amusement_arcade", "escape_game", "miniature_golf", "water_park", "trampoline_park"]], ["tourism", ["theme_park", "zoo", "aquarium"]]],
  sport: [["leisure", ["sports_centre", "sports_hall", "ice_rink"]]],
  playground: [["leisure", ["playground"]]],
  viewpoint: [["tourism", ["viewpoint"]], ["natural", ["beach"]]],
};
/** Mostly unnamed on the map, and still perfectly good places to meet. */
const NAMELESS: Category[] = ["playground", "viewpoint"];
// Text search with no category: anywhere people meet over food, drinks or a show.
const ANY_PLACE: Category[] = ["cafe", "restaurant", "bar", "fast_food", "dessert", "cinema", "fun"];

const TAG_FILTERS: Partial<Record<Filter, string>> = {
  wheelchair: '["wheelchair"~"^(yes|limited)$"]',
  outdoor: '["outdoor_seating"~"^(yes|terrace|garden|sidewalk|street|patio)$"]',
  vegetarian: '["diet:vegetarian"~"^(yes|only)$"]',
  vegan: '["diet:vegan"~"^(yes|only|limited)$"]',
  halal: '["diet:halal"~"^(yes|only)$"]',
  wifi: '["internet_access"~"^(wlan|wifi|yes)$"]',
  dogs: '["dog"~"^(yes|leashed|outside)$"]',
};

/** Letters, digits, spaces, hyphen, apostrophe only: nothing that could break out of the query string. */
export function cleanText(text: string): string {
  return text.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** Overpass cuts off here, in no useful order: see bestBoxes for how the good ones get in. */
export const MAX_VENUES = 500;

/** What to look for, independent of which provider answers. */
export type VenueQuery = {
  /** Where to look, best first. */
  boxes: Bbox[];
  categories: Category[];
  text: string;
  filters: Filter[];
};

export function venueQuery(boxes: Bbox[], categories: Category[], text: string, filters: Filter[]): VenueQuery {
  // Snapped outwards to a ~200 m grid, so similar searches share a cache entry.
  const down = (v: number) => Math.floor(v * 500) / 500, up = (v: number) => Math.ceil(v * 500) / 500;
  return {
    boxes: boxes.map(([w, s, e, n]) => [down(w), down(s), up(e), up(n)]),
    categories: [...categories].sort(),
    text: cleanText(text),
    // "open" is worked out here, not by the server: leave it out so both searches share a cache entry.
    filters: filters.filter((f) => f !== "open").sort(),
  };
}

const orAny = (categories: Category[]) => (categories.length ? categories : ANY_PLACE);

export function buildOverpassQuery(q: VenueQuery, timeoutS = 25): string {
  const boxes = q.boxes.map(([w, s, e, n]) => `(${s},${w},${n},${e})`);
  const tagFilters = q.filters.map((f) => TAG_FILTERS[f] ?? "").join("");
  const textFilters = q.text ? [`["name"~"${q.text}",i]`, `["cuisine"~"${q.text.replace(/\s/g, "_")}",i]`] : [""];
  const lines: string[] = [];
  for (const c of orAny(q.categories)) {
    const named = NAMELESS.includes(c) ? "" : '["name"]';
    for (const [k, vs] of CATEGORY_TAGS[c]) {
      const sel = vs.length === 1 ? `["${k}"="${vs[0]}"]` : `["${k}"~"^(${vs.join("|")})$"]`;
      for (const tf of textFilters) for (const box of boxes) lines.push(`nwr${sel}${tf}${tagFilters}${named}${box};`);
    }
  }
  return `[out:json][timeout:${timeoutS}];(${lines.join("")});out center tags ${MAX_VENUES};`;
}

/** Photon `osm_tag` filters (OR-ed) for the same categories. */
export function photonTags(categories: Category[]): string[] {
  return orAny(categories).flatMap((c) => CATEGORY_TAGS[c]).flatMap(([k, vs]) => vs.map((v) => `${k}:${v}`));
}

export type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

function categoryOf(tags: Record<string, string>): Category | "other" {
  return CATEGORIES.find((c) => CATEGORY_TAGS[c].some(([k, vs]) => vs.includes(tags[k]))) ?? "other";
}

// What the interface shows. Everything else in OSM (survey dates, building levels...) stays on the server.
const KEEP = /^(name:[a-z]{2}|int_name|opening_hours|phone|website|url|email|menu|cuisine|wheelchair|outdoor_seating|internet_access|internet_access:fee|dog|fee|takeaway|reservation|level|operator|contact:(phone|website|email|instagram)|website:menu|addr:(housenumber|street|postcode|city|suburb)|diet:(vegetarian|vegan|halal|kosher|gluten_free)|toilets:wheelchair)$/;
const slimTags = (tags: Record<string, string>) =>
  Object.fromEntries(Object.entries(tags).filter(([k]) => KEEP.test(k)).map(([k, v]) => [k, v.slice(0, 300)]));

/** Overpass elements -> venues, dropping unnamed ones and near-duplicates (same name within 40 m). */
export function parseOverpass(elements: OverpassElement[]): Venue[] {
  const out: Venue[] = [];
  const seen = new Map<string, LatLon[]>();
  const ids = new Set<string>();
  for (const el of elements) {
    const id = `${el.type[0]}${el.id}`;
    if (ids.has(id)) continue; // the same place from a second source, which may put it a little elsewhere
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    const tags = el.tags ?? {};
    if (lat == null || lon == null) continue;
    const category = categoryOf(tags);
    const name = tags.name ?? "";
    if (!name && !NAMELESS.includes(category as Category)) continue;
    const p = { lat, lon };
    const key = name || category;
    const same = seen.get(key) ?? [];
    if (same.some((q) => haversine(q, p) < 40)) continue;
    seen.set(key, [...same, p]);
    ids.add(id);
    out.push({ id, name, category, point: p, tags: slimTags(tags) });
  }
  return out;
}

export function venuesInZone(venues: Venue[], zone: Area): Venue[] {
  const inside = insideTest(zone);
  return venues.filter((v) => inside(v.point));
}

/**
 * Good guesses at everyone's travel time to many points, without asking a router: transit from the reachable stops; other modes
 * from the straight line, corrected by the ring of the real travel-time area the venue falls in.
 */
export function approximateTimes(points: LatLon[], people: Person[], areasByBudget: (Area | null)[][], stops: (TransitStop[] | null)[]): number[][] {
  return people.map((p, i) => {
    const known = stops[i];
    if (p.mode === "transit" && known) return transitSeconds(p.point, known, points);
    const rings = areasByBudget.map((areas) => (areas[i] ? insideTest(areas[i] as Area) : () => false));
    return points.map((pt) => {
      const ring = rings.findIndex((inside) => inside(pt));
      const guess = estimateSeconds(p.point, pt, p.mode);
      if (ring < 0) return Math.max(guess, BUDGETS_MIN[BUDGETS_MIN.length - 1] * 60);
      return Math.min(Math.max(guess, ring ? BUDGETS_MIN[ring - 1] * 60 : 0), BUDGETS_MIN[ring] * 60);
    });
  });
}

/** Cheap pre-ranking before the expensive time matrix: shortest longest trip first, then least total. */
export function shortlist(venues: Venue[], approx: number[][], k: number): Venue[] {
  return venues
    .map((v, i) => {
      const ts = approx.map((row) => row[i]);
      return { v, worst: Math.max(...ts), sum: ts.reduce((a, b) => a + b, 0) };
    })
    .sort((a, b) => a.worst - b.worst || a.sum - b.sum)
    .slice(0, k)
    .map((s) => s.v);
}

/** About as much ground as a city centre: enough to choose from, small enough that Overpass can list it. */
const CORE_KM2 = 5;
const MAX_BOXES = 4;

/**
 * The best parts of a zone, as boxes. A zone can hold thousands of places, of which the server returns a few hundred
 * in no particular order. So look first where the longest trip is shortest: take the cells within a minute of the
 * best one, then two, then three... until there is enough ground. null = the zone is small enough to take whole.
 */
export function bestBoxes(zone: Area, timesAt: (points: LatLon[]) => number[][]): Bbox[] | null {
  const g = makeGrid(areaBbox(zone), 40, 150);
  const mask = rasterize(zone, g);
  const cells: number[] = [];
  mask.forEach((on, i) => on && cells.push(i));
  const cellKm2 = (g.dLat * M_PER_DEG_LAT * g.dLon * metresPerDegLon(g.south)) / 1e6;
  if (cells.length * cellKm2 <= CORE_KM2 * 1.5) return null;

  const times = timesAt(cells.map((i) => ({ lat: g.south + (Math.floor(i / g.cols) + 0.5) * g.dLat, lon: g.west + ((i % g.cols) + 0.5) * g.dLon })));
  const longest = new Map(cells.map((i, k) => [i, Math.max(...times.map((row) => row[k]))]));
  const order = [...cells].sort((a, b) => (longest.get(a) as number) - (longest.get(b) as number));
  const best = longest.get(order[0]) as number;
  let limit = best;
  let chosen: number[];
  do {
    limit += 60;
    chosen = order.filter((i) => (longest.get(i) as number) <= limit);
  } while (chosen.length * cellKm2 < CORE_KM2 && chosen.length < cells.length);

  // Neighbouring cells become one box; `order` makes the box around the best cell come first.
  const left = new Set(chosen);
  const boxes: Bbox[] = [];
  for (const seed of order) {
    if (!left.delete(seed)) continue;
    if (boxes.length === MAX_BOXES) break;
    const queue = [seed];
    let [c0, r0, c1, r1] = [g.cols, g.rows, 0, 0];
    for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
      const c = i % g.cols, r = Math.floor(i / g.cols);
      [c0, r0, c1, r1] = [Math.min(c0, c), Math.min(r0, r), Math.max(c1, c), Math.max(r1, r)];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (left.delete((r + dr) * g.cols + c + dc)) queue.push((r + dr) * g.cols + c + dc);
    }
    boxes.push([g.west + c0 * g.dLon, g.south + r0 * g.dLat, g.west + (c1 + 1) * g.dLon, g.south + (r1 + 1) * g.dLat]);
  }
  return boxes;
}
