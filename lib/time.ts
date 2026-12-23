/**
 * Wall-clock times ("YYYY-MM-DDTHH:mm") are always in the time zone of the place where people meet, which need not
 * be the browser's or the server's. Everything here is plain Intl, so it runs on both.
 */
const fields = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = fields.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    fields.set(timeZone, f);
  }
  return f;
}

/** An instant as wall clock in a zone. */
export function toWallClock(d: Date, timeZone: string): string {
  const p = Object.fromEntries(formatter(timeZone).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The instant at which clocks in `timeZone` show `wall`. A time skipped by daylight saving lands just after the gap. */
export function fromWallClock(wall: string, timeZone: string): Date {
  const asUtc = Date.parse(`${wall}:00Z`);
  let guess = asUtc;
  // Two rounds settle the offset, also right next to a daylight-saving change.
  for (let i = 0; i < 2; i++) guess += asUtc - Date.parse(`${toWallClock(new Date(guess), timeZone)}:00Z`);
  return new Date(guess);
}

/** Wall clock in the browser's own zone. */
export const localNow = (d = new Date()): string => toWallClock(d, Intl.DateTimeFormat().resolvedOptions().timeZone);

export function shiftWallClock(wall: string, minutes: number): string {
  return new Date(Date.parse(`${wall}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);
}

/** Minutes from a to b, both wall clocks in the same zone. */
export const wallMinutes = (a: string, b: string): number => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60_000;

export const isWallClock = (s: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}:00Z`)) && new Date(`${s}:00Z`).toISOString().startsWith(s);

export function isValidZone(timeZone: string): boolean {
  try {
    return !!timeZone && !!new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    return false;
  }
}

/** "19:05" in every language, like a departures board: same width, and no mistaking morning for evening. */
export function formatTime(d: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

/** "Thu, 24 Dec", as the locale writes it. */
export function formatDay(d: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "short" }).format(d);
}

const FIVE_MIN = 5 * 60_000;

/**
 * When everyone is there. A planned meeting has its time. "Now" means the person with the longest trip leaves now,
 * so the meeting is when they arrive, rounded up to a time people would actually say.
 */
export function arrivalTime(at: string, planned: boolean, longestSeconds: number): Date {
  const t = Date.parse(at);
  return new Date(planned ? t : Math.ceil((t + longestSeconds * 1000) / FIVE_MIN) * FIVE_MIN);
}
