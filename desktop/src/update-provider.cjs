const { Provider } = require("electron-updater");
const {
  validateManifest,
  releaseBase,
  REPOSITORY,
} = require("./release-manifest.cjs");
class SignedGitHubProvider extends Provider {
  constructor(options, updater, runtime) {
    super(runtime);
    this.options = options;
  }
  async getLatestVersion() {
    const filename = `servus-${this.options.platform}-${this.options.arch}.json`;
    const response = await fetch(
      `https://github.com/${REPOSITORY}/releases/latest/download/${filename}`,
      { signal: AbortSignal.timeout(30000) },
    );
    if (response.status === 404) {
      const error = new Error("No public release is available yet.");
      error.code = "SERVUS_NO_RELEASE";
      throw error;
    }
    if (!response.ok)
      throw new Error(
        "Could not check for updates. Check your connection and retry.",
      );
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 65536)
        throw new Error("Update manifest exceeded its size limit.");
      chunks.push(chunk);
    }
    const value = validateManifest(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
      this.options.publicKey,
      this.options.platform,
      this.options.arch,
    );
    return {
      version: value.version,
      releaseDate: value.created_at,
      files: value.files.map((file) => ({
        url: file.name,
        sha512: file.sha512,
        size: file.size,
      })),
    };
  }
  resolveFiles(info) {
    return info.files.map((file) => ({
      url: new URL(file.url, releaseBase(info.version)),
      info: file,
    }));
  }
}
module.exports = { SignedGitHubProvider };
