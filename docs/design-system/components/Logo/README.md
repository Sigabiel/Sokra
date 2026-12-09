# Logo

The mark is one continuous stroke that loops back on itself three times, each loop a little different and further from the last. Going back to something is how it sticks: the gaps grow like review intervals in spaced repetition. It is about the method, not about one feature such as voice.

- **Color:** the stroke is `accent`, on any surface. No background tile, no second color. Light `#0B6E69`, dark `#4FC1B5`.
- **Wordmark:** “Sokra” in IBM Plex Sans 600, `ink`, to the right of the mark (`lh-logo`). Gap 10 px at sidebar size, `space-4` at large size.
- **Sizes:** 17 px tall in the sidebar (`lh-logo`), 34 px for large placements (`lh-logo-lg`). Below 16 px wide use the favicon instead.
- **Inline:** paste the SVG with `stroke="currentColor"` inside `.lh-logo-mark`; the color comes from CSS.
- **Do not** put the mark in a filled square, recolor it with `live` or `concept`, rotate it, outline it or redraw the loops evenly. The uneven loops are the point.

## Files

| File | Use |
| --- | --- |
| `../../logo/sokra-mark.svg` | Mark, follows the system color scheme (light/dark) |
| `../../logo/sokra-mark-light.svg`, `sokra-mark-dark.svg` | Mark with a fixed color, for places without `prefers-color-scheme` |
| `../../logo/favicon.svg` | Square favicon, follows the color scheme |
