// Browser-only helpers.
import { decodePeople, decodeState, encodePeople, encodeState, isReady, sameName, type AppState, type PersonDraft } from "./share-state";
import { MAX_PEOPLE, type LatLon, type SearchEvent } from "./types";

/** Calls onEvent for each NDJSON line of a streamed response. */
export async function readNdjson(res: Response, onEvent: (e: SearchEvent) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as SearchEvent);
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf) as SearchEvent);
}

// localStorage can be missing or throw (private mode, blocked storage), and holds whatever an older version left there.
// Everything kept in it is a convenience: losing it must never break the app.
function load<T>(key: string, check: (v: unknown) => T | null, fallback: T): T {
  try {
    return check(JSON.parse(localStorage.getItem(`meetfair:${key}`) ?? "null")) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown): void {
  try {
    if (v == null) localStorage.removeItem(`meetfair:${key}`);
    else localStorage.setItem(`meetfair:${key}`, JSON.stringify(v));
  } catch {}
}

/** Only `query` is used to restore; the rest is for the list. */
export type Recent = { query: string; at: number };
const MAX_RECENT = 8;

export const loadRecent = () =>
  load<Recent[]>("recent", (v) => (Array.isArray(v) ? v.filter((r) => typeof r?.query === "string" && isReady(decodeState(r.query))).slice(0, MAX_RECENT) : null), []);

export function saveRecent(s: AppState): Recent[] {
  const query = encodeState(s);
  const next = [{ query, at: Date.now() }, ...loadRecent().filter((r) => r.query !== query)].slice(0, MAX_RECENT);
  save("recent", next);
  return next;
}
export const clearRecent = () => save("recent", null);

/** Friends, kept on this device only. Stored in the same text form as in a link, so it is validated the same way. */
const MAX_FRIENDS = 24;
export const loadFriends = () =>
  load<PersonDraft[]>("friends", (v) => (Array.isArray(v) ? v.flatMap((x) => (typeof x === "string" ? decodePeople(x) : [])).filter((p) => p.name && p.point) : null), []);

function storeFriends(list: PersonDraft[]): PersonDraft[] {
  const next = list.slice(0, MAX_FRIENDS);
  save("friends", next.length ? next.map((p) => encodePeople([p])) : null);
  return next;
}
export const saveFriend = (p: PersonDraft) => storeFriends([p, ...loadFriends().filter((f) => !sameName(f.name, p.name))]);
export const removeFriend = (name: string) => storeFriends(loadFriends().filter((f) => !sameName(f.name, name)));

/** Searches this browser asked friends about, by group id, so their answers can be merged. */
const MAX_GROUPS = 10;
const loadGroups = () => load<[string, string][]>("groups", (v) => (Array.isArray(v) ? v.filter((g) => Array.isArray(g) && typeof g[0] === "string" && typeof g[1] === "string") : null), []);
export const loadGroup = (id: string): AppState | null => {
  const q = loadGroups().find(([g]) => g === id)?.[1];
  return q ? decodeState(q) : null;
};
export const saveGroup = (id: string, s: AppState) => save("groups", [[id, encodeState(s)], ...loadGroups().filter(([g]) => g !== id)].slice(0, MAX_GROUPS));
export const newGroupId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");

/** Votes this device has seen, by poll, as text (see lib/poll.ts). */
const MAX_POLLS = 20;
const loadPolls = () => load<[string, string][]>("polls", (v) => (Array.isArray(v) ? v.filter((g) => Array.isArray(g) && typeof g[0] === "string" && typeof g[1] === "string") : null), []);
export const loadVotes = (id: string): string => loadPolls().find(([g]) => g === id)?.[1] ?? "";
export const saveVotes = (id: string, votes: string) => save("polls", [[id, votes], ...loadPolls().filter(([g]) => g !== id)].slice(0, MAX_POLLS));

export const MAP_APPS = ["google", "apple", "osm"] as const;
export type MapApp = (typeof MAP_APPS)[number];
export const loadMapApp = () => load<MapApp>("maps", (v) => MAP_APPS.find((a) => a === v) ?? null, /iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "apple" : "google");
export const saveMapApp = (a: MapApp) => save("maps", a);

/** Roughly where the user is, from the browser's time zone: no permission, no request. */
export async function homeFromTimeZone(): Promise<LatLon | null> {
  const zones = (await import("./tz-home.json")).default as unknown as Record<string, [number, number]>;
  const at = zones[Intl.DateTimeFormat().resolvedOptions().timeZone];
  return at ? { lat: at[0], lon: at[1] } : null;
}

/** The system share sheet where there is one, else the clipboard. */
export async function shareLink(title: string, url: string, text?: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  // Desktop browsers have share sheets few people use; there, a copied link is what is expected.
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  return copyText(text ? `${text}\n${url}` : url);
}

export async function copyText(text: string): Promise<"copied" | "failed"> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/** Who this device belongs to, for each plan and vote it has opened lately. */
const MAX_SELVES = 20;
const loadSelves = () => load<[string, number][]>("me", (v) => (Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === "string" && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < MAX_PEOPLE) : null), []);
export const loadMe = (page: string): number | null => loadSelves().find(([k]) => k === page)?.[1] ?? null;
export const saveMe = (page: string, index: number | null) =>
  save("me", [...(index == null ? [] : [[page, index]]), ...loadSelves().filter(([k]) => k !== page)].slice(0, MAX_SELVES));
