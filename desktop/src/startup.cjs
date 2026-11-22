const desktop = window.servusDesktop;
let currentState = {};
function render(state) {
  currentState = { ...currentState, ...state };
  state = currentState;
  const t = (source) => state.startupLabels?.[source] || source;
  document.documentElement.lang = state.language || "en";
  document.documentElement.dir = ["ar", "ur"].includes(state.language)
    ? "rtl"
    : "ltr";
  document.querySelector(".eyebrow").textContent = t(
    "Your models. Your workspace.",
  );
  document.querySelector("h1").textContent = t("Welcome to Servus");
  document.querySelector(".hint").textContent = t(
    "Your conversations and models stay on this computer.",
  );
  document.getElementById("retry").textContent = t("Try again");
  document.getElementById("logs").textContent = t("Open diagnostics");
  document.getElementById("message").textContent =
    state.startupError || t("Opening your workspace…");
  document.getElementById("actions").hidden = !state.startupError;
  document.getElementById("progress").hidden = !!state.startupError;
}
desktop.status().then(render);
desktop.onStatus(render);
document.getElementById("retry").onclick = () =>
  desktop
    .retryStartup()
    .catch((error) => render({ startupError: error.message }));
document.getElementById("logs").onclick = () => desktop.openLogs();
