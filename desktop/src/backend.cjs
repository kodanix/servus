const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { once } = require("node:events");
const { runtimePython } = require("./paths.cjs");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function unusedPort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}
class Backend {
  constructor({ root, runtime, onExit = () => {}, python, desktopExecutable }) {
    this.root = root;
    this.runtime = runtime;
    this.python = python || runtimePython(runtime, process.platform);
    this.onExit = onExit;
    this.child = null;
    this.origin = null;
    this.stopping = false;
    this.token = randomBytes(32).toString("hex");
    this.desktopExecutable = desktopExecutable;
  }
  async request(
    route,
    body,
    method = body === undefined ? "GET" : "POST",
    timeout = 30000,
  ) {
    if (!this.origin) throw new Error("The local workspace is not ready.");
    const response = await fetch(this.origin + route, {
      method,
      headers: {
        "X-Servus-Client": "1",
        "X-Servus-Desktop-Token": this.token,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(
        typeof result.detail === "string"
          ? result.detail
          : "The local workspace could not finish this action.",
      );
    return result;
  }
  async start() {
    if (this.child) return;
    if (!fs.existsSync(this.python))
      throw new Error(
        "The bundled runtime is missing. Reinstall Servus; your personal data is kept.",
      );
    fs.mkdirSync(path.join(this.root, "logs"), { recursive: true });
    const logFile = path.join(this.root, "logs", "desktop-backend.log");
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024)
      fs.renameSync(logFile, logFile + ".previous");
    const log = fs.createWriteStream(logFile, { flags: "a", mode: 0o600 });
    const port = await unusedPort();
    this.origin = `http://127.0.0.1:${port}`;
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) =>
          !["SERVUS_", "SIMPLER_", "UV_", "PYTHON"].some((prefix) =>
            key.startsWith(prefix),
          ) && !["VIRTUAL_ENV", "__PYVENV_LAUNCHER__"].includes(key),
      ),
    );
    Object.assign(env, {
      SERVUS_DESKTOP: "1",
      SERVUS_DESKTOP_PID: String(process.pid),
      SERVUS_SESSION_TOKEN: this.token,
      SERVUS_DATA_DIR: path.join(this.root, "data"),
      SERVUS_PROJECTS_DIR: path.join(this.root, "Projects"),
      SERVUS_MANAGED_RUNTIME: "1",
      SERVUS_UV_PATH: path.join(
        this.runtime,
        process.platform === "win32" ? "uv.exe" : "uv",
      ),
      PYTHONNOUSERSITE: "1",
      PYTHONUNBUFFERED: "1",
      PYTHONUTF8: "1",
      HF_HOME: path.join(this.root, "cache", "huggingface"),
      PLAYWRIGHT_BROWSERS_PATH: path.join(this.runtime, "browsers"),
    });
    if (this.desktopExecutable) {
      env.SERVUS_DESKTOP_EXECUTABLE = this.desktopExecutable;
      env.SERVUS_APPLICATION_ROOT = path.dirname(this.desktopExecutable);
    }
    this.stopping = false;
    const child = spawn(this.python, ["-m", "servus", "--port", String(port)], {
      cwd: this.root,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    let startupError = null;
    child.on("error", (error) => {
      startupError = error;
    });
    child.once("exit", () => {
      this.child = null;
      log.end();
      if (!this.stopping) this.onExit();
    });
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      if (startupError || child.exitCode !== null)
        throw new Error(
          "The local workspace could not start. Open the diagnostics folder for details.",
        );
      try {
        const info = await this.request("/api/system", undefined, "GET", 1000);
        if (info.version) return info;
      } catch {}
      await delay(500);
    }
    await this.stop();
    throw new Error(
      "Starting the local workspace took too long. Retry or open diagnostics.",
    );
  }
  async idle() {
    return (await this.request("/api/desktop/state")).active_jobs === 0;
  }
  async waitForExit(child) {
    for (let count = 0; count < 120 && this.child === child; count++)
      await delay(250);
    if (this.child === child)
      throw new Error(
        "The workspace is still closing. No update was installed.",
      );
  }
  async prepareUpdate() {
    const child = this.child;
    this.stopping = true;
    try {
      await this.request("/api/desktop/prepare-update", {});
    } catch (error) {
      this.stopping = false;
      throw error;
    }
    if (child) await this.waitForExit(child);
  }
  async stop() {
    const child = this.child;
    if (!child) return;
    this.stopping = true;
    try {
      await this.request("/api/system/shutdown", {});
    } catch {
      child.kill();
    }
    await this.waitForExit(child);
  }
}
module.exports = { Backend, unusedPort };
