import { expect, rows, SEARCH, start, test } from "./helpers";

test("Arabic renders right-to-left and translated", async ({ page }) => {
  await page.goto("/ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("button", { name: "ابحث عن مكان عادل" })).toBeVisible();
});

test("no page is wider than a small phone, in any language", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const locale of ["en", "tr", "es", "zh", "hi", "ar", "fr", "pt", "ru", "de", "ja", "id"]) {
    for (const url of [`/${locale}`, SEARCH.replace("/en", `/${locale}`)]) {
      await page.goto(url);
      await (url.includes("?") ? expect(rows(page).first()).toBeVisible() : expect(page.locator(".mf-go .tb-btn")).toBeVisible());
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(wide, url).toBeLessThanOrEqual(0);
      // With a margin, not by a hair: other machines have other fonts.
      const last = await page.locator(".mf-head .tb-btn").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right };
      });
      expect(last.left, `${url} header`).toBeGreaterThanOrEqual(13);
      expect(last.right, `${url} header`).toBeLessThanOrEqual(347);
    }
  }
});

test("switching language keeps the search", async ({ page }) => {
  await page.goto("/en?p=41.03690%2C28.98500%2Cwalk%2CTaksim%2CAda%7C%2C%2Ccar&c=park");
  await expect(start(page, "Ada")).toHaveValue("Taksim");
  await page.getByRole("combobox", { name: "Language" }).selectOption("de");
  await expect(page).toHaveURL(/\/de\?/);
  await expect(page.getByRole("combobox", { name: "Startpunkt für Ada" })).toHaveValue("Taksim");
});

test("theme: follows the system, and a choice survives a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/en");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(34, 34, 34)");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(238, 238, 238)");
  await page.reload();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(238, 238, 238)");
});

test("unknown addresses are 404, with a way back", async ({ page, request }) => {
  for (const path of ["/favicon.ico", "/en/nothing/here"]) expect((await request.get(path)).status(), path).toBe(404);
  await page.goto("/de/gibt-es-nicht");
  await expect(page.getByText("Unter dieser Adresse gibt es nichts.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Treffpunkt finden" })).toHaveAttribute("href", "/de");
});

test("crawlers get robots, a sitemap and one address per language", async ({ page, request }) => {
  expect(await (await request.get("/robots.txt")).text()).toContain("Sitemap:");
  const map = await (await request.get("/sitemap.xml")).text();
  expect(map.match(/<url>/g)).toHaveLength(12);
  await page.goto(SEARCH);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/en$/);
  await expect(page.locator('link[hreflang="ar"]').first()).toHaveAttribute("href", /\/ar$/);
});

test("nothing is requested from third parties except map tiles", async ({ page, baseURL }) => {
  const others = new Set<string>();
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith("http") && url.origin !== baseURL) others.add(url.hostname);
  });
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  expect([...others].filter((h) => h !== "tiles.openfreemap.org")).toEqual([]);
  const csp = (await page.request.get("/en")).headers()["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
});

test("the site is anonymous: nothing it serves names or links to its author", async ({ page, request, baseURL }) => {
  const author = /thauyel|atacan/i;
  const plan = new URLSearchParams({ n: "X", c: "cafe", v: "41.04,29", t: "2030-01-05T19:00", z: "Europe/Istanbul", p: "41.03,28.98,car|41.05,29.01,car", d: "22,18" });
  const served = new Set(["/manifest.webmanifest", "/robots.txt", "/sitemap.xml", "/sw.js", "/offline.html", "/ui/theme.js"]);
  page.on("response", (r) => void (r.url().startsWith(baseURL as string) && served.add(r.url().slice((baseURL as string).length))));
  const hosts = new Set<string>();
  for (const url of ["/en", SEARCH, `/en/plan?${plan}`, "/en/vote", "/de/nichts"]) {
    await page.goto(url);
    await expect(page.locator(".mf-foot, .tb-display").first()).toBeVisible();
    for (const href of await page.locator("a[href^=http]").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).hostname))) hosts.add(href);
  }
  // Only the data sources that have to be credited, and the map and calendar services people choose themselves.
  const known = /(^|\.)(openstreetmap\.(org|de)|openfreemap\.org|transitous\.org|komoot\.io|nominatim\.org|google\.com|apple\.com|localhost)$/;
  expect([...hosts].filter((h) => !known.test(h))).toEqual([]);
  for (const path of served) {
    if (/\.(png|woff2)$/.test(path)) continue;
    const text = await (await request.get(path).catch(() => null))?.text().catch(() => "");
    expect(author.test(text ?? ""), path).toBe(false);
  }
});

test("a place shared from a map app becomes a starting point", async ({ page }) => {
  await page.goto(`/?${new URLSearchParams({ title: "Galata", text: "Galata Tower https://www.google.com/maps/@41.0256,28.9741,17z" })}`);
  await expect(start(page, "Person 1")).toHaveValue("41.026, 28.974");
});

test("the API rejects what it should not touch", async ({ request }) => {
  const status = async (path: string) => (await request.get(path)).status();
  expect(await status("/api/expand?url=http://169.254.169.254/")).toBe(400);
  expect(await status("/api/expand?url=https://evil.example/maps")).toBe(400);
  expect(await status("/api/route?from=1,2&to=3")).toBe(400);
  expect(await status("/api/route?from=41,29&to=52,13&mode=car&at=2026-12-24T18:00:00Z")).toBe(422);
  expect(await status("/api/reverse")).toBe(400);
  expect(await status("/api/og?n=x")).toBe(400);
  expect((await request.post("/api/search", { data: { people: [] } })).status()).toBe(400);
});

test("a plan prints dark on light, whatever the theme", async ({ page }) => {
  await page.goto(`/en/plan?${new URLSearchParams({ n: "X", c: "cafe", v: "41.04,29", t: "2030-01-05T19:00", z: "Europe/Istanbul", p: "41.03,28.98,car|41.05,29.01,car", d: "22,18" })}`);
  await expect(page.locator(".mf-trips > li")).toHaveCount(2);
  await page.evaluate(() => window.tbTheme?.set("dark"));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".leave b").first()).toHaveCSS("color", "rgb(20, 20, 20)");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("a full storage does not look like being offline", async ({ page, context }) => {
  await page.goto("/en");
  await page.evaluate(() => navigator.serviceWorker.ready);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    Cache.prototype.put = () => Promise.reject(new DOMException("full", "QuotaExceededError"));
  });
  await page.reload();
  await expect(start(page, "Person 1")).toBeVisible();
});

test("works without a connection once visited", async ({ page, context }) => {
  await page.goto("/en");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now under the worker's control: the page and its files are kept
  await expect(start(page, "Person 1")).toBeVisible();
  const plan = `/en/plan?${new URLSearchParams({ n: "Café X", c: "cafe", v: "41.04,29", t: "2030-01-05T19:00", z: "Europe/Istanbul", p: "41.03,28.98,transit|41.05,29.01,car", d: "22,18" })}`;
  await page.goto(plan);
  await expect(page.locator(".mf-trips > li")).toHaveCount(2);
  await context.setOffline(true);
  await page.goto(plan);
  await expect(page.getByRole("heading", { name: "Café X" })).toBeVisible();
  await page.goto("/en?p=41%2C29%2Cwalk%2CHome");
  await expect(start(page, "Person 1")).toHaveValue("Home");
  // Never another plan in its place.
  await page.goto(plan.replace("X", "Y"));
  await expect(page.getByText("You are offline")).toBeVisible();
  await context.setOffline(false);
});
