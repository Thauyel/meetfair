import { describe, expect, it } from "vitest";
import { estimateReach, estimateSeconds, haversine } from "../geo";
import type { Area, LatLon, Mode, ScoredVenue, Venue } from "../types";
import { approximateTimes, bestBoxes, buildOverpassQuery, cleanText, parseOverpass, photonTags, shortlist, venueQuery } from "./candidates";
import { areaBbox, insideTest, makeGrid, maskArea, rasterize } from "./grid";
import { fairness, fairnessLevel, rankVenues, scoreTimes } from "./rank";
import { openInfo, wallClockDate } from "./score";
import { transitSeconds } from "./transit";
import { BUDGETS_MIN, compactStops, estimatedArea, fairCentre, findFairZone, intersectAll, transitArea, type TransitStop } from "./zones";

const disc = (lon: number, lat: number, km: number): Area => {
  const ring = Array.from({ length: 65 }, (_, i) => {
    const a = ((i % 64) / 64) * 2 * Math.PI;
    return [lon + ((km / 111.195) * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + (km / 111.195) * Math.sin(a)];
  });
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } };
};
const venue = (id: string, lat: number, lon: number, tags: Record<string, string> = {}): Venue => ({
  id, name: id, category: "cafe", point: { lat, lon }, tags,
});
const at = (lat: number, lon: number): LatLon => ({ lat, lon });

/** Deterministic pseudo-random numbers, so a failure can be reproduced. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe("grid", () => {
  it("keeps holes and separate parts, and survives a round trip", () => {
    const square = (w: number, s: number, size: number) => [[w, s], [w + size, s], [w + size, s + size], [w, s + size], [w, s]];
    const area: Area = {
      type: "Feature", properties: {},
      geometry: { type: "MultiPolygon", coordinates: [[square(0, 0, 0.1), square(0.04, 0.04, 0.02)], [square(0.2, 0, 0.05)]] },
    };
    const g = makeGrid(areaBbox(area), 400, 20);
    for (const a of [area, maskArea(rasterize(area, g), g) as Area]) {
      const inside = insideTest(a);
      expect(inside(at(0.02, 0.02))).toBe(true);
      expect(inside(at(0.05, 0.05))).toBe(false); // the hole
      expect(inside(at(0.02, 0.15))).toBe(false); // the gap
      expect(inside(at(0.02, 0.22))).toBe(true); // the second part
    }
  });
});

describe("zones", () => {
  it("intersects overlapping discs and rejects disjoint ones", () => {
    const both = intersectAll([disc(29, 41, 2), disc(29.03, 41, 2)]) as Area;
    expect(insideTest(both)(at(41, 29.015))).toBe(true);
    expect(insideTest(both)(at(41, 28.99))).toBe(false);
    expect(intersectAll([disc(29, 41, 1), disc(29.1, 41, 1)])).toBeNull();
    expect(intersectAll([disc(29, 41, 1), null])).toBeNull();
    expect(intersectAll([])).toBeNull();
  });

  it("finds an overlap that is only a sliver", () => {
    // Two 2 km discs whose edges overlap by about 60 m.
    const gap = 3.94 / (111.195 * Math.cos((41 * Math.PI) / 180));
    expect(intersectAll([disc(29, 41, 2), disc(29 + gap, 41, 2)])).not.toBeNull();
  });

  it("picks the smallest budget where everyone overlaps", () => {
    const byBudget = [1, 3, 5].map((km) => [disc(29, 41, km), disc(29.05, 41, km)]);
    expect(findFairZone(byBudget)?.budgetIndex).toBe(1);
    expect(findFairZone([[disc(29, 41, 1), disc(30, 41, 1)]])).toBeNull();
  });

  it("transit area grows from reachable stops", () => {
    const origin = at(41, 29);
    const far = { lat: 41, lon: 29.2, durationMin: 20 };
    const reaches = (budget: number) => insideTest(transitArea(origin, [far], budget) as Area)(at(41, 29.2));
    expect(reaches(30)).toBe(true);
    expect(reaches(15)).toBe(false); // the ride alone takes 20
  });

  it("areas and times agree: a place inside the 30-minute area takes at most 30 minutes", () => {
    const next = random(7);
    const origin = at(52.52, 13.41);
    const stops = Array.from({ length: 300 }, () => ({ lat: 52.52 + (next() - 0.5) * 0.3, lon: 13.41 + (next() - 0.5) * 0.4, durationMin: 5 + next() * 50 }));
    const inside = insideTest(transitArea(origin, stops, 30) as Area);
    const points = Array.from({ length: 400 }, () => at(52.52 + (next() - 0.5) * 0.25, 13.41 + (next() - 0.5) * 0.35));
    const times = transitSeconds(origin, stops, points);
    const cellSlack = 90; // seconds to walk one grid cell
    points.forEach((p, i) => {
      if (inside(p)) expect(times[i]).toBeLessThanOrEqual(30 * 60 + cellSlack);
      else expect(times[i]).toBeGreaterThanOrEqual(30 * 60 - cellSlack);
    });
  });

  it("handles a big city: 20,000 stops, four budgets, every stop counted", () => {
    const next = random(42);
    const origin = at(52.52, 13.41);
    const stops: TransitStop[] = Array.from({ length: 20_000 }, () => {
      const r = next() ** 0.6 * 0.5, a = next() * 2 * Math.PI;
      return { lat: origin.lat + r * Math.sin(a), lon: origin.lon + 1.6 * r * Math.cos(a), durationMin: Math.max(3, r * 110 + next() * 8) };
    });
    const t0 = performance.now();
    const compact = compactStops(stops);
    const areas = BUDGETS_MIN.map((b) => transitArea(origin, compact, b));
    const ms = performance.now() - t0;
    // The union of circles this replaced took over a minute here. Generous, for slow CI machines.
    expect(ms).toBeLessThan(4000);
    const far = stops.filter((s) => s.durationMin < 52).sort((a, b) => haversine(origin, b) - haversine(origin, a))[0];
    expect(insideTest(areas[3] as Area)(far)).toBe(true);
  });

  it("fair centre: pulled towards the walker, not half way", () => {
    const people: { point: LatLon; mode: Mode }[] = [{ point: at(41, 28.5), mode: "car" }, { point: at(41, 29.5), mode: "walk" }];
    const inside = insideTest(fairCentre(people));
    expect(inside(at(41, 29))).toBe(false);
    expect(inside(at(41, 29.45))).toBe(true);
    const even = insideTest(fairCentre(people.map((p) => ({ ...p, mode: "car" }))));
    expect(even(at(41, 29))).toBe(true);
  });

  it("estimates invert: reach(seconds(d)) = d, in town and beyond", () => {
    for (const mode of ["car", "walk", "bike", "transit"] as const)
      for (const lon of [29.02, 29.3, 30]) {
        const d = haversine(at(41, 29), at(41, lon));
        expect(estimateReach(mode, estimateSeconds(at(41, 29), at(41, lon), mode))).toBeCloseTo(d, 3);
      }
  });
});

describe("candidates", () => {
  it("strips anything that could break the Overpass string", () => {
    expect(cleanText('su"shi);out;')).toBe("sushiout");
    expect(cleanText("  Kahve  Dünyası ")).toBe("Kahve Dünyası");
    expect(cleanText("寿司")).toBe("寿司");
    expect(cleanText("हिन्दी")).toBe("हिन्दी"); // vowel signs are marks, not letters
  });

  it("builds a bbox query with category, text and tag filters", () => {
    const q = buildOverpassQuery(venueQuery([areaBbox(disc(29, 41, 1))], ["cafe", "dessert"], "ice cream", ["wheelchair", "open"]));
    expect(q).toContain('["amenity"="cafe"]["name"~"ice cream",i]["wheelchair"~"^(yes|limited)$"]["name"]');
    expect(q).toContain('["shop"~"^(pastry|confectionery|chocolate)$"]["cuisine"~"ice_cream",i]');
    expect(q).toContain("(40.99,28.988,41.01,29.012)"); // snapped outwards
  });

  it("does not demand a name where places rarely have one", () => {
    const q = buildOverpassQuery(venueQuery([areaBbox(disc(29, 41, 1))], ["playground"], "", []));
    expect(q).toContain('nwr["leisure"="playground"](');
  });

  it("maps categories to Photon tags, defaulting to meeting places", () => {
    expect(photonTags(["bar"])).toEqual(["amenity:bar", "amenity:pub", "amenity:biergarten"]);
    expect(photonTags([])).toContain("amenity:cafe");
    expect(photonTags([])).not.toContain("leisure:park");
  });

  it("parses nodes and ways, drops unnamed and duplicates, keeps only useful tags", () => {
    const v = parseOverpass([
      { type: "node", id: 1, lat: 41, lon: 29, tags: { name: "A", amenity: "pub", "building:levels": "3", phone: "1" } },
      { type: "way", id: 2, center: { lat: 41.0001, lon: 29 }, tags: { name: "A", amenity: "pub" } },
      { type: "node", id: 3, lat: 41, lon: 29, tags: { amenity: "cafe" } },
      { type: "way", id: 4, center: { lat: 41.01, lon: 29 }, tags: { name: "P", leisure: "park" } },
      { type: "way", id: 5, center: { lat: 41.02, lon: 29 }, tags: { leisure: "playground" } },
    ]);
    expect(v.map((x) => [x.id, x.category, x.name])).toEqual([["n1", "bar", "A"], ["w4", "park", "P"], ["w5", "playground", ""]]);
    expect(v[0].tags).toEqual({ phone: "1" });
  });

  it("looks first where the longest trip is shortest", () => {
    const people = [{ mode: "walk" as const, point: at(41, 29) }, { mode: "walk" as const, point: at(41, 29.1) }];
    const times = (points: LatLon[]) => people.map((p) => points.map((q) => estimateSeconds(p.point, q, "walk")));
    const boxes = bestBoxes(disc(29.05, 41, 6), times) as [number, number, number, number][];
    expect(boxes).toHaveLength(1);
    const [w, s, e, n] = boxes[0];
    expect((w + e) / 2).toBeCloseTo(29.05, 1);
    expect(e - w).toBeLessThan(0.05); // the zone itself is 0.14 wide
    expect(s < 41 && n > 41).toBe(true);
    expect(bestBoxes(disc(29.05, 41, 1), times)).toBeNull(); // small: take it whole
  });

  it("finds separate good spots", () => {
    // Fast stops at two ends of town: equally good, with slow ground between.
    const stops = [{ lat: 41, lon: 29, durationMin: 5 }, { lat: 41, lon: 29.15, durationMin: 5 }];
    const boxes = bestBoxes(disc(29.075, 41, 9), (pts) => [transitSeconds(at(41.2, 29.075), stops, pts)]) as [number, number, number, number][];
    expect(boxes).toHaveLength(2);
    expect(boxes.map(([w, , e]) => Math.round(((w + e) / 2) * 100) / 100).sort()).toEqual([29, 29.15]);
  });

  it("shortlist prefers venues close to everyone, whatever order they come in", () => {
    const people = [{ mode: "walk" as const, point: at(41, 29) }, { mode: "walk" as const, point: at(41, 29.02) }];
    const areas = [1, 4].map((km) => people.map((p) => disc(p.point.lon, p.point.lat, km)));
    const vs = [venue("edge", 41, 28.98), venue("middle", 41, 29.01), venue("near", 41, 29.004)];
    const approx = approximateTimes(vs.map((v) => v.point), people, areas, [null, null]);
    expect(shortlist(vs, approx, 2).map((v) => v.id)).toEqual(["middle", "near"]);
  });
});

describe("transit times", () => {
  it("rides to a stop then walks when that beats walking", () => {
    const stop = { lat: 41, lon: 29.1, durationMin: 10 };
    const [t, near] = transitSeconds(at(41, 29), [stop], [at(41, 29.1), at(41, 29.001)]);
    expect(t).toBeCloseTo(600, 0);
    expect(near).toBeLessThan(120);
  });
});

describe("score", () => {
  const sv = (id: string, times: number[], over: Partial<ScoredVenue> = {}): ScoredVenue => ({
    ...venue(id, 41, 29), times, estimated: times.map(() => false), ...scoreTimes(times), over: false, open: "unknown", changesAt: null, ...over,
  });
  const ids = (vs: ScoredVenue[]) => vs.map((v) => v.id);

  it("computes max, spread and total", () => {
    expect(scoreTimes([600, 900, 300])).toMatchObject({ max: 900, spread: 600, total: 1800 });
  });

  it("fairness: 100 when equal, 0 when one person does it all, for any group size", () => {
    expect(fairness([1800, 1800])).toBe(100);
    expect(fairness([1800, 1500, 1620])).toBe(100); // within five minutes counts as equal
    expect(fairness([7200, 0])).toBeLessThan(10);
    expect(fairness([7200, 0, 0, 0])).toBeLessThan(10);
    expect(fairness([2700, 180, 2760])).toBeGreaterThan(fairness([2700, 180, 180]));
    expect(fairnessLevel(fairness([1800, 1800]))).toBe("great");
    expect(fairnessLevel(fairness([7200, 0]))).toBe("lopsided");
    // A real one: 21, 11 and 21 minutes. Fine, but one of them clearly has it easier.
    expect(fairnessLevel(fairness([1260, 660, 1260]))).toBe("good");
  });

  it("ranks by worst trip, by equality, by total", () => {
    const a = sv("a", [1200, 1200]); // max 20, spread 0, total 40
    const b = sv("b", [600, 1100]); // max 18, spread 8, total 28
    const c = sv("c", [300, 1500]); // max 25, spread 20, total 30
    expect(ids(rankVenues([a, b, c], "fair"))).toEqual(["b", "a", "c"]);
    expect(ids(rankVenues([a, b, c], "equal"))).toEqual(["a", "b", "c"]);
    expect(ids(rankVenues([a, b, c], "total"))).toEqual(["b", "c", "a"]);
  });

  it("puts places that are closed, or beyond someone's limit, after those that work", () => {
    const list = [sv("over", [60, 60], { over: true }), sv("closed", [120, 120], { open: "closed" }), sv("far", [3000, 3000])];
    for (const sort of ["fair", "equal", "total"] as const) expect(ids(rankVenues(list, sort))).toEqual(["far", "closed", "over"]);
  });

  it("evaluates opening hours at the wall-clock meeting time", () => {
    const v = venue("x", 41, 29, { opening_hours: "Mo-Fr 09:00-17:00" });
    expect(openInfo(v, "2026-10-19T10:00")).toEqual({ open: "open", changesAt: "2026-10-19T17:00" }); // Monday
    expect(openInfo(v, "2026-10-19T20:00")).toEqual({ open: "closed", changesAt: "2026-10-20T09:00" });
    expect(openInfo(v, "2026-10-18T10:00").open).toBe("closed"); // Sunday
    const unknown = { open: "unknown", changesAt: null };
    expect(openInfo(venue("y", 41, 29), "2026-10-19T10:00")).toEqual(unknown);
    expect(openInfo(venue("z", 41, 29, { opening_hours: "garbage!!" }), "2026-10-19T10:00")).toEqual(unknown);
    expect(openInfo(venue("w", 41, 29, { opening_hours: "24/7" }), "2026-10-19T10:00")).toEqual({ open: "open", changesAt: null });
    expect(wallClockDate("2026-10-19T10:00")?.getHours()).toBe(10);
    expect(wallClockDate("nope")).toBeNull();
  });

  it("estimated areas match estimated times", () => {
    const area = estimatedArea(at(41, 29), "car", 30);
    const [, , east] = areaBbox(area);
    expect(estimateSeconds(at(41, 29), at(41, east), "car")).toBeCloseTo(1800, -1);
  });
});
