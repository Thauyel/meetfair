import { WALK_CROW_MPS } from "../geo";
import type { LatLon } from "../types";
import { metresPerDegLon, M_PER_DEG_LAT } from "./grid";
import type { TransitStop } from "./zones";

/**
 * Transit seconds from origin to each target without another router call:
 * best of (walk straight there) and (ride to a reachable stop, then walk).
 */
export function transitSeconds(origin: LatLon, stops: TransitStop[], targets: LatLon[]): number[] {
  const byTime = [...stops].sort((a, b) => a.durationMin - b.durationMin);
  return targets.map((t) => {
    // Flat distances: over a walk they differ from the sphere by centimetres, and this runs millions of times.
    const mLon = metresPerDegLon(t.lat);
    const walk = (p: LatLon) => {
      const x = (p.lon - t.lon) * mLon, y = (p.lat - t.lat) * M_PER_DEG_LAT;
      return Math.sqrt(x * x + y * y) / WALK_CROW_MPS;
    };
    let best = walk(origin);
    for (const s of byTime) {
      const ride = s.durationMin * 60;
      if (ride >= best) break; // every later stop takes longer still
      const v = ride + walk(s);
      if (v < best) best = v;
    }
    return best;
  });
}
