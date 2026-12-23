import font from "@/assets/departure-mono.otf";

/** Bundled, not read from disk: Cloudflare Workers have no project files at runtime. */
export const OG_FONTS = [{ name: "Departure Mono", data: Buffer.from(font), weight: 400 as const, style: "normal" as const }];

/** The image renderer cannot shape Arabic and throws: those pictures are in English. */
export const imageLocale = (locale: string): string => (locale === "ar" ? "en" : locale);
