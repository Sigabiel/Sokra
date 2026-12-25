# sokra.dev landing page

Static landing page for sokra.dev: one `index.html` with inline CSS and JS, screenshots in `assets/` (WebP, made from `.github/readme/`). No build step; Google Fonts and KaTeX (cdnjs) are the only external resources.

Preview locally:

```bash
python3 -m http.server -d site 8000
```

Colors follow the design tokens (light and dark via `light-dark()`), and every animation is off under `prefers-reduced-motion`.

## Demo

`pnpm build:demo` (in the repository root) builds the clickable demo of the app into `site/demo/`, so it is served at `/demo/` next to this page. The folder is not committed. On a host that deploys `site/`, run it as the build command first, for example with `/site` as the root directory:

```bash
cd .. && pnpm install --frozen-lockfile && pnpm build:demo
```
