/**
 * Shrinks the runtime node_modules of the Docker image (installed from dist/runtime-packages.json)
 * to what the bundled server loads. Runs in the build stage with plain Node:
 *
 *   node prune-runtime.mjs <dir with package.json and node_modules>
 *
 * - Packages only used by install scripts (prebuilt binary downloads) are removed with everything
 *   only they depend on.
 * - ONNX Runtime keeps the CPU library for this platform only (no Windows, macOS, CUDA, TensorRT).
 * - Sources, source maps, docs and pdf.js's viewer are removed.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const INSTALL_ONLY = new Set(["prebuild-install", "adm-zip", "global-agent"]);

const dir = process.argv[2];
if (!dir) throw new Error("Usage: node prune-runtime.mjs <dir>");
const modules = join(dir, "node_modules");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));

const installed = new Map();
for (const entry of readdirSync(modules)) {
  if (entry.startsWith(".")) continue;
  const names = entry.startsWith("@")
    ? readdirSync(join(modules, entry)).map((n) => `${entry}/${n}`)
    : [entry];
  for (const name of names) {
    const file = join(modules, name, "package.json");
    if (existsSync(file)) installed.set(name, read(file));
  }
}

const keep = new Set();
const queue = Object.keys(read(join(dir, "package.json")).dependencies ?? {});
while (queue.length) {
  const name = queue.pop();
  if (keep.has(name) || INSTALL_ONLY.has(name) || !installed.has(name)) continue;
  keep.add(name);
  const pkg = installed.get(name);
  queue.push(...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {}));
}
for (const name of installed.keys()) if (!keep.has(name)) rmSync(join(modules, name), { recursive: true });
rmSync(join(modules, ".bin"), { recursive: true, force: true });

const arch = process.arch;
const ort = join(modules, "onnxruntime-node/bin/napi-v6");
if (existsSync(ort)) {
  for (const os of readdirSync(ort)) {
    for (const cpu of readdirSync(join(ort, os))) {
      if (os !== "linux" || cpu !== arch) rmSync(join(ort, os, cpu), { recursive: true });
    }
  }
  for (const lib of readdirSync(join(ort, "linux", arch))) {
    if (lib.startsWith("libonnxruntime_providers_")) rmSync(join(ort, "linux", arch, lib));
  }
}

const remove = (...parts) => rmSync(join(modules, ...parts), { recursive: true, force: true });
remove("pdfjs-dist", "web");
remove("pdfjs-dist", "types");
remove("better-sqlite3", "deps");
remove("better-sqlite3", "src");
const sqliteBuild = join(modules, "better-sqlite3/build");
if (existsSync(sqliteBuild)) {
  for (const entry of readdirSync(sqliteBuild))
    if (entry !== "Release") remove("better-sqlite3", "build", entry);
  for (const entry of readdirSync(join(sqliteBuild, "Release")))
    if (entry !== "better_sqlite3.node") remove("better-sqlite3", "build", "Release", entry);
}

// Source maps and docs, anywhere.
const walk = (path) => {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(map|md|markdown)$/i.test(entry.name) && !/^license/i.test(entry.name)) rmSync(full);
  }
};
walk(modules);

console.log(`Runtime packages: ${[...keep].sort().join(", ")}`);
