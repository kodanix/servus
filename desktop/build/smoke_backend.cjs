// Uses only a disposable profile; exercises the packaged Python with no developer venv.
const path = require("node:path");
const fs = require("node:fs");
const { Backend } = require("../src/backend.cjs");
const root = path.resolve(process.argv[2]);
const runtime = path.resolve(
  process.argv[3] || path.join(__dirname, "../runtime"),
);
if (!path.isAbsolute(root) || !root.includes("artifacts"))
  throw new Error("Pass a disposable artifacts directory.");
fs.mkdirSync(root, { recursive: true });
const backend = new Backend({ root, runtime });
(async () => {
  try {
    const system = await backend.start();
    const unauthenticated = await fetch(backend.origin + "/api/system");
    if (unauthenticated.status !== 403)
      throw new Error("Backend must reject unauthenticated access.");
    const setup = await backend.request("/api/onboarding");
    console.log(
      JSON.stringify({
        version: system.version,
        needs_setup: setup.needs_setup,
        recommendation: setup.recommended.name,
        private: true,
        data: system.data_dir,
      }),
    );
    await backend.prepareUpdate();
    console.log("Clean shutdown OK");
  } finally {
    if (backend.child) await backend.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
