import type { Locator } from "@playwright/test";

/** Exercise the visible control, rather than bypassing it via a hidden form input. */
export async function chooseOption(control: Locator, value: string) {
  await control.click();
  await control
    .page()
    .getByRole("option")
    .and(control.page().locator(`[data-value=${JSON.stringify(value)}]`))
    .click();
}
