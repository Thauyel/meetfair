import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { VoteView } from "@/components/vote-view";
import { Link } from "@/i18n/navigation";
import { decodePoll } from "@/lib/poll";
import { formatDay, formatTime } from "@/lib/time";

type Query = { [key: string]: string | string[] | undefined };
const toParams = (q: Query) => new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));

export async function generateMetadata({ params, searchParams }: PageProps<"/[locale]/vote">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "vote" });
  const poll = decodePoll(toParams(await searchParams));
  const title = t("title"), description = poll?.options.map((o) => o.name).filter(Boolean).join(" · ") || undefined;
  // For the group that has the link, not for search engines.
  return { title, description, robots: { index: false, follow: false }, openGraph: { title, description, siteName: "meetfair", type: "website", locale } };
}

async function Ballot({ searchParams, locale }: { searchParams: Promise<Query>; locale: string }) {
  const t = await getTranslations("vote");
  const query = toParams(await searchParams);
  const poll = decodePoll(query);
  return (
    <>
      <div className="mf-hero">
        <h1><span className="tb-title">{t("title")}</span></h1>
        {poll && <p>{poll.at ? `${formatDay(poll.at, locale, poll.timeZone)}, ${formatTime(poll.at, locale, poll.timeZone)}. ` : ""}{t("intro")}</p>}
      </div>
      {poll ? <VoteView query={query.toString()} /> : (
        <>
          <p className="tb-callout bad">{t("broken")}</p>
          <p><Link className="tb-btn primary" href="/">{t("new")}</Link></p>
        </>
      )}
    </>
  );
}

export default async function VotePage({ params, searchParams }: PageProps<"/[locale]/vote">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="mf-app" style={{ height: "auto" }}>
      <SiteHeader />
      <main className="mf-plan">
        <Suspense fallback={<div className="tb-skel" style={{ height: 264 }} />}>
          <Ballot searchParams={searchParams} locale={locale} />
        </Suspense>
        <SiteFooter />
      </main>
    </div>
  );
}
