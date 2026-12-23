import { afterEach, describe, expect, it, vi } from "vitest";
import { allow, clientKey } from "../limit";
import { decodeLine, encodeLine } from "../polyline";
import { expandLink, isShortLink } from "./expand";
import { fetchJson, hedge } from "./http";
import { overpassVenues, withoutTown } from "./routing";
import { z } from "zod";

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

describe("providers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("waiting for a turn does not use up the time to answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
      await new Promise((r) => setTimeout(r, 20));
      init.signal?.throwIfAborted();
      return Response.json(1);
    }));
    const ask = () => fetchJson("https://x.test", z.number(), { provider: "queue-test", gapMs: 60, timeoutMs: 100 });
    // The fourth starts after 180 ms, longer than its own time limit.
    expect(await Promise.all([ask(), ask(), ask(), ask()])).toEqual([1, 1, 1, 1]);
  });

  it("tries a busy provider once more, but not one that is down", async () => {
    const answers = (...status: number[]) => {
      const f = vi.fn(async () => (status.length > 1 ? new Response(null, { status: status.shift() }) : status[0] === 200 ? Response.json(1) : new Response(null, { status: status[0] })));
      vi.stubGlobal("fetch", f);
      return f;
    };
    const ask = () => fetchJson("https://x.test", z.number(), { provider: "retry-test", gapMs: 0 });
    answers(504, 200);
    expect(await ask()).toBe(1);
    const always = answers(503);
    await expect(ask()).rejects.toThrow("503");
    expect(always).toHaveBeenCalledTimes(2);
    const broken = answers(500);
    await expect(ask()).rejects.toThrow("500");
    expect(broken).toHaveBeenCalledTimes(1);
  });

  it("an Overpass that ran out of time is not an empty city", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 3 seconds.' })));
    await expect(overpassVenues({ boxes: [[28.9, 40.9, 29.1, 41.1]], categories: ["cafe"], text: "", filters: [] })).rejects.toThrow("timed out");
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
  it("trusts only the address the platform sets", () => {
    const request = new Request("https://x.test", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2", "cf-connecting-ip": "2.2.2.2" } });
    expect(clientKey(request, "og")).toBe("og:2.2.2.2");
    vi.stubEnv("VERCEL", "1");
    expect(clientKey(request, "og")).toBe("og:1.1.1.1");
    vi.unstubAllEnvs();
  });
});
