import { haversine, WALK_CROW_MPS } from "../geo";
import type { LatLon } from "../types";
import type { TransitStop } from "./zones";

/**
 * Transit seconds from origin to each target without another router call:
 * best of (walk straight there) and (ride to a reachable stop, then walk).
 */
export function transitSeconds(origin: LatLon, stops: TransitStop[], targets: LatLon[]): number[] {
  const byTime = [...stops].sort((a, b) => a.durationMin - b.durationMin);
  return targets.map((t) => {
    let best = haversine(origin, t) / WALK_CROW_MPS;
    for (const s of byTime) {
      const ride = s.durationMin * 60;
      if (ride >= best) break; // every later stop takes longer still
      const v = ride + haversine(s, t) / WALK_CROW_MPS;
      if (v < best) best = v;
    }
    return best;
  });
}
