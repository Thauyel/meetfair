// Refresh the vendored thauyel ui kit (see styles/README.md).
import { writeFileSync } from "node:fs";

const BASE = "https://thauyel.com/ui/";
const FILES = {
  "thauyel.css": "styles/thauyel.css",
  "fonts/departure-mono.woff2": "styles/fonts/departure-mono.woff2",
  "fonts/OFL-departure-mono.txt": "styles/fonts/OFL-departure-mono.txt",
  "theme.js": "public/ui/theme.js",
};
for (const [from, to] of Object.entries(FILES)) {
  const res = await fetch(BASE + from);
  if (!res.ok) throw new Error(`${from}: HTTP ${res.status}`);
  writeFileSync(to, Buffer.from(await res.arrayBuffer()));
  console.log(`${from} -> ${to}`);
}
