/**
 * Entry point of the Docker image: start the server in one Node process (the image has no shell).
 * Bundled by scripts/bundle.ts into dist/serve.mjs. Each workspace applies pending migrations when it
 * opens (src/workspaces.ts), read from ../prisma/migrations either way.
 */
await import("../src/index.ts");
