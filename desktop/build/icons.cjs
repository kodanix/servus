const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
(async () => {
  const destination = path.resolve(__dirname, "../resources");
  await fs.mkdir(destination, { recursive: true });
  const source = path.resolve(
    __dirname,
    "../../docs/assets/servus-mascot-source.png",
  );
  await sharp(source)
    .resize(512, 512, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toFile(path.join(destination, "icon.png"));
  for (const [name, size] of [
    ["mascot", 512],
    ["mark", 96],
    ["favicon", 32],
  ]) {
    await sharp(source)
      .resize(size, size, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toFile(path.resolve(__dirname, `../../frontend/public/${name}.png`));
  }
})();
