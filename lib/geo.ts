import type { LatLon, Mode } from "./types";

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(a: LatLon, b: LatLon): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Typical door-to-door speeds in town (m/s), used only for estimates when routing fails. */
export const SPEED: Record<Mode, number> = {
  walk: 1.33, // 4.8 km/h
  bike: 4.2, // 15 km/h
  car: 8.3, // 30 km/h urban
  transit: 5, // 18 km/h incl. waiting
};

/** Longer trips leave the city streets: beyond `after` metres, cars and trains run at `speed`. */
const LONG_HAUL: Partial<Record<Mode, { after: number; speed: number }>> = {
  car: { after: 12_000, speed: 20 }, // 72 km/h
  transit: { after: 15_000, speed: 14 }, // 50 km/h
};

/** Streets are not straight lines. */
export const DETOUR = 1.3;

/** Walking progress as the crow flies, m/s. Used for both areas and times, so the two always agree. */
export const WALK_CROW_MPS = SPEED.walk / DETOUR;

export function estimateSeconds(a: LatLon, b: LatLon, mode: Mode): number {
  const metres = haversine(a, b) * DETOUR;
  const long = LONG_HAUL[mode];
  if (!long || metres <= long.after) return metres / SPEED[mode];
  return long.after / SPEED[mode] + (metres - long.after) / long.speed;
}

/** Inverse of estimateSeconds: how far, as the crow flies, someone gets in `seconds`. */
export function estimateReach(mode: Mode, seconds: number): number {
  const long = LONG_HAUL[mode];
  const town = seconds * SPEED[mode];
  if (!long || town <= long.after) return town / DETOUR;
  return (long.after + (seconds - long.after / SPEED[mode]) * long.speed) / DETOUR;
}

export function centroid(points: LatLon[]): LatLon {
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
    lon: points.reduce((s, p) => s + p.lon, 0) / points.length,
  };
}

/** ~100 m grid, so nearby inputs share cache entries. */
export const roundCoord = (v: number) => Math.round(v * 1000) / 1000;
