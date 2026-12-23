/**
 * Best effort: a sliding window per client and per server instance. It stops a runaway script from draining the
 * volunteer-run services through one instance; on Vercel the real limit for searches is
 * the platform's firewall rule.
 */
const WINDOW_MS = 60_000;
const MAX_CLIENTS = 5000;
const hits = new Map<string, number[]>();

export function allow(key: string, perMinute: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= perMinute) return false;
  recent.push(now);
  hits.delete(key); // re-insert, so the map stays ordered by last use
  hits.set(key, recent);
  if (hits.size > MAX_CLIENTS) hits.delete(hits.keys().next().value as string);
  return true;
}

/** Vercel overwrites x-forwarded-for. Cloudflare only appends to it, so there the client could fake the first entry. */
export function clientKey(request: Request, route: string): string {
  const cloudflare = process.env.VERCEL ? null : request.headers.get("cf-connecting-ip");
  return `${route}:${cloudflare || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"}`;
}

export const tooMany = () => Response.json({ error: "too_many_requests" }, { status: 429, headers: { "Retry-After": "30" } });
