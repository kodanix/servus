import { expect, test } from "@playwright/test";

test("files left from deleted chats can be cleared in one step", async ({
  page,
}) => {
  const headers = { "X-Servus-Client": "1" };
  const add = (name: string, chat = "") =>
    page.request.post(`/api/files${chat}`, {
      headers: { ...headers, "X-File-Name": name },
      data: Buffer.from("text"),
    });
  await add("left one.txt", "?chat_id=gone");
  await add("left two.txt", "?chat_id=gone");
  await add("my own.txt");
  await page.addInitScript(() => localStorage.setItem("servus.page", "files"));
  await page.goto("/");
  await expect(
    page.getByText("Files left from deleted chats: 2"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete them" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await page.screenshot({ path: "../artifacts/leftover.png" });
  await dialog.getByRole("button", { name: "Delete them" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Files left from deleted chats")).toBeHidden();
  await expect(page.getByText("my own.txt")).toBeVisible();
  await expect(page.getByText("left one.txt")).toBeHidden();
});
