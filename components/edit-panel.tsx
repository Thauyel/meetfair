"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Recent } from "@/lib/client";
import { decodeState, isReady, type AppState, type PersonDraft } from "@/lib/share-state";
import { MAX_PEOPLE, MIN_PEOPLE, type LatLon } from "@/lib/types";
import { shortLabel } from "@/lib/ui";
import { Section } from "./bits";
import { PersonCard } from "./person-card";
import { VenuePicker } from "./venue-picker";

type Props = {
  state: AppState;
  ids: string[];
  intro: React.ReactNode;
  friends: PersonDraft[];
  recent: Recent[];
  pinFor: number | null;
  bias?: LatLon;
  /** A place shared into the app: becomes the first person's starting point. */
  seed?: string;
  hasResults: boolean;
  onPatch: (p: Partial<AppState>) => void;
  onPerson: (i: number, p: PersonDraft) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
  onPin: (i: number) => void;
  onAsk: (i: number) => void;
  onSaveFriend: (p: PersonDraft) => void;
  onForgetFriend: (name: string) => void;
  onUseFriend: (p: PersonDraft) => void;
  onRestore: (r: Recent) => void;
  onClearRecent: () => void;
  onSearch: () => void;
  onBack: () => void;
};

export function EditPanel(p: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const { state } = p;
  const missingPlace = state.people.some((x) => !x.point);
  const present = new Set(state.people.map((x) => x.name.trim().toLowerCase()).filter(Boolean));
  const others = p.friends.filter((f) => !present.has(f.name.trim().toLowerCase()));
  const pristine = state.people.every((x) => !x.point && !x.name);
  const canAdd = state.people.length < MAX_PEOPLE || state.people.some((x) => !x.point && !x.name);

  return (
    <>
      {p.hasResults && (
        <div className="mf-bar">
          <span className="tb-ellipsis">{t("search.editing")}</span>
          <button type="button" className="tb-btn sm" onClick={p.onBack}>{t("search.back")} <span className="mf-arrow" aria-hidden="true">→</span></button>
        </div>
      )}
      {pristine && p.recent.length === 0 && p.intro}

      <Section title={t("people.title")} action={<span className="tb-label tb-num" aria-hidden="true">{state.people.length}/{MAX_PEOPLE}</span>}>
        <ol className="mf-people">
          {state.people.map((x, i) => (
            <PersonCard
              key={p.ids[i]}
              person={x}
              index={i}
              bias={p.bias}
              seed={i === 0 ? p.seed : undefined}
              pinActive={p.pinFor === i}
              saved={p.friends.some((f) => f.name === x.name.trim() && f.label === x.label && f.mode === x.mode && f.maxMin === x.maxMin)}
              onChange={(np) => p.onPerson(i, np)}
              onPinToggle={() => p.onPin(i)}
              onRemove={state.people.length > MIN_PEOPLE ? () => p.onRemove(i) : undefined}
              onAsk={() => p.onAsk(i)}
              onSave={() => p.onSaveFriend({ ...x, name: x.name.trim() })}
            />
          ))}
        </ol>
        <div className="mf-chips" style={{ marginTop: 11 }}>
          {state.people.length < MAX_PEOPLE ? <button type="button" className="tb-btn" onClick={p.onAdd}>+ {t("people.add")}</button> : <p className="mf-hint">{t("people.max", { max: MAX_PEOPLE })}</p>}
          {canAdd && others.map((f) => (
            <span key={f.name} className="tb-seg">
              <button type="button" className="tb-btn" title={f.label} onClick={() => p.onUseFriend(f)}>★ {f.name}</button>
              <button type="button" className="tb-btn danger" aria-label={t("people.forget", { name: f.name })} title={t("people.forget", { name: f.name })} onClick={() => p.onForgetFriend(f.name)}>×</button>
            </span>
          ))}
        </div>
      </Section>

      <VenuePicker categories={state.categories} text={state.text} filters={state.filters} time={state.time} onChange={p.onPatch} />

      {p.recent.length > 0 && (
        <Section title={t("recent.title")} action={<button type="button" className="tb-btn sm ghost" onClick={p.onClearRecent}>{t("recent.clear")}</button>}>
          <ul className="mf-plain">
            {p.recent.map((r) => {
              const s = decodeState(r.query);
              return (
                <li key={r.query}>
                  <button type="button" className="mf-rowbtn" onClick={() => p.onRestore(r)}>
                    <span className="tb-ellipsis">{s.people.map((x) => x.name || shortLabel(x.label) || "?").join(" · ")}</span>
                    <span className="mf-hint">{[...s.categories.map((c) => t(`category.${c}`)), s.text].filter(Boolean).slice(0, 2).join(", ")} · {new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(r.at)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <div className="mf-go">
        <button type="button" className="tb-btn lg primary" disabled={!isReady(state)} onClick={p.onSearch} aria-describedby="go-hint">{t("search.button")}</button>
        <p id="go-hint" className="mf-hint">{missingPlace ? t("search.needPeople") : !isReady(state) ? t("search.needWhat") : ""}</p>
      </div>
    </>
  );
}
