import { describe, expect, it, vi } from "vitest";
import { allow } from "../limit";
import { decodeLine, encodeLine } from "../polyline";
import { expandLink, isShortLink } from "./expand";
import { hedge } from "./http";
import { withoutTown } from "./routing";

const later = <T,>(ms: number, v: T) => () => new Promise<T>((r) => setTimeout(() => r(v), ms));
const fails = async () => { throw new Error("down"); };

describe("hedge", () => {
  it("does not bother the second source when the first is quick", async () => {
    const second = vi.fn(later(1, "b"));
    expect(await hedge([later(5, "a"), second], 50)).toBe("a");
    await new Promise((r) => setTimeout(r, 70));
    expect(second).not.toHaveBeenCalled();
  });
  it("lets the second source win when the first is slow", async () => {
    expect(await hedge([later(200, "a"), later(5, "b")], 20)).toBe("b");
  });
  it("moves on at once when the first fails, and fails only when all do", async () => {
    const t = Date.now();
    expect(await hedge([fails, later(1, "b")], 5000)).toBe("b");
    expect(Date.now() - t).toBeLessThan(1000);
    await expect(hedge([fails, fails], 5)).rejects.toThrow("down");
  });
});

describe("expandLink", () => {
  const hops = (map: Record<string, string>) =>
    vi.fn(async (u: URL | RequestInfo) => new Response(null, { status: 302, headers: map[String(u)] ? { location: map[String(u)] } : {} })) as unknown as typeof fetch;

  it("reads coordinates from the target without fetching it", async () => {
    const f = hops({ "https://maps.app.goo.gl/abc": "https://www.google.com/maps/place/X/data=!4m2!3d41.03!4d28.98" });
    expect(await expandLink("https://maps.app.goo.gl/abc", f)).toEqual({ point: { lat: 41.03, lon: 28.98 } });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("falls back to the place name, also behind the consent page", async () => {
    const target = "https://www.google.com/maps/place/Galata+Kulesi/data=!4m2";
    const f = hops({ "https://maps.app.goo.gl/abc": `https://consent.google.com/m?continue=${encodeURIComponent(target)}` });
    expect(await expandLink("https://maps.app.goo.gl/abc", f)).toEqual({ query: "Galata Kulesi" });
  });
  it("never requests a host that is not a map shortener", async () => {
    const f = hops({ "https://maps.app.goo.gl/abc": "http://169.254.169.254/latest/meta-data" });
    expect(await expandLink("https://maps.app.goo.gl/abc", f)).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    for (const bad of ["http://maps.app.goo.gl/x", "https://maps.app.goo.gl:8080/x", "https://evil.com/maps.app.goo.gl", "https://goo.gl/other", "https://u:p@maps.app.goo.gl/x"])
      expect(isShortLink(new URL(bad)), bad).toBe(false);
  });
  it("gives up on endless redirects", async () => {
    const f = hops({ "https://maps.app.goo.gl/a": "https://maps.app.goo.gl/a" });
    expect(await expandLink("https://maps.app.goo.gl/a", f)).toBeNull();
  });
});

it("drops the town from stop names only when every stop has the same one", () => {
  expect(["S+U Zoo (Berlin)", "", "U Nord (Berlin)"].map(withoutTown(["S+U Zoo (Berlin)", "", "U Nord (Berlin)"]))).toEqual(["S+U Zoo", "", "U Nord"]);
  expect(withoutTown(["Bahnhof (Nord)", "Bahnhof (Süd)"])("Bahnhof (Nord)")).toBe("Bahnhof (Nord)");
});

describe("polyline", () => {
  it("round-trips, including negatives and precision 7", () => {
    const pts = [[28.985, 41.0369], [-179.999999, -33.5], [179.123456, 0]];
    expect(decodeLine(encodeLine(pts))).toEqual(pts);
    expect(decodeLine(encodeLine(pts, 7), 7)).toEqual(pts);
  });
  it("decodes the reference example", () => {
    expect(decodeLine("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  });
});

describe("limit", () => {
  it("allows a burst, blocks the rest, and forgets after a minute", () => {
    const t = 1_000_000;
    expect([1, 2, 3].map(() => allow("k", 2, t))).toEqual([true, true, false]);
    expect(allow("other", 2, t)).toBe(true);
    expect(allow("k", 2, t + 60_001)).toBe(true);
  });
});
