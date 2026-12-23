import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { ImageResponse } from "next/og";
import { routing } from "@/i18n/routing";
import { allow, clientKey, tooMany } from "@/lib/limit";
import { decodePlan, leavesAt } from "@/lib/plan";
import { calledName } from "@/lib/share-state";
import { formatDay, formatTime } from "@/lib/time";
import { PERSON_COLORS } from "@/lib/ui";

const font = readFile(join(process.cwd(), "assets/departure-mono.otf"));
const INK = { bg: "#eeeeee", slab: "#cccccc", fg: "#222222", dim: "#63634f", empty: "#dedede", amber: "#ffa133" };
const CELLS = 44;

/** GET /api/og?<plan>&l=en -> the picture chat apps show for a plan link: place, time and the arrival lines. */
export async function GET(request: Request) {
  if (!allow(clientKey(request, "og"), 60)) return tooMany();
  const query = new URL(request.url).searchParams;
  const plan = decodePlan(query);
  if (!plan) return Response.json({ error: "bad_request" }, { status: 400 });
  const l = query.get("l");
  const locale = hasLocale(routing.locales, l) ? l : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: "plan" });
  const longest = Math.max(...plan.people.map((p) => p.seconds));
  const name = plan.name.length > 44 ? `${plan.name.slice(0, 43)}…` : plan.name;
  const rowHeight = plan.people.length > 5 ? 34 : 48;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK.bg, color: INK.fg, fontFamily: "Departure Mono", padding: 44 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: INK.dim }}>
          <span>meetfair</span>
          <span>{formatDay(plan.at, locale, plan.timeZone)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 22, background: INK.slab, padding: "22px 33px" }}>
          <span style={{ fontSize: name.length > 22 ? 44 : 55, maxWidth: 720, lineHeight: 1.15 }}>{name}</span>
          <span style={{ fontSize: 88, background: INK.amber, padding: "0 16px" }}>{formatTime(plan.at, locale, plan.timeZone)}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", marginTop: 11 }}>
          {plan.people.map((p, i) => {
            const lit = Math.max(1, Math.round((p.seconds / longest) * CELLS));
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", height: rowHeight, fontSize: rowHeight > 40 ? 27.5 : 22 }}>
                <span style={{ width: 268, overflow: "hidden", whiteSpace: "nowrap" }}>{(calledName(p) || t("person", { n: i + 1 })).slice(0, 15)}</span>
                <span style={{ width: 176, whiteSpace: "nowrap" }}>{formatTime(leavesAt(plan.at, p.seconds), locale, plan.timeZone)}</span>
                <div style={{ display: "flex", flex: 1, justifyContent: "flex-end" }}>
                  {Array.from({ length: CELLS }, (_, k) => (
                    <div key={k} style={{ width: 11, height: 20, marginLeft: 4, background: k >= CELLS - lit ? PERSON_COLORS.light[i] : INK.empty }} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: INK.dim }}>
          <span>{t("leaves")}</span>
          <span>{t("everyoneThere")}</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [{ name: "Departure Mono", data: await font, weight: 400, style: "normal" }],
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=604800" },
    },
  );
}
