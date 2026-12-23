import { estimateReach, estimateSeconds, WALK_CROW_MPS } from "../geo";
import type { Area, LatLon, Mode } from "../types";
import { areaBbox, contourArea, makeGrid, maskArea, metresPerDegLon, M_PER_DEG_LAT, rasterize, type Bbox } from "./grid";

/** Travel-time budgets (minutes) tried in order. The public Valhalla allows at most 4 contours and 60 minutes. */
export const BUDGETS_MIN = [15, 30, 45, 60] as const;

export type TransitStop = LatLon & { durationMin: number };

/** Cells along the long side of an area grid. At 50 m minimum this is sharper than the walking estimate itself. */
const AREA_CELLS = 420;
const MIN_CELL_M = 50;

/** Big cities list one entry per platform. Keep the quickest per ~100 m cell: same area, a fraction of the work. */
export function compactStops(stops: TransitStop[]): TransitStop[] {
  const best = new Map<string, TransitStop>();
  for (const s of stops) {
    const key = `${Math.round(s.lat * 1000)},${Math.round(s.lon * 700)}`;
    const seen = best.get(key);
    if (!seen || s.durationMin < seen.durationMin) best.set(key, { lat: s.lat, lon: s.lon, durationMin: s.durationMin });
  }
  return [...best.values()];
}

/**
 * Reachable area by transit within `budgetMin`: walk from the origin, or ride to any reachable stop and
 * walk on with the time that is left. Every source writes its remaining time onto a grid; the zero line is the edge.
 */
export function transitArea(origin: LatLon, stops: TransitStop[], budgetMin: number): Area | null {
  const sources = [{ ...origin, durationMin: 0 }, ...stops.filter((s) => s.durationMin < budgetMin)];
  const reach = (s: TransitStop) => (budgetMin - s.durationMin) * 60 * WALK_CROW_MPS; // metres

  const box: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of sources) {
    const dLat = reach(s) / M_PER_DEG_LAT, dLon = reach(s) / metresPerDegLon(s.lat);
    box[0] = Math.min(box[0], s.lon - dLon);
    box[1] = Math.min(box[1], s.lat - dLat);
    box[2] = Math.max(box[2], s.lon + dLon);
    box[3] = Math.max(box[3], s.lat + dLat);
  }
  const g = makeGrid(box, AREA_CELLS, MIN_CELL_M);
  const cellM = g.dLat * M_PER_DEG_LAT;
  // Metres still walkable at each cell; negative just outside, so the edge falls between cells and not on them.
  const left = new Float32Array(g.cols * g.rows).fill(-cellM);
  for (const s of sources) {
    const r = reach(s);
    const cx = (s.lon - g.west) / g.dLon - 0.5, cy = (s.lat - g.south) / g.dLat - 0.5;
    const span = r / cellM + 1.5;
    // Tiny circles can fall between cell centres: give the nearest cell its due.
    const near = Math.round(cy) * g.cols + Math.round(cx);
    if (left[near] < 0) left[near] = Math.max(left[near], r - Math.hypot(Math.round(cx) - cx, Math.round(cy) - cy) * cellM, 0);
    const r0 = Math.max(0, Math.ceil(cy - span)), r1 = Math.min(g.rows - 1, Math.floor(cy + span));
    const c0 = Math.max(0, Math.ceil(cx - span)), c1 = Math.min(g.cols - 1, Math.floor(cx + span));
    for (let y = r0; y <= r1; y++)
      for (let x = c0; x <= c1; x++) {
        const v = r - Math.hypot(x - cx, y - cy) * cellM;
        const i = y * g.cols + x;
        if (v > left[i]) left[i] = v;
      }
  }
  return contourArea(left, g, 0);
}

function disc(centre: LatLon, radiusM: number, steps = 48): Area {
  const dLat = radiusM / M_PER_DEG_LAT, dLon = radiusM / metresPerDegLon(centre.lat);
  const ring = Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((i % steps) / steps) * 2 * Math.PI;
    return [centre.lon + dLon * Math.cos(a), centre.lat + dLat * Math.sin(a)];
  });
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } };
}

/** Fallback when a router is down: a circle at typical speed. */
export function estimatedArea(origin: LatLon, mode: Mode, budgetMin: number): Area {
  return disc(origin, estimateReach(mode, budgetMin * 60));
}

/** Overlap of every person's area, or null if some pair does not meet. */
export function intersectAll(areas: (Area | null)[]): Area | null {
  if (areas.length === 0 || areas.some((a) => !a)) return null;
  const all = areas as Area[];
  const box = all.map(areaBbox).reduce((a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  if (box[0] >= box[2] || box[1] >= box[3]) return null;
  const g = makeGrid(box, AREA_CELLS, 20);
  const acc = rasterize(all[0], g);
  for (const a of all.slice(1)) {
    const m = rasterize(a, g);
    for (let i = 0; i < acc.length; i++) acc[i] &= m[i];
  }
  return acc.includes(1) ? maskArea(acc, g) : null;
}

/**
 * Smallest budget at which everyone's areas overlap.
 * `areasByBudget[b][p]` is person p's area at BUDGETS_MIN[b].
 */
export function findFairZone(areasByBudget: (Area | null)[][]): { budgetIndex: number; zone: Area } | null {
  for (let b = 0; b < areasByBudget.length; b++) {
    const zone = intersectAll(areasByBudget[b]);
    if (zone) return { budgetIndex: b, zone };
  }
  return null;
}

/**
 * For groups too far apart to overlap: the places where the *longest* estimated trip is close to the shortest it
 * can be. Someone on foot pulls the zone towards them, someone with a car does not. `slack` 1.1 = within 10 %.
 */
export function fairCentre(people: { point: LatLon; mode: Mode }[], slack = 1.1): Area {
  const lats = people.map((p) => p.point.lat), lons = people.map((p) => p.point.lon);
  const pad = 0.02;
  const g = makeGrid([Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad], 160, 100);
  const longest = new Float32Array(g.cols * g.rows);
  let best = 0;
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.cols; c++) {
      const at = { lat: g.south + (r + 0.5) * g.dLat, lon: g.west + (c + 0.5) * g.dLon };
      const i = r * g.cols + c;
      longest[i] = Math.max(...people.map((p) => estimateSeconds(p.point, at, p.mode)));
      if (longest[i] < longest[best]) best = i;
    }
  const limit = longest[best] * slack;
  const centre = { lat: g.south + (Math.floor(best / g.cols) + 0.5) * g.dLat, lon: g.west + ((best % g.cols) + 0.5) * g.dLon };
  // At least a neighbourhood, or there would be nothing to choose from.
  const minimum = rasterize(disc(centre, 1500 * slack), g);
  const mask = minimum.map((m, i) => (m || longest[i] <= limit ? 1 : 0));
  return maskArea(mask, g) ?? disc(centre, 1500);
}
