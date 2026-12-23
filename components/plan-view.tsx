"use client";

import { useLocale, useTranslations } from "next-intl";
import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { copyText, loadMapApp, loadMe, saveMapApp, saveMe, type MapApp } from "@/lib/client";
import { googleCalendarLink, toIcs } from "@/lib/ics";
import { arrived, isLeaving, startLeaving } from "@/lib/leaving";
import { decodePlan, encodePlan, planKey, leavesAt, MAX_NOTE, type Plan } from "@/lib/plan";
import { calledName, encodeState, hideExact } from "@/lib/share-state";
import { formatDay, formatTime, toWallClock } from "@/lib/time";
import { formatMinutes } from "@/lib/ui";
import { Section, toast } from "./bits";
import { GettingHome } from "./getting-home";
import { ShareDialog } from "./share-dialog";
import { MapAppPicker, Trips, tripSeconds, type Trip } from "./trips";
import { useRoutes } from "./use-search";

const MapView = lazy(() => import("./map-view"));
const never = () => () => {};

/** Everything on the plan page that depends on the device: who you are, the time now, the calendar, the map. */
export function PlanView({ query }: { query: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const plan = useMemo(() => decodePlan(query), [query]);
  if (!plan) return null;
  return inBrowser ? <Live plan={plan} /> : <div className="tb-skel" style={{ height: 264 }} />;
}

/** Re-renders every half minute, on the clock. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const HOUR = 3_600_000;

function Live({ plan }: { plan: Plan }) {
  const t = useTranslations();
  const locale = useLocale();
  const now = useNow();
  const [note, setNote] = useState(plan.note);
  const [sharing, setSharing] = useState(false);
  const [mapApp, setMapApp] = useState<MapApp>(loadMapApp);
  const key = planKey(plan);
  const [me, setMe] = useState<number | null>(() => loadMe(key));

  const over = now > plan.at.getTime() + 3 * HOUR;
  // Timetables only answer for about the coming weeks, and nobody needs the way to last month's dinner.
  const askRoutes = !over && plan.at.getTime() - now < 30 * 24 * HOUR;
  const routes = useRoutes(plan, askRoutes ? plan.people : null, plan.at);
  const trips = plan.people.map((p, i): Trip => ({
    index: i, name: calledName(p) || t("people.person", { n: i + 1 }), mode: p.mode, from: p.point, seconds: p.seconds, estimated: p.estimated,
    route: routes[i], loading: askRoutes && routes[i] === undefined,
  }));
  const mine = me != null ? trips[me] : undefined;
  const leave = mine && leavesAt(plan.at, tripSeconds(mine, plan.at));
  const wait = leave ? leave.getTime() - now : 0;

  // The note belongs to the plan, so it belongs in the link.
  const link = (hide: boolean) => `${window.location.origin}/${locale}/plan?${encodePlan({ ...plan, note: note.trim(), people: hide ? plan.people.map((p) => ({ ...p, ...hideExact(p) })) : plan.people })}`;
  useEffect(() => {
    arrived();
    const id = setTimeout(() => isLeaving() || window.history.replaceState(null, "", link(false)), 250);
    return () => clearTimeout(id);
    // link is rebuilt on every render; only the note changes it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note]);

  // Reached from within the app this page was never requested as a document: keep a copy, so it opens without a connection.
  useEffect(() => {
    if (!("caches" in window) || !navigator.serviceWorker?.controller) return;
    const id = setTimeout(() => void caches.open("meetfair-pages").then((c) => c.add(window.location.href)).catch(() => {}), 1500);
    return () => clearTimeout(id);
  }, []);

  const time = formatTime(plan.at, locale, plan.timeZone);
  const lines = trips.map((x) => t("plan.leavesAt", { name: x.name, time: formatTime(leavesAt(plan.at, tripSeconds(x, plan.at)), locale, plan.timeZone) }));
  const message = [
    t("plan.message", { place: plan.name, day: formatDay(plan.at, locale, plan.timeZone), time }),
    plan.address, note.trim(), "", ...lines,
  ].filter((x, i) => x || i === 3).join("\n");

  const event = {
    title: t("plan.eventTitle", { place: plan.name }),
    place: [plan.name, plan.address || `${plan.point.lat}, ${plan.point.lon}`].join(", "),
    description: [note.trim(), ...lines].filter(Boolean).join("\n"),
    url: link(true),
    start: plan.at,
    minutes: 120,
    alarmMin: mine ? Math.ceil(tripSeconds(mine, plan.at) / 60) + 5 : undefined,
  };

  function downloadIcs() {
    const url = URL.createObjectURL(new Blob([toIcs(event)], { type: "text/calendar;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "meetfair.ics" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const again = encodeState({ people: plan.people, categories: plan.category === "other" ? ["cafe"] : [plan.category], text: "", filters: [], time: over ? "" : toWallClock(plan.at, plan.timeZone), sort: "fair" });

  return (
    <>
      {over ? <p className="tb-callout">{t("plan.over")}</p> : null}
      {note.trim() && <p className="tb-callout accent" style={{ overflowWrap: "anywhere" }}>{note.trim()}</p>}

      <Section title={t("plan.who")}>
        <div className="mf-chips" role="group" aria-label={t("plan.iAm")} style={{ marginBottom: 11 }}>
          <span className="tb-label" style={{ alignSelf: "center" }}>{t("plan.iAm")}</span>
          {trips.map((x) => (
            <button key={x.index} type="button" className="tb-btn sm" aria-pressed={me === x.index} onClick={() => {
              const next = me === x.index ? null : x.index;
              setMe(next);
              saveMe(key, next);
            }}>{x.name}</button>
          ))}
        </div>
        {mine && leave && !over && (
          <div className="tb-panel tb-spread" style={{ marginBottom: 11 }} role="status">
            <div><span className="tb-label">{t("plan.youLeave")}</span><div className="tb-big tb-num tb-accent">{formatTime(leave, locale, plan.timeZone)}</div></div>
            <span>{wait > 48 * HOUR ? "" : wait > 60_000 ? t("plan.leaveIn", { time: formatMinutes(wait / 1000, locale) }) : now < plan.at.getTime() ? <span className="tb-hl blink">{t("plan.leaveNow")}</span> : ""}</span>
          </div>
        )}
        <Trips trips={trips} at={plan.at} timeZone={plan.timeZone} to={plan.point} mapApp={mapApp} me={me} />
        <div className="mf-noprint" style={{ marginTop: 11 }}><MapAppPicker value={mapApp} onChange={(a) => (setMapApp(a), saveMapApp(a))} /></div>
      </Section>

      {askRoutes && <GettingHome trips={trips} from={plan.point} at={plan.at} timeZone={plan.timeZone} />}

      <div className="mf-map mf-planmap mf-noprint">
        <Suspense fallback={<div className="tb-skel" style={{ height: "100%" }} />}>
          <MapView people={trips.map((x) => ({ point: x.from, name: x.name }))} spots={[{ id: "plan", point: plan.point, name: plan.name, text: "★" }]} routes={routes.map((r) => r ?? null)} />
        </Suspense>
      </div>

      <Section title={t("plan.share")}>
        <div className="tb-stack mf-noprint">
          <input className="tb-input" style={{ width: "100%" }} value={note} maxLength={MAX_NOTE} onChange={(e) => setNote(e.target.value)} placeholder={t("plan.notePlaceholder")} aria-label={t("plan.note")} />
          <div className="mf-actions">
            <button type="button" className="tb-btn primary" onClick={() => setSharing(true)}>{t("plan.shareButton")}</button>
            <button type="button" className="tb-btn" onClick={async () => toast((await copyText(`${message}\n\n${link(false)}`)) === "copied" ? t("plan.messageCopied") : t("share.failed"))}>{t("plan.copyMessage")}</button>
            <button type="button" className="tb-btn" onClick={downloadIcs}>{t("plan.calendar")}</button>
            <a className="tb-btn" href={googleCalendarLink(event)} target="_blank" rel="noopener noreferrer">Google Calendar ↗</a>
            <button type="button" className="tb-btn" onClick={() => window.print()}>{t("plan.print")}</button>
          </div>
          <p><Link className="tb-link go" href={`/?${again}`} onClick={startLeaving}>{t("plan.elsewhere")}</Link></p>
        </div>
      </Section>

      {sharing && <ShareDialog title={t("plan.shareButton")} hint={t("plan.shareHint")} text={t("plan.message", { place: plan.name, day: formatDay(plan.at, locale, plan.timeZone), time })} link={link} onClose={() => setSharing(false)} />}
    </>
  );
}
