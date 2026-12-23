import { test as base, expect, type Page } from "@playwright/test";

// The server runs with MOCK_PROVIDERS=1: geocoding returns "<query> 1..3" near Taksim, routing is synthetic.
export const test = base.extend<{ quiet: void }>({
  // Every test also fails on errors in the console, which nobody would otherwise notice.
  quiet: [
    async ({ context }, use) => {
      const errors: string[] = [];
      // No map tiles: tests must not depend on, or load, somebody else's server. The map then shows a plain surface.
      await context.route("https://tiles.openfreemap.org/**", (r) => r.abort());
      context.on("weberror", (e) => errors.push(e.error().message));
      context.on("console", (m) => {
        if (m.type() === "error" && !/net::ERR_|Failed to load resource/.test(m.text())) errors.push(m.text());
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const start = (page: Page, person: string) => page.getByRole("combobox", { name: `Starting point for ${person}` });

/** Types an address for a person ("Person 1" or their name) and picks the nth suggestion. */
export async function place(page: Page, person: string, query: string, nth: number) {
  await start(page, person).fill(query);
  await page.getByRole("listbox").getByRole("option", { name: new RegExp(`${query} ${nth}`) }).click();
  await expect(start(page, person)).toHaveValue(`${query} ${nth}`);
}

const people = "41.03690,28.98500,transit,Taksim,Ayşe|41.05690,29.01500,car,Office,Can|41.02690,29.02500,walk,Ferry,Deniz";
/** A complete search, as a shared link. */
export const SEARCH = `/en?${new URLSearchParams({ p: people, c: "cafe" })}`;

export const rows = (page: Page) => page.locator("tr[id^=venue-]");
export const placeButton = (page: Page, i = 0) => rows(page).nth(i).getByRole("button");
