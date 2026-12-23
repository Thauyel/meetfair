"use client";

import { useLocale, useTranslations } from "next-intl";
import { directionLinks } from "@/lib/directions";
import type { MapApp } from "@/lib/client";
import { leavesAt } from "@/lib/plan";
import { formatTime } from "@/lib/time";
import type { LatLon, Mode, Route, RouteLeg } from "@/lib/types";
import { formatDistance, formatMinutes } from "@/lib/ui";
import { PersonNumber, TripMeter } from "./bits";
import { Icon } from "./icon";

export type Trip = { index: number; name: string; mode: Mode; from: LatLon | null; seconds: number; estimated: boolean; route?: Route | null; loading?: boolean };

/** Time on the way, without waiting at the place. */
export const travelSeconds = (trip: Trip): number => trip.route?.seconds ?? trip.seconds;

/** From leaving to the meeting. A timetable can mean arriving a little early, so this can be more than the travel time. */
export const tripSeconds = (trip: Trip, at: Date): number =>
  trip.route ? (trip.route.start ? Math.max(60, (at.getTime() - Date.parse(trip.route.start)) / 1000) : trip.route.seconds) : trip.seconds;

function Leg({ leg }: { leg: RouteLeg }) {
  const t = useTranslations();
  const locale = useLocale();
  if (leg.mode === "walk" || leg.mode === "bike" || leg.mode === "car") {
    return <span className="mf-nowrap"><Icon name={leg.mode} /><span className="mf-sr">{t(`mode.${leg.mode}`)}</span> {formatMinutes(leg.seconds, locale)}</span>;
  }
  return (
    <span title={leg.headsign ? `→ ${leg.headsign}` : undefined}>
      <span className="mf-code" style={leg.colour ? { borderInlineStart: `5px solid ${leg.colour}` } : undefined}>{leg.route ?? t(`leg.${leg.mode}`)}</span>
      {leg.from && leg.to && <> {leg.from} <span aria-hidden="true">→</span> {leg.to}</>}
    </span>
  );
}

type Props = { trips: Trip[]; at: Date; timeZone: string; to: LatLon; mapApp: MapApp; me?: number | null };

/** The arrival lines: every bar ends when everyone is there; where it starts is when that person leaves. */
export function Trips({ trips, at, timeZone, to, mapApp, me }: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const longest = Math.max(...trips.map((x) => tripSeconds(x, at)), 60);

  return (
    <div>
      <div className="mf-axis tb-label">
        <span>{t("trip.leave")}</span>
        <span>{t("trip.arrive", { time: formatTime(at, locale, timeZone) })}</span>
      </div>
      <ul className="mf-trips">
        {trips.map((trip) => {
          const seconds = tripSeconds(trip, at);
          const guess = trip.estimated && !trip.route;
          const links = trip.from && directionLinks(trip.from, to, trip.mode);
          const single = trip.route?.legs.length === 1 ? trip.route.legs[0] : null;
          return (
            <li key={trip.index} className={me === trip.index ? "me" : undefined}>
              <div className="mf-trip-top">
                <PersonNumber index={trip.index} small />
                <span className="who tb-ellipsis">{trip.name}</span>
                <span className="leave tb-num"><b>{formatTime(leavesAt(at, seconds), locale, timeZone)}</b></span>
                <span className="dur tb-num tb-muted">{guess ? "~" : ""}{formatMinutes(travelSeconds(trip), locale)}</span>
              </div>
              <TripMeter index={trip.index} share={seconds / longest} />
              <div className="legs">
                <p>
                  {trip.route && !single ? (
                    trip.route.legs.filter((l) => l.mode !== "walk" || l.seconds >= 60).map((l, i) => (
                      <span key={i}>{i > 0 && <span aria-hidden="true"> › </span>}<Leg leg={l} /></span>
                    ))
                  ) : (
                    <>
                      <Icon name={single?.mode === "walk" ? "walk" : trip.mode} /> {t(`mode.${single?.mode === "walk" ? "walk" : trip.mode}`)}
                      {single?.metres ? ` · ${formatDistance(single.metres, locale)}` : ""}
                      {guess ? ` · ${t("trip.estimate")}` : ""}
                      {trip.loading ? <> <span className="tb-dot accent live" role="img" aria-label={t("trip.loading")} /></> : null}
                    </>
                  )}
                </p>
                {links && <a href={links[mapApp] ?? links.google} target="_blank" rel="noopener noreferrer" aria-label={t("trip.directionsFor", { name: trip.name })}>{t("trip.directions")} ↗</a>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Which map app the direction links open. */
export function MapAppPicker({ value, onChange }: { value: MapApp; onChange: (a: MapApp) => void }) {
  const t = useTranslations("trip");
  return (
    <label className="tb-row" style={{ gap: 8 }}>
      <span className="tb-label">{t("openIn")}</span>
      <select className="tb-select" value={value} onChange={(e) => onChange(e.target.value as MapApp)}>
        <option value="google">Google Maps</option>
        <option value="apple">Apple Maps</option>
        <option value="osm">OpenStreetMap</option>
      </select>
    </label>
  );
}
