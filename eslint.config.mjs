import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    ".open-next/**",
    ".wrangler/**",
    "build/**",
    "next-env.d.ts",
    // Generated / copied files
    "public/maplibre-gl-worker.mjs",
    "public/mapbox-gl-rtl-text.js",
    // The vendored UI kit is kept exactly as published
    "public/ui/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
