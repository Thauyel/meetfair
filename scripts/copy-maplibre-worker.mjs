// MapLibre loads its web worker and the Arabic/Hebrew text plugin from URLs the bundler does not emit:
// serve the installed copies from public/, so nothing comes from a third-party CDN.
import { copyFileSync } from "node:fs";

copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/maplibre-gl-worker.mjs");
copyFileSync("node_modules/@mapbox/mapbox-gl-rtl-text/dist/mapbox-gl-rtl-text.js", "public/mapbox-gl-rtl-text.js");
