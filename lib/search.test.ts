import { describe, expect, it } from "vitest";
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
      venues: async (q) => (++asked < 3 ? { elements: [], limited: false } : mockProviders.venues(q)),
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
        const all = await mockProviders.venues(q);
        return { ...all, elements: all.elements.slice(10, 14) };
      },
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
        return asked++ ? all : { ...all, elements: all.elements.map((e) => ({ ...e, tags: { ...e.tags, opening_hours: "Mo-Su 08:00-09:00" } })) };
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
    const ev = await collect(req(), { ...mockProviders, venues: down });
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

  it("passes the limited flag through when venues come from the fallback", async () => {
    const ev = await collect(req(), { ...mockProviders, venues: async (q) => ({ ...(await mockProviders.venues(q)), limited: true }) });
    expect(result(ev).limited).toBe(true);
  });
});
