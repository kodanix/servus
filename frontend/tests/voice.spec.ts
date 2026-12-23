import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** One second of silence. */
function silence() {
  const data = Buffer.alloc(44 + 16000);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + 16000, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(16000, 40);
  return data;
}

async function voices(page: Page, ready: boolean) {
  const said: { text: string; part: number; language: string }[] = [];
  let preferences = { voice: "F1", speed: 1.05 };
  const status = () => ({
    ready,
    runtime_available: true,
    preferences,
    voices: ["F1", "F2", "M1", "M2"],
    model_name: "Supertonic 3",
    download_bytes: 400000000,
    license: "OpenRAIL",
    setup_job: null,
  });
  await page.route("**/api/speaking/status", (route) =>
    route.fulfill({ json: status() }),
  );
  await page.route("**/api/speaking/setup", (route) => {
    ready = true;
    return route.fulfill({ status: 202, json: status() });
  });
  await page.route("**/api/speaking/preferences", (route) => {
    preferences = route.request().postDataJSON();
    return route.fulfill({ json: status() });
  });
  await page.route("**/api/speaking/say", (route) => {
    said.push(route.request().postDataJSON());
    return route.fulfill({
      body: silence(),
      contentType: "audio/wav",
      headers: { "X-Servus-Parts": "2" },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem("servus.page", "models");
    localStorage.setItem("servus.models.section", "voice");
  });
  await page.goto("/");
  return said;
}

test("the voices are downloaded with one click and read a text part by part", async ({
  page,
}) => {
  const said = await voices(page, false);
  await page.getByRole("button", { name: "Download Voices" }).click();
  const man = page.getByRole("radio", { name: "Man 1", exact: true });
  await man.click();
  await expect(man).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => said.length).toBeGreaterThan(0);
  expect(said[0].text).toContain("I am Servus");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  said.length = 0;
  await page.getByLabel("Text to read aloud").fill("Good morning.");
  await page.getByRole("button", { name: "Listen" }).click();
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toBeVisible();
  // Both parts are read and then it is over.
  await expect(page.getByRole("button", { name: "Listen" })).toBeVisible();
  expect(said.map(({ text, part }) => [text, part])).toEqual([
    ["Good morning.", 0],
    ["Good morning.", 1],
  ]);
});

test("the Voice tab offers three speech models and is accessible", async ({
  page,
}) => {
  await voices(page, true);
  const list = page.getByRole("list", { name: "Speech models you can" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(
    list.getByRole("button", { name: "Download Whisper Small" }),
  ).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .include(".models-page")
    .analyze();
  expect(violations).toEqual([]);
});

test("a recording under Files has a player and can be written down", async ({
  page,
}) => {
  const added = await page.request.post("/api/files", {
    headers: { "X-Servus-Client": "1", "X-File-Name": "meeting.wav" },
    data: silence(),
  });
  expect(added.ok()).toBeTruthy();
  let asked = 0;
  await page.route("**/api/files/*/transcribe", (route) => {
    asked += 1;
    return route.fulfill({ status: 400, json: { detail: "Not today." } });
  });
  await page.addInitScript(() => localStorage.setItem("servus.page", "files"));
  await page.goto("/");
  await page.getByRole("tab", { name: "Sounds" }).click();
  await page.getByRole("button", { name: /meeting\.wav Sound/ }).click();
  const dialog = page.getByRole("dialog");
  await expect
    .poll(() =>
      dialog
        .locator("audio")
        .evaluate((audio: HTMLAudioElement) => audio.duration),
    )
    .toBe(1);
  await dialog.getByRole("button", { name: "Write down what is said" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Not today.");
  expect(asked).toBe(1);
});
