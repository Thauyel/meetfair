"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("results");
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mf-plan" role="alert">
      <h1><span className="tb-title">{t("failed")}</span></h1>
      <p className="tb-callout bad">{t("error.internal")}</p>
      <p className="mf-actions">
        <button type="button" className="tb-btn primary" onClick={retry}>{t("retry")}</button>
        {/* The search in the address may be what breaks the page: starting clean must always be possible. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="tb-btn" href="/">{t("startOver")}</a>
      </p>
    </main>
  );
}
