"use client";

import { useLocale, useTranslations } from "next-intl";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { loadMe, loadVotes, saveMe, saveVotes } from "@/lib/client";
import { arrived, isLeaving } from "@/lib/leaving";
import { encodePlan, planKey } from "@/lib/plan";
import { decodePoll, decodeVotes, encodePoll, encodeVotes, mergeVotes, standings, type Poll, type Votes } from "@/lib/poll";
import { calledName, hideExact } from "@/lib/share-state";
import { arrivalTime } from "@/lib/time";
import { formatMinutes } from "@/lib/ui";
import { PersonNumber, Section, toast, TripMeter } from "./bits";
import { ShareDialog } from "./share-dialog";
import { useGo } from "./use-go";

const MapView = lazy(() => import("./map-view"));
const never = () => () => {};
const letter = (i: number) => String.fromCharCode(65 + i);

export function VoteView({ query }: { query: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return inBrowser ? <Opened key={query} query={query} /> : <div className="tb-skel" style={{ height: 264 }} />;
}

function Opened({ query }: { query: string }) {
  const [poll] = useState(() => decodePoll(query, Date.now()));
  return poll && <Live poll={poll} />;
}

function Live({ poll }: { poll: Poll }) {
  const t = useTranslations();
  const locale = useLocale();
  const go = useGo();
  const seats = poll.people.length;
  const [votes, setVotes] = useState<Votes>(() => mergeVotes(poll.votes, decodeVotes(loadVotes(poll.id), seats, poll.options.length, Date.now())));
  const key = `vote:${poll.id}`;
  const [me, setMe] = useState<number | null>(() => loadMe(key));
  const [sharing, setSharing] = useState(false);

  const names = poll.people.map((p, i) => calledName(p) || t("people.person", { n: i + 1 }));
  const now = { ...poll, votes };
  const order = standings(now);
  const voted = votes.filter(Boolean).length;
  const lead = order[0].voters.length > 0 ? order[0] : null;
  const tied = lead && order[1]?.voters.length === lead.voters.length;
  const longest = Math.max(...poll.options.flatMap((o) => o.seconds));
  const nameOf = (i: number) => poll.options[i].name || t(`category.${poll.options[i].category}`);

  // Remember what this device knows, and keep the address worth copying.
  const link = (hide: boolean) => `${window.location.origin}/${locale}/vote?${encodePoll({ ...now, people: hide ? poll.people.map(hideExact) : poll.people })}`;
  const known = encodeVotes(votes);
  useEffect(() => {
    saveVotes(poll.id, known);
    arrived();
    const id = setTimeout(() => isLeaving() || window.history.replaceState(null, "", link(false)), 200);
    return () => clearTimeout(id);
    // link follows from the votes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known]);
  // A friend's link opened in another tab brings its votes here too.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "meetfair:polls") setVotes((v) => mergeVotes(v, decodeVotes(loadVotes(poll.id), poll.people.length, poll.options.length, Date.now())));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [poll]);

  function choose(seat: number) {
    const next = me === seat ? null : seat;
    setMe(next);
    saveMe(key, next);
  }

  function toggle(option: number) {
    if (me == null) return toast(t("vote.whoFirst"));
    setVotes((all) => all.map((v, i) => {
      if (i !== me) return v;
      // Strictly newer than the vote it replaces, also when the clock was turned back in between.
      return { likes: (v?.likes ?? 0) ^ (1 << option), at: Math.max(Math.floor(Date.now() / 1000), (v?.at ?? 0) + 1) };
    }));
  }

  function makePlan(i: number) {
    const o = poll.options[i];
    const at = poll.at ?? arrivalTime(new Date().toISOString(), false, Math.max(...o.seconds));
    if (me != null) saveMe(planKey({ at, point: o.point }), me); // no need to ask twice
    go(`/plan?${encodePlan({
      name: nameOf(i), category: o.category, point: o.point, address: o.address, timeZone: poll.timeZone, note: "", at,
      people: poll.people.map((p, k) => ({ ...p, seconds: o.seconds[k], estimated: o.estimated[k] })),
    })}`);
  }

  const mine = me != null ? votes[me] : null;
  const liked = mine ? poll.options.flatMap((_, i) => (mine.likes & (1 << i) ? [nameOf(i)] : [])) : [];

  return (
    <>
      <Section title={t("plan.iAm")}>
        <div className="mf-chips" role="group" aria-label={t("plan.iAm")}>
          {names.map((n, i) => (
            <button key={i} type="button" className="tb-btn" aria-pressed={me === i} onClick={() => choose(i)}>
              <PersonNumber index={i} small /> {n}{votes[i] && <span className="tb-dot ok" role="img" aria-label={t("vote.hasVoted")} />}
            </button>
          ))}
        </div>
      </Section>

      <Section title={t("vote.places")} action={<span className="tb-label tb-num" role="status">{t("vote.progress", { voted, all: seats })}</span>}>
        <ol className="mf-plain mf-ballot">
          {poll.options.map((o, i) => {
            const voters = order.find((s) => s.index === i)?.voters ?? [];
            const on = !!mine && !!(mine.likes & (1 << i));
            return (
              <li key={i} className={`tb-panel flat${lead?.index === i ? " lead" : ""}`}>
                <div className="mf-option">
                  <span className="mf-spot" aria-hidden="true">{letter(i)}</span>
                  <div className="nm">
                    <h2>{nameOf(i)}</h2>
                    <p className="mf-hint">{[o.name && t(`category.${o.category}`), o.address].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" className="tb-btn" aria-pressed={on} aria-label={t("vote.like", { place: nameOf(i) })} onClick={() => toggle(i)}>{on ? "★" : "☆"} {t("vote.yes")}</button>
                </div>
                <ul className="mf-plain mf-times" aria-label={t("vote.times")}>
                  {o.seconds.map((s, k) => (
                    <li key={k}><span className="mf-sr">{names[k]}</span><PersonNumber index={k} small /><TripMeter index={k} share={s / longest} /><span className="tb-num">{o.estimated[k] ? "~" : ""}{formatMinutes(s, locale)}</span></li>
                  ))}
                </ul>
                <p className="mf-voters">
                  {voters.length > 0 ? <>{voters.map((s) => <PersonNumber key={s} index={s} small />)} <span>{t("vote.liked", { names: voters.map((s) => names[s]).join(", ") })}</span></> : <span className="mf-hint">{t("vote.none")}</span>}
                </p>
              </li>
            );
          })}
        </ol>
      </Section>

      {lead && (
        <div className="tb-panel tb-spread" role="status">
          <div>
            <span className="tb-label">{t(voted === seats ? "vote.decided" : "vote.leading")}</span>
            <div style={{ fontSize: "var(--fs-lg)" }}>{nameOf(lead.index)}</div>
            {tied && <p className="mf-hint">{t("vote.tie")}</p>}
          </div>
          <button type="button" className={`tb-btn${voted === seats ? " primary" : ""}`} onClick={() => makePlan(lead.index)}>{t("plan.make")}</button>
        </div>
      )}

      <div className="mf-map mf-planmap">
        <Suspense fallback={<div className="tb-skel" style={{ height: "100%" }} />}>
          <MapView people={poll.people.map((p, i) => ({ point: p.point, name: names[i] }))} spots={poll.options.map((o, i) => ({ id: String(i), point: o.point, name: `${letter(i)}: ${nameOf(i)}`, text: letter(i) }))} />
        </Suspense>
      </div>

      <div className="mf-go">
        <button type="button" className="tb-btn lg primary" onClick={() => setSharing(true)}>{t(mine ? "vote.send" : "vote.invite")}</button>
        <p className="mf-hint">{t("vote.hint")}</p>
      </div>

      {sharing && (
        <ShareDialog title={t(mine ? "vote.send" : "vote.invite")} hint={t("vote.shareHint")} link={link} onClose={() => setSharing(false)}
          text={liked.length ? t("vote.messageVoted", { places: liked.join(", ") }) : t("vote.message")} />
      )}
    </>
  );
}
