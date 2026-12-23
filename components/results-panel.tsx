"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { loadMapApp, saveMapApp, type MapApp } from "@/lib/client";
import { fairnessLevel, GRACE_S } from "@/lib/engine/rank";
import type { AppState } from "@/lib/share-state";
import { arrivalTime, formatDay, formatTime, fromWallClock, wallMinutes, toWallClock } from "@/lib/time";
import { MAX_SPREAD_KM, SORTS, type Route, type ScoredVenue, type SearchStage, type Sort } from "@/lib/types";
import { formatMinutes, RESULTS_SHOWN, venueName } from "@/lib/ui";
import { addressOf, cuisinesOf, factsOf, menuOf, osmLink, phoneOf, websiteOf } from "@/lib/venue";
import { Notice } from "./bits";
import { MapAppPicker, Trips, travelSeconds, type Trip } from "./trips";
import type { SearchDone, SearchView } from "./use-search";

const STAGES: SearchStage[] = ["areas", "zone", "venues", "times"];
/** Closing within this long after everyone arrives deserves a warning. */
const SOON_MIN = 60;

function Progress({ stage }: { stage?: SearchStage }) {
  const t = useTranslations("search.stage");
  const at = stage ? STAGES.indexOf(stage) : 0;
  return (
    <ol className="mf-steps" aria-live="polite">
      {STAGES.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "on" : ""} aria-current={i === at ? "step" : undefined}>
          <span className={`tb-dot ${i < at ? "ok" : i === at ? "accent live" : ""}`} aria-hidden="true" /> {t(s)}
        </li>
      ))}
    </ol>
  );
}

const KNOWN_ERRORS = ["bad_request", "too_far", "providers_down", "timeout", "internal", "network", "busy"];

const anyOf = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

type Props = {
  view: SearchView;
  searched: AppState;
  names: string[];
  sort: Sort;
  ranked: ScoredVenue[];
  selected: ScoredVenue | null;
  routes: (Route | null | undefined)[];
  hoverId: string | null;
  shown: number;
  quarter: string | null;
  onMore: () => void;
  onSort: (s: Sort) => void;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEdit: () => void;
  onRetry: () => void;
  onShare: () => void;
  onPlan: (v: ScoredVenue, trips: Trip[], at: Date) => void;
  /** Places picked out for the group to vote on. */
  starred: string[];
  onStar: (id: string) => void;
  onVote: () => void;
};

export function ResultsPanel(p: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  const status = p.view.status;
  // Arriving here by button press: move keyboard and screen-reader focus along with the view.
  useEffect(() => heading.current?.focus(), [status]);

  const what = [...p.searched.categories.map((c) => t(`category.${c}`)), p.searched.text.trim()].filter(Boolean).join(", ");
  const when = p.searched.time
    ? `${formatDay(fromWallClock(p.searched.time, "UTC"), locale, "UTC")} ${formatTime(fromWallClock(p.searched.time, "UTC"), locale, "UTC")}`
    : t("time.now");

  return (
    <>
      <div className="mf-bar">
        <button type="button" className="tb-btn sm" onClick={p.onEdit}><span className="mf-arrow" aria-hidden="true">←</span> {status === "running" ? t("search.cancel") : t("search.edit")}</button>
        <span className="tb-ellipsis">{t("people.count", { count: p.searched.people.length })} · {when} · {what}</span>
        {status === "done" && <button type="button" className="tb-btn sm" onClick={p.onShare}>{t("share.button")}</button>}
      </div>

      {status === "running" && (
        <div>
          <h2 ref={heading} tabIndex={-1} style={{ outline: "none" }}><span className="tb-title">{t("search.searching")}</span></h2>
          <div style={{ marginTop: 16.5 }}><Progress stage={p.view.status === "running" ? p.view.stage : undefined} /></div>
        </div>
      )}
      {p.view.status === "error" && (
        <div role="alert" className="tb-stack">
          <h2 ref={heading} tabIndex={-1} style={{ outline: "none" }}><span className="tb-title">{t("results.failed")}</span></h2>
          <Notice kind="bad">{t(`results.error.${KNOWN_ERRORS.includes(p.view.code) ? p.view.code : "internal"}`, { km: MAX_SPREAD_KM })}</Notice>
          <div className="mf-actions">
            {p.view.code !== "too_far" && p.view.code !== "bad_request" && <button type="button" className="tb-btn primary" onClick={p.onRetry}>{t("results.retry")}</button>}
            <button type="button" className="tb-btn" onClick={p.onEdit}>{t("search.edit")}</button>
          </div>
        </div>
      )}
      {p.view.status === "done" && <Board {...p} result={p.view.result} heading={heading} />}
    </>
  );
}

function Board({ result, searched, names, sort, ranked, selected, routes, hoverId, shown, quarter, heading, starred, ...on }: Props & { result: SearchDone; heading: React.RefObject<HTMLHeadingElement | null> }) {
  const t = useTranslations();
  const locale = useLocale();
  const best = ranked[0];
  const visible = ranked.slice(0, shown);
  const tagFilters = searched.filters.some((f) => f !== "open");
  const allOver = ranked.length > 0 && ranked.every((v) => v.over);
  const otherZone = result.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone && toWallClock(new Date(result.at), result.timeZone) !== toWallClock(new Date(result.at), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [picking, setPicking] = useState<string | null>(null);

  /** "Pick for us": flick through the best few like a departures board, then settle on one. */
  function pickForUs() {
    const pool = ranked.filter((v) => !v.over && v.open !== "closed").slice(0, 5);
    if (pool.length === 0) return;
    const choice = anyOf(pool);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return on.onSelect(choice.id);
    on.onSelect(null);
    let step = 0;
    const flick = () => {
      if (step >= 14) {
        setPicking(null);
        return on.onSelect(choice.id);
      }
      setPicking(pool[step++ % pool.length].id);
      setTimeout(flick, 60 + step * 9);
    };
    flick();
  }

  if (ranked.length === 0) {
    return (
      <div className="tb-stack">
        <h2 ref={heading} tabIndex={-1} style={{ outline: "none" }}><span className="tb-title">{t("results.noneTitle")}</span></h2>
        <p className="tb-empty">{t("results.none")}</p>
        <button type="button" className="tb-btn" onClick={on.onEdit}>{t("search.edit")}</button>
      </div>
    );
  }

  return (
    <>
      <div>
        <h2 ref={heading} tabIndex={-1} className="tb-label" style={{ outline: "none" }}>{t("results.title")}</h2>
        <div className="mf-summary" style={{ marginTop: 5 }}>
          <div className="tb-big tb-num">{formatMinutes(best.max, locale)}</div>
          <p className="tb-note">{quarter ? t("results.within", { place: quarter }) : t("results.withinPlain")}</p>
        </div>
        <p className="mf-sr" aria-live="polite">{t("results.count", { count: ranked.length })}</p>
      </div>

      <div className="mf-notes">
        {result.preview && <p className="tb-callout accent" role="status"><span className="tb-dot accent live" aria-hidden="true" /> {t("results.preview")}</p>}
        {result.farApart && <Notice>{t("results.farApart")}</Notice>}
        {(result.limitsBroken || allOver) && <Notice kind="warn">{t("results.limitsBroken")}</Notice>}
        {result.estimatedPeople.length > 0 && <Notice kind="warn">{t("results.estimated", { names: result.estimatedPeople.map((i) => names[i]).join(", ") })}</Notice>}
        {result.limited && !result.preview && <Notice>{t(tagFilters ? "results.limitedFilters" : "results.limited")}</Notice>}
        {otherZone && <Notice>{t("results.timeZone", { zone: result.timeZone.replace(/_/g, " ") })}</Notice>}
      </div>

      <div>
        <div className="tb-spread" style={{ marginBottom: 11 }}>
          <span className="tb-seg" role="group" aria-label={t("results.sortLabel")}>
            {SORTS.map((s) => <button key={s} type="button" className="tb-btn sm" aria-pressed={sort === s} title={t(`results.sortHint.${s}`)} onClick={() => on.onSort(s)}>{t(`results.sort.${s}`)}</button>)}
          </span>
          {ranked.length > 1 && (
            <span className="tb-row" style={{ gap: 5 }}>
              <button type="button" className="tb-btn sm primary" onClick={pickForUs} disabled={!!picking}>{t("results.pick")}</button>
              <button type="button" className="tb-btn sm primary" onClick={on.onVote} title={t("vote.startHint")}>{starred.length >= 2 ? t("vote.startStarred", { count: starred.length }) : t("vote.start")}</button>
            </span>
          )}
        </div>
        <table className="tb-table grid mf-board">
          <thead>
            <tr>
              <th className="c-rank"><span aria-hidden="true">#</span><span className="mf-sr">{t("results.col.rank")}</span></th>
              <th>{t("results.col.place")}</th>
              <th className="c-time">{t("results.col.longest")}</th>
              <th className="c-fair">{t("results.col.fair")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((v, i) => (
              <Row key={v.id} venue={v} rank={i + 1} open={v.id === selected?.id} hot={v.id === hoverId || v.id === picking} result={result} searched={searched} names={names}
                routes={v.id === selected?.id ? routes : []} onToggle={() => on.onSelect(v.id === selected?.id ? null : v.id)} onHover={on.onHover} onPlan={on.onPlan} starred={starred.includes(v.id)} onStar={() => on.onStar(v.id)} />
            ))}
          </tbody>
        </table>
        {ranked.length > shown && <button type="button" className="tb-btn" style={{ width: "100%", marginTop: 11 }} onClick={on.onMore}>{t("results.more", { count: Math.min(RESULTS_SHOWN, ranked.length - shown) })}</button>}
      </div>
    </>
  );
}

type RowProps = {
  venue: ScoredVenue; rank: number; open: boolean; hot: boolean; result: SearchDone; searched: AppState; names: string[];
  routes: (Route | null | undefined)[]; onToggle: () => void; onHover: (id: string | null) => void; onPlan: Props["onPlan"]; starred: boolean; onStar: () => void;
};

function OpenTag({ venue, at, timeZone }: { venue: ScoredVenue; at: Date; timeZone: string }) {
  const t = useTranslations("results");
  const locale = useLocale();
  if (venue.open === "unknown") return null;
  const change = venue.changesAt ? formatTime(fromWallClock(venue.changesAt, "UTC"), locale, "UTC") : null;
  if (venue.open === "closed") return <span className="tb-bad">{change && wallMinutes(toWallClock(at, timeZone), venue.changesAt as string) < 720 ? t("opensAt", { time: change }) : t("closed")}</span>;
  const soon = venue.changesAt != null && wallMinutes(toWallClock(at, timeZone), venue.changesAt) <= SOON_MIN;
  return <span className={soon ? "tb-warn" : "tb-ok"}>{change ? t("openUntil", { time: change }) : t("open")}</span>;
}

const LEVEL_TAG = { great: "fill", good: "fill", uneven: "", lopsided: "warn" } as const;

function Row({ venue, rank, open, hot, result, searched, names, routes, onToggle, onHover, onPlan, starred, onStar }: RowProps) {
  const t = useTranslations();
  const locale = useLocale();
  const ref = useRef<HTMLTableRowElement>(null);
  const name = venueName(venue, locale) || t(`category.${venue.category}`);
  const at = arrivalTime(result.at, result.planned, venue.max);
  const level = fairnessLevel(venue.fairness);
  const off = venue.over || venue.open === "closed";
  const detail = `detail-${venue.id}`;

  useEffect(() => {
    if (!open) return;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
  }, [open]);

  return (
    <Fragment>
      {/* The whole row reacts to the mouse; the button inside is what keyboards and screen readers use. */}
      <tr ref={ref} id={`venue-${venue.id}`} className={`row${open || hot ? " on" : ""}${off ? " off" : ""}`} onClick={onToggle} onMouseEnter={() => onHover(venue.id)} onMouseLeave={() => onHover(null)}>
        <td className="c-rank tb-num">{rank}{starred && <span className="mf-starred" role="img" aria-label={t("vote.starred")}>★</span>}</td>
        <td>
          <button type="button" className="mf-place" aria-expanded={open} aria-controls={open ? detail : undefined} onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}>
            <span className="nm">{name}</span>
            <span className="mf-hint">
              {venue.over ? <span className="tb-warn">{t("results.overLimit")}</span> : <>{t(`category.${venue.category}`)}{venue.open !== "unknown" && <> · <OpenTag venue={venue} at={at} timeZone={result.timeZone} /></>}</>}
            </span>
          </button>
        </td>
        <td className="c-time tb-num">{formatMinutes(venue.max, locale)}</td>
        <td className="c-fair"><span className={`tb-tag ${LEVEL_TAG[level]}`} title={t("results.score", { score: venue.fairness })}>{t(`results.level.${level}`)}</span></td>
      </tr>
      {open && (
        <tr className="detail"><td colSpan={4} id={detail}>
          <Detail venue={venue} name={name} at={at} result={result} searched={searched} names={names} routes={routes} onPlan={onPlan} starred={starred} onStar={onStar} />
        </td></tr>
      )}
    </Fragment>
  );
}

function Detail({ venue, at, result, searched, names, routes, onPlan, starred, onStar }: Pick<RowProps, "venue" | "result" | "searched" | "names" | "routes" | "onPlan" | "starred" | "onStar"> & { name: string; at: Date }) {
  const t = useTranslations();
  const locale = useLocale();
  const [mapApp, setMapApp] = useState<MapApp>(loadMapApp);
  const trips = useMemo(
    () => searched.people.map((p, i): Trip => ({ index: i, name: names[i], mode: p.mode, from: p.point, seconds: venue.times[i], estimated: venue.estimated[i], route: routes[i], loading: routes[i] === undefined })),
    [searched, names, venue, routes],
  );
  const facts = factsOf(venue.tags), cuisines = cuisinesOf(venue.tags);
  const address = addressOf(venue.tags), phone = phoneOf(venue.tags), web = websiteOf(venue.tags), menu = menuOf(venue.tags), osm = osmLink(venue.id);
  // Once the real routes are in, talk about those.
  const real = trips.map(travelSeconds);
  const least = Math.min(...real), most = Math.max(...real), equal = most - least < GRACE_S;

  return (
    <div className="mf-detail">
      <p className="tb-muted">
        {equal ? t("results.whyEqual", { time: formatMinutes(most, locale) }) : t("results.whySpread", { least: formatMinutes(least, locale), most: formatMinutes(most, locale) })}
      </p>
      <Trips trips={trips} at={at} timeZone={result.timeZone} to={venue.point} mapApp={mapApp} />
      {(facts.length > 0 || cuisines.length > 0) && (
        <div className="mf-facts">
          {cuisines.map((c) => <span key={c} className="tb-tag">{c}</span>)}
          {facts.map((f) => <span key={f} className="tb-tag">{t(`fact.${f}`)}</span>)}
        </div>
      )}
      {address && <p>{address}</p>}
      <div className="mf-actions">
        <button type="button" className="tb-btn primary" onClick={() => onPlan(venue, trips, at)}>{t("plan.make")}</button>
        <button type="button" className="tb-btn" aria-pressed={starred} onClick={onStar}>{starred ? "★" : "☆"} {t("vote.star")}</button>
        {web && <a className="tb-btn" href={web} target="_blank" rel="noopener noreferrer nofollow">{t("venue.website")}</a>}
        {menu && <a className="tb-btn" href={menu} target="_blank" rel="noopener noreferrer nofollow">{t("venue.menu")}</a>}
        {phone && <a className="tb-btn" href={phone.href}>{phone.text}</a>}
      </div>
      <div className="tb-spread">
        <MapAppPicker value={mapApp} onChange={(a) => (setMapApp(a), saveMapApp(a))} />
        {osm && <a className="mf-hint" href={osm} target="_blank" rel="noopener noreferrer">{t("venue.osm")} ↗</a>}
      </div>
    </div>
  );
}
