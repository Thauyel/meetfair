"use client";

import { useTranslations } from "next-intl";
import type { PersonDraft } from "@/lib/share-state";
import type { LatLon } from "@/lib/types";
import { PersonCard } from "./person-card";

/** What a friend sees who was asked for their starting point: one seat, one question, one button. */
export function AskPanel({ person, index, others, bias, pinActive, onChange, onPinToggle, onSend, onSkip }: {
  person: PersonDraft; index: number; others: string[]; bias?: LatLon; pinActive: boolean;
  onChange: (p: PersonDraft) => void; onPinToggle: () => void; onSend: () => void; onSkip: () => void;
}) {
  const t = useTranslations("ask");
  return (
    <>
      <div className="mf-hero">
        <h2><span className="tb-title">{t("title")}</span></h2>
        <p>{others.length ? t("introFrom", { names: others.join(", ") }) : t("intro")}</p>
      </div>
      <ol className="mf-people">
        <PersonCard person={person} index={index} bias={bias} pinActive={pinActive} onChange={onChange} onPinToggle={onPinToggle} />
      </ol>
      <p className="tb-callout">{t("privacy")}</p>
      <div className="mf-go">
        <button type="button" className="tb-btn lg primary" disabled={!person.point} onClick={onSend}>{t("send")}</button>
        <p className="mf-hint"><button type="button" className="tb-btn sm ghost" onClick={onSkip}>{t("skip")}</button></p>
      </div>
    </>
  );
}
