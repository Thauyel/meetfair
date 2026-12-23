import type { Position } from "geojson";

/** Google's encoded polyline format. Valhalla and Transitous use precision 6. */
export function decodeLine(line: string, precision = 6): Position[] {
  const factor = 10 ** precision;
  const out: Position[] = [];
  let i = 0, lat = 0, lon = 0;
  const next = (): number => {
    let result = 0, shift = 0, byte: number;
    do {
      byte = line.charCodeAt(i++) - 63;
      result += (byte & 31) * 2 ** shift; // not <<: precision 7 longitudes overflow 32 bits
      shift += 5;
    } while (byte >= 32 && i < line.length);
    return result % 2 ? -(result + 1) / 2 : result / 2;
  };
  while (i < line.length) {
    lat += next();
    lon += next();
    if (Number.isFinite(lat) && Number.isFinite(lon)) out.push([lon / factor, lat / factor]);
  }
  return out;
}

export function encodeLine(points: Position[], precision = 6): string {
  const factor = 10 ** precision;
  let out = "", pLat = 0, pLon = 0;
  const put = (v: number) => {
    let n = v < 0 ? -v * 2 - 1 : v * 2;
    while (n >= 32) {
      out += String.fromCharCode((n % 32) + 32 + 63);
      n = Math.floor(n / 32);
    }
    out += String.fromCharCode(n + 63);
  };
  for (const [lon, lat] of points) {
    const y = Math.round(lat * factor), x = Math.round(lon * factor);
    put(y - pLat);
    put(x - pLon);
    pLat = y;
    pLon = x;
  }
  return out;
}
