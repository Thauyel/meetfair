import type { z } from "zod";
import { SITE_URL } from "../site";

// Public OSM services require a User-Agent that identifies the app. The app, not whoever runs it: the site is anonymous.
export const USER_AGENT = `meetfair/2.0 (+${SITE_URL})`;

export class ProviderError extends Error {
  constructor(public provider: string, message: string) {
    super(`${provider}: ${message}`);
  }
}

/** Provider base URL, overridable per deployment (self-hosted servers, mirrors). No trailing slash. */
export const endpoint = (name: string, fallback: string): string => (process.env[name]?.trim() || fallback).replace(/\/+$/, "");

// shortcut: per-instance spacing only; serverless instances do not share it. Upgrade to a shared limiter (KV) if traffic grows.
const nextSlot = new Map<string, number>();
/** Longer queues than this mean the answer would come after the user gave up: fail now and let the caller estimate. */
const MAX_QUEUE_MS = 20_000;

/** Space calls to one provider at least `gapMs` apart (start times). */
export async function waitTurn(key: string, gapMs: number): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(key) ?? 0);
  if (slot - now > MAX_QUEUE_MS) throw new ProviderError(key, "queue too long");
  nextSlot.set(key, slot + gapMs);
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

type Options = {
  provider: string;
  gapMs: number;
  timeoutMs?: number;
  method?: "GET" | "POST";
  body?: BodyInit;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

/** Busy, not broken: worth one more try after a pause. */
const RETRY_STATUS = new Set([429, 502, 503]);
/** 504 can mean both: "come back in a moment" when it is immediate, or that the work itself takes too long. */
const QUICK_REFUSAL_MS = 3000;

export async function fetchJson<S extends z.ZodType>(url: string, schema: S, o: Options): Promise<z.infer<S>> {
  for (let attempt = 0; ; attempt++) {
    await waitTurn(o.provider, o.gapMs);
    // From here, not from before the queue: waiting for a turn says nothing about how healthy the provider is.
    const timeout = AbortSignal.timeout(o.timeoutMs ?? 12_000);
    const signal = o.signal ? AbortSignal.any([timeout, o.signal]) : timeout;
    const asked = Date.now();
    let res: Response;
    try {
      res = await fetch(url, {
        method: o.method ?? "GET",
        body: o.body,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...o.headers },
        signal,
        cache: "no-store",
      });
    } catch (e) {
      throw new ProviderError(o.provider, e instanceof Error ? e.message : "network error");
    }
    const busy = RETRY_STATUS.has(res.status) || (res.status === 504 && Date.now() - asked < QUICK_REFUSAL_MS);
    if (attempt === 0 && busy && !signal.aborted) {
      await res.body?.cancel();
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }
    if (!res.ok) throw new ProviderError(o.provider, `HTTP ${res.status}`);
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new ProviderError(o.provider, "unexpected response");
    return parsed.data;
  }
}

/**
 * Ask the first source; if it has not answered after `afterMs`, or fails, ask the next one as well.
 * The first good answer wins and the others are cancelled.
 */
export async function hedge<T>(sources: ((signal: AbortSignal) => Promise<T>)[], afterMs: number): Promise<T> {
  const ctl = new AbortController();
  const timers: ReturnType<typeof setTimeout>[] = [];
  try {
    return await new Promise<T>((resolve, reject) => {
      let started = 0, failed = 0;
      const next = () => {
        if (started >= sources.length || ctl.signal.aborted) return;
        const mine = started++;
        timers.push(setTimeout(() => started === mine + 1 && next(), afterMs));
        sources[mine](ctl.signal).then(resolve, (e) => {
          if (++failed === sources.length) reject(e);
          else if (started === failed) next();
        });
      };
      next();
    });
  } finally {
    timers.forEach(clearTimeout);
    ctl.abort();
  }
}
