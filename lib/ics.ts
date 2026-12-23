export type CalendarEvent = {
  title: string;
  place: string;
  description: string;
  url: string;
  start: Date;
  minutes: number;
  /** Reminder this long before the start, e.g. when it is time to leave. */
  alarmMin?: number;
};

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545: lines are at most 75 octets; longer ones continue after a space. Never cuts a character in half. */
function fold(line: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (size(cur) + size(ch) > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  return [...out, cur].join("\r\n ");
}

const endOf = (e: CalendarEvent) => new Date(e.start.getTime() + e.minutes * 60_000);

export function toIcs(e: CalendarEvent, now = new Date()): string {
  // Same plan, same event: opening the file twice updates the entry instead of adding a second one.
  let hash = 0;
  for (const ch of e.title + e.start.toISOString()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//meetfair//meetfair//EN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${hash.toString(36)}-${stamp(e.start)}@meetfair`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(endOf(e))}`,
    `SUMMARY:${escape(e.title)}`,
    `LOCATION:${escape(e.place)}`,
    `DESCRIPTION:${escape(e.description)}`,
    `URL:${e.url}`,
    ...(e.alarmMin ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(e.title)}`, `TRIGGER:-PT${Math.round(e.alarmMin)}M`, "END:VALARM"] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function googleCalendarLink(e: CalendarEvent): string {
  const u = new URL("https://calendar.google.com/calendar/render");
  u.searchParams.set("action", "TEMPLATE");
  u.searchParams.set("text", e.title);
  u.searchParams.set("dates", `${stamp(e.start)}/${stamp(endOf(e))}`);
  u.searchParams.set("location", e.place);
  u.searchParams.set("details", `${e.description}\n\n${e.url}`);
  return u.toString();
}
