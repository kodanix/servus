const fs = require("node:fs");
const path = require("node:path");
const {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} = require("node:crypto");
const { DOMAIN, REPOSITORY } = require("../src/release-manifest.cjs");
async function run() {
  const keyPath = process.env.SERVUS_UPDATE_SIGN_KEY_FILE;
  if (!keyPath)
    throw new Error(
      "Set SERVUS_UPDATE_SIGN_KEY_FILE to the private update key.",
    );
  const privateKey = createPrivateKey(fs.readFileSync(keyPath));
  const expected = createPublicKey(
    fs.readFileSync(path.resolve(__dirname, "../update-public-key.pem")),
  ).export({ type: "spki", format: "der" });
  const actual = createPublicKey(privateKey).export({
    type: "spki",
    format: "der",
  });
  if (!expected.equals(actual))
    throw new Error(
      "The signing key does not match the updater identity shipped in the app.",
    );
  const version = require("../package.json").version;
  const directory = path.resolve(
    process.argv[2] || path.join(__dirname, "../out"),
  );
  for (const platform of ["win32", "linux"]) {
    const files = [];
    for (const name of fs.readdirSync(directory)) {
      if (
        !name.startsWith(`Servus-${version}-`) ||
        !name.includes("x64") ||
        !(platform === "win32"
          ? name.endsWith(".exe")
          : /\.(deb|AppImage)$/.test(name))
      )
        continue;
      const digest = createHash("sha512");
      const filename = path.join(directory, name);
      for await (const chunk of fs.createReadStream(filename))
        digest.update(chunk);
      files.push({
        name,
        size: fs.statSync(filename).size,
        sha512: digest.digest("base64"),
      });
    }
    if (!files.length) continue;
    const payload = JSON.stringify({
      schema: 1,
      repository: REPOSITORY,
      version,
      platform,
      arch: "x64",
      created_at: new Date().toISOString(),
      files,
    });
    const envelope = {
      payload,
      signature: sign(null, Buffer.from(DOMAIN + payload), privateKey).toString(
        "base64",
      ),
    };
    const manifest = `servus-${platform}-x64.json`;
    fs.writeFileSync(
      path.join(directory, manifest),
      JSON.stringify(envelope, null, 2),
    );
    console.log(`Signed ${manifest} (${files.length} packages).`);
  }
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
