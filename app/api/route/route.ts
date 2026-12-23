import { z } from "zod";
import { haversine, roundCoord } from "@/lib/geo";
import { allow, clientKey, tooMany } from "@/lib/limit";
import { getRoute } from "@/lib/providers";
import { latLonSchema } from "@/lib/schema";
import { MAX_SPREAD_KM, MODES } from "@/lib/types";

export const maxDuration = 30;

const querySchema = z.object({ from: latLonSchema, to: latLonSchema, mode: z.enum(MODES), at: z.iso.datetime({ offset: true }) });

const point = (v: string | null) => {
  const [lat, lon] = (v ?? "").split(",");
  return { lat: lat ? Number(lat) : NaN, lon: lon ? Number(lon) : NaN };
};

/** GET /api/route?from=lat,lon&to=lat,lon&mode=transit&at=ISO -> Route. `at` is when to arrive. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({ from: point(sp.get("from")), to: point(sp.get("to")), mode: sp.get("mode"), at: sp.get("at") });
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const { from, to, mode, at } = parsed.data;
  if (haversine(from, to) > MAX_SPREAD_KM * 1000) return Response.json({ error: "too_far" }, { status: 422 });
  // Eight people comparing places ask for eight routes each time, often from one shared address.
  if (!allow(clientKey(request, "route"), 240)) return tooMany();
  try {
    const route = await getRoute(from, { lat: roundCoord(to.lat * 10) / 10, lon: roundCoord(to.lon * 10) / 10 }, mode, at);
    const keep = mode === "transit" ? 600 : 86_400;
    return Response.json(route, { headers: { "Cache-Control": `public, s-maxage=${keep}, stale-while-revalidate=${keep}` } });
  } catch {
    return Response.json({ error: "no_route" }, { status: 502 });
  }
}
