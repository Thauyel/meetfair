import type { Venue } from "./types";

/** OSM tags are free text written by anyone: only http(s) links and plain phone numbers get through. */
export function safeUrl(raw: string | undefined): string | null {
  const text = raw?.split(";")[0].trim();
  if (!text) return null;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(full)) return null;
  const u = new URL(full);
  return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") && !u.username ? u.href : null;
}

export function phoneOf(tags: Venue["tags"]): { text: string; href: string } | null {
  const text = (tags.phone ?? tags["contact:phone"] ?? "").split(/[;,]/)[0].trim();
  const digits = text.replace(/[^\d+]/g, "");
  return /^\+?\d{4,16}$/.test(digits) ? { text, href: `tel:${digits}` } : null;
}

export const websiteOf = (tags: Venue["tags"]) => safeUrl(tags.website ?? tags["contact:website"] ?? tags.url);
export const menuOf = (tags: Venue["tags"]) => safeUrl(tags["website:menu"] ?? (/^https?:/i.test(tags.menu ?? "") ? tags.menu : undefined));

export function addressOf(tags: Venue["tags"]): string {
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
  const town = [tags["addr:postcode"], tags["addr:city"] ?? tags["addr:suburb"]].filter(Boolean).join(" ");
  return [street, town].filter(Boolean).join(", ");
}

export const cuisinesOf = (tags: Venue["tags"]): string[] =>
  (tags.cuisine ?? "").split(/[;,]/).map((c) => c.trim().replace(/_/g, " ")).filter(Boolean).slice(0, 3);

export const FACTS = ["wheelchair", "wheelchairLimited", "wheelchairNo", "outdoor", "wifi", "dogs", "vegetarian", "vegan", "halal", "glutenFree", "takeaway", "reservation", "fee"] as const;
export type Fact = (typeof FACTS)[number];

/** What the tags say, as message keys. Silence means "unknown", never "no". */
export function factsOf(tags: Venue["tags"]): Fact[] {
  const yes = (v: string | undefined, extra = "") => new RegExp(`^(yes|only|designated${extra})$`).test(v ?? "");
  const facts: [Fact, boolean][] = [
    ["wheelchair", yes(tags.wheelchair)],
    ["wheelchairLimited", tags.wheelchair === "limited"],
    ["wheelchairNo", tags.wheelchair === "no"],
    ["outdoor", yes(tags.outdoor_seating, "|terrace|garden|sidewalk|street|patio")],
    ["wifi", /^(wlan|wifi|yes)$/.test(tags.internet_access ?? "")],
    ["dogs", yes(tags.dog, "|leashed|outside")],
    ["vegetarian", yes(tags["diet:vegetarian"])],
    ["vegan", yes(tags["diet:vegan"], "|limited")],
    ["halal", yes(tags["diet:halal"])],
    ["glutenFree", yes(tags["diet:gluten_free"], "|limited")],
    ["takeaway", yes(tags.takeaway)],
    ["reservation", /^(required|recommended)$/.test(tags.reservation ?? "")],
    ["fee", tags.fee === "yes"],
  ];
  return facts.filter(([, on]) => on).map(([f]) => f);
}

const OSM_TYPE: Record<string, string> = { n: "node", w: "way", r: "relation" };
export function osmLink(id: string): string | null {
  const m = /^([nwr])(\d+)$/.exec(id);
  return m ? `https://www.openstreetmap.org/${OSM_TYPE[m[1]]}/${m[2]}` : null;
}
