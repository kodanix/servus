const desktop = window.servusDesktop;
let currentState = {};
let slow = false;
function render(state) {
  currentState = { ...currentState, ...state };
  state = currentState;
  const t = (source) => state.startupLabels?.[source] || source;
  document.documentElement.lang = state.language || "en";
  document.documentElement.dir = ["ar", "ur"].includes(state.language)
    ? "rtl"
    : "ltr";
  document.getElementById("retry").textContent = t("Try again");
  document.getElementById("logs").textContent = t("Show the log files");
  document.getElementById("message").textContent =
    state.startupError ||
    t(slow ? "The first start takes a little longer." : "Opening…");
  document.getElementById("actions").hidden = !state.startupError;
  document.getElementById("scene").dataset.state = state.startupError
    ? "error"
    : state.ready
      ? "ready"
      : state.splashVisible
        ? "opening"
        : "waiting";
}
desktop.status().then(render);
desktop.onStatus(render);
setTimeout(() => {
  slow = true;
  render({});
}, 6000);
document.getElementById("retry").onclick = () => {
  render({ startupError: null });
  return desktop
    .retryStartup()
    .catch((error) => render({ startupError: error.message }));
};
document.getElementById("logs").onclick = () => desktop.openLogs();
