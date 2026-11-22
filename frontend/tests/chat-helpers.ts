import type { Page } from "@playwright/test";

// Static history fixtures support both full snapshots and the message-delta API.
export function chatResponse(url: string, chat: Record<string, any>) {
  if (!new URL(url).pathname.endsWith("/updates")) return chat;
  const { messages, ...settings } = chat;
  return {
    revision: "fixture",
    settings,
    messages,
    order: messages.map((message: { id: string }) => message.id),
  };
}

export async function openChatSettings(
  page: Page,
  section?: "Tools & workspace" | "Model & memory",
) {
  await page
    .getByRole("button", { name: "Chat settings", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Chat settings",
    exact: true,
  });
  if (section)
    await dialog.getByRole("tab", { name: section, exact: true }).click();
  return dialog;
}
