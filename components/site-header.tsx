"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { LOCALE_NAMES, routing, type Locale } from "@/i18n/routing";
import { navigation } from "@/lib/leaving";
import { ThemeButton } from "./theme";

export function SiteHeader() {
  const t = useTranslations("header");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  // The search lives in the query string: keep it when the language changes.
  const switchLocale = (l: Locale) => {
    navigation.leaving = true;
    router.replace({ pathname, query: Object.fromEntries(new URLSearchParams(window.location.search)) }, { locale: l });
  };

  return (
    <header className="tb-head mf-head">
      <div className="tb-crumb mf-crumb-home">
        <a href="https://thauyel.com/list/">thauyel</a>
        <span className="sep" aria-hidden="true">/</span>
        {/* A full load on purpose: the app keeps its state in the URL, and this starts over. */}
        <a href={`/${locale}`} style={{ color: "var(--fg)" }}><span className="app">meetfair</span></a>
      </div>
      <div className="tb-head-meta">
        <select className="tb-select" aria-label={t("language")} value={locale} onChange={(e) => switchLocale(e.target.value as Locale)}>
          {routing.locales.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
        </select>
        <ThemeButton />
      </div>
    </header>
  );
}
