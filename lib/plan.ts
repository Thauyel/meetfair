import { decodePeople, encodePeople, type PersonDraft } from "./share-state";
import { fromWallClock, isValidZone, isWallClock, shiftWallClock, toWallClock } from "./time";
import { CATEGORIES, type Category, type LatLon } from "./types";

export type Traveller = PersonDraft & { seconds: number; estimated: boolean };

/** Everything the plan page shows. It lives in the link, nowhere else. */
export type Plan = {
  name: string;
  category: Category | "other";
  point: LatLon;
  address: string;
  /** When everyone is there. */
  at: Date;
  timeZone: string;
  people: Traveller[];
  note: string;
};

export const MAX_NOTE = 140;
const MAX_TRIP_MIN = 600;

export function encodePlan(p: Plan): string {
  const sp = new URLSearchParams();
  sp.set("n", p.name);
  sp.set("c", p.category);
  sp.set("v", `${p.point.lat.toFixed(5)},${p.point.lon.toFixed(5)}`);
  if (p.address) sp.set("a", p.address);
  sp.set("t", toWallClock(p.at, p.timeZone));
  sp.set("z", p.timeZone);
  sp.set("p", encodePeople(p.people));
  // Minutes per person; "~" marks an estimate.
  sp.set("d", p.people.map((x) => `${Math.max(1, Math.round(x.seconds / 60))}${x.estimated ? "~" : ""}`).join(","));
  if (p.note) sp.set("m", p.note);
  return sp.toString();
}

/** null when the link is damaged: the page then says so instead of showing half a plan. */
export function decodePlan(search: string | URLSearchParams): Plan | null {
  const sp = new URLSearchParams(search);
  const [lat, lon] = (sp.get("v") ?? "").split(",").map((x) => (x ? Number(x) : NaN));
  const t = sp.get("t") ?? "", timeZone = sp.get("z") ?? "";
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !isWallClock(t) || !isValidZone(timeZone) || !sp.get("p")) return null;
  const minutes = (sp.get("d") ?? "").split(",");
  const people = decodePeople(sp.get("p") as string).map((p, i): Traveller => {
    const min = parseInt(minutes[i] ?? "", 10);
    return { ...p, seconds: (Number.isFinite(min) ? Math.min(Math.max(min, 1), MAX_TRIP_MIN) : 0) * 60, estimated: !!minutes[i]?.endsWith("~") };
  });
  if (people.length < 2 || people.some((p) => !p.seconds)) return null;
  return {
    name: (sp.get("n") ?? "").slice(0, 120),
    category: CATEGORIES.find((c) => c === sp.get("c")) ?? "other",
    point: { lat, lon },
    address: (sp.get("a") ?? "").slice(0, 160),
    at: fromWallClock(t, timeZone),
    timeZone,
    people,
    note: (sp.get("m") ?? "").slice(0, MAX_NOTE),
  };
}

const EVENING_FROM = 17, EVENING_TO = 2;
/** Connections home are looked up until here: late enough for a long evening, before the first trains of the morning. */
const LAST_CALL = "03:30";

/** For a meeting in the evening or at night, when to be home at the latest to call it "the last connection". Else null. */
export function lastCall(at: Date, timeZone: string): Date | null {
  const wall = toWallClock(at, timeZone);
  const hour = Number(wall.slice(11, 13));
  if (hour < EVENING_FROM && hour >= EVENING_TO) return null;
  const day = hour >= EVENING_FROM ? shiftWallClock(wall, 1440).slice(0, 10) : wall.slice(0, 10);
  return fromWallClock(`${day}T${LAST_CALL}`, timeZone);
}

/** Tells plans apart on this device. The address changes with the note, the place and time do not. */
export const planKey = (p: Pick<Plan, "at" | "point">): string => `plan:${Math.floor(p.at.getTime() / 60_000)},${p.point.lat.toFixed(5)},${p.point.lon.toFixed(5)}`;

export const leavesAt = (at: Date, seconds: number): Date => new Date(at.getTime() - Math.round(seconds / 60) * 60_000);
