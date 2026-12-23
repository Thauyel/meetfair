import { contours } from "d3-contour";
import type { Position } from "geojson";
import type { Area } from "../types";

/**
 * Areas as rasters. Travel-time areas are unions of thousands of walking circles and overlaps of up to eight
 * ragged polygons; polygon clipping takes minutes and fails on odd input. On a grid both are a single pass over
 * the cells, whatever the number of stops or corners.
 */
export type Bbox = [west: number, south: number, east: number, north: number];

/** Cell (c, r) covers [west + c*dLon, west + (c+1)*dLon] x [south + r*dLat, south + (r+1)*dLat]. */
export type Grid = { west: number; south: number; dLon: number; dLat: number; cols: number; rows: number };

export const M_PER_DEG_LAT = 111_195;
export const metresPerDegLon = (lat: number) => M_PER_DEG_LAT * Math.max(0.01, Math.cos((lat * Math.PI) / 180));

/** A grid over `box` with square cells (in metres), at most `maxCells` along the long side, plus a one-cell margin. */
export function makeGrid([w, s, e, n]: Bbox, maxCells: number, minCellM: number): Grid {
  const mLon = metresPerDegLon((s + n) / 2);
  const cell = Math.max(minCellM, ((e - w) * mLon) / maxCells, ((n - s) * M_PER_DEG_LAT) / maxCells);
  const dLon = cell / mLon, dLat = cell / M_PER_DEG_LAT;
  return {
    west: w - dLon,
    south: s - dLat,
    dLon,
    dLat,
    cols: Math.max(1, Math.ceil((e - w) / dLon)) + 2,
    rows: Math.max(1, Math.ceil((n - s) / dLat)) + 2,
  };
}

export const polygonsOf = (a: Area): Position[][][] =>
  a.geometry.type === "Polygon" ? [a.geometry.coordinates] : a.geometry.coordinates;

export function areaBbox(a: Area): Bbox {
  const b: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of polygonsOf(a))
    for (const [x, y] of poly[0] ?? []) {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
  return b;
}

/** 1 where the cell centre is inside the area. Scanline fill, even-odd within each polygon so holes stay holes. */
export function rasterize(area: Area, g: Grid): Uint8Array {
  const mask = new Uint8Array(g.cols * g.rows);
  for (const poly of polygonsOf(area)) {
    const crossings: number[][] = Array.from({ length: g.rows }, () => []);
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        // Work in cell units, with cell centres on whole numbers.
        const y1 = (ring[j][1] - g.south) / g.dLat - 0.5, y2 = (ring[i][1] - g.south) / g.dLat - 0.5;
        if (y1 === y2) continue;
        const x1 = (ring[j][0] - g.west) / g.dLon - 0.5, x2 = (ring[i][0] - g.west) / g.dLon - 0.5;
        const lo = Math.max(0, Math.ceil(Math.min(y1, y2)));
        const hi = Math.min(g.rows, Math.ceil(Math.max(y1, y2)));
        for (let r = lo; r < hi; r++) crossings[r].push(x1 + ((r - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    for (let r = 0; r < g.rows; r++) {
      const xs = crossings[r].sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil(xs[k])), to = Math.min(g.cols - 1, Math.floor(xs[k + 1]));
        if (to >= from) mask.fill(1, r * g.cols + from, r * g.cols + to + 1);
      }
    }
  }
  return mask;
}

/** The area where `values >= threshold`, or null if there is none. */
export function contourArea(values: ArrayLike<number>, g: Grid, threshold: number): Area | null {
  const [shape] = contours().size([g.cols, g.rows]).thresholds([threshold])(values as number[]);
  if (!shape?.coordinates.length) return null;
  const coordinates = shape.coordinates.map((poly) =>
    poly.map((ring) => ring.map(([x, y]): Position => [g.west + x * g.dLon, g.south + y * g.dLat])),
  );
  return { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates } };
}

/** Outline of a mask. A light blur first turns the staircase into a line; slivers it would erase are kept as they are. */
export function maskArea(mask: Uint8Array, g: Grid): Area | null {
  const { cols, rows } = g;
  const soft = new Float32Array(mask.length);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const y = r + dr, x = c + dc;
          if (y >= 0 && x >= 0 && y < rows && x < cols && mask[y * cols + x]) sum += (2 - Math.abs(dr)) * (2 - Math.abs(dc));
        }
      soft[r * cols + c] = sum / 16;
    }
  return contourArea(soft, g, 0.5) ?? contourArea(mask, g, 0.5);
}

/** Fast point-in-area test for many points against one area. */
export function insideTest(area: Area): (p: { lat: number; lon: number }) => boolean {
  const polys = polygonsOf(area).map((rings) => ({ rings, box: areaBbox({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: rings } }) }));
  return ({ lat, lon }) =>
    polys.some(({ rings, box }) => {
      if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) return false;
      let inside = false;
      for (const ring of rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i], [xj, yj] = ring[j];
          if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
        }
      return inside;
    });
}
