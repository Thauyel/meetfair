/** Public origin of this deployment, for absolute links in metadata. Previews use the production address on purpose. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) || "https://meetfair-mu.vercel.app").replace(/\/+$/, "");
export const SOURCE_URL = "https://github.com/Thauyel/meetfair";
