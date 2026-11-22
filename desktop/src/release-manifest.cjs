const { verify } = require("node:crypto");
const DOMAIN = "servus-update-v1\n";
const REPOSITORY = "kodanix/Servus";
function validateManifest(envelope, publicKey, platform, arch) {
  if (
    !envelope ||
    typeof envelope.payload !== "string" ||
    envelope.payload.length > 32000 ||
    typeof envelope.signature !== "string"
  )
    throw new Error("Invalid update manifest.");
  const signature = Buffer.from(envelope.signature, "base64");
  if (
    signature.length !== 64 ||
    !verify(null, Buffer.from(DOMAIN + envelope.payload), publicKey, signature)
  )
    throw new Error("The update signature is invalid. Nothing was installed.");
  const value = JSON.parse(envelope.payload);
  if (
    value.schema !== 1 ||
    value.repository !== REPOSITORY ||
    value.platform !== platform ||
    value.arch !== arch ||
    !/^\d+\.\d+\.\d+$/.test(value.version)
  )
    throw new Error("This update does not match your Servus installation.");
  if (
    !Array.isArray(value.files) ||
    !value.files.length ||
    value.files.length > 3
  )
    throw new Error("The update has no supported package.");
  const names = new Set();
  for (const file of value.files) {
    if (
      !file ||
      typeof file.name !== "string" ||
      !/^[A-Za-z0-9._-]+$/.test(file.name) ||
      names.has(file.name) ||
      !file.name.includes(value.version) ||
      !file.name.includes(arch)
    )
      throw new Error("Invalid update package name.");
    names.add(file.name);
    if (
      !(platform === "win32"
        ? file.name.endsWith(".exe")
        : /\.(AppImage|deb)$/.test(file.name))
    )
      throw new Error("Unsupported update package.");
    if (
      typeof file.sha512 !== "string" ||
      !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 1 ||
      file.size > 16 * 1024 ** 3
    )
      throw new Error("Invalid update package checksum or size.");
  }
  return value;
}
function releaseBase(version) {
  return `https://github.com/${REPOSITORY}/releases/download/v${version}/`;
}
module.exports = { DOMAIN, REPOSITORY, validateManifest, releaseBase };
