import { allow, clientKey, tooMany } from "@/lib/limit";
import { expandLink, isShortLink } from "@/lib/providers/expand";

/** GET /api/expand?url=https://maps.app.goo.gl/... -> { point } or { query } */
export async function GET(request: Request) {
  const link = (new URL(request.url).searchParams.get("url") ?? "").slice(0, 500);
  if (!URL.canParse(link) || !isShortLink(new URL(link))) return Response.json({ error: "bad_request" }, { status: 400 });
  if (!allow(clientKey(request, "expand"), 20)) return tooMany();
  try {
    const found = await expandLink(link);
    if (!found) return Response.json({ error: "unreadable" }, { status: 404 });
    return Response.json(found, { headers: { "Cache-Control": "public, s-maxage=86400" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 502 });
  }
}
