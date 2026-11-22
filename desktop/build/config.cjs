const fs = require("node:fs");
const path = require("node:path");
const version = require("../package.json").version;
const beforeInstall = path.resolve(
  __dirname,
  "../resources/linux-before-install.sh",
);
fs.mkdirSync(path.dirname(beforeInstall), { recursive: true });
fs.writeFileSync(
  beforeInstall,
  fs
    .readFileSync(path.join(__dirname, "linux-before-install.sh"), "utf8")
    .replace("@VERSION@", version)
    .replace(/\r\n/g, "\n"),
);
module.exports = {
  appId: "io.github.kodanix.servus",
  productName: "Servus",
  copyright: "Copyright © Servus contributors",
  asar: true,
  directories: { output: "out", buildResources: "resources" },
  files: [
    "src/**",
    "package.json",
    "update-public-key.pem",
    "!**/*.map",
    {
      from: "../frontend/src/shared/i18n/locales",
      to: "locales",
      filter: ["*.json"],
    },
  ],
  extraResources: [
    {
      from: "runtime",
      to: "runtime",
      filter: ["**/*", "!**/__pycache__/**", "!**/*.pyc"],
    },
  ],
  publish: [
    {
      provider: "github",
      owner: "kodanix",
      repo: "Servus",
      releaseType: "release",
    },
  ],
  artifactName: "Servus-${version}-${os}-${arch}.${ext}",
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "resources/icon.png",
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "Servus",
    uninstallDisplayName: "Servus",
    deleteAppDataOnUninstall: false,
    include: "build/installer.nsh",
    license: "../LICENSE",
  },
  linux: {
    artifactName: "Servus-${version}-linux-x64.${ext}",
    syncDesktopName: true,
    target: [
      { target: "AppImage", arch: ["x64"] },
      { target: "deb", arch: ["x64"] },
    ],
    icon: "resources/icon.png",
    category: "Utility",
    synopsis: "A private workspace for local AI models",
    maintainer: "kodanix <kodanix@users.noreply.github.com>",
    desktop: {
      entry: { StartupWMClass: "Servus", Keywords: "AI;Chat;Models;" },
    },
  },
  deb: {
    fpm: ["--before-install", beforeInstall],
    depends: [
      "libgtk-3-0",
      "libnotify4",
      "libnss3",
      "libxss1",
      "libxtst6",
      "xdg-utils",
      "libatspi2.0-0",
      "libuuid1",
      "libsecret-1-0",
      "libatomic1",
      "libasound2t64 | libasound2",
      "libgbm1",
      "libxkbcommon0",
      "libgl1",
      "libgomp1",
      "libssl3t64 | libssl3",
    ],
  },
};
