/**
 * Stand-in for sharp in the bundled server. Transformers.js imports sharp for image inputs and
 * refuses to load without it; Sokra only embeds text, so a stub that fails when actually used keeps
 * the image libraries (libvips) out of the Docker image.
 */
export default function sharp(): never {
  throw new Error("Image inputs are not supported by the Sokra server bundle.");
}
