// Manual smoke test against the real public servers. Run rarely: LIVE=1 npx vitest run
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { overpassVenues, photonVenues, transitousPlan, transitousStops, valhallaIsochrones, valhallaMatrix, valhallaRoute } from "../lib/providers/routing";
import { reverseGeocode } from "../lib/providers/geocoding";
import { runSearch, type Providers } from "../lib/search";
import type { SearchEvent, SearchRequest } from "../lib/types";

const log: string[] = [];
const say = (s: string) => {
  log.push(s);
  if (process.env.LIVE_LOG) writeFileSync(process.env.LIVE_LOG, log.join("\n") + "\n");
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const timed = <F extends (...a: any[]) => Promise<any>>(name: string, f: F) =>
  (async (...a: Parameters<F>) => {
    const t = Date.now();
    try {
      return await f(...a);
    } catch (e) {
      say(`  ${name} FAILED ${(e as Error).message}`);
      throw e;
    } finally {
      say(`  ${name} ${Date.now() - t} ms`);
    }
  }) as F;

const raw: Providers = {
  isochrones: timed("isochrones", valhallaIsochrones),
  transitStops: timed("transit", transitousStops),
  venues: timed("venues", overpassVenues),
  quickVenues: timed("quick venues", photonVenues),
  matrix: timed("matrix", valhallaMatrix),
};

const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const CITIES: Record<string, SearchRequest["people"]> = {
  // Berlin has ~20,000 transit platforms within an hour: the case that used to hang.
  berlin: [
    { mode: "transit", point: { lat: 52.522, lon: 13.413 } },
    { mode: "car", point: { lat: 52.507, lon: 13.332 } },
    { mode: "transit", point: { lat: 52.481, lon: 13.435 } },
  ],
  istanbul: [
    { mode: "transit", point: { lat: 40.9903, lon: 29.029 } },
    { mode: "walk", point: { lat: 41.0369, lon: 28.985 } },
    { mode: "car", point: { lat: 41.0422, lon: 29.0083 } },
  ],
};

it.each(Object.keys(CITIES))("runs a full search in %s", async (city) => {
  const t0 = Date.now();
  const events: SearchEvent[] = [];
  say(`== ${city}`);
  for await (const e of runSearch({ people: CITIES[city], when: `${tomorrow}T19:00`, categories: ["cafe"], text: "", filters: [] }, raw)) {
    events.push(e);
    const more = e.type === "stage" ? e.stage : e.type === "zone" ? `budget ${e.budgetMin} far ${e.farApart} estimated [${e.estimatedPeople}]` : "";
    say(`${((Date.now() - t0) / 1000).toFixed(1)}s ${e.type} ${more} ${JSON.stringify(e).length} bytes`);
  }
  const r = events.at(-1);
  expect(r?.type).toBe("result");
  if (r?.type !== "result") return;
  expect(r.venues.length).toBeGreaterThan(0);
  say(`${r.venues.length} venues, limited ${r.limited}, ${r.timeZone}, ${r.at}`);
  for (const v of r.venues.slice(0, 5)) say(`  ${v.name} | ${v.times.map((s) => Math.round(s / 60))} min | fair ${v.fairness} | ${v.open} until ${v.changesAt}`);
}, 60_000);

it("finds routes and names", async () => {
  const from = { lat: 52.522, lon: 13.413 }, to = { lat: 52.5065, lon: 13.332 };
  const trip = await transitousPlan(from, to, `${tomorrow}T18:00:00.000Z`);
  say(`transit ${trip.seconds}s ${trip.start} -> ${trip.end}: ${trip.legs.map((l) => `${l.mode} ${l.route ?? ""}`).join(" > ")}`);
  expect(trip.legs.length).toBeGreaterThan(0);
  const drive = await valhallaRoute(from, to, "car");
  say(`car ${drive.seconds}s ${drive.legs[0].metres} m, ${drive.legs[0].line.length} chars`);
  expect(drive.seconds).toBeGreaterThan(300);
  const area = await reverseGeocode(to, "de", true);
  say(`area ${area.label} (${area.detail})`);
}, 60_000);
