// Renders the app icons in public/icons from the logo mark (docs/design-system/logo/sokra-mark.svg):
// node apps/web/scripts/build-icons.mjs. Colors are the surface and accent tokens (light theme).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const mark = readFileSync(join(root, "../../docs/design-system/logo/sokra-mark.svg"), "utf8");
const path = /<path [^>]*d="([^"]+)"/.exec(mark)?.[1];
if (!path) throw new Error("no path in sokra-mark.svg");
const tokens = JSON.parse(readFileSync(join(root, "../../docs/design-system/tokens.json"), "utf8"));
const color = (name) => tokens.color.tokens.find((t) => t.name === name).value.light;
const surface = color("surface");
const accent = color("accent");

/**
 * One icon: the mark (viewBox 48 × 22.7) centered at `scale` of the width, on a background.
 * `radius` rounds the corners (as a share of the size); maskable icons are full bleed, because the
 * platform cuts its own shape, and keep the mark inside the 80 % safe zone.
 */
function svg(icon) {
  const { size, scale, background, stroke, radius = 0 } = icon;
  const w = size * scale;
  const h = (w * 22.7) / 48;
  const bg = background
    ? `<rect width="${size}" height="${size}" rx="${size * radius}" fill="${background}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bg}
<g transform="translate(${(size - w) / 2} ${(size - h) / 2}) scale(${w / 48})">
<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${icon.weight ?? 3}" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

const ICONS = {
  "icon-192.png": { size: 192, scale: 0.68, background: surface, stroke: accent, radius: 0.22 },
  "icon-512.png": { size: 512, scale: 0.68, background: surface, stroke: accent, radius: 0.22 },
  "maskable-512.png": { size: 512, scale: 0.6, background: surface, stroke: accent },
  "apple-touch-icon.png": { size: 180, scale: 0.66, background: surface, stroke: accent },
  // Android shows the badge as a white silhouette in the status bar.
  "badge-96.png": { size: 96, scale: 0.86, stroke: "#FFFFFF", weight: 4 },
};

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, icon] of Object.entries(ICONS)) {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(`<body style="margin:0;background:transparent">${svg(icon)}</body>`);
  await page.locator("svg").screenshot({ path: join(root, "public/icons", name), omitBackground: true });
  console.log(name);
}
await browser.close();
