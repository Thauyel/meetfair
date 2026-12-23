"use client";

import { useTranslations } from "next-intl";
import { MAX_NAME, type PersonDraft } from "@/lib/share-state";
import { LIMITS_MIN, MODES, type LatLon, type Limit } from "@/lib/types";
import { PersonNumber } from "./bits";
import { Icon } from "./icon";
import { LocationInput } from "./location-input";

type Props = {
  person: PersonDraft;
  index: number;
  bias?: LatLon;
  pinActive: boolean;
  saved?: boolean;
  autoFocus?: boolean;
  seed?: string;
  onChange: (p: PersonDraft) => void;
  onPinToggle: () => void;
  onRemove?: () => void;
  onAsk?: () => void;
  onSave?: () => void;
};

export function PersonCard({ person, index, bias, pinActive, saved, autoFocus, seed, onChange, onPinToggle, onRemove, onAsk, onSave }: Props) {
  const t = useTranslations();
  const fallback = t("people.person", { n: index + 1 });
  const name = person.name || fallback;
  return (
    <li className="tb-panel flat mf-person">
      <div className="mf-line1">
        <PersonNumber index={index} />
        <input
          className="tb-input mf-name"
          value={person.name}
          maxLength={MAX_NAME}
          placeholder={fallback}
          aria-label={t("people.name", { name: fallback })}
          onChange={(e) => onChange({ ...person, name: e.target.value })}
          autoComplete="off"
          spellCheck={false}
        />
        {onAsk && !person.point && <button type="button" className="tb-btn sm primary" onClick={onAsk}>{t("ask.button")}</button>}
        {onSave && person.point && person.name.trim() && (
          <button type="button" className="tb-btn sm ghost mf-star" onClick={onSave} aria-label={saved ? t("people.saved", { name }) : t("people.save", { name })} title={saved ? t("people.saved", { name }) : t("people.save", { name })}>
            {saved ? "★" : "☆"}
          </button>
        )}
        {onRemove && <button type="button" className="tb-btn sm ghost danger" onClick={onRemove} aria-label={t("people.remove", { name })} title={t("people.remove", { name })}>×</button>}
      </div>
      <LocationInput
        label={person.label}
        hasPoint={!!person.point}
        personName={name}
        bias={bias}
        pinActive={pinActive}
        autoFocus={autoFocus}
        seed={seed}
        onPick={(label, point) => onChange({ ...person, label, point })}
        onClear={() => onChange({ ...person, label: "", point: null })}
        onPinToggle={onPinToggle}
      />
      <div className="mf-how">
        <div className="tb-seg" role="group" aria-label={t("mode.label")}>
          {MODES.map((m) => (
            <button key={m} type="button" className="tb-btn sm" aria-pressed={person.mode === m} aria-label={t(`mode.${m}`)} title={t(`mode.${m}`)} onClick={() => onChange({ ...person, mode: m })}>
              <Icon name={m} /> <span>{t(`mode.${m}`)}</span>
            </button>
          ))}
        </div>
        <select className="tb-select" aria-label={t("limit.label", { name })} value={person.maxMin ?? ""} onChange={(e) => onChange({ ...person, maxMin: (Number(e.target.value) || null) as Limit | null })}>
          <option value="">{t("limit.none")}</option>
          {LIMITS_MIN.map((l) => <option key={l} value={l}>{t("limit.max", { min: l })}</option>)}
        </select>
      </div>
    </li>
  );
}
