import { decodePeople, encodePeople, escapeText, unescapeText, type PersonDraft } from "./share-state";
import { fromWallClock, isValidZone, isWallClock, toWallClock } from "./time";
import { CATEGORIES, type Category, type LatLon } from "./types";

/**
 * A vote without a server. The link holds the places, the people and every vote its sender knows of. Opening a link
 * merges its votes with those already seen on the device, and per person the newest vote wins. So it does not matter
 * who sends which link to whom, or in which order they are opened: everybody ends up with the same result.
 */
export type Option = { name: string; category: Category | "other"; point: LatLon; address: string; seconds: number[]; estimated: boolean[] };
/** likes: bit i = option i. at: seconds since 1970, to tell the newer of two votes. */
export type Vote = { likes: number; at: number };
export type Votes = (Vote | null)[];
export type Poll = {
  id: string;
  options: Option[];
  people: PersonDraft[];
  /** When everyone is there; null = as soon as it is decided. */
  at: Date | null;
  timeZone: string;
  votes: Votes;
};

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;

export const encodeVotes = (votes: Votes): string =>
  votes.flatMap((v, seat) => (v ? [`${seat}-${v.likes.toString(36)}-${v.at.toString(36)}`] : [])).join(",");

/** `now` bounds the clock: a device that is years ahead must not make its vote unbeatable. */
export function decodeVotes(text: string, seats: number, options: number, now: number): Votes {
  const votes: Votes = Array.from({ length: seats }, () => null);
  for (const part of text.split(",")) {
    const m = /^(\d)-([0-9a-z]{1,2})-([0-9a-z]{1,8})$/.exec(part);
    if (!m) continue;
    const seat = Number(m[1]), likes = parseInt(m[2], 36), at = parseInt(m[3], 36);
    if (seat < seats && likes < 2 ** options && at <= now / 1000 + 86_400) votes[seat] = { likes, at };
  }
  return votes;
}

export const mergeVotes = (a: Votes, b: Votes): Votes =>
  a.map((x, i) => {
    const y = b[i];
    if (!x || !y) return x ?? y ?? null;
    // Same second, different choice: any rule will do as long as every device applies the same one.
    return y.at > x.at || (y.at === x.at && y.likes > x.likes) ? y : x;
  });

export function encodePoll(p: Poll): string {
  const sp = new URLSearchParams();
  sp.set("g", p.id);
  sp.set("o", p.options.map((o) => [
    o.point.lat.toFixed(5), o.point.lon.toFixed(5), o.category, escapeText(o.name), escapeText(o.address),
    o.seconds.map((s, i) => `${Math.max(1, Math.round(s / 60))}${o.estimated[i] ? "~" : ""}`).join("/"),
  ].join(",")).join("|"));
  if (p.at) sp.set("t", toWallClock(p.at, p.timeZone));
  sp.set("z", p.timeZone);
  sp.set("p", encodePeople(p.people));
  const votes = encodeVotes(p.votes);
  if (votes) sp.set("b", votes);
  return sp.toString();
}

/**
 * null when the link is damaged. Counting votes takes a clock, which a page that is prepared ahead of time does not
 * have: without `now` the poll comes without its votes.
 */
export function decodePoll(search: string | URLSearchParams, now?: number): Poll | null {
  const sp = new URLSearchParams(search);
  const id = sp.get("g") ?? "", timeZone = sp.get("z") ?? "", t = sp.get("t") ?? "";
  if (!/^[a-z0-9]{6,12}$/.test(id) || !isValidZone(timeZone) || (t && !isWallClock(t)) || !sp.get("p")) return null;
  const people = decodePeople(sp.get("p") as string);
  const options = (sp.get("o") ?? "").split("|").slice(0, MAX_OPTIONS).map((part): Option | null => {
    const [la, lo, category, name, address, minutes] = part.split(",");
    const lat = la ? Number(la) : NaN, lon = lo ? Number(lo) : NaN;
    const times = (minutes ?? "").split("/");
    const seconds = times.map((m) => Math.min(parseInt(m, 10), 600) * 60);
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || seconds.length !== people.length || seconds.some((s) => !(s > 0))) return null;
    return {
      name: unescapeText(name, 120),
      category: CATEGORIES.find((c) => c === category) ?? "other",
      point: { lat, lon },
      address: unescapeText(address, 160),
      seconds,
      estimated: times.map((m) => m.endsWith("~")),
    };
  });
  if (people.length < 2 || options.length < MIN_OPTIONS || options.some((o) => !o)) return null;
  return { id, options: options as Option[], people, at: t ? fromWallClock(t, timeZone) : null, timeZone, votes: decodeVotes(now == null ? "" : (sp.get("b") ?? ""), people.length, options.length, now ?? 0) };
}

export type Standing = { index: number; voters: number[]; longest: number };

/** Most votes first; among equals the fairer trip, which is what the whole thing is about. */
export function standings(p: Poll): Standing[] {
  return p.options
    .map((o, index) => ({ index, voters: p.votes.flatMap((v, seat) => (v && v.likes & (1 << index) ? [seat] : [])), longest: Math.max(...o.seconds) }))
    .sort((a, b) => b.voters.length - a.voters.length || a.longest - b.longest || a.index - b.index);
}
