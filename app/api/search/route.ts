import { allow, clientKey, tooMany } from "@/lib/limit";
import { MOCK, providers } from "@/lib/providers";
import { maxSpreadKm, searchRequestSchema } from "@/lib/schema";
import { runSearch } from "@/lib/search";
import { MAX_SPREAD_KM, type SearchEvent } from "@/lib/types";

// Several public routers in sequence (rate-limited) can take a while.
export const maxDuration = 60;
/** Say so before the platform cuts the connection without a word. */
const HARD_LIMIT_MS = 55_000;

/** Streams the search as NDJSON SearchEvents so the UI can show real progress. */
export async function POST(request: Request) {
  if (!MOCK && !allow(clientKey(request, "search"), 10)) return tooMany();
  const parsed = searchRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ type: "error", code: "bad_request" }, { status: 400 });
  if (maxSpreadKm(parsed.data.people.map((p) => p.point)) > MAX_SPREAD_KM) {
    return Response.json({ type: "error", code: "too_far" }, { status: 422 });
  }

  const gone = new AbortController();
  request.signal.addEventListener("abort", () => gone.abort(), { once: true });
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: SearchEvent) => {
        if (!gone.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      };
      const finish = () => {
        if (gone.signal.aborted) return;
        gone.abort();
        controller.close();
      };
      timer = setTimeout(() => {
        send({ type: "error", code: "timeout" });
        finish();
      }, HARD_LIMIT_MS);
      try {
        for await (const e of runSearch(parsed.data, providers, { signal: gone.signal })) send(e);
      } catch (e) {
        console.error("search failed", e);
        send({ type: "error", code: "internal" });
      }
      clearTimeout(timer);
      finish();
    },
    // The reader left: stop asking volunteer-run servers for an answer nobody will see.
    cancel() {
      clearTimeout(timer);
      gone.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
