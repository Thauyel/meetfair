import { latLonSchema } from "@/lib/schema";
import { photonSearch } from "@/lib/providers/geocoding";
import { mockPlaces } from "@/lib/providers/mock";
import { allow, clientKey, tooMany } from "@/lib/limit";

/** GET /api/geocode?q=...&lang=en[&lat=..&lon=..] -> Place[] */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 120);
  const lang = (sp.get("lang") ?? "en").slice(0, 5);
  if (q.length < 2) return Response.json([]);
  if (!allow(clientKey(request, "geocode"), 120)) return tooMany();
  const near = latLonSchema.safeParse({ lat: Number(sp.get("lat") ?? NaN), lon: Number(sp.get("lon") ?? NaN) });
  // A tenth of a degree is plenty to prefer the right city, and lets neighbours share a cached answer.
  const coarse = (v: number) => Math.round(v * 10) / 10;
  const bias = near.success ? { lat: coarse(near.data.lat), lon: coarse(near.data.lon) } : undefined;
  try {
    const places = process.env.MOCK_PROVIDERS === "1" ? mockPlaces(q) : await photonSearch(q, lang, bias);
    // Same query, same answer for a day: let the CDN absorb repeats.
    return Response.json(places, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } });
  } catch (e) {
    console.error("geocode failed", e);
    return Response.json({ error: "geocoder_unavailable" }, { status: 502 });
  }
}
