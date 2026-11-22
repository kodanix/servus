import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const sourceRoot = fileURLToPath(new URL("../src/", import.meta.url));
const modules = new Map();

// Load pure production TypeScript in memory; no build output or app server.
export function loadSource(path) {
  const filename = resolve(sourceRoot, path);
  const within = relative(sourceRoot, filename);
  if (within.startsWith("..") || isAbsolute(within)) {
    throw new Error("Unit source must be within frontend/src");
  }
  if (modules.has(filename)) return modules.get(filename).exports;
  if (filename.endsWith(".json"))
    return JSON.parse(readFileSync(filename, "utf8"));
  const module = { exports: {} };
  modules.set(filename, module);
  const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const require = (specifier) => {
    if (!specifier.startsWith(".")) return createRequire(filename)(specifier);
    const target = resolve(dirname(filename), specifier);
    const match = [
      target,
      `${target}.ts`,
      `${target}.tsx`,
      resolve(target, "index.ts"),
    ].find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    );
    if (!match) throw new Error(`Cannot load ${specifier} from ${filename}`);
    return loadSource(relative(sourceRoot, match));
  };
  new Function("require", "module", "exports", compiled)(
    require,
    module,
    module.exports,
  );
  return module.exports;
}
