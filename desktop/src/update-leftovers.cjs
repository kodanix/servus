const fs = require("node:fs/promises");
const path = require("node:path");

/** Files of Chromium that come and go between versions. */
const PROGRAM_FILE = /\.(?:dll|pak|bin|dat|exe)$|^LICENSE/i;
const names = async (folder) => {
  try {
    return await fs.readdir(folder);
  } catch {
    return null;
  }
};

/**
 * Windows: remove what an earlier update could not, because a file was still in use. Up to 0.25.1
 * these folders stood right beside the program, which is on the desktop for some people.
 * A folder goes only when everything in it belongs to the program.
 */
async function removeUpdateLeftovers(
  installed,
  { platform = process.platform, local = process.env.LOCALAPPDATA } = {},
) {
  if (platform !== "win32") return [];
  const own = new Set(await names(installed));
  if (!own.has("Servus.exe")) return [];
  const places = [installed + ".old", installed + ".next"];
  const stages = [installed + ".update"];
  if (local) stages.push(path.join(local, "Programs", ".servus"));
  for (const stage of stages)
    for (const name of (await names(stage)) || [])
      if (/^old/.test(name)) places.push(path.join(stage, name));
  const removed = [];
  for (const place of places) {
    const inside = await names(place);
    if (
      !inside ||
      !inside.every(
        (name) =>
          own.has(name) ||
          PROGRAM_FILE.test(name) ||
          name === "update-complete.txt",
      )
    )
      continue;
    try {
      await fs.rm(place, { recursive: true, force: true, maxRetries: 3 });
      removed.push(place);
    } catch {
      // Still in use. The next start tries again.
    }
  }
  return removed;
}
module.exports = { removeUpdateLeftovers };
