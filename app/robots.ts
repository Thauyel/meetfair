import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  // /api/og stays open: chat apps fetch it for link previews.
  return { rules: { userAgent: "*", allow: ["/", "/api/og"], disallow: ["/api/"] }, sitemap: `${SITE_URL}/sitemap.xml` };
}
