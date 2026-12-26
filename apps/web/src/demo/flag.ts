/**
 * True only in the demo build (`pnpm build:demo`, Vite mode "demo"). It is a constant at build time,
 * so everything behind it is left out of the normal app.
 */
export const DEMO: boolean = import.meta.env.MODE === "demo";
