import type { Venue } from "./types";

/**
 * One colour per person, in the order people join. Checked for colour blindness on the kit's paper and carbon
 * surfaces: neighbours are always distinct, and so is every pair among the first four. A number always goes with
 * the colour, so it never carries the meaning alone. The same values are --p1..--p8 in globals.css.
 */
export const PERSON_COLORS = {
  light: ["#0b66d6", "#d2590d", "#0f978b", "#b31220", "#d64b94", "#7c7406", "#7244c5", "#1f6d02"],
  dark: ["#3082f6", "#f3680f", "#12a195", "#cc3336", "#eb5ca4", "#a69c13", "#8054d6", "#46ac2a"],
} as const;

export const RESULTS_SHOWN = 10;

export function formatMinutes(seconds: number, locale: string): string {
  const min = Math.max(1, Math.round(seconds / 60));
  const unit = (n: number, u: "minute" | "hour") => new Intl.NumberFormat(locale, { style: "unit", unit: u, unitDisplay: "short" }).format(n);
  if (min < 90) return unit(min, "minute");
  const rest = min % 60;
  return rest ? `${unit(Math.floor(min / 60), "hour")} ${unit(rest, "minute")}` : unit(min / 60, "hour");
}

export function formatDistance(metres: number, locale: string): string {
  const km = metres >= 950;
  return new Intl.NumberFormat(locale, { style: "unit", unit: km ? "kilometer" : "meter", maximumFractionDigits: km && metres < 9950 ? 1 : 0 }).format(
    km ? metres / 1000 : Math.round(metres / 10) * 10,
  );
}

/** Localised name when OSM has one (name:tr, name:ar...). "" for places without a name. */
export function venueName(v: Pick<Venue, "name" | "tags">, locale: string): string {
  return v.tags[`name:${locale}`] ?? v.name;
}

export function shortLabel(label: string): string {
  return label.split(",")[0].trim();
}
