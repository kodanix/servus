const { spawn } = require("node:child_process");
const { once } = require("node:events");
const os = require("node:os");

/**
 * Windows: unpack a downloaded update beside the installed version while the person works.
 * The restart then only swaps two folders. See build/installer.nsh.
 */
async function prepareUpdate(installer, platform = process.platform) {
  if (platform !== "win32" || !installer) return;
  const child = spawn(installer, ["--prepare", "/S"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  const ended = once(child, "exit");
  try {
    os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Only a courtesy to the other programs.
  }
  const [code] = await ended;
  if (code !== 0) throw new Error(`The update was not prepared (${code}).`);
}
module.exports = { prepareUpdate };
