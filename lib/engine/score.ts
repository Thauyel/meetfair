import OpeningHours from "opening_hours";
import type { OpenState, Venue } from "../types";

/** "YYYY-MM-DDTHH:mm" -> Date whose local fields equal that wall-clock time, whatever the server's time zone. */
export function wallClockDate(localTime: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localTime);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(y, mo - 1, d, h, mi);
}

const pad = (n: number) => String(n).padStart(2, "0");
const wall = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WEEK_MS = 7 * 86_400_000;

export type OpenInfo = { open: OpenState; changesAt: string | null };
const UNKNOWN: OpenInfo = { open: "unknown", changesAt: null };

/** Is it open at that wall-clock time, and when does that change? */
export function openInfo(venue: Venue, localTime: string): OpenInfo {
  const value = venue.tags.opening_hours;
  const at = wallClockDate(localTime);
  if (!value || !at) return UNKNOWN;
  try {
    // No address: rules with public holidays or sunrise throw and land in "unknown".
    const oh = new OpeningHours(value, { lat: venue.point.lat, lon: venue.point.lon, address: { country_code: "", state: "" } });
    if (oh.getUnknown(at)) return UNKNOWN;
    const next = oh.getNextChange(at);
    const soon = next && next.getTime() - at.getTime() < WEEK_MS;
    return { open: oh.getState(at) ? "open" : "closed", changesAt: soon ? wall(next) : null };
  } catch {
    return UNKNOWN;
  }
}
