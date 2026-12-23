const path = require("node:path");

function dataRoot(platform, env, home) {
  if (platform === "win32")
    return path.join(
      env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
      "Servus",
    );
  if (platform === "linux")
    return path.join(
      env.XDG_DATA_HOME || path.join(home, ".local", "share"),
      "servus",
    );
  throw new Error("This desktop build supports Windows and Linux.");
}
function runtimePython(root, platform) {
  return path.join(
    root,
    "python",
    platform === "win32" ? "python.exe" : "bin/python3",
  );
}
function externalLink(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
function trustedFrame(event, origin, startupURL) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  if (frame.url === startupURL) return true;
  if (!origin) return false;
  try {
    const actual = new URL(frame.url),
      expected = new URL(origin);
    return (
      actual.protocol === expected.protocol && actual.host === expected.host
    );
  } catch {
    return false;
  }
}
function clipboardWrite(
  permission,
  contents,
  trustedContents,
  requestingOrigin,
) {
  if (
    permission !== "clipboard-sanitized-write" ||
    !contents ||
    contents !== trustedContents
  )
    return false;
  try {
    const url = new URL(requestingOrigin);
    return url.protocol === "servus:" && url.host === "app";
  } catch {
    return false;
  }
}
function microphoneRequest(
  permission,
  contents,
  trustedContents,
  origin,
  details,
) {
  return (
    permission === "media" &&
    clipboardWrite(
      "clipboard-sanitized-write",
      contents,
      trustedContents,
      origin,
    ) &&
    details.isMainFrame !== false &&
    (Array.isArray(details.mediaTypes)
      ? details.mediaTypes.length === 1 && details.mediaTypes[0] === "audio"
      : details.mediaType === "audio")
  );
}
module.exports = {
  dataRoot,
  runtimePython,
  externalLink,
  trustedFrame,
  clipboardWrite,
  microphoneRequest,
};
