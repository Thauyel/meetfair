"use client";

import { useLocale, useTranslations } from "next-intl";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearRecent, homeFromTimeZone, loadFriends, loadGroup, loadRecent, newGroupId, removeFriend, saveFriend, saveGroup, saveRecent, type Recent,
} from "@/lib/client";
import { rankVenues } from "@/lib/engine/rank";
import { arrived, isLeaving } from "@/lib/leaving";
import { encodePlan } from "@/lib/plan";
import { encodePoll, MAX_OPTIONS, MIN_OPTIONS } from "@/lib/poll";
import {
  calledName, decodeRole, decodeState, emptyPerson, encodeState, hideExact, isReady, mergeReply, type AppState, type LinkRole, type PersonDraft,
} from "@/lib/share-state";
import { arrivalTime, localNow } from "@/lib/time";
import { MAX_PEOPLE, type LatLon, type ScoredVenue } from "@/lib/types";
import { RESULTS_SHOWN, venueName } from "@/lib/ui";
import { addressOf } from "@/lib/venue";
import { AskPanel } from "./ask-panel";
import { toast } from "./bits";
import { EditPanel } from "./edit-panel";
import { coordinates, reverseLabel } from "./location-input";
import { ResultsPanel } from "./results-panel";
import { ShareDialog } from "./share-dialog";
import { tripSeconds, type Trip } from "./trips";
import { useGo } from "./use-go";
import { useRoutes, useSearch } from "./use-search";

const MapView = lazy(() => import("./map-view"));

/** Survives a look at the vote page: people come back to add one more place. */
let shortlist: { search: AppState | null; venues: ScoredVenue[] } = { search: null, venues: [] };

let nextId = 0;
const newId = () => `p${nextId++}`;

type Panel = "edit" | "results" | "ask";
type Start = { state: AppState; role: LinkRole; panel: Panel; group: string; mergedName: string | null; search: boolean; seed: string };

/** Works out what the link that was opened means. */
function start(): Start {
  const search = window.location.search;
  const role = decodeRole(search);
  let state = decodeState(search);
  let group = "", mergedName: string | null = null;
  const mine = role.group ? loadGroup(role.group) : null;
  if (mine) {
    // This browser started the group: a friend's answer goes into the search it remembers.
    group = role.group;
    if (role.reply != null && state.people[role.reply]?.point) {
      mergedName = state.people[role.reply].name;
      state = mergeReply(mine, state, role.reply);
    } else state = mine;
  }
  // Also once the seat is filled: phones reload a tab after a visit to the chat app, and the answer still has to be sent.
  const asked = !mine && role.ask != null && !!state.people[role.ask];
  const sp = new URLSearchParams(search);
  // Shared from another app (see share_target in the manifest).
  const seed = sp.has("p") ? "" : [sp.get("url"), sp.get("text"), sp.get("title")].filter(Boolean).join(" ").slice(0, 300);
  const search_ = !asked && role.reply == null && sp.has("p") && isReady(state);
  return { state, role, group, mergedName, seed, search: search_, panel: asked ? "ask" : search_ ? "results" : "edit" };
}

export default function MeetApp({ intro, footer }: { intro: React.ReactNode; footer: React.ReactNode }) {
  const t = useTranslations();
  const locale = useLocale();
  const go = useGo();
  const [begin] = useState(start);
  const [state, setState] = useState<AppState>(begin.state);
  const [ids, setIds] = useState(() => state.people.map(newId));
  const [panel, setPanel] = useState<Panel>(begin.panel);
  const [group, setGroup] = useState(begin.group);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
    const [shown, setShown] = useState(RESULTS_SHOWN);
  const [pinFor, setPinFor] = useState<number | null>(null);
  const [showAreas, setShowAreas] = useState(true);
  const [recent, setRecent] = useState<Recent[]>(loadRecent);
  const [friends, setFriends] = useState<PersonDraft[]>(loadFriends);
  const [home, setHome] = useState<LatLon | null>(null);
  const [sharing, setSharing] = useState<"search" | "reply" | number | null>(null);
  const { view, zone, searched, run, cancel, kept } = useSearch(begin.state);
  const [starred, setStarred] = useState<ScoredVenue[]>(() => (searched && shortlist.search === searched ? shortlist.venues : []));
  useEffect(() => {
    shortlist = { search: searched, venues: starred };
  }, [searched, starred]);
  const panelRef = useRef<HTMLDivElement>(null);

  const nameOf = useCallback((p: PersonDraft, i: number) => calledName(p) || t("people.person", { n: i + 1 }), [t]);
  const asking = panel === "ask" && begin.role.ask != null ? begin.role.ask : null;

  /** This page's address for a given state. */
  const linkFor = useCallback((s: AppState, extra: Record<string, string> = {}) => {
    const sp = new URLSearchParams(encodeState(s));
    for (const [k, v] of Object.entries(extra)) if (v) sp.set(k, v);
    return `${window.location.origin}/${locale}?${sp}`;
  }, [locale]);

  // The URL is the source of truth for sharing: keep it in step with the state. Slightly delayed, because browsers
  // refuse history updates on every keystroke.
  useEffect(() => {
    arrived();
    const id = setTimeout(() => {
      if (isLeaving()) return;
      window.history.replaceState({ mf: panel }, "", linkFor(state, { g: group || (asking != null ? begin.role.group : ""), ask: asking != null ? String(asking) : "" }));
    }, 200);
    return () => clearTimeout(id);
  }, [state, panel, group, asking, linkFor, begin]);

  // Remember a search friends were asked about, and pick up answers that arrive in another tab.
  useEffect(() => {
    if (group) saveGroup(group, state);
  }, [group, state]);
  useEffect(() => {
    if (!group) return;
    const onStorage = (e: StorageEvent) => {
      const theirs = e.key === "meetfair:groups" ? loadGroup(group) : null;
      if (!theirs) return;
      setState((s) => (encodeState(s) === encodeState(theirs) ? s : theirs));
      setIds((x) => theirs.people.map((_, i) => x[i] ?? newId()));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [group]);

  // The browser's back button leads from the results to the form, like the button in the panel.
  const pushed = useRef(false);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      pushed.current = false;
      if (e.state?.mf === "results" || e.state?.mf === "edit") setPanel(e.state.mf);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    void homeFromTimeZone().then(setHome);
  }, []);

  const search = useCallback((s: AppState) => {
    setSelectedId(null);
    setHoverId(null);
    setStarred([]);
    setPinFor(null);
    setShown(RESULTS_SHOWN);
    void run(s, () => setRecent(saveRecent(s)));
  }, [run]);

  // Once: a shared link opens straight into its results; a friend's answer is announced.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // A microtask later, so the first paint shows the panel before anything moves.
    queueMicrotask(() => {
      if (begin.search && !kept) search(begin.state);
      if (begin.mergedName != null) toast(t("ask.merged", { name: begin.mergedName || t("ask.someone") }));
    });
  }, [begin, kept, search, t]);

  function startSearch(s: AppState) {
    if (panel !== "results") {
      window.history.replaceState({ mf: "edit" }, "", linkFor(s, { g: group }));
      window.history.pushState({ mf: "results" }, "", linkFor(s, { g: group }));
      pushed.current = true;
    }
    setPanel("results");
    panelRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    search(s);
  }

  function edit() {
    if (view.status === "running") cancel();
    if (pushed.current) window.history.back();
    else setPanel("edit");
  }

  const patch = (p: Partial<AppState>) => setState((s) => ({ ...s, ...p }));
  const setPerson = (i: number, p: PersonDraft) => setState((s) => ({ ...s, people: s.people.map((x, j) => (j === i ? p : x)) }));

  async function placeOnMap(i: number, point: LatLon) {
    setPinFor(null);
    setPerson(i, { ...state.people[i], label: coordinates(point), point });
    const label = await reverseLabel(point, locale);
    if (label) setState((s) => ({ ...s, people: s.people.map((p, j) => (j === i && p.point === point ? { ...p, label } : p)) }));
  }

  function addPerson(p: PersonDraft = emptyPerson(state.people.at(-1)?.mode)) {
    setState((s) => ({ ...s, people: [...s.people, p] }));
    setIds((x) => [...x, newId()]);
  }

  function removePerson(i: number) {
    setState((s) => ({ ...s, people: s.people.filter((_, j) => j !== i) }));
    setIds((x) => x.filter((_, j) => j !== i));
    setPinFor(null);
  }

  function seatFriend(f: PersonDraft) {
    const free = state.people.findIndex((p) => !p.point && !p.name);
    if (free >= 0) setPerson(free, f);
    else if (state.people.length < MAX_PEOPLE) addPerson(f);
  }

  function restore(r: Recent) {
    // A meeting time in the past is not what anyone wants to search for again.
    const old = decodeState(r.query);
    const s = old.time && old.time < localNow() ? { ...old, time: "" } : old;
    setState(s);
    setIds(s.people.map(newId));
    startSearch(s);
  }

  function ask(i: number) {
    if (!group) setGroup(newGroupId());
    setSharing(i);
  }

  // Results belong to what was searched, not to edits made since.
  const inResults = panel === "results" && searched != null;
  const shownPeople = inResults ? searched.people : state.people;
  const result = view.status === "done" ? view.result : null;
  // The full answer replaces the preview. Whatever is being looked at stays, even if it did not make the final list.
  const [opened, setOpened] = useState<ScoredVenue | null>(null);
  const ranked = useMemo(() => {
    if (!result) return [];
    const lost = opened && opened.id === selectedId && !result.venues.some((v) => v.id === opened.id);
    return rankVenues(lost ? [...result.venues, opened] : result.venues, state.sort);
  }, [result, state.sort, opened, selectedId]);
  const selected = inResults ? (ranked.find((v) => v.id === selectedId) ?? null) : null;
  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setOpened(ranked.find((v) => v.id === id) ?? null);
  }, [ranked]);
  const at = useMemo(() => (selected && result ? arrivalTime(result.at, result.planned, selected.max) : null), [selected, result]);
  const routes = useRoutes(selected, selected && searched ? searched.people : null, at);

  // Name the neighbourhood of the best place: "around Kreuzberg" says more than a number.
  const best = ranked[0]?.point;
  const [quarter, setQuarter] = useState<{ at: LatLon; name: string | null } | null>(null);
  useEffect(() => {
    if (!best) return;
    let live = true;
    void reverseLabel(best, locale, true).then((name) => live && setQuarter({ at: best, name }));
    return () => {
      live = false;
    };
  }, [best, locale]);

  const names = shownPeople.map(nameOf);
  const mapPeople = useMemo(() => shownPeople.map((p, i) => ({ point: p.point, name: nameOf(p, i) })), [shownPeople, nameOf]);
  const spots = useMemo(
    () => (inResults ? ranked.slice(0, shown).map((v, i) => ({ id: v.id, point: v.point, text: String(i + 1), off: v.over || v.open === "closed", name: t("map.venuePin", { rank: i + 1, name: venueName(v, locale) || t(`category.${v.category}`) }) })) : []),
    [inResults, ranked, shown, t, locale],
  );
  const mapRoutes = useMemo(() => routes.map((r) => r ?? null), [routes]);
  // Bias autocomplete towards someone already placed (friends usually live in the same city), else to the user's own region.
  const bias = state.people.find((p) => p.point)?.point ?? home ?? undefined;

  function pin(i: number) {
    setPinFor(pinFor === i ? null : i);
    if (pinFor !== i) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function makePlan(v: ScoredVenue, trips: Trip[], when: Date) {
    if (!searched || !result) return;
    const query = encodePlan({
      name: venueName(v, locale) || t(`category.${v.category}`),
      category: v.category,
      point: v.point,
      address: addressOf(v.tags),
      at: when,
      timeZone: result.timeZone,
      note: "",
      people: searched.people.map((p, i) => ({ ...p, seconds: tripSeconds(trips[i], when), estimated: trips[i].estimated && !trips[i].route })),
    });
    go(`/plan?${query}`);
  }

  function star(id: string) {
    const v = ranked.find((x) => x.id === id);
    if (starred.some((x) => x.id === id)) setStarred(starred.filter((x) => x.id !== id));
    else if (starred.length >= MAX_OPTIONS) toast(t("vote.max", { max: MAX_OPTIONS }));
    else if (v) setStarred([...starred, v]);
  }

  /** The starred places, or simply the best few, as a link the group can vote on. */
  function startVote() {
    if (!searched || !result) return;
    const good = ranked.filter((v) => !v.over && v.open !== "closed");
    const options = starred.length >= MIN_OPTIONS ? starred : (good.length >= MIN_OPTIONS ? good : ranked).slice(0, 4);
    go(`/vote?${encodePoll({
      id: newGroupId(),
      options: options.map((v) => ({ name: venueName(v, locale), category: v.category, point: v.point, address: addressOf(v.tags), seconds: v.times, estimated: v.estimated })),
      people: searched.people,
      // "Now" will have passed by the time everyone has voted.
      at: result.planned ? new Date(result.at) : null,
      timeZone: result.timeZone,
      votes: searched.people.map(() => null),
    })}`);
  }

  const seat = typeof sharing === "number" ? sharing : null;
  const hidden = (s: AppState, hide: boolean): AppState => (hide ? { ...s, people: s.people.map(hideExact) } : s);

  return (
    <>
      <div className={`mf-map${pinFor != null ? " pinning" : ""}`}>
        <Suspense fallback={<div className="tb-skel" style={{ height: "100%" }} />}>
          <MapView
            people={mapPeople}
            spots={spots}
            zone={inResults ? (zone?.zone ?? null) : null}
            areas={inResults ? zone?.areas : undefined}
            showAreas={showAreas && !selected}
            routes={mapRoutes}
            selectedId={selected?.id ?? null}
            hoverId={hoverId}
            home={home}
            pinning={pinFor != null}
            onSelect={select}
            onHover={setHoverId}
            onPick={(point) => pinFor != null && void placeOnMap(pinFor, point)}
            onMove={inResults ? undefined : (i, point) => void placeOnMap(i, point)}
          />
        </Suspense>
        {pinFor != null && (
          <div className="mf-mapnote" role="status">
            <span>{t("location.pinActive", { name: names[pinFor] })}</span>
            <button type="button" className="tb-btn sm" onClick={() => setPinFor(null)}>{t("location.cancelPin")}</button>
          </div>
        )}
        {inResults && zone && !selected && (
          <div className="mf-legend">
            <button type="button" className="tb-btn sm" aria-pressed={showAreas} onClick={() => setShowAreas(!showAreas)}>{t("map.areas")}</button>
          </div>
        )}
      </div>

      <div className="mf-panel" ref={panelRef}>
        {panel === "ask" && asking != null ? (
          <AskPanel
            person={state.people[asking]}
            index={asking}
            others={state.people.filter((p, i) => i !== asking && p.name).map((p) => p.name)}
            bias={bias}
            pinActive={pinFor === asking}
            onChange={(p) => setPerson(asking, p)}
            onPinToggle={() => pin(asking)}
            onSend={() => setSharing("reply")}
            onSkip={() => setPanel("edit")}
          />
        ) : inResults ? (
          <ResultsPanel
            view={view}
            searched={searched}
            names={names}
            sort={state.sort}
            ranked={ranked}
            selected={selected}
            routes={routes}
            hoverId={hoverId}
            shown={shown}
            quarter={quarter && quarter.at === best ? quarter.name : null}
            onMore={() => setShown((n) => n + RESULTS_SHOWN)}
            onSort={(sort) => patch({ sort })}
            onSelect={select}
            onHover={setHoverId}
            onEdit={edit}
            onRetry={() => search(searched)}
            onShare={() => setSharing("search")}
            onPlan={makePlan}
            starred={starred.map((v) => v.id)}
            onStar={star}
            onVote={startVote}
          />
        ) : (
          <EditPanel
            state={state}
            ids={ids}
            intro={intro}
            friends={friends}
            recent={recent}
            pinFor={pinFor}
            bias={bias}
            seed={begin.seed || undefined}
            hasResults={view.status === "done"}
            onPatch={patch}
            onPerson={setPerson}
            onAdd={() => addPerson()}
            onRemove={removePerson}
            onPin={pin}
            onAsk={ask}
            onSaveFriend={(p) => {
              setFriends(saveFriend(p));
              toast(t("people.savedToast", { name: p.name }));
            }}
            onForgetFriend={(name) => setFriends(removeFriend(name))}
            onUseFriend={seatFriend}
            onRestore={restore}
            onClearRecent={() => (clearRecent(), setRecent([]))}
            onSearch={() => startSearch(state)}
            onBack={() => setPanel("results")}
          />
        )}
        {footer}
      </div>

      {sharing === "search" && searched && (
        <ShareDialog title={t("share.title")} hint={t("share.hint")} link={(hide) => linkFor(hidden({ ...searched, sort: state.sort }, hide))} onClose={() => setSharing(null)} />
      )}
      {sharing === "reply" && asking != null && (
        <ShareDialog title={t("ask.sendTitle")} hint={t("ask.sendHint")} link={(hide) => linkFor({ ...state, people: state.people.map((p, i) => (hide && i === asking ? hideExact(p) : p)) }, { g: begin.role.group, reply: String(asking) })} onClose={() => setSharing(null)} />
      )}
      {seat != null && state.people[seat] && (
        <ShareDialog title={t("ask.shareTitle", { name: nameOf(state.people[seat], seat) })} hint={t("ask.shareHint")} text={t("ask.shareText")} canHide={state.people.some((p) => p.point)}
          link={(hide) => linkFor(hidden(state, hide), { g: group, ask: String(seat) })} onClose={() => setSharing(null)} />
      )}
    </>
  );
}
