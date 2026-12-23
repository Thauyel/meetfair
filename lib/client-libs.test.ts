import { describe, expect, it } from "vitest";
import { directionLinks } from "./directions";
import { googleCalendarLink, toIcs } from "./ics";
import { findLink, parseLocation, placeText } from "./parse-location";
import { decodePlan, encodePlan, leavesAt, type Plan } from "./plan";
import { calledName, decodeRole, decodeState, DEFAULT_STATE, emptyPerson, encodeState, hideExact, isReady, mergeReply, type AppState, type PersonDraft } from "./share-state";
import { MAX_PEOPLE } from "./types";
import { addressOf, factsOf, osmLink, phoneOf, safeUrl } from "./venue";

describe("parseLocation", () => {
  it.each([
    ["41.0369, 28.985", { lat: 41.0369, lon: 28.985 }],
    ["41.0369 28.985", { lat: 41.0369, lon: 28.985 }],
    ["-33.86;151.2", { lat: -33.86, lon: 151.2 }],
    ["geo:41.01,29.02?z=17", { lat: 41.01, lon: 29.02 }],
    ["https://www.google.com/maps/place/X/@41.0,28.9,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d41.0369!4d28.985", { lat: 41.0369, lon: 28.985 }],
    ["https://www.google.com/maps/@41.04,28.99,15z", { lat: 41.04, lon: 28.99 }],
    ["https://www.google.com/maps/search/?api=1&query=41.03%2C28.98", { lat: 41.03, lon: 28.98 }],
    ["https://maps.apple.com/?ll=41.05,29.01&q=Pin", { lat: 41.05, lon: 29.01 }],
    ["https://www.openstreetmap.org/?mlat=41.02&mlon=28.97#map=16/41.02/28.97", { lat: 41.02, lon: 28.97 }],
    ["https://www.openstreetmap.org/#map=16/41.025/28.975", { lat: 41.025, lon: 28.975 }],
  ])("reads %s", (input, expected) => {
    expect(parseLocation(input)).toEqual(expected);
  });

  it.each(["Kadıköy", "https://maps.app.goo.gl/abc123", "95, 10", "41.0", ""])("rejects %s", (input) => {
    expect(parseLocation(input)).toBeNull();
  });
});

const person = (p: Partial<PersonDraft>): PersonDraft => ({ ...emptyPerson(), ...p });

describe("share state", () => {
  const full: AppState = {
    people: [
      person({ name: "Ayşe", label: "home, 2|x 100%", mode: "walk", point: { lat: 41.03691, lon: 28.985 }, maxMin: 30 }),
      person({ mode: "car" }),
      person({ name: "Bob, Jr", mode: "transit", point: { lat: -33.8, lon: 151.2 } }),
    ],
    categories: ["cafe", "bar"],
    text: "sushi",
    filters: ["open", "wheelchair"],
    time: "2026-10-20T19:30",
    sort: "equal",
  };

  it("round-trips a full search", () => {
    expect(decodeState(encodeState(full))).toEqual(full);
  });

  it("opens links made before names and limits existed", () => {
    const s = decodeState("p=41.03690%2C28.98500%2Ctransit%2CTaksim%7C41.05690%2C29.01500%2Ccar%2COffice&c=cafe&s=total");
    expect(s.people).toEqual([
      person({ label: "Taksim", point: { lat: 41.0369, lon: 28.985 } }),
      person({ label: "Office", mode: "car", point: { lat: 41.0569, lon: 29.015 } }),
    ]);
    expect(s.sort).toBe("total");
  });

  it("falls back to defaults on garbage", () => {
    const s = decodeState("p=999,999,boat,%E0%A4%A|x&c=cafe,nope,cafe&t=2026-02-31T10:00&s=weird");
    expect(s.people).toHaveLength(2);
    expect(s.people[0]).toEqual(emptyPerson());
    expect(s.categories).toEqual(["cafe"]);
    expect(s.time).toBe("");
    expect(s.sort).toBe("fair");
    expect(decodeState("")).toEqual(DEFAULT_STATE);
  });

  it("caps people and keeps an explicit empty category list", () => {
    const p = Array.from({ length: 12 }, () => "1,2,walk,").join("|");
    const s = decodeState(`p=${encodeURIComponent(p)}&c=`);
    expect(s.people).toHaveLength(MAX_PEOPLE);
    expect(s.categories).toEqual([]);
    expect(decodeState(encodeState(s)).categories).toEqual([]);
  });

  it("knows when a search can start", () => {
    expect(isReady(full)).toBe(false); // person 2 has no place
    const placed = { ...full, people: [full.people[0], full.people[2]] };
    expect(isReady(placed)).toBe(true);
    expect(isReady({ ...placed, categories: [], text: " " })).toBe(false);
  });

  it("hides exact starting points", () => {
    const hidden = hideExact(full.people[0]);
    expect(hidden).toMatchObject({ name: "Ayşe", label: "", point: { lat: 41.04, lon: 28.99 } });
  });
});

describe("asking a friend", () => {
  const at = { lat: 41, lon: 29 };
  const base = (people: PersonDraft[]): AppState => ({ ...DEFAULT_STATE, people });

  it("reads the role from a link, and ignores nonsense", () => {
    expect(decodeRole("g=abc123xy&ask=1")).toEqual({ ask: 1, reply: null, group: "abc123xy" });
    expect(decodeRole("g=<script>&ask=99&reply=-1")).toEqual({ ask: null, reply: null, group: "" });
  });

  it("merges two answers in any order without losing either", () => {
    const mine = base([person({ name: "Me", point: at }), person({ name: "Ada" }), person({})]);
    // Both friends answered the same original link, so each answer lacks the other's.
    const ada = base([mine.people[0], person({ name: "Ada", label: "Mill", point: at }), person({})]);
    const bob = base([mine.people[0], person({ name: "Ada" }), person({ name: "Bob", label: "Port", point: at })]);
    const merged = mergeReply(mergeReply(mine, bob, 2), ada, 1);
    expect(merged.people.map((p) => [p.name, p.label])).toEqual([["Me", ""], ["Ada", "Mill"], ["Bob", "Port"]]);
  });

  it("takes the same answer twice, or a corrected one, as one person", () => {
    const mine = base([person({ name: "Me", point: at }), person({ name: "Ada" }), person({})]);
    const first = base([mine.people[0], person({ name: "Ada", label: "Mill", point: at }), person({})]);
    const later = base([mine.people[0], person({ name: "Ada", label: "Port", point: { lat: 41.1, lon: 29 } }), person({})]);
    const merged = [first, first, later].reduce((m, r) => mergeReply(m, r, 1), mine);
    expect(merged.people.map((p) => p.label)).toEqual(["", "Port", ""]);
    // Without a name, the same place is the same answer.
    const nameless = base([person({ point: at }), person({ point: { lat: 41.2, lon: 29 } })]);
    expect(mergeReply(mergeReply(base([person({ point: at }), person({})]), nameless, 1), nameless, 1).people).toHaveLength(2);
  });

  it("never overwrites somebody who is already placed", () => {
    const mine = base([person({ name: "Me", point: at }), person({ name: "Cem", label: "Hill", point: at })]);
    const merged = mergeReply(mine, base([person({}), person({ name: "Ada", label: "Mill", point: at })]), 1);
    expect(merged.people.map((p) => p.label)).toEqual(["", "Hill", "Mill"]);
  });
});

describe("plan", () => {
  const plan: Plan = {
    name: "Café \"Ö\" & Söhne", category: "cafe", point: { lat: 52.5, lon: 13.4 }, address: "Mock Street 12, 10115 Berlin",
    at: new Date("2026-12-24T18:00:00.000Z"), timeZone: "Europe/Berlin", note: "table under Ayşe",
    people: [
      { ...person({ name: "Ada", mode: "car", point: { lat: 52.51, lon: 13.3 } }), seconds: 1320, estimated: false },
      { ...person({ name: "Bob", point: { lat: 52.48, lon: 13.43 } }), seconds: 1200, estimated: true },
    ],
  };
  it("round-trips through the link", () => {
    expect(decodePlan(encodePlan(plan))).toEqual(plan);
  });
  it("keeps an address out of the name, so hiding it really hides it", () => {
    const home = person({ label: "Hauptstraße 12, Berlin", point: { lat: 52.5123, lon: 13.4 } });
    expect(calledName(home)).toBe("Hauptstraße 12");
    const link = encodePlan({ ...plan, people: plan.people.map((p) => ({ ...p, ...hideExact(home) })) });
    expect(decodeURIComponent(link)).not.toMatch(/Haupt|52\.5123/);
  });
  it("rejects damaged links instead of showing half a plan", () => {
    for (const [k, v] of [["v", "x"], ["v", "99,1"], ["t", "soon"], ["z", "Mars/Base"], ["d", "22"], ["p", ""]]) {
      const sp = new URLSearchParams(encodePlan(plan));
      sp.set(k, v);
      expect(decodePlan(sp), `${k}=${v}`).toBeNull();
    }
  });
  it("works back to leaving times", () => {
    expect(leavesAt(plan.at, 1320).toISOString()).toBe("2026-12-24T17:38:00.000Z");
  });
});

describe("calendar", () => {
  const event = { title: "Meet; at, X", place: "X", description: "one\ntwo", url: "https://e.x/plan?a=1", start: new Date("2026-12-24T18:00:00Z"), minutes: 120, alarmMin: 27 };
  it("escapes text and sets a reminder", () => {
    const ics = toIcs(event, new Date("2026-12-23T00:00:00Z"));
    expect(ics).toContain("SUMMARY:Meet\\; at\\, X\r\n");
    expect(ics).toContain("DESCRIPTION:one\\ntwo\r\n");
    expect(ics).toContain("DTSTART:20261224T180000Z\r\nDTEND:20261224T200000Z");
    expect(ics).toContain("TRIGGER:-PT27M");
  });
  it("folds long lines at 75 octets without cutting characters", () => {
    const ics = toIcs({ ...event, title: "ğ".repeat(120) });
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, "")).toContain("ğ".repeat(120));
  });
  it("builds a Google Calendar link", () => {
    expect(new URL(googleCalendarLink(event)).searchParams.get("dates")).toBe("20261224T180000Z/20261224T200000Z");
  });
});

describe("venue details", () => {
  it("only lets web links through", () => {
    expect(safeUrl("example.org/menu")).toBe("https://example.org/menu");
    expect(safeUrl("http://example.org; https://b.org")).toBe("http://example.org/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "https://user:pw@evil.org", "notaurl", "", undefined]) expect(safeUrl(bad), String(bad)).toBeNull();
  });
  it("reads phone, address and facts", () => {
    expect(phoneOf({ phone: "+49 30 1234; +49 30 99" })).toEqual({ text: "+49 30 1234", href: "tel:+49301234" });
    expect(phoneOf({ phone: "call us" })).toBeNull();
    expect(addressOf({ "addr:street": "Rue X", "addr:housenumber": "3", "addr:city": "Paris" })).toBe("Rue X 3, Paris");
    expect(factsOf({ wheelchair: "limited", dog: "leashed", outdoor_seating: "no" })).toEqual(["wheelchairLimited", "dogs"]);
    expect(osmLink("w42")).toBe("https://www.openstreetmap.org/way/42");
  });
});

describe("directions", () => {
  it("builds per-mode links", () => {
    const l = directionLinks({ lat: 41, lon: 29 }, { lat: 41.1, lon: 29.1 }, "transit");
    expect(l.google).toContain("travelmode=transit");
    expect(l.apple).toContain("dirflg=r");
    expect(l.osm).toBeNull();
    const b = directionLinks({ lat: 41, lon: 29 }, { lat: 41.1, lon: 29.1 }, "bike");
    expect(b.apple).not.toContain("dirflg");
    expect(b.osm).toContain("fossgis_osrm_bike");
  });
});

describe("shared text", () => {
  it("finds the link and the place it names", () => {
    expect(findLink("Galata Kulesi\nhttps://maps.app.goo.gl/AbC123")).toBe("https://maps.app.goo.gl/AbC123");
    expect(findLink("no link here")).toBeNull();
    expect(placeText("https://www.google.com/maps/place/Galata+Kulesi/")).toBe("Galata Kulesi");
    expect(placeText("https://maps.apple.com/?q=Louvre")).toBe("Louvre");
    expect(placeText("https://maps.app.goo.gl/AbC123")).toBeNull();
  });
  it("survives a stray percent sign", () => {
    expect(parseLocation("https://www.google.com/maps/@41.04,28.99,15z?x=100%")).toEqual({ lat: 41.04, lon: 28.99 });
  });
});
