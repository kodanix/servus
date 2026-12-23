// Windows only: update an installed Servus the way a person does and time every step.
// node update_check.cjs <old installer> <new installer> <app|killed>
//   app     the installed app downloads and installs the newest release itself
//   killed  the window was ended by force before the new installer runs
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const [, , oldInstaller, newInstaller, mode] = process.argv;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const started = Date.now();
const log = (...parts) =>
  console.log(
    ((Date.now() - started) / 1000).toFixed(0).padStart(4) + "s",
    ...parts,
  );
const programs = path.join(process.env.LOCALAPPDATA, "Programs");
const findApp = () => {
  if (!fs.existsSync(programs)) return null;
  for (const name of fs.readdirSync(programs)) {
    const file = path.join(programs, name, "Servus.exe");
    if (fs.existsSync(file)) return file;
  }
  return null;
};
const run = (file, args) =>
  new Promise((resolve) =>
    spawn(file, args, { stdio: "ignore" }).once("exit", resolve),
  );
const powershell = (command) => {
  try {
    return execFileSync("powershell", ["-NoProfile", "-Command", command], {
      encoding: "utf8",
    }).trim();
  } catch (error) {
    return String(error.message);
  }
};
const processes = () =>
  powershell(
    "Get-CimInstance Win32_Process | ? { $_.Name -match 'servus|python|llama|uninst|old-un' } | % { \"$($_.ProcessId) $($_.Name) $($_.ExecutablePath)\" }",
  );
const version = (file) =>
  powershell(`(Get-Item '${file}').VersionInfo.ProductVersion`);
async function page() {
  const list = await (await fetch("http://127.0.0.1:9444/json")).json();
  return list.find((item) => item.url.startsWith("servus://app"));
}
async function evaluate(expression) {
  const socket = new WebSocket((await page()).webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    }),
  );
  const answer = await new Promise((resolve) => {
    socket.onmessage = (event) => resolve(JSON.parse(event.data));
    socket.onclose = () => resolve(null);
  });
  socket.close();
  return answer?.result?.result?.value;
}
async function until(check, seconds, what) {
  for (let index = 0; index < seconds; index++) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await wait(1000);
  }
  log("GAVE UP waiting for", what);
  return null;
}
(async () => {
  log("installing the old version, exit code", await run(oldInstaller, ["/S"]));
  const app = findApp();
  log("installed", app, version(app));
  spawn(app, ["--remote-debugging-port=9444"], {
    detached: true,
    stdio: "ignore",
  }).unref();
  log("app opened:", !!(await until(page, 150, "the app")));
  if (mode === "app") {
    let last;
    await until(
      async () => {
        const update = JSON.parse(
          await evaluate(
            "servusDesktop.status().then(s=>JSON.stringify(s.update))",
          ),
        );
        if (update.phase !== last)
          log("update", (last = update.phase), update.message);
        return update.phase === "ready";
      },
      400,
      "the download",
    );
    void evaluate("servusDesktop.installUpdate().then(()=>1)").catch(() => {});
  } else {
    execFileSync("taskkill", ["/F", "/IM", "Servus.exe"]);
    await wait(1500);
    log("after ending the window:\n" + processes());
    void run(newInstaller, ["--updated", "/S", "--force-run"]).then((code) =>
      log("installer exit code", code),
    );
  }
  log("update started");
  let state;
  const finish = Date.now() + 480000;
  while (Date.now() < finish) {
    const now = [
      fs.existsSync(app) ? "program there" : "PROGRAM MISSING",
      /Servus-?.*win|installer/i.test(processes())
        ? "installer running"
        : "no installer",
    ].join(", ");
    if (now !== state) log((state = now));
    if (
      fs.existsSync(app) &&
      version(app).startsWith("0.25") &&
      /Servus\.exe/.test(processes())
    )
      break;
    await wait(1000);
  }
  await wait(15000);
  log("end:", fs.existsSync(app) ? version(app) : "PROGRAM MISSING");
  log(processes());
  log(
    powershell(
      `Get-ChildItem '${path.dirname(app)}' | select -First 40 | % { $_.Name }`,
    ),
  );
  process.exit(fs.existsSync(app) ? 0 : 1);
})();
