"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readNdjson } from "@/lib/client";
import { encodeState, type AppState } from "@/lib/share-state";
import type { Area, LatLon, Route, SearchEvent, SearchRequest, SearchStage } from "@/lib/types";

type Zone = Extract<SearchEvent, { type: "zone" }>;
export type SearchDone = Omit<Extract<SearchEvent, { type: "result" }>, "type"> & Pick<Zone, "budgetMin" | "farApart" | "limitsBroken" | "estimatedPeople">;

export type SearchView =
  | { status: "idle" }
  | { status: "running"; stage?: SearchStage }
  | { status: "error"; code: string }
  | { status: "done"; result: SearchDone };

/** Longer than the server's own limit, so this only fires when the connection itself is dead. */
const GIVE_UP_MS = 65_000;

type Zones = { zone: Area; areas: (Area | null)[] };
/** The last answer, for coming back from the plan page or switching language without asking everyone again. */
let last: { key: string; at: number; searched: AppState; result: SearchDone; zone: Zones | null } | null = null;
const FRESH_MS = 10 * 60_000;
/** Sorting happens in the browser, so it does not make a different search. */
const keyOf = (s: AppState) => encodeState({ ...s, sort: "fair" });

export function useSearch(initial: AppState) {
  const [kept] = useState(() => (last && last.key === keyOf(initial) && Date.now() - last.at < FRESH_MS ? last : null));
  const [view, setView] = useState<SearchView>(() => (kept ? { status: "done", result: kept.result } : { status: "idle" }));
  const [zone, setZone] = useState<Zones | null>(kept?.zone ?? null);
  /** What was searched for: results belong to this, not to edits made since. */
  const [searched, setSearched] = useState<AppState | null>(kept?.searched ?? null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = useCallback(async (s: AppState, onDone?: () => void) => {
    ctl.current?.abort();
    const mine = new AbortController();
    ctl.current = mine;
    const current = () => ctl.current === mine;
    setSearched(s);
    setZone(null);
    setView({ status: "running" });

    const req: SearchRequest = {
      people: s.people.map((p) => ({ mode: p.mode, point: p.point as LatLon, ...(p.maxMin ? { maxMin: p.maxMin } : {}) })),
      when: s.time,
      categories: s.categories,
      text: s.text.trim(),
      filters: s.filters,
    };
    let finished = false;
    let early: SearchDone | null = null;
    const end = (failed: SearchView) => {
      finished = true;
      // Half an answer is worth more than an error message: keep the preview, marked as what it is.
      const v: SearchView = failed.status === "error" && early ? { status: "done", result: { ...early, preview: false } } : failed;
      if (current()) setView(v);
    };
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
        signal: AbortSignal.any([mine.signal, AbortSignal.timeout(GIVE_UP_MS)]),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        return end({ status: "error", code: body?.code ?? (res.status === 429 ? "busy" : "internal") });
      }
      let seen: Zone | null = null;
      await readNdjson(res, (e) => {
        if (!current()) return;
        if (e.type === "stage") {
          if (!early) setView({ status: "running", stage: e.stage }); // with a preview on screen, progress is no longer news
        }
        else if (e.type === "zone") {
          seen = e;
          setZone({ zone: e.zone, areas: e.areas });
        } else if (e.type === "error") end({ status: "error", code: e.code });
        else {
          const { budgetMin = 0, farApart = false, limitsBroken = false, estimatedPeople = [] } = (seen as Zone | null) ?? {};
          const result = { ...e, budgetMin, farApart, limitsBroken, estimatedPeople };
          if (e.preview) {
            early = result;
            return void (current() && setView({ status: "done", result }));
          }
          last = { key: keyOf(s), at: Date.now(), searched: s, result, zone: seen && { zone: (seen as Zone).zone, areas: (seen as Zone).areas } };
          end({ status: "done", result });
          onDone?.();
        }
      });
      // A stream that just stops is a failure too, and must not leave the user waiting for ever.
      if (!finished) end({ status: "error", code: "timeout" });
    } catch (e) {
      if (!mine.signal.aborted && !finished) end({ status: "error", code: (e as Error)?.name === "TimeoutError" ? "timeout" : "network" });
    }
  }, []);

  const cancel = useCallback(() => {
    ctl.current?.abort();
    setView((v) => (v.status === "running" ? { status: "idle" } : v));
  }, []);

  return { view, zone, searched, run, cancel, kept: !!kept };
}

/** Door-to-door routes to one place, filled in as they arrive. undefined = on its way, null = none. */
export function useRoutes(to: { point: LatLon } | null, people: { point: LatLon | null; mode: string }[] | null, at: Date | null): (Route | null | undefined)[] {
  const key = to && people && at ? `${to.point.lat},${to.point.lon}|${at.getTime()}|${people.map((p) => `${p.point?.lat},${p.point?.lon},${p.mode}`).join("|")}` : "";
  const [found, setFound] = useState<{ key: string; routes: (Route | null | undefined)[] }>({ key: "", routes: [] });
  const seen = useRef(new Map<string, (Route | null | undefined)[]>());

  useEffect(() => {
    if (!key || !to || !people || !at) return;
    const done = seen.current.get(key);
    const routes = done ?? people.map(() => undefined);
    const ctl = new AbortController();
    const show = () => !ctl.signal.aborted && setFound({ key, routes: [...routes] });
    show();
    if (done) return;
    void Promise.all(
      people.map(async (p, i) => {
        if (!p.point) return void (routes[i] = null);
        const sp = new URLSearchParams({ from: `${p.point.lat},${p.point.lon}`, to: `${to.point.lat},${to.point.lon}`, mode: p.mode, at: at.toISOString() });
        try {
          const r = await fetch(`/api/route?${sp}`, { signal: ctl.signal });
          routes[i] = r.ok ? ((await r.json()) as Route) : null;
        } catch {
          routes[i] = null;
        }
        show();
      }),
    ).then(() => {
      if (!ctl.signal.aborted && routes.some(Boolean)) seen.current.set(key, routes);
    });
    return () => ctl.abort();
    // key stands for to, people and at
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return found.key === key ? found.routes : [];
}
