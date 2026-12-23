import type { Page } from "@playwright/test";

const MORE = ["Tasks", "Automations", "Train", "Add-ons", "Performance"];

/** Open a page the way a person does: through the menu, and "More" for the rarer ones. */
export async function goTo(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Open menu", exact: true });
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  // A closed drawer is hidden from roles, so wait for the menu itself.
  await page.locator("#sidebar").waitFor({ state: "attached" });
  if (await menu.isVisible()) await menu.click();
  const more = nav.getByRole("button", { name: "More", exact: true });
  if (
    MORE.includes(name) &&
    (await more.getAttribute("aria-expanded")) !== "true"
  )
    await more.click();
  await nav.getByRole("button", { name, exact: true }).click();
}
