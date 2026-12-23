import { parseLocation, placeText } from "../parse-location";
import type { LatLon } from "../types";
import { USER_AGENT } from "./http";

/** Only these are ever requested, only over https, and only their Location header is read. */
const SHORTENERS = new Set(["maps.app.goo.gl", "goo.gl", "osm.org", "www.osm.org"]);
const MAX_HOPS = 4;

export function isShortLink(url: URL): boolean {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  if (url.hostname === "goo.gl") return url.pathname.startsWith("/maps/");
  if (url.hostname.endsWith("osm.org")) return SHORTENERS.has(url.hostname) && url.pathname.startsWith("/go/");
  return SHORTENERS.has(url.hostname);
}

export type Expanded = { point: LatLon } | { query: string };

/** Follows a map short link until its target says where it points. null = it does not. */
export async function expandLink(link: string, fetcher: typeof fetch = fetch): Promise<Expanded | null> {
  let next = link;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (!URL.canParse(next)) return null;
    const url = new URL(next);
    if (hop > 0) {
      // Visitors from the EU are sent through a consent page that carries the real address.
      const target = url.hostname === "consent.google.com" ? (url.searchParams.get("continue") ?? next) : next;
      const point = parseLocation(target);
      if (point) return { point };
      const query = placeText(target);
      if (query) return { query };
    }
    if (!isShortLink(url)) return null;
    const res = await fetcher(url, { redirect: "manual", headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(6000), cache: "no-store" });
    await res.body?.cancel();
    const location = res.headers.get("location");
    if (!location || !URL.canParse(location, url)) return null;
    next = new URL(location, url).href;
  }
  return null;
}
