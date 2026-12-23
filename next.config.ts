import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const isDev = process.env.NODE_ENV === "development";
// Set while OpenNext builds for Cloudflare. It cannot resume partly prerendered pages yet, so there they are rendered whole:
// https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
const openNext = !!process.env.NEXT_PRIVATE_STANDALONE;
const TILES = "https://tiles.openfreemap.org";

// Pages are prerendered, so there is no per-request nonce for Next's inline scripts. What the policy does guarantee:
// no script, style, font or request goes anywhere but here and to the map tiles.
const csp = [
  "default-src 'self'",
  // wasm: text shaping for Arabic and Hebrew map labels
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${TILES}`,
  "font-src 'self'",
  `connect-src 'self' ${TILES}${isDev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: !openNext,
  partialPrefetching: !openNext,
  poweredByHeader: false,
  experimental: { globalNotFound: true, ...(openNext && { useCache: true }) },
  turbopack: { rules: { "*.otf": { type: "bytes" } } },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
        ],
      },
      // The map's worker shapes Arabic and Hebrew labels with a plugin it evaluates itself. A worker has its own policy,
      // so the exception stays there: no page, no cookies, and nothing to reach but the tiles.
      { source: "/maplibre-gl-worker.mjs", headers: [{ key: "Content-Security-Policy", value: `default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self' ${TILES}` }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default createNextIntlPlugin()(nextConfig);
