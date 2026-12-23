import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

const BASE = "https://tiles.openfreemap.org/styles/positron";

/** The kit's greys, so the map reads as part of the page. */
const INK = {
  light: { land: "#e7e7e7", water: "#cfd4d4", green: "#dbe2d9", building: "#dcdcdc", road: "#f7f7f7", casing: "#cccccc", path: "#d2d2d2", rail: "#b0b0b0", border: "#a0a0a0", text: "#4a4a4a", faint: "#76766a", halo: "#eeeeee" },
  dark: { land: "#282828", water: "#1b1e1f", green: "#2b302a", building: "#303030", road: "#3d3d3d", casing: "#222222", path: "#363636", rail: "#4a4a4a", border: "#666666", text: "#c0c0c0", faint: "#8f8f7c", halo: "#222222" },
};

function recolour(layer: LayerSpecification, c: (typeof INK)["light"]): LayerSpecification {
  const l = structuredClone(layer);
  const id = l.id;
  if (l.type === "background") l.paint = { "background-color": c.land };
  else if (l.type === "fill") {
    const colour = /water/.test(id) ? c.water : /park|wood|landcover/.test(id) ? c.green : /building|pier|aeroway/.test(id) ? c.building : c.land;
    l.paint = { ...l.paint, "fill-color": colour };
    if (/building/.test(id)) l.paint["fill-outline-color"] = c.casing;
    else delete l.paint["fill-outline-color"];
  } else if (l.type === "line") {
    const colour = /waterway/.test(id) ? c.water : /casing/.test(id) ? c.casing : /railway/.test(id) ? (/dash/.test(id) ? c.land : c.rail) : /boundary/.test(id) ? c.border : /path|pier/.test(id) ? c.path : c.road;
    l.paint = { ...l.paint, "line-color": colour };
  } else if (l.type === "symbol") {
    const faint = /highway|water|other/.test(id);
    l.paint = { ...l.paint, "text-color": faint ? c.faint : c.text, "text-halo-color": c.halo, "text-halo-width": 1.2, "text-halo-blur": 0 };
  }
  return l;
}

/** Without the tiles there is still a surface to put people and places on. */
const blank = (dark: boolean): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": INK[dark ? "dark" : "light"].land } }],
});

let base: Promise<StyleSpecification> | null = null;

export async function kitMapStyle(dark: boolean): Promise<StyleSpecification> {
  base ??= fetch(BASE).then((r) => {
    if (!r.ok) throw new Error(`map style: HTTP ${r.status}`);
    return r.json() as Promise<StyleSpecification>;
  });
  try {
    const style = await base;
    const c = INK[dark ? "dark" : "light"];
    return { ...style, layers: style.layers.filter((l) => l.type !== "raster" && !/shield/.test(l.id)).map((l) => recolour(l, c)) };
  } catch {
    base = null; // try again on the next theme change or visit
    return blank(dark);
  }
}
