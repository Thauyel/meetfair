import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/site-header";
import { Link } from "@/i18n/navigation";

export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <div className="mf-app">
      <SiteHeader />
      <main className="mf-plan">
        <div>
          <p className="tb-display">404</p>
          <h1 style={{ fontSize: "var(--fs-md)", marginTop: 11 }}>{t("title")}</h1>
        </div>
        <p><Link className="tb-btn primary" href="/">{t("home")}</Link></p>
      </main>
    </div>
  );
}
