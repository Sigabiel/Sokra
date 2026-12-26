# sokra.dev landing page

Static landing page for sokra.dev: one `index.html` with inline CSS and JS, screenshots in `assets/` (WebP, made from `.github/readme/`). No build step; Google Fonts and KaTeX (cdnjs) are the only external resources.

Preview locally:

```bash
python3 -m http.server -d site 8000
```

Colors follow the design tokens (light and dark via `light-dark()`), and every animation is off under `prefers-reduced-motion`.

## Demo

The landing page links to the clickable demo of the app at [demo.sokra.dev](https://demo.sokra.dev). It is a Cloudflare Worker of its own, built from this repository with these settings:

| Setting | Value |
| --- | --- |
| Root directory | `/` |
| Build command | `pnpm install --frozen-lockfile && pnpm build:demo` |
| Deploy command | `npx wrangler deploy --assets=apps/web/dist-demo --name=sokra-demo --compatibility-date=2026-12-01` |
| Custom domain | `demo.sokra.dev` |

`pnpm build:demo` writes plain static files to `apps/web/dist-demo/` (not committed), so any static host works too.
