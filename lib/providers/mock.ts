import { transitSeconds } from "../engine/transit";
import { estimatedArea, type TransitStop } from "../engine/zones";
import { estimateSeconds } from "../geo";
import type { OverpassElement } from "../engine/candidates";
import { encodeLine } from "../polyline";
import type { Providers } from "../search";
import type { LatLon, Mode, Route, RouteLeg } from "../types";
import type { Place } from "./geocoding";

const KINDS: Record<string, string>[] = [
  { amenity: "cafe", cuisine: "coffee_shop;cake", internet_access: "wlan", website: "https://example.org/cafe", phone: "+1 555 0100" },
  { amenity: "restaurant", cuisine: "sushi", "addr:street": "Mock Street", "addr:housenumber": "12", wheelchair: "yes" },
  { amenity: "bar", outdoor_seating: "yes" },
  { leisure: "park", dog: "leashed" },
];
/** Open, open, closed, unknown, at any time of day: tests must not depend on when they run. */
const HOURS = ["Mo-Su 00:00-24:00", "24/7", "off", ""];

/** Two lines crossing at the origin, a stop every 3 minutes. */
const mockStops = (origin: LatLon): TransitStop[] =>
  Array.from({ length: 80 }, (_, i) => {
    const n = Math.floor(i / 4) + 1;
    const [dLat, dLon] = [[0, 1], [0, -1], [1, 0], [-1, 0]][i % 4];
    return { lat: origin.lat + 0.006 * n * dLat, lon: origin.lon + 0.008 * n * dLon, durationMin: 3 * n };
  });

/** Deterministic stand-ins for the public services, shaped like the real responses. */
export const mockProviders: Providers = {
  async isochrones(origin, mode, budgets) {
    return budgets.map((b) => estimatedArea(origin, mode, b));
  },
  async transitStops(origin) {
    return mockStops(origin);
  },
  async quickVenues(q) {
    // Same places, names only.
    return (await mockProviders.venues(q)).map((e) => ({ ...e, tags: Object.fromEntries(Object.entries(e.tags ?? {}).filter(([k]) => ["name", "amenity", "leisure"].includes(k))) }));
  },
  async venues(q) {
    const [w, s, e, n] = q.boxes[0];
    const out: OverpassElement[] = [];
    let id = 1;
    for (let i = 1; i < 6; i++) {
      for (let j = 1; j < 6; j++) {
        const kind = KINDS[(i + j) % KINDS.length];
        const hours = HOURS[id % HOURS.length];
        out.push({
          type: "node",
          id,
          lat: s + ((n - s) * i) / 6,
          lon: w + ((e - w) * j) / 6,
          tags: { ...kind, name: `Mock ${kind.amenity ?? kind.leisure} ${id}`, ...(hours ? { opening_hours: hours } : {}) },
        });
        id++;
      }
    }
    return out;
  },
  async matrix(sources, targets, mode) {
    return sources.map((s) => targets.map((t) => estimateSeconds(s, t, mode)));
  },
};

export function mockRoute(from: LatLon, to: LatLon, mode: Mode, arriveBy: string): Route {
  const seconds = Math.max(60, Math.round(mode === "transit" ? transitSeconds(from, mockStops(from), [to])[0] : estimateSeconds(from, to, mode)));
  const corner = [to.lon, from.lat];
  const base = { metres: null, from: "", to: "", start: null, end: null, route: null, headsign: null, colour: null, stops: null };
  if (mode !== "transit") {
    return { seconds, start: null, end: null, legs: [{ ...base, mode, seconds, metres: 4200, line: encodeLine([[from.lon, from.lat], corner, [to.lon, to.lat]]) }] };
  }
  const end = Date.parse(arriveBy);
  const t = (share: number) => new Date(end - seconds * 1000 * (1 - share)).toISOString();
  const legs: RouteLeg[] = [
    { ...base, mode: "walk", seconds: Math.round(seconds * 0.2), metres: 350, line: encodeLine([[from.lon, from.lat], [from.lon, from.lat]]), to: "Mock Square", start: t(0), end: t(0.2) },
    { ...base, mode: "metro", seconds: Math.round(seconds * 0.6), line: encodeLine([[from.lon, from.lat], corner]), from: "Mock Square", to: "Mock Park", start: t(0.2), end: t(0.8), route: "M2", headsign: "Mock Airport", colour: "#009640", stops: 6 },
    { ...base, mode: "walk", seconds: Math.round(seconds * 0.2), metres: 300, line: encodeLine([corner, [to.lon, to.lat]]), from: "Mock Park", start: t(0.8), end: t(1) },
  ];
  return { seconds, start: t(0), end: t(1), legs };
}

export function mockPlaces(q: string): Place[] {
  const base = { lat: 41.0369, lon: 28.985 };
  return [0, 1, 2].map((i) => ({
    label: `${q} ${i + 1}`,
    detail: "Mock City",
    point: { lat: base.lat + i * 0.02, lon: base.lon + i * 0.03 },
  }));
}
