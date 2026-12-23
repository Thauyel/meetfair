"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

// public/ui/theme.js (the kit's own script) sets data-theme before first paint and remembers the choice.
type Theme = "auto" | "light" | "dark";
declare global {
  interface Window {
    tbTheme?: { get: () => Theme; set: (t: Theme) => void; isDark: () => boolean };
  }
}

function subscribe(onChange: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  document.documentElement.addEventListener("tb-theme", onChange);
  media.addEventListener("change", onChange);
  return () => {
    document.documentElement.removeEventListener("tb-theme", onChange);
    media.removeEventListener("change", onChange);
  };
}

export const useIsDark = () => useSyncExternalStore(subscribe, () => window.tbTheme?.isDark() ?? matchMedia("(prefers-color-scheme: dark)").matches, () => false);

const NEXT: Record<Theme, Theme> = { auto: "light", light: "dark", dark: "auto" };

export function ThemeButton() {
  const t = useTranslations("header");
  const theme = useSyncExternalStore<Theme>(subscribe, () => window.tbTheme?.get() ?? "auto", () => "auto");
  return (
    <button type="button" className="tb-btn sm" onClick={() => window.tbTheme?.set(NEXT[theme])} aria-label={t("themeNow", { theme: t(theme) })}>
      {t(theme)}
    </button>
  );
}
