import { cacheLife } from "next/cache";
import type { VenueQuery } from "../engine/candidates";
import { roundCoord } from "../geo";
import type { Providers, RoutedMode } from "../search";
import type { LatLon, Mode, Route } from "../types";
import { mockProviders, mockRoute } from "./mock";
import { fetchVenues, transitousPlan, transitousStops, valhallaIsochrones, valhallaMatrix, valhallaRoute } from "./routing";

/** MOCK_PROVIDERS=1 (e2e tests, offline dev) answers from synthetic data and never hits public servers. */
export const MOCK = process.env.MOCK_PROVIDERS === "1";

const round = (p: LatLon): LatLon => ({ lat: roundCoord(p.lat), lon: roundCoord(p.lon) });

/** Transit schedules: departures in the same quarter of an hour share a cache entry. */
export function bucket(iso: string, minutes = 15): string {
  const t = new Date(iso).getTime();
  const q = minutes * 60_000;
  return new Date(Math.floor((Number.isFinite(t) ? t : Date.now()) / q) * q).toISOString();
}

async function isochrones(origin: LatLon, mode: RoutedMode, budgets: number[]) {
  "use cache";
  cacheLife("hours");
  return valhallaIsochrones(origin, mode, budgets);
}

async function transit(origin: LatLon, departAt: string, maxMin: number) {
  "use cache";
  cacheLife("hours");
  return transitousStops(origin, departAt, maxMin);
}

async function venues(q: VenueQuery) {
  "use cache";
  const found = await fetchVenues(q);
  // Without details it is a stopgap: keep it briefly, so the next search can get the full answer.
  if (found.limited) cacheLife("minutes");
  else cacheLife("days");
  return found;
}

async function matrix(sources: LatLon[], targets: LatLon[], mode: RoutedMode) {
  "use cache";
  cacheLife("hours");
  return valhallaMatrix(sources, targets, mode);
}

async function roadRoute(from: LatLon, to: LatLon, mode: RoutedMode) {
  "use cache";
  cacheLife("hours");
  return valhallaRoute(from, to, mode);
}

async function transitRoute(from: LatLon, to: LatLon, arriveBy: string) {
  "use cache";
  cacheLife("minutes");
  return transitousPlan(from, to, arriveBy);
}

const liveProviders: Providers = {
  isochrones: (o, m, b) => isochrones(round(o), m, [...b]),
  transitStops: (o, t, max) => transit(round(o), bucket(t), max),
  venues: (q) => venues(q),
  matrix: (s, t, m) => matrix(s.map(round), t, m),
};

export const providers: Providers = MOCK ? mockProviders : liveProviders;

/** Door-to-door trip for one person, arriving at `arriveBy` (matters for transit only). */
export async function getRoute(from: LatLon, to: LatLon, mode: Mode, arriveBy: string): Promise<Route> {
  if (MOCK) return mockRoute(from, to, mode, arriveBy);
  return mode === "transit" ? transitRoute(round(from), to, bucket(arriveBy, 5)) : roadRoute(round(from), to, mode);
}
