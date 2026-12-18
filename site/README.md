# sokra.dev landing page

Static landing page for sokra.dev: one `index.html` with inline CSS and JS, screenshots in `assets/` (WebP, made from `.github/readme/`). No build step; Google Fonts and KaTeX (cdnjs) are the only external resources.

Preview locally:

```bash
python3 -m http.server -d site 8000
```

Colors follow the design tokens (light and dark via `light-dark()`), and every animation is off under `prefers-reduced-motion`.
