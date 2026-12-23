import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AppLoader } from "@/components/app-loader";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  // Searches live in the query string; search engines should know one page per language.
  return {
    alternates: {
      canonical: `/${locale}`,
      languages: { ...Object.fromEntries(routing.locales.map((l) => [l, `/${l}`])), "x-default": "/" },
    },
  };
}

export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const about = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "meetfair",
    url: `${SITE_URL}/${locale}`,
    description: t("meta.description"),
    applicationCategory: "TravelApplication",
    operatingSystem: "Any",
    inLanguage: locale,
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: 0, priceCurrency: "EUR" },
  };

  return (
    <div className="mf-app">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(about).replace(/</g, "\\u003c") }} />
      <SiteHeader />
      <main className="mf-main">
        <h1 className="mf-sr">{t("footer.h1")}</h1>
        <AppLoader
          intro={
            <div className="mf-hero">
              <p style={{ margin: 0 }}><span className="tb-title">{t("header.tagline")}</span></p>
              <p>{t("intro")}</p>
            </div>
          }
          footer={<SiteFooter />}
        />
      </main>
    </div>
  );
}
