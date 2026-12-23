import { expect, place, placeButton, rows, SEARCH, start, test } from "./helpers";

test("three people with mixed modes find ranked places, and the shared link reproduces them", async ({ page, context }) => {
  await page.goto("/en");
  await page.getByRole("button", { name: "Add person" }).click();
  await place(page, "Person 1", "Home", 1);
  await place(page, "Person 2", "Work", 2);
  await place(page, "Person 3", "Gym", 3);
  const modes = page.getByRole("group", { name: "Travel by" });
  await modes.nth(0).getByRole("button", { name: "Walk" }).click();
  await modes.nth(1).getByRole("button", { name: "Car" }).click();
  // Person 3 keeps the default: transit.

  await page.getByRole("button", { name: "Find a fair place" }).click();
  await expect(rows(page).first()).toBeVisible();
  // The point of the results view: no scrolling to see the best place.
  await expect(rows(page).first()).toBeInViewport();
  const first = await placeButton(page).innerText();

  // Re-sorting is local and keeps the list.
  await page.getByRole("button", { name: "Most equal" }).click();
  await expect(rows(page).first()).toBeVisible();
  await page.getByRole("button", { name: "Fairest" }).click();

  await expect(page).toHaveURL(/walk.*car.*transit/);
  const shared = await context.newPage();
  await shared.goto(page.url());
  await expect(placeButton(shared)).toHaveText(first, { useInnerText: true });
  await expect(rows(shared).first()).toBeInViewport();
});

test("search needs everyone's starting point", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByRole("button", { name: "Find a fair place" })).toBeDisabled();
  await expect(page.getByText("Add a starting point for everyone")).toBeVisible();
});

test("links from before names existed still open", async ({ page }) => {
  await page.goto("/en?p=41.03690%2C28.98500%2Ctransit%2CTaksim%7C41.05690%2C29.01500%2Ccar%2COffice&c=cafe&s=total");
  await expect(rows(page).first()).toBeVisible();
  await placeButton(page).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Taksim" })).toBeVisible();
});

test("pasted coordinates and unreadable links", async ({ page }) => {
  await page.goto("/en");
  await start(page, "Person 1").fill("41.0369, 28.985");
  await expect(start(page, "Person 1")).toHaveValue("41.037, 28.985");
  await start(page, "Person 2").fill("https://example.org/somewhere");
  await expect(page.getByText("Couldn't read that link")).toBeVisible();
});

test("text that was never picked from the list is called out", async ({ page }) => {
  await page.goto("/en");
  await start(page, "Person 1").fill("Taksim");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("heading", { name: "Where to?" }).click();
  await expect(page.getByText("Pick a place from the list")).toBeVisible();
});

test("keyboard alone can pick an address", async ({ page }) => {
  await page.goto("/en");
  await start(page, "Person 1").focus();
  await page.keyboard.type("Port");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(start(page, "Person 1")).toHaveValue("Port 2");
});

test("a place opens with everyone's trip, and the arrival is the same for all", async ({ page }) => {
  await page.goto(SEARCH);
  await placeButton(page).click();
  await expect(placeButton(page)).toHaveAttribute("aria-expanded", "true");
  const trips = page.locator(".mf-trips > li");
  await expect(trips).toHaveCount(3);
  await expect(trips.nth(0)).toContainText("Ayşe");
  // The real itinerary replaces the estimate once it arrives.
  await expect(trips.nth(0)).toContainText("M2");
  await expect(trips.nth(1)).toContainText("4.2 km");
  await expect(trips.nth(1).getByRole("link", { name: "Directions for Can" })).toHaveAttribute("href", /travelmode=driving/);
  await page.getByRole("combobox", { name: "Open directions in" }).selectOption("osm");
  await expect(trips.nth(1).getByRole("link", { name: "Directions for Can" })).toHaveAttribute("href", /openstreetmap/);
});

test("back and Edit return to the form, and the results are still there", async ({ page }) => {
  await page.goto("/en");
  await place(page, "Person 1", "Home", 1);
  await place(page, "Person 2", "Work", 2);
  await page.getByRole("button", { name: "Find a fair place" }).click();
  await expect(rows(page).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Find a fair place" })).toBeVisible();
  await expect(start(page, "Person 1")).toHaveValue("Home 1");
  await page.getByRole("button", { name: "Results" }).click();
  await expect(rows(page).first()).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("button", { name: "Find a fair place" })).toBeVisible();
});

test("a personal limit reaches the server", async ({ page }) => {
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("combobox", { name: "Longest trip for Deniz" }).selectOption("15");
  const [request] = await Promise.all([
    page.waitForRequest("**/api/search"),
    page.getByRole("button", { name: "Find a fair place" }).click(),
  ]);
  expect(request.postDataJSON().people[2]).toEqual({ mode: "walk", point: { lat: 41.0269, lon: 29.025 }, maxMin: 15 });
  // Names and addresses are nobody's business but the group's.
  expect(request.postData()).not.toMatch(/Ayşe|Taksim|Ferry/);
});

test("a pin opens its row where it can be seen, not behind the map", async ({ page }) => {
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  await rows(page).last().scrollIntoViewIfNeeded();
  await page.locator(".mf-spot").first().evaluate((el: HTMLElement) => el.click());
  await expect(placeButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => {
    const row = await rows(page).first().boundingBox(), map = await page.locator(".mf-map").boundingBox();
    if (!row || !map) return false;
    const beside = row.x + row.width <= map.x;
    return beside || row.y >= map.y + map.height - 1;
  }).toBe(true);
});

test("recent searches keep a time that is still ahead, and drop one that has passed", async ({ page }) => {
  const p = "p=41.03690%2C28.98500%2Cwalk%2CHome%7C41.05690%2C29.01500%2Ccar%2COffice&c=cafe";
  await page.addInitScript((q) => localStorage.setItem("meetfair:recent", JSON.stringify([{ query: `${q}&t=2031-05-05T19:00`, at: 1 }, { query: `${q}&t=2020-05-05T19:00`, at: 0 }])), p);
  for (const [nth, when] of [[0, "2031-05-05T19:00"], [1, ""]] as const) {
    await page.goto("/en");
    const [request] = await Promise.all([page.waitForRequest("**/api/search"), page.getByRole("button", { name: /Home · Office/ }).nth(nth).click()]);
    expect(request.postDataJSON().when).toBe(when);
    await expect(rows(page).first()).toBeVisible();
  }
});

test("Pick for us settles on one place", async ({ page }) => {
  await page.goto(SEARCH);
  await page.getByRole("button", { name: "Pick for us" }).click();
  await expect(page.getByRole("button", { name: "Make this the plan" })).toBeVisible({ timeout: 10_000 });
});

test("a connection that dies half way ends in an error with a way out, not a spinner", async ({ page }) => {
  await page.route("**/api/search", (r) => r.fulfill({ contentType: "application/x-ndjson", body: '{"type":"stage","stage":"areas"}\n' }));
  await page.goto(SEARCH);
  await expect(page.getByText("took too long to answer")).toBeVisible();
  await page.unroute("**/api/search");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("a first look appears before the details, and what is being read stays open", async ({ page, baseURL }) => {
  // The mock answers too quickly to see it, so play the server's two answers by hand.
  const people = [[41.0369, 28.985, "transit"], [41.0569, 29.015, "car"], [41.0269, 29.025, "walk"]].map(([lat, lon, mode]) => ({ mode, point: { lat, lon } }));
  const body = await (await page.request.post(`${baseURL}/api/search`, { data: { people, when: "", categories: ["cafe"], text: "", filters: [] } })).text();
  const lines = body.trim().split("\n");
  const final = JSON.parse(lines.at(-1) as string);
  const early = { ...final, preview: true, limited: true, venues: final.venues.map((v: object) => ({ ...v, open: "unknown", changesAt: null })) };
  // The first place of the preview is missing from the full answer.
  const later = { ...final, venues: final.venues.slice(1) };
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).endsWith("/api/search")) return real(input, init);
      return new Response(new ReadableStream({ start: (c) => Object.assign(window, { push: (s: string, end: boolean) => { c.enqueue(new TextEncoder().encode(s + "\n")); if (end) c.close(); } }) }));
    };
  });
  const push = (lines: string[], end: boolean) => page.evaluate(([s, e]) => (window as unknown as { push: (s: string, e: boolean) => void }).push(s as string, e as boolean), [lines.join("\n"), end] as const);

  await page.goto(SEARCH);
  await expect(page.getByText("Working out how far")).toBeVisible();
  await push([...lines.slice(0, -1), JSON.stringify(early)], false);
  await expect(page.getByText("First look")).toBeVisible();
  const name = await placeButton(page).locator(".nm").innerText();
  await placeButton(page).click();
  await push([JSON.stringify(later)], true);
  await expect(page.getByText("First look")).toHaveCount(0);
  await expect(page.locator(`tr.row.on .nm`)).toHaveText(name);
  await expect(page.getByRole("button", { name: "Make this the plan" })).toBeVisible();
});

test("a preview outlives a connection that dies", async ({ page, baseURL }) => {
  const people = [{ mode: "car", point: { lat: 41.03, lon: 28.98 } }, { mode: "car", point: { lat: 41.05, lon: 29.01 } }];
  const text = await (await page.request.post(`${baseURL}/api/search`, { data: { people, when: "", categories: ["cafe"], text: "", filters: [] } })).text();
  const lines = text.trim().split("\n");
  const early = JSON.stringify({ ...JSON.parse(lines.at(-1) as string), preview: true, limited: true });
  await page.route("**/api/search", (r) => r.fulfill({ contentType: "application/x-ndjson", body: `${lines[0]}\n${early}\n` }));
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByText("Opening hours and details are unavailable")).toBeVisible();
});

test("server errors are explained", async ({ page }) => {
  await page.route("**/api/search", (r) => r.fulfill({ status: 422, json: { type: "error", code: "too_far" } }));
  await page.goto(SEARCH);
  await expect(page.getByText("too far apart")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});
