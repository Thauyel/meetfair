"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { localNow, shiftWallClock } from "@/lib/time";
import { CATEGORIES, FILTERS, type Category, type Filter } from "@/lib/types";
import { Section } from "./bits";

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="tb-btn" aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
/** The usual suspects; the rest is one tap away. */
const COMMON = CATEGORIES.slice(0, 8);

type Props = {
  categories: Category[];
  text: string;
  filters: Filter[];
  time: string;
  onChange: (p: { categories?: Category[]; text?: string; filters?: Filter[]; time?: string }) => void;
};

export function VenuePicker({ categories, text, filters, time, onChange }: Props) {
  const t = useTranslations();
  const [all, setAll] = useState(() => categories.some((c) => !COMMON.includes(c)));
  const now = localNow();
  const evening = (days: number) => `${shiftWallClock(now, days * 1440).slice(0, 10)}T19:00`;
  const tonight = evening(0), tomorrow = evening(1);
  const presets = [...(tonight > now ? [{ label: t("time.tonight"), value: tonight }] : []), { label: t("time.tomorrow"), value: tomorrow }];

  return (
    <>
      <Section title={t("venue.title")}>
        <div className="mf-chips">
          {(all ? CATEGORIES : COMMON).map((c) => (
            <Chip key={c} pressed={categories.includes(c)} onClick={() => onChange({ categories: toggle(categories, c) })}>{t(`category.${c}`)}</Chip>
          ))}
          {!all && <button type="button" className="tb-btn ghost" onClick={() => setAll(true)}>{t("venue.more")}</button>}
        </div>
        <input className="tb-input" type="search" style={{ width: "100%", marginTop: 11 }} value={text} maxLength={60} onChange={(e) => onChange({ text: e.target.value })} placeholder={t("venue.search")} aria-label={t("venue.searchLabel")} enterKeyHint="search" />
      </Section>
      <Section title={t("venue.filters")}>
        <div className="mf-chips" role="group" aria-label={t("venue.filters")}>
          {FILTERS.map((f) => (
            <Chip key={f} pressed={filters.includes(f)} onClick={() => onChange({ filters: toggle(filters, f) })}>{t(`venue.${f}`)}</Chip>
          ))}
        </div>
      </Section>
      <Section title={t("time.title")}>
        <div className="mf-chips" role="group" aria-label={t("time.title")}>
          <Chip pressed={!time} onClick={() => onChange({ time: "" })}>{t("time.now")}</Chip>
          {presets.map((p) => <Chip key={p.value} pressed={time === p.value} onClick={() => onChange({ time: p.value })}>{p.label}</Chip>)}
          <input className="tb-input" type="datetime-local" value={time} min={now} onChange={(e) => onChange({ time: e.target.value })} aria-label={t("time.label")} />
        </div>
        <p className="mf-hint" style={{ marginTop: 8 }}>{time ? t("time.arriveHint") : t("time.nowHint")}</p>
      </Section>
    </>
  );
}
