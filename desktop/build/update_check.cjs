// Windows only: update an installed Servus the way the app does it and time every step.
// node update_check.cjs <old installer> <new installer> <new version> <first|prepared|interrupted>
//   first        a version that does not prepare updates installs the new one
//   prepared     the new version is unpacked while Servus is open, then it restarts
//   interrupted  the computer goes off in the middle; the old version must still open
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const [, , oldInstaller, newInstaller, newVersion, mode] = process.argv;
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
const fail = (message) => {
  log("FAILED:", message);
  process.exitCode = 1;
};
const alive = () => /Servus\.exe/i.test(processes());
const open = async (app) => {
  spawn(app, ["--remote-debugging-port=9444"], {
    detached: true,
    stdio: "ignore",
  }).unref();
  return !!(await until(page, 150, "the app"));
};
const update = ["--updated", "/S", "--force-run"];
const picture = (name) =>
  powershell(
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.resolve(name)}')`,
  );
(async () => {
  log("installed, exit code", await run(oldInstaller, ["/S"]));
  const app = findApp();
  const folder = path.dirname(app);
  log(app, version(app));
  if (!(await open(app))) return fail("the old version does not open");
  if (mode === "prepared") {
    const code = await run(newInstaller, ["--prepare", "/S"]);
    log("prepared, exit code", code);
    if (code !== 0) fail("not prepared");
    if (!(await page())) fail("Servus closed while the update was prepared");
  }
  // Without /F this is the X of the window.
  execFileSync("taskkill", ["/IM", "Servus.exe"]);
  await until(() => !alive(), 60, "Servus to close");
  log("closed");
  const begin = Date.now();
  let missing = 0,
    code = null,
    shown = false;
  const installer = spawn(newInstaller, update, { stdio: "ignore" });
  installer.once("exit", (value) => (code = value));
  while (code === null && Date.now() - begin < 480000) {
    if (!fs.existsSync(app)) missing += 50;
    await wait(50);
    if (!shown && Date.now() - begin > 12000) {
      shown = true;
      picture(`${mode}.png`);
      if (mode === "interrupted") {
        execFileSync("taskkill", ["/F", "/PID", String(installer.pid)]);
        await wait(1000);
        log("installer ended by force");
        break;
      }
    }
  }
  log(
    `update took ${((Date.now() - begin) / 1000).toFixed(0)}s, exit code ${code}, program missing for about ${missing} ms`,
  );
  if (missing > 5000) fail("the program was gone for too long");
  if (mode === "interrupted") {
    if (!(await open(app))) return fail("the old version no longer opens");
    log("the old version still opens:", version(app));
    execFileSync("taskkill", ["/IM", "Servus.exe"]);
    await until(() => !alive(), 60, "Servus to close");
    log("second try, exit code", await run(newInstaller, update));
  } else if (code !== 0) fail("exit code " + code);
  if (!version(app).startsWith(newVersion)) fail("still " + version(app));
  if (!(await until(alive, 30, "Servus to open again")))
    fail("Servus did not open again");
  // Its private part answers only when every file is in place.
  if (
    !(await until(() => /python\.exe/i.test(processes()), 30, "the workspace"))
  )
    fail("no workspace");
  log(processes());
  const beside = fs
    .readdirSync(path.dirname(folder))
    .filter((name) => /^servus/i.test(name));
  log("folders:", beside.join(", "));
  if (beside.length !== 1) fail("something was left behind");
  if (!fs.existsSync(path.join(folder, "Uninstall Servus.exe")))
    fail("no uninstaller");
  log(
    "registered:",
    powershell(
      "Get-ChildItem HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall | Get-ItemProperty | ? DisplayName -eq 'Servus' | % DisplayVersion",
    ),
  );
  process.exit();
})();
