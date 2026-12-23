"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { roundCoord } from "@/lib/geo";
import { lastCall } from "@/lib/plan";
import { formatTime } from "@/lib/time";
import type { LatLon, Route } from "@/lib/types";
import { formatMinutes } from "@/lib/ui";
import { PersonNumber, Section } from "./bits";
import type { Trip } from "./trips";

/** Not worth staying for: a connection that leaves this soon after everyone has arrived. */
const TOO_SOON_MS = 60 * 60_000;

/** The last connection home for everyone who came by public transport, for meetings in the evening. */
export function GettingHome({ trips, from, at, timeZone }: { trips: Trip[]; from: LatLon; at: Date; timeZone: string }) {
  const t = useTranslations("home");
  const locale = useLocale();
  const call = lastCall(at, timeZone);
  const riders = trips.filter((x) => x.mode === "transit" && x.from);
  const key = call && riders.length ? `${call.toISOString()}|${from.lat},${from.lon}|${riders.map((x) => `${x.index}:${x.from?.lat},${x.from?.lon}`).join("|")}` : "";
  const [found, setFound] = useState<Record<number, Route | null>>({});

  useEffect(() => {
    if (!key || !call) return;
    const ctl = new AbortController();
    for (const x of riders) {
      const home = x.from as LatLon;
      const sp = new URLSearchParams({ from: `${from.lat},${from.lon}`, to: `${roundCoord(home.lat)},${roundCoord(home.lon)}`, mode: "transit", at: call.toISOString() });
      fetch(`/api/route?${sp}`, { signal: ctl.signal })
        .then(async (r) => (r.ok ? ((await r.json()) as Route) : null))
        .catch(() => null)
        .then((route) => !ctl.signal.aborted && setFound((f) => ({ ...f, [x.index]: route })));
    }
    return () => ctl.abort();
    // key stands for everything that is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Nothing to say is said with nothing: no data must not look like "no trains".
  const known = riders.filter((x) => found[x.index]);
  if (!call || known.length === 0) return null;

  return (
    <Section title={t("title")}>
      <ul className="mf-trips">
        {known.map((x) => {
          const route = found[x.index] as Route;
          const rides = route.legs.filter((l) => l.mode !== "walk");
          const start = route.start ? new Date(route.start) : null;
          const early = start && rides.length > 0 && start.getTime() - at.getTime() < TOO_SOON_MS;
          return (
            <li key={x.index}>
              <div className="mf-trip-top">
                <PersonNumber index={x.index} small />
                <span className="who tb-ellipsis">{x.name}</span>
                {rides.length === 0 || !start ? (
                  <span>{t("walk", { time: formatMinutes(route.seconds, locale) })}</span>
                ) : (
                  <span className={early ? "tb-bad" : undefined}>{t(early ? "early" : "last", { time: formatTime(start, locale, timeZone) })}</span>
                )}
              </div>
              {rides.length > 0 && (
                <div className="legs"><p>{rides.map((l, i) => <span key={i}>{i > 0 && " › "}<span className="mf-code" style={l.colour ? { borderInlineStart: `5px solid ${l.colour}` } : undefined}>{l.route ?? "·"}</span>{l.from && ` ${l.from}`}</span>)}</p></div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mf-hint" style={{ marginTop: 5 }}>{t("hint", { time: formatTime(call, locale, timeZone) })}</p>
    </Section>
  );
}
