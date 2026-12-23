// No heavy imports: this runs in the browser too (sort tabs re-rank without a network call).
import type { ScoredVenue, Sort } from "../types";

/** Differences below this are not worth talking about. */
export const GRACE_S = 5 * 60;

/**
 * How evenly the travelling is shared, 0 to 100: the average trip compared with the longest one, rescaled so that
 * one person doing everything is 0 for any group size. Trips within five minutes of the longest count as equal.
 */
export function fairness(times: number[]): number {
  const n = times.length;
  const max = Math.max(...times);
  if (n < 2 || max <= 0) return 100;
  const mean = times.reduce((s, t) => s + Math.min(max, t + GRACE_S), 0) / n;
  return Math.max(0, Math.round((100 * (mean / max - 1 / n)) / (1 - 1 / n)));
}

export type FairnessLevel = "great" | "good" | "uneven" | "lopsided";
export const fairnessLevel = (score: number): FairnessLevel =>
  score >= 85 ? "great" : score >= 65 ? "good" : score >= 40 ? "uneven" : "lopsided";

export function scoreTimes(times: number[]): Pick<ScoredVenue, "max" | "spread" | "total" | "fairness"> {
  const max = Math.max(...times);
  return { max, spread: max - Math.min(...times), total: times.reduce((a, b) => a + b, 0), fairness: fairness(times) };
}

// Whole minutes: nobody chooses a place because it is eight seconds closer.
const min = (s: number) => Math.round(s / 60);
const max = (a: ScoredVenue, b: ScoredVenue) => min(a.max) - min(b.max);
const spread = (a: ScoredVenue, b: ScoredVenue) => min(a.spread) - min(b.spread);
const total = (a: ScoredVenue, b: ScoredVenue) => min(a.total) - min(b.total);

const ORDER: Record<Sort, ((a: ScoredVenue, b: ScoredVenue) => number)[]> = {
  fair: [max, spread, total],
  equal: [spread, max, total],
  total: [total, max, spread],
};

/** Closed on arrival, or beyond someone's limit: still listed, but after every place that works. */
const works = (v: ScoredVenue) => (v.over ? 2 : 0) + (v.open === "closed" ? 1 : 0);
/** Among equals, prefer places we can say more about. */
const known = (v: ScoredVenue) => (v.open === "open" ? 1 : 0) + (v.tags.website || v.tags["contact:website"] ? 1 : 0) + (v.name ? 1 : 0);

export function rankVenues(venues: ScoredVenue[], sort: Sort): ScoredVenue[] {
  return [...venues].sort((a, b) => {
    const w = works(a) - works(b);
    if (w) return w;
    for (const by of ORDER[sort]) {
      const d = by(a, b);
      if (d) return d;
    }
    return known(b) - known(a);
  });
}
