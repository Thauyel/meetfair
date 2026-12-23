import { beforeAll, describe, expect, it, vi } from "vitest";
import { mockProviders } from "./providers/mock";
import { runSearch, type Providers, type SearchOptions } from "./search";
import type { SearchEvent, SearchRequest } from "./types";

const NOW = new Date("2026-10-19T16:00:00.000Z"); // Monday, 19:00 in Istanbul
const req = (over: Partial<SearchRequest> = {}): SearchRequest => ({
  people: [
    { mode: "walk", point: { lat: 41.03, lon: 28.98 } },
    { mode: "car", point: { lat: 41.04, lon: 29.01 } },
    { mode: "transit", point: { lat: 41.02, lon: 28.97 } },
  ],
  when: "",
  categories: ["cafe"],
  text: "",
  filters: [],
  ...over,
});
const down = async () => { throw new Error("down"); };

async function collect(r: SearchRequest, p: Providers = mockProviders, opts: SearchOptions = {}) {
  const events: SearchEvent[] = [];
  for await (const e of runSearch(r, p, { now: NOW, ...opts })) events.push(e);
  return events;
}
const of = <T extends SearchEvent["type"]>(ev: SearchEvent[], type: T) => ev.filter((e): e is Extract<SearchEvent, { type: T }> => e.type === type);
const result = (ev: SearchEvent[]) => {
  const r = of(ev, "result").at(-1);
  if (!r) throw new Error(`no result: ${JSON.stringify(ev.at(-1))}`);
  return r;
};

beforeAll(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));

describe("runSearch", () => {
  it("streams stages and the zone, then ranked results", async () => {
    const ev = await collect(req());
    expect(of(ev, "stage").map((e) => e.stage)).toEqual(["areas", "zone", "venues", "times"]);
    const [zone] = of(ev, "zone");
    expect(zone.farApart).toBe(false);
    expect(zone.areas).toHaveLength(3);
    const r = result(ev);
    expect(ev.at(-1)).toBe(r);
    expect(r.timeZone).toBe("Europe/Istanbul");
    expect(r).toMatchObject({ planned: false, at: NOW.toISOString() });
    expect(r.venues.length).toBeGreaterThan(5);
    expect(r.venues[0].times).toHaveLength(3);
    const works = r.venues.filter((v) => v.open !== "closed").map((v) => Math.round(v.max / 60));
    expect(works).toEqual([...works].sort((a, b) => a - b));
  });

  it("trips stay within the budget it announces", async () => {
    const ev = await collect(req());
    const budget = of(ev, "zone").at(-1)?.budgetMin ?? 0;
    for (const v of result(ev).venues) expect(v.max).toBeLessThanOrEqual((budget + 2) * 60);
  });

  it("falls back to estimates when a router fails, and flags them", async () => {
    const ev = await collect(req(), { ...mockProviders, isochrones: down, matrix: down });
    expect(of(ev, "zone")[0].estimatedPeople).toEqual([0, 1]);
    expect(result(ev).venues[0].estimated).toEqual([true, true, false]);
  });

  it("respects a personal limit", async () => {
    const people = req().people.map((p, i) => (i === 0 ? { ...p, maxMin: 15 as const } : p));
    const ev = await collect(req({ people }));
    expect(of(ev, "zone")[0].limitsBroken).toBe(false);
    const ok = result(ev).venues.filter((v) => !v.over);
    expect(ok.length).toBeGreaterThan(0);
    for (const v of ok) expect(v.times[0]).toBeLessThanOrEqual(17 * 60);
  });

  it("sets limits aside, and says so, when no place fits them", async () => {
    const people = [
      { mode: "walk" as const, point: { lat: 41, lon: 29 }, maxMin: 15 as const },
      { mode: "walk" as const, point: { lat: 41, lon: 29.04 }, maxMin: 15 as const },
    ];
    const ev = await collect(req({ people }));
    expect(of(ev, "zone")[0]).toMatchObject({ limitsBroken: true, farApart: false });
    expect(result(ev).venues.length).toBeGreaterThan(0);
  });

  it("uses the fair centre when people are too far apart, and widens it until it finds something", async () => {
    let asked = 0;
    const sparse: Providers = {
      ...mockProviders,
      venues: async (q) => (++asked < 3 ? [] : mockProviders.venues(q)),
      quickVenues: async () => [],
    };
    const people = [{ mode: "walk" as const, point: { lat: 41, lon: 28 } }, { mode: "walk" as const, point: { lat: 41, lon: 30 } }];
    const ev = await collect(req({ people }), sparse);
    expect(of(ev, "zone").every((z) => z.farApart)).toBe(true);
    expect(asked).toBe(3);
    expect(result(ev).venues.length).toBeGreaterThan(0);
  });

  it("answers with the narrower search when a wider one fails", async () => {
    let asked = 0;
    const flaky: Providers = {
      ...mockProviders,
      venues: async (q) => {
        if (++asked > 1) throw new Error("down");
        return (await mockProviders.venues(q)).slice(10, 14);
      },
      quickVenues: down,
    };
    const ev = await collect(req(), flaky);
    expect(asked).toBe(2);
    expect(result(ev).venues.length).toBeGreaterThan(0);
  });

  it("drops closed venues when the open filter is on, and lists them last otherwise", async () => {
    // 19:00 meeting: "10:00-12:00" venues are closed.
    const all = result(await collect(req({ when: "2026-10-19T19:00" }))).venues;
    const open = result(await collect(req({ when: "2026-10-19T19:00", filters: ["open"] }))).venues;
    expect(open.every((v) => v.open !== "closed")).toBe(true);
    const firstClosed = all.findIndex((v) => v.open === "closed");
    if (firstClosed >= 0) expect(all.slice(firstClosed).every((v) => v.open === "closed")).toBe(true);
  });

  it("looks further when what it found will be closed", async () => {
    let asked = 0;
    const closedFirst: Providers = {
      ...mockProviders,
      venues: async (q) => {
        const all = await mockProviders.venues(q);
        return asked++ ? all : all.map((e) => ({ ...e, tags: { ...e.tags, opening_hours: "Mo-Su 08:00-09:00" } }));
      },
    };
    const r = result(await collect(req({ when: "2026-10-19T19:00", filters: ["open"] }), closedFirst));
    expect(asked).toBeGreaterThan(1);
    expect(r.venues.length).toBeGreaterThan(0);
  });

  it("reads a planned time in the meeting place's zone, and asks for the timetable before it", async () => {
    let asked = "";
    const spy: Providers = { ...mockProviders, transitStops: async (o, t, m) => ((asked = t), mockProviders.transitStops(o, t, m)) };
    const r = result(await collect(req({ when: "2026-10-20T19:30" }), spy));
    expect(r).toMatchObject({ planned: true, at: "2026-10-20T16:30:00.000Z" });
    expect(asked).toBe("2026-10-20T15:45:00.000Z");
  });

  it("reports providers_down when venues cannot be fetched", async () => {
    const ev = await collect(req(), { ...mockProviders, venues: down, quickVenues: down });
    expect(ev.at(-1)).toEqual({ type: "error", code: "providers_down" });
  });

  it("stops asking once nobody is waiting", async () => {
    const ctl = new AbortController();
    let asked = 0;
    const p: Providers = {
      ...mockProviders,
      transitStops: async (o, t, m) => (ctl.abort(), mockProviders.transitStops(o, t, m)),
      venues: async (q) => (asked++, mockProviders.venues(q)),
    };
    const ev = await collect(req(), p, { signal: ctl.signal });
    expect(asked).toBe(0);
    expect(of(ev, "result")).toHaveLength(0);
  });

  it("answers from the quick source when the full one fails, and says that details are missing", async () => {
    const r = result(await collect(req(), { ...mockProviders, venues: down }));
    expect(r).toMatchObject({ limited: true, preview: false });
    expect(r.venues.length).toBeGreaterThan(0);
    expect(r.venues.every((v) => v.open === "unknown")).toBe(true);
  });

  describe("preview", () => {
    const slow: Providers = { ...mockProviders, venues: async (q) => (await new Promise((r) => setTimeout(r, 30)), mockProviders.venues(q)) };

    it("shows places while the details are still on their way, then replaces them", async () => {
      const both = of(await collect(req(), slow), "result");
      expect(both.map((r) => r.preview)).toEqual([true, false]);
      const [early, final] = both;
      expect(early.venues.length).toBeGreaterThan(5);
      // Transit times are already known from the stops; a road trip is a guess until the router is asked.
      expect(early.venues[0].estimated).toEqual([true, true, false]);
      expect(early.venues.every((v) => v.open === "unknown")).toBe(true);
      expect(final.venues.some((v) => v.open === "open")).toBe(true);
      // Close enough that the list does not turn upside down.
      const place = new Map(final.venues.map((v) => [v.id, v.max]));
      for (const v of early.venues) if (place.has(v.id)) expect(Math.abs(v.max - (place.get(v.id) as number))).toBeLessThan(10 * 60);
    });

    it("is skipped when the full answer is just as fast", async () => {
      expect(of(await collect(req(), { ...slow, venues: mockProviders.venues, quickVenues: slow.venues }), "result").map((r) => r.preview)).toEqual([false]);
    });

    it("keeps good places that only one source knows, with details where there are any", async () => {
      const all = await mockProviders.venues({ boxes: [[28.97, 41.02, 29.0, 41.04]], categories: [], text: "", filters: [] });
      const p: Providers = {
        ...mockProviders,
        venues: async () => (await new Promise((r) => setTimeout(r, 20)), all.slice(0, 15)),
        quickVenues: async () => all.slice(8).map((e) => ({ ...e, tags: { name: e.tags?.name ?? "", amenity: "cafe" } })),
      };
      const venues = result(await collect(req(), p)).venues;
      const ids = venues.map((v) => v.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.some((id) => Number(id.slice(1)) > 15)).toBe(true); // only the quick source had it
      expect(venues.filter((v) => Number(v.id.slice(1)) <= 15).some((v) => v.open === "open")).toBe(true);
    });

    it("promises nothing it cannot check", async () => {
      let quick = 0;
      const p: Providers = { ...slow, quickVenues: async (q) => (quick++, mockProviders.quickVenues(q)) };
      expect(of(await collect(req({ filters: ["wheelchair"] }), p), "result")).toHaveLength(1);
      expect(quick).toBe(0);
    });
  });
});
