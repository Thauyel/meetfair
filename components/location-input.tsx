"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { findLink, parseLocation, placeText } from "@/lib/parse-location";
import type { Place } from "@/lib/providers/geocoding";
import type { LatLon } from "@/lib/types";
import { toast } from "./bits";
import { Icon } from "./icon";

export async function reverseLabel(point: LatLon, lang: string, area = false): Promise<string | null> {
  try {
    const r = await fetch(`/api/reverse?lat=${point.lat}&lon=${point.lon}&lang=${lang}${area ? "&area=1" : ""}`);
    if (r.ok) return ((await r.json()) as Place).label;
  } catch {}
  return null;
}
export const coordinates = (p: LatLon) => `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;

type Props = {
  label: string;
  hasPoint: boolean;
  personName: string;
  bias?: LatLon;
  pinActive: boolean;
  autoFocus?: boolean;
  /** Text to look up as if it had been typed, e.g. a place shared from a map app. */
  seed?: string;
  onPick: (label: string, point: LatLon) => void;
  onClear: () => void;
  onPinToggle: () => void;
};

export function LocationInput({ label, hasPoint, personName, bias, pinActive, autoFocus, seed, onPick, onClear, onPinToggle }: Props) {
  const t = useTranslations("location");
  const lang = useLocale();
  const listId = useId();
  const [query, setQuery] = useState(label);
  const [prevLabel, setPrevLabel] = useState(label);
  const [items, setItems] = useState<Place[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const ctl = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The parent changes the label on GPS, pin drop or a restored search.
  if (label !== prevLabel) {
    setPrevLabel(label);
    setQuery(label);
    setHint("");
  }
  useEffect(() => () => {
    clearTimeout(timer.current);
    ctl.current?.abort();
  }, []);

  /** Starts a request that replaces whatever this field was waiting for. */
  function fresh(): AbortSignal {
    clearTimeout(timer.current);
    ctl.current?.abort();
    ctl.current = new AbortController();
    return ctl.current.signal;
  }

  async function pickPoint(point: LatLon) {
    const signal = fresh();
    setOpen(false);
    setBusy(true);
    const name = (await reverseLabel(point, lang)) ?? coordinates(point);
    setBusy(false);
    if (!signal.aborted) onPick(name, point);
  }

  function choose(p: Place) {
    fresh();
    setOpen(false);
    setItems([]);
    setQuery(p.label);
    onPick(p.label, p.point);
  }

  async function lookUp(q: string, signal: AbortSignal) {
    const sp = new URLSearchParams({ q, lang });
    if (bias) {
      sp.set("lat", bias.lat.toFixed(1));
      sp.set("lon", bias.lon.toFixed(1));
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/geocode?${sp}`, { signal });
      if (!r.ok) throw new Error(String(r.status));
      const places = (await r.json()) as Place[];
      setItems(places);
      setActive(places.length ? 0 : -1);
      setOpen(true);
    } catch {
      if (signal.aborted) return;
      setItems([]);
      setOpen(false);
      setHint(t("searchFailed"));
    }
    if (!signal.aborted) setBusy(false);
  }

  /** Short links (maps.app.goo.gl) only say where they point when followed; the server does that. */
  async function follow(link: string, signal: AbortSignal) {
    setBusy(true);
    try {
      const r = await fetch(`/api/expand?url=${encodeURIComponent(link)}`, { signal });
      const found = r.ok ? ((await r.json()) as { point?: LatLon; query?: string }) : {};
      if (signal.aborted) return;
      if (found.point) return void pickPoint(found.point);
      if (found.query) {
        setQuery(found.query);
        return void lookUp(found.query, signal);
      }
    } catch {
      if (signal.aborted) return;
    }
    setBusy(false);
    setHint(t("linkUnreadable"));
  }

  function onChange(value: string) {
    setQuery(value);
    setHint("");
    setBusy(false);
    const signal = fresh();
    const text = value.trim();
    const link = findLink(text);
    const point = parseLocation(link ?? text);
    if (point) return void pickPoint(point);
    if (link) {
      const named = placeText(link);
      return void (named ? lookUp(named, signal) : follow(link, signal));
    }
    if (text.length < 2) {
      setItems([]);
      return setOpen(false);
    }
    timer.current = setTimeout(() => void lookUp(text, signal), 250);
  }

  const seeded = useRef(false);
  useEffect(() => {
    if (!seed || seeded.current) return;
    seeded.current = true;
    onChange(seed);
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open || items.length === 0) return;
    if (e.key === "ArrowDown") setActive((a) => (a + 1) % items.length);
    else if (e.key === "ArrowUp") setActive((a) => (a - 1 + items.length) % items.length);
    else if (e.key === "Enter" && active >= 0) choose(items[active]);
    else if (e.key === "Escape") setOpen(false);
    else return;
    e.preventDefault();
  }

  function locate() {
    if (!navigator.geolocation) return toast(t("gpsFailed"));
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => void pickPoint({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => {
        setBusy(false);
        toast(err.code === err.PERMISSION_DENIED ? t("gpsDenied") : t("gpsFailed"));
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <div>
      <div className="mf-where">
        <div className="mf-field">
          <input
            className="tb-input"
            role="combobox"
            aria-expanded={open && items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            aria-label={t("inputLabel", { name: personName })}
            placeholder={t("placeholder")}
            value={query}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => items.length && setOpen(true)}
            onBlur={() => {
              setOpen(false);
              // Text that was never turned into a place would look like a starting point but is none.
              if (busy || query === label) return;
              if (hasPoint) setQuery(label);
              else if (query.trim() && !hint) setHint(t("pickOne"));
            }}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {busy ? (
            <span className="mf-spin" role="img" aria-label={t("locating")} />
          ) : (
            (query || hasPoint) && (
              <button type="button" className="mf-clear" aria-label={t("clear")} onClick={() => {
                fresh();
                setQuery("");
                setItems([]);
                setHint("");
                onClear();
              }}>×</button>
            )
          )}
          {open && (
            <ul id={listId} role="listbox" aria-label={t("suggestions")} className="mf-list">
              {items.length === 0 ? (
                <li role="option" aria-selected={false} aria-disabled="true">{t("noResults")}</li>
              ) : (
                items.map((p, i) => (
                  <li key={`${p.point.lat},${p.point.lon},${i}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(p);
                    }}
                    onMouseEnter={() => setActive(i)}>
                    <div>{p.label}</div>
                    {p.detail && <div className="mf-hint">{p.detail}</div>}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <button type="button" className="tb-btn" onClick={locate} aria-label={t("gps")} title={t("gps")}><Icon name="locate" /></button>
        <button type="button" className="tb-btn" onClick={onPinToggle} aria-pressed={pinActive} aria-label={t("pin")} title={t("pin")}><Icon name="pin" /></button>
      </div>
      {hint && <p className="mf-hint tb-bad" role="alert" style={{ marginTop: 5 }}>{hint}</p>}
    </div>
  );
}
