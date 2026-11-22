const { generateKeyPairSync } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const folder = path.resolve(__dirname, "../.release-keys");
const privatePath = path.join(folder, "update-private.pem");
const publicPath = path.resolve(__dirname, "../update-public-key.pem");
if (fs.existsSync(privatePath) || fs.existsSync(publicPath))
  throw new Error(
    "An update identity already exists. Back it up; do not silently rotate it.",
  );
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
const pair = generateKeyPairSync("ed25519");
fs.writeFileSync(
  privatePath,
  pair.privateKey.export({ type: "pkcs8", format: "pem" }),
  { mode: 0o600, flag: "wx" },
);
fs.writeFileSync(
  publicPath,
  pair.publicKey.export({ type: "spki", format: "pem" }),
  { flag: "wx" },
);
console.log(
  "Created the update signing identity. Private key stays in ignored desktop/.release-keys. Back it up securely.",
);
