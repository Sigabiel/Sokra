/**
 * Bundles the server into dist/serve.mjs for the Docker image, so the runtime needs neither tsx nor
 * esbuild (Go binaries) nor the Prisma CLI, and only the packages that must stay files on disk:
 * native modules and pdf.js (which loads its worker and fonts by path).
 *
 *   tsx scripts/bundle.ts            writes dist/serve.mjs and dist/runtime-packages.json
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
/** Installed next to the bundle; everything else is inlined. */
export const EXTERNAL = ["better-sqlite3", "sqlite-vec", "@napi-rs/canvas", "onnxruntime-node", "pdfjs-dist"];

const version: string = JSON.parse(readFileSync(resolve(root, "../../package.json"), "utf8")).version;

await build({
  entryPoints: [resolve(root, "scripts/serve.ts")],
  outfile: resolve(root, "dist/serve.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: EXTERNAL,
  // Transformers.js imports sharp for image inputs; Sokra only embeds text, so it gets an empty
  // module and the image libraries (libvips) stay out of the image.
  alias: { sharp: resolve(root, "scripts/no-sharp.ts") },
  define: { "process.env.SOKRA_VERSION": JSON.stringify(version) },
  // CommonJS dependencies inside an ES module bundle still call require().
  banner: {
    js: "import { createRequire as __sokraRequire } from 'node:module'; const require = __sokraRequire(import.meta.url);",
  },
  legalComments: "none",
  logLevel: "warning",
});

// The exact versions installed now, for `npm install` of the externals in the image. Some are
// dependencies of dependencies (onnxruntime-node comes with Transformers.js).
const bases = [
  resolve(root, "package.json"),
  realpathSync(resolve(root, "node_modules/@huggingface/transformers/package.json")),
];
function installedVersion(name: string): string {
  for (const base of bases) {
    let entry: string;
    try {
      entry = createRequire(base).resolve(name);
    } catch {
      continue;
    }
    for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
      const file = join(dir, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: string; version: string };
      if (pkg.name === name) return pkg.version;
    }
  }
  throw new Error(`Cannot find the installed version of ${name}`);
}
const deps = Object.fromEntries(EXTERNAL.map((name) => [name, installedVersion(name)]));
writeFileSync(
  resolve(root, "dist/runtime-packages.json"),
  `${JSON.stringify({ name: "sokra-server-runtime", private: true, type: "module", dependencies: deps }, null, 2)}\n`,
);
console.log(
  `dist/serve.mjs (Sokra ${version}), externals: ${Object.entries(deps)
    .map(([n, v]) => `${n}@${v}`)
    .join(", ")}`,
);
