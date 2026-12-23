import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getTranslations } from "next-intl/server";
import { ImageResponse } from "next/og";
import { routing } from "@/i18n/routing";
import { PERSON_COLORS } from "@/lib/ui";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "meetfair";
export const generateStaticParams = () => routing.locales.map((locale) => ({ locale }));

/** Three equal trips ending at the same moment: what the app is for, in one picture. */
const DEMO = [38, 36, 38];
const CELLS = 60;

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "header" });
  const font = await readFile(join(process.cwd(), "assets/departure-mono.otf"));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#eeeeee", color: "#222222", fontFamily: "Departure Mono", padding: 66 }}>
        <div style={{ display: "flex" }}><span style={{ fontSize: 110, lineHeight: 1.1, background: "#cccccc", padding: "0 22px" }}>meetfair</span></div>
        <span style={{ fontSize: 44, lineHeight: 1.3 }}>{t("tagline")}</span>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {DEMO.map((lit, i) => (
            <div key={i} style={{ display: "flex", marginTop: 16 }}>
              {Array.from({ length: CELLS }, (_, k) => (
                <div key={k} style={{ width: 13, height: 33, marginRight: 4.8, background: k >= CELLS - lit ? PERSON_COLORS.light[i] : "#dedede" }} />
              ))}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Departure Mono", data: font, weight: 400, style: "normal" }] },
  );
}
