import { isWallClock } from "./time";
import {
  CATEGORIES,
  FILTERS,
  LIMITS_MIN,
  MAX_PEOPLE,
  MIN_PEOPLE,
  MODES,
  SORTS,
  type Category,
  type Filter,
  type LatLon,
  type Limit,
  type Mode,
  type Sort,
} from "./types";

export type PersonDraft = {
  /** What friends call them. "" = "Person 2". */
  name: string;
  /** Where they start, as text. */
  label: string;
  mode: Mode;
  point: LatLon | null;
  /** Longest trip they accept, minutes. null = no limit. */
  maxMin: Limit | null;
};

export type AppState = {
  people: PersonDraft[];
  categories: Category[];
  text: string;
  filters: Filter[];
  /** "" = now, else wall-clock "YYYY-MM-DDTHH:mm" where the group meets */
  time: string;
  sort: Sort;
};

export const emptyPerson = (mode: Mode = "transit"): PersonDraft => ({ name: "", label: "", mode, point: null, maxMin: null });

export const DEFAULT_STATE: AppState = {
  people: [emptyPerson(), emptyPerson()],
  categories: ["cafe"],
  text: "",
  filters: [],
  time: "",
  sort: "fair",
};

export const MAX_NAME = 24;

const pick = <T extends string>(allowed: readonly T[], v: string | null): T[] =>
  (v ?? "").split(",").filter((x, i, a): x is T => (allowed as readonly string[]).includes(x) && a.indexOf(x) === i);

// p = "lat,lon,mode,place,name,limit|...". Only "%", "," and "|" in texts are escaped (URLSearchParams does the rest),
// so links stay readable instead of double-encoded. Empty fields at the end are left out, which is also how links from
// before names and limits existed look: they keep working.
export const escapeText = (s: string) => s.replace(/[%,|]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const unescapeText = (s: string | undefined, max: number) => {
  try {
    return decodeURIComponent(s ?? "").slice(0, max);
  } catch {
    return "";
  }
};

export function encodePeople(people: PersonDraft[]): string {
  return people
    .map((p) => {
      const f = [p.point?.lat.toFixed(5) ?? "", p.point?.lon.toFixed(5) ?? "", p.mode, escapeText(p.label), escapeText(p.name), p.maxMin ? String(p.maxMin) : ""];
      while (f.length > 3 && f[f.length - 1] === "") f.pop();
      return f.join(",");
    })
    .join("|");
}

export function decodePeople(v: string): PersonDraft[] {
  return v.split("|").slice(0, MAX_PEOPLE).map((entry): PersonDraft => {
    const [la, lo, mode, label, name, limit] = entry.split(",");
    const lat = Number(la), lon = Number(lo);
    const ok = !!la && !!lo && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return {
      name: unescapeText(name, MAX_NAME),
      label: unescapeText(label, 80),
      mode: (MODES as readonly string[]).includes(mode) ? (mode as Mode) : "transit",
      point: ok ? { lat, lon } : null,
      maxMin: LIMITS_MIN.find((l) => String(l) === limit) ?? null,
    };
  });
}

export function encodeState(s: AppState): string {
  const sp = new URLSearchParams();
  sp.set("p", encodePeople(s.people));
  // Always present: an empty list is a choice too (text search only), and must not come back as the default.
  sp.set("c", s.categories.join(","));
  if (s.text) sp.set("q", s.text);
  if (s.filters.length) sp.set("f", s.filters.join(","));
  if (s.time) sp.set("t", s.time);
  if (s.sort !== "fair") sp.set("s", s.sort);
  return sp.toString();
}

export function decodeState(search: string): AppState {
  const sp = new URLSearchParams(search);
  const time = sp.get("t") ?? "";
  const people = sp.get("p") ? decodePeople(sp.get("p") as string) : DEFAULT_STATE.people.map((p) => ({ ...p }));
  while (people.length < MIN_PEOPLE) people.push(emptyPerson());
  return {
    people,
    categories: sp.has("c") ? pick(CATEGORIES, sp.get("c")) : DEFAULT_STATE.categories,
    text: (sp.get("q") ?? "").slice(0, 60),
    filters: pick(FILTERS, sp.get("f")),
    time: isWallClock(time) ? time : "",
    sort: pick(SORTS, sp.get("s"))[0] ?? "fair",
  };
}

/** Everything needed to search: a place for everyone, and something to look for. */
export const isReady = (s: AppState) => s.people.every((p) => p.point) && (s.categories.length > 0 || !!s.text.trim());

/** What to call somebody: their name, else where they start. "" = neither is known, show "Person 2". */
export const calledName = (p: Pick<PersonDraft, "name" | "label">): string => p.name.trim() || p.label.split(",")[0].trim();

/** Rounded to about a kilometre and without the address: enough to plan with, not enough to find someone's door. */
export const hideExact = (p: PersonDraft): PersonDraft => ({
  ...p,
  label: "",
  point: p.point && { lat: Math.round(p.point.lat * 100) / 100, lon: Math.round(p.point.lon * 100) / 100 },
});

/**
 * Asking a friend for their starting point, without a server: the link carries the seat to fill (`ask`), the friend
 * sends back the same link with that seat filled (`reply`), and the group id lets the asker's own browser merge it
 * into the search it remembers, so several friends can answer in any order.
 */
export type LinkRole = { ask: number | null; reply: number | null; group: string };

export function decodeRole(search: string): LinkRole {
  const sp = new URLSearchParams(search);
  const seat = (k: string) => (/^[0-7]$/.test(sp.get(k) ?? "") ? Number(sp.get(k)) : null);
  return { ask: seat("ask"), reply: seat("reply"), group: /^[a-z0-9]{6,12}$/.test(sp.get("g") ?? "") ? (sp.get("g") as string) : "" };
}

export const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The remembered search with one friend's answer put into their seat. */
export function mergeReply(mine: AppState, theirs: AppState, seat: number): AppState {
  const answer = theirs.people[seat];
  if (!answer?.point) return mine;
  const people = [...mine.people];
  // The same answer opened again, or a corrected one, replaces the first instead of adding a second person.
  const same = (p: PersonDraft | undefined) =>
    !!p?.point && (p.name && answer.name ? sameName(p.name, answer.name) : p.point.lat === answer.point?.lat && p.point.lon === answer.point?.lon);
  const again = same(people[seat]) ? seat : people.findIndex(same);
  // Otherwise the seat may be gone or taken by now: use a free one, or add one, and never overwrite somebody.
  const free = again >= 0 ? again : !people[seat]?.point ? seat : people.findIndex((p) => !p.point);
  const named = { ...answer, name: answer.name || people[free]?.name || "" };
  if (free >= 0 && free < people.length) people[free] = named;
  else if (people.length < MAX_PEOPLE) people.push(named);
  return { ...mine, people };
}
