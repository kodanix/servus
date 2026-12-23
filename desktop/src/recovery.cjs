const REPEATED = 60_000;

// The window can be stopped by the computer, for example when memory runs out. Chats and
// running work live in the backend, so showing the page again loses nothing. A page that
// keeps stopping is left alone after three tries.
function recoverWindow(contents, now = Date.now) {
  let recent = [];
  contents.on("render-process-gone", (_event, { reason }) => {
    if (reason === "clean-exit" || contents.isDestroyed()) return;
    recent = recent.filter((time) => now() - time < REPEATED);
    if (recent.length >= 3) return;
    recent.push(now());
    contents.reload();
  });
}
module.exports = { recoverWindow };
