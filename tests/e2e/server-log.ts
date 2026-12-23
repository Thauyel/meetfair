import { existsSync, readFileSync } from "node:fs";

/** Errors on the server can leave the page looking fine. They fail the run all the same. */
export default function serverLog() {
  const file = ".next/e2e-server.log";
  if (!existsSync(file)) return; // a server that was already running keeps its own log
  const errors = readFileSync(file, "utf8").split("\n").filter((l) => /^\s*(⨯\s*)?\[?\w*Error\b/.test(l));
  if (errors.length) throw new Error(`The server logged ${errors.length} error(s):\n${[...new Set(errors)].join("\n")}`);
}
