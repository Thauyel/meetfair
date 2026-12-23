import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PlanView } from "@/components/plan-view";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Link } from "@/i18n/navigation";
import { decodePlan, leavesAt } from "@/lib/plan";
import { calledName } from "@/lib/share-state";
import { formatDay, formatTime } from "@/lib/time";

type Query = { [key: string]: string | string[] | undefined };
const toParams = (q: Query) => new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/plan">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "plan" });
  const query = toParams(await searchParams);
  const plan = decodePlan(query);
  // A plan is for the people who have the link, not for search engines.
  const robots = { index: false, follow: false };
  if (!plan) return { title: t("title"), robots };
  const title = `${plan.name} · ${formatDay(plan.at, locale, plan.timeZone)} ${formatTime(plan.at, locale, plan.timeZone)}`;
  const description = plan.people.map((p, i) => t("leavesAt", { name: calledName(p) || t("person", { n: i + 1 }), time: formatTime(leavesAt(plan.at, p.seconds), locale, plan.timeZone) })).join(" · ");
  const image = { url: `/api/og?${new URLSearchParams([...query, ["l", locale]])}`, width: 1200, height: 630, alt: title };
  return { title, description, robots, openGraph: { title, description, images: [image], siteName: "meetfair", type: "website", locale }, twitter: { card: "summary_large_image", images: [image] } };
}

async function Ticket({ searchParams, locale }: { searchParams: Promise<Query>; locale: string }) {
  const t = await getTranslations();
  const query = toParams(await searchParams);
  const plan = decodePlan(query);
  if (!plan) {
    return (
      <div className="tb-stack">
        <h1><span className="tb-title">{t("plan.title")}</span></h1>
        <p className="tb-callout bad">{t("plan.broken")}</p>
        <p><Link className="tb-btn primary" href="/">{t("plan.new")}</Link></p>
      </div>
    );
  }
  return (
    <>
      <section className="tb-panel solid tb-notch mf-ticket" style={{ "--notch": "33px", background: "var(--title-bg)" } as React.CSSProperties}>
        <span className="tb-label">{t("plan.title")}</span>
        <h1 className="place">{plan.name}</h1>
        {/* "Place" says nothing; a category only when there is one, and not twice for places named after theirs. */}
        <p>{[plan.category !== "other" && plan.name !== t(`category.${plan.category}`) && t(`category.${plan.category}`), plan.address].filter(Boolean).join(" · ")}</p>
        <div className="when">
          <time className="clock tb-num" dateTime={plan.at.toISOString()}>{formatTime(plan.at, locale, plan.timeZone)}</time>
          <span style={{ fontSize: "var(--fs-md)" }}>{formatDay(plan.at, locale, plan.timeZone)}<br /><span className="tb-xs">{plan.timeZone.replace(/_/g, " ")}</span></span>
        </div>
      </section>
      <PlanView query={query.toString()} />
    </>
  );
}

export default async function PlanPage({ params, searchParams }: PageProps<"/[locale]/plan">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="mf-app" style={{ height: "auto" }}>
      <SiteHeader />
      <main className="mf-plan">
        <Suspense fallback={<div className="tb-skel" style={{ height: 264 }} />}>
          <Ticket searchParams={searchParams} locale={locale} />
        </Suspense>
        <SiteFooter />
      </main>
    </div>
  );
}
