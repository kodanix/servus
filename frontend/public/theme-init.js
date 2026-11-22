try {
  const choice = localStorage.getItem("servus.theme");
  document.documentElement.dataset.theme =
    choice === "light" ||
    (choice === "system" && matchMedia("(prefers-color-scheme: light)").matches)
      ? "light"
      : "dark";
} catch {
  /* Storage is optional. */
}
