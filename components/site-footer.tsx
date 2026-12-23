import { getTranslations } from "next-intl/server";

const SOURCES = [
  ["© OpenStreetMap", "https://www.openstreetmap.org/copyright"],
  ["OpenFreeMap", "https://openfreemap.org"],
  ["FOSSGIS Valhalla", "https://valhalla.openstreetmap.de"],
  ["Transitous", "https://transitous.org/sources"],
  ["Photon", "https://photon.komoot.io"],
  ["Nominatim", "https://nominatim.org"],
];

export async function SiteFooter() {
  const t = await getTranslations("footer");
  return (
    <footer className="mf-foot">
      <p>{t("privacy")}</p>
      <p>
        {t("data")}: {SOURCES.map(([name, href], i) => <span key={href}>{i > 0 && " · "}<a href={href} target="_blank" rel="noopener noreferrer">{name}</a></span>)}
      </p>
      <p>Departure Mono (SIL OFL)</p>
    </footer>
  );
}
