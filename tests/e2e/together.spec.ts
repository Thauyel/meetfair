import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, place, placeButton, rows, SEARCH, start, test } from "./helpers";

/** Presses "Copy link" and returns what was copied. */
async function copyLink(page: Page): Promise<string> {
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (t) => {
      document.documentElement.dataset.copied = t;
    };
  });
  await page.getByRole("dialog").getByRole("button", { name: "Copy link" }).click();
  return (await page.locator("html").getAttribute("data-copied")) ?? "";
}

test("friends add their own starting points, in any order, without a server", async ({ page, context, browser }) => {
  await page.goto("/en");
  await page.getByRole("textbox", { name: "Name of Person 1" }).fill("Ayşe");
  await place(page, "Ayşe", "Home", 1);
  await page.getByRole("textbox", { name: "Name of Person 2" }).fill("Can");
  await page.getByRole("button", { name: "Add person" }).click();

  const answers: string[] = [];
  for (const [seat, own] of [[0, "Mill"], [1, "Port"]] as const) {
    await page.getByRole("button", { name: "Ask them" }).nth(seat).click();
    const link = await copyLink(page);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    // Their own device: nothing of the organiser's storage is there.
    const theirs = await browser.newContext();
    await theirs.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    const friend = await theirs.newPage();
    await friend.goto(link);
    await expect(friend.getByRole("heading", { name: "Where are you starting from?" })).toBeVisible();
    await friend.getByRole("combobox", { name: /Starting point/ }).fill(own);
    await friend.getByRole("listbox").getByRole("option").nth(seat + 1).click();
    await friend.getByRole("button", { name: "Send it back" }).click();
    answers.push(await copyLink(friend));
    await theirs.close();
  }

  // The second friend answers first; neither answer knows about the other.
  await context.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto(answers[1]);
  await expect(page.getByText("Added the starting point of")).toBeVisible();
  await page.goto(answers[0]);
  await expect(start(page, "Can")).toHaveValue("Mill 2");
  await expect(start(page, "Person 3")).toHaveValue("Port 3");
  await expect(start(page, "Ayşe")).toHaveValue("Home 1");
  await expect(page.getByRole("button", { name: "Find a fair place" })).toBeEnabled();
});

test("an answer survives a reload before it is sent", async ({ page }) => {
  await page.goto("/en?p=41.03%2C28.98%2Ctransit%2CHome%2CAy%C5%9Fe%7C%2C%2Ctransit%2C%2CCan&c=cafe&g=abcd1234&ask=1");
  await place(page, "Can", "Mill", 2);
  await expect(page).toHaveURL(/Mill/);
  await page.reload();
  await expect(start(page, "Can")).toHaveValue("Mill 2");
  await expect(page.getByRole("button", { name: "Send it back" })).toBeEnabled();
});

test("a plan can be shared without anybody's address, named or not", async ({ page }) => {
  await page.goto("/en?p=41.03690%2C28.98500%2Ccar%2CHauptstra%C3%9Fe%2012%7C41.05690%2C29.01500%2Ccar%2COffice&c=cafe");
  await placeButton(page).click();
  await page.getByRole("button", { name: "Make this the plan" }).click();
  await expect(page.locator(".mf-trips > li").first()).toContainText("Hauptstraße 12");
  await page.getByRole("button", { name: "Share the plan" }).click();
  await page.getByRole("checkbox", { name: /Hide exact starting points/ }).check();
  expect(decodeURIComponent(await copyLink(page))).not.toMatch(/Haupt|Office|41\.0369/);
});

test("hiding starting points keeps addresses and exact places out of the link", async ({ page }) => {
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  await page.getByRole("button", { name: "Share" }).click();
  expect(await copyLink(page)).toContain("Taksim");
  await page.getByRole("checkbox", { name: /Hide exact starting points/ }).check();
  const link = await copyLink(page);
  expect(link).not.toMatch(/Taksim|Office|Ferry|41\.0369/);
  expect(decodeURIComponent(link)).toContain("41.04000,28.99000");
});

test("friends are remembered on the device and join with one tap", async ({ page }) => {
  await page.goto("/en");
  await page.getByRole("textbox", { name: "Name of Person 1" }).fill("Ayşe");
  await place(page, "Ayşe", "Home", 1);
  await page.getByRole("button", { name: "Remember Ayşe on this device" }).click();
  await page.goto("/en");
  await page.getByRole("button", { name: "★ Ayşe" }).click();
  await expect(start(page, "Ayşe")).toHaveValue("Home 1");
  await expect(page.getByRole("button", { name: "★ Ayşe" })).toHaveCount(0);
  await page.goto("/en");
  await page.getByRole("button", { name: "Forget Ayşe" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "★ Ayşe" })).toHaveCount(0);
});

test("the plan: when to leave, a note, a calendar entry, and a preview image", async ({ page }) => {
  await page.goto(SEARCH);
  await placeButton(page).click();
  await expect(page.locator(".mf-trips > li").first()).toContainText("M2");
  await page.getByRole("button", { name: "Make this the plan" }).click();
  await expect(page).toHaveURL(/\/en\/plan\?/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Mock");

  await page.getByRole("group", { name: "I am" }).getByRole("button", { name: "Can" }).click();
  await expect(page.getByText("You leave at")).toBeVisible();
  await page.getByRole("textbox", { name: "Note for everyone" }).fill("Table under <b>Ayşe</b>");
  await expect(page).toHaveURL(/m=Table/);
  await page.reload();
  await expect(page.locator(".tb-callout", { hasText: "Table under <b>Ayşe</b>" })).toBeVisible();
  // This device still knows who it belongs to.
  await expect(page.getByRole("button", { name: "Can", pressed: true })).toBeVisible();

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Add to calendar" }).click()]);
  expect(file.suggestedFilename()).toBe("meetfair.ics");

  const image = await page.locator('meta[property="og:image"]').first().getAttribute("content");
  const res = await page.request.get(new URL(image as string).pathname + new URL(image as string).search);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

  // Coming back does not search again.
  let searches = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/search") && searches++));
  await page.goto(SEARCH);
  await expect(rows(page).first()).toBeVisible();
  await placeButton(page).click();
  await page.getByRole("button", { name: "Make this the plan" }).click();
  await expect(page).toHaveURL(/plan/);
  await page.goBack();
  await expect(rows(page).first()).toBeVisible();
  expect(searches).toBe(1);
});

test("a damaged plan link says so", async ({ page }) => {
  await page.goto("/en/plan?n=X&t=soon");
  await expect(page.getByText("This plan link is damaged")).toBeVisible();
  await expect(page.getByRole("link", { name: "Make a new plan" })).toBeVisible();
});

const PLAN = `/en/plan?${new URLSearchParams({ n: "Café X", c: "cafe", v: "41.04,29", t: "2030-01-05T19:00", z: "Europe/Istanbul", p: "41.03,28.98,transit,,Ayşe|41.05,29.01,car,,Can", d: "22,18~" })}`;
const SCREENS: [string, string, (page: Page) => Promise<unknown>][] = [
  ["form", "/en", (p) => expect(p.getByRole("button", { name: "Find a fair place" })).toBeVisible()],
  ["results", SEARCH, async (p) => {
    await placeButton(p).click();
    await expect(p.locator(".mf-trips > li").first()).toContainText("M2");
  }],
  ["share dialog", SEARCH, async (p) => {
    await expect(rows(p).first()).toBeVisible();
    await p.getByRole("button", { name: "Share" }).click();
    await expect(p.getByRole("dialog")).toBeVisible();
  }],
  ["question", "/en?p=41.03%2C28.98%2Ctransit%2CHome%2CAy%C5%9Fe%7C%2C%2Ctransit&c=cafe&g=abcd1234&ask=1", (p) => expect(p.getByRole("button", { name: "Send it back" })).toBeVisible()],
  ["plan", PLAN, (p) => expect(p.locator(".mf-trips > li")).toHaveCount(2)],
  ["Arabic results", SEARCH.replace("/en", "/ar"), (p) => expect(rows(p).first()).toBeVisible()],
];
for (const scheme of ["light", "dark"] as const) {
  for (const [name, url, ready] of SCREENS) {
    test(`accessible: ${name}, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto(url);
      await ready(page);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
      // Where a marker lies under the zoom buttons is geography, not layout.
      const real = violations.filter((v) => !(v.id === "target-size" && v.nodes.every((n) => /maplibregl|mf-(spot|pin)/.test(n.target.join(" ")))));
      expect(real.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`)).toEqual([]);
    });
  }
}
