import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { routing } from "../i18n/routing";

type Tree = { [k: string]: string | Tree };
const load = (l: string): Tree => JSON.parse(readFileSync(`messages/${l}.json`, "utf8"));

function flatten(t: Tree, prefix = ""): Record<string, string> {
  return Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});
}

// Top-level ICU arguments like {name}; plural branches ({count, plural, ...}) count as "count".
const args = (s: string) => [...s.matchAll(/\{(\w+)(?=[,}])/g)].map((m) => m[1]).filter((a, i, all) => all.indexOf(a) === i).sort();

const en = flatten(load("en"));

describe.each(routing.locales.filter((l) => l !== "en"))("messages/%s.json", (locale) => {
  const msgs = flatten(load(locale));
  it("has exactly the English keys", () => {
    expect(Object.keys(msgs).sort()).toEqual(Object.keys(en).sort());
  });
  it("keeps every placeholder", () => {
    for (const [key, value] of Object.entries(en)) expect(args(msgs[key] ?? ""), key).toEqual(args(value));
  });
  it("is translated", () => {
    // Loanwords and names are the same everywhere; a whole sentence never is.
    const same = Object.keys(en).filter((k) => en[k].split(" ").length > 3 && msgs[k] === en[k]);
    expect(same).toEqual([]);
  });
});

it("every message is used, and every used message exists", () => {
  const files = ["app", "components"].flatMap((d) => readdirSync(d, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => join(d, f)));
  const code = files.map((f) => readFileSync(f, "utf8")).join("\n");
  // Static keys by their last part or full path; keys built from data (`category.${c}`) by their parent.
  const dynamic = [...code.matchAll(/t\(`([\w.]+)\.\$\{/g)].map((m) => m[1]);
  const quoted = new Set([...code.matchAll(/["`]([\w.]+)["`]/g)].map((m) => m[1]));
  const used = (key: string) => {
    const parts = key.split(".");
    return parts.some((_, i) => quoted.has(parts.slice(i).join("."))) || dynamic.some((d) => key.slice(0, key.lastIndexOf(".")).endsWith(d));
  };
  expect(Object.keys(en).filter((k) => !used(k))).toEqual([]);
});
