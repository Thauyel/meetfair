import { roundCoord } from "@/lib/geo";
import { reverseGeocode } from "@/lib/providers/geocoding";
import { allow, clientKey, tooMany } from "@/lib/limit";
import { latLonSchema } from "@/lib/schema";

/** GET /api/reverse?lat=..&lon=..&lang=en[&area=1] -> Place. `area` names the neighbourhood, not the address. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const parsed = latLonSchema.safeParse({ lat: Number(sp.get("lat") ?? NaN), lon: Number(sp.get("lon") ?? NaN) });
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  if (!allow(clientKey(request, "reverse"), 60)) return tooMany();
  const area = sp.get("area") === "1";
  const point = { lat: roundCoord(parsed.data.lat), lon: roundCoord(parsed.data.lon) };
  const lang = (sp.get("lang") ?? "en").slice(0, 5);
  try {
    const place =
      process.env.MOCK_PROVIDERS === "1"
        ? { label: area ? "Mock Quarter" : `${point.lat.toFixed(3)}, ${point.lon.toFixed(3)}`, detail: "Mock City", point }
        : await reverseGeocode(point, lang, area);
    return Response.json(place, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } });
  } catch {
    return Response.json({ error: "geocoder_unavailable" }, { status: 502 });
  }
}
