import { useSyncExternalStore } from "react";

const KEY = "servus.chat";
const listeners = new Set<() => void>();

/** Which conversation is open. Any page can open one; the chat page follows. */
export function selectedChat(): string | null {
  return localStorage.getItem(KEY);
}
export function selectChat(id: string | null) {
  if (id === selectedChat()) return;
  if (id) localStorage.setItem(KEY, id);
  else localStorage.removeItem(KEY);
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const useSelectedChat = () =>
  useSyncExternalStore(subscribe, selectedChat);
