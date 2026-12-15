#!/usr/bin/env python3
"""Generates docs/design-system/tokens.css from docs/design-system/tokens.json.

tokens.json is the single source of truth. Run after every change to it:
    python3 scripts/build-tokens.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs/design-system/tokens.json"
OUT = ROOT / "docs/design-system/tokens.css"


def main() -> None:
    d = json.loads(SRC.read_text(encoding="utf-8"))
    light, dark, common = [], [], []

    for t in d["color"]["tokens"]:
        light.append(f"  --{t['name']}: {t['value']['light']};")
        dark.append(f"  --{t['name']}: {t['value']['dark']};")

    for key, fam in d["type"]["families"].items():
        common.append(f"  --font-{key}: {fam};")
    for group in d["type"]["groups"]:
        for s in group["styles"]:
            n = s["name"]
            common.append(
                f"  --text-{n}: {s['fontWeight']} {s['fontSize']}/{s['lineHeight']} var(--font-{group['family']});"
            )
    for section in ("spacing", "radius", "shadow", "motion"):
        for t in d[section]["tokens"]:
            common.append(f"  --{t['name']}: {t['value']};")

    css = [
        "/* Generated from tokens.json by scripts/build-tokens.py. Do not edit by hand. */",
        "",
        ":root {",
        "  color-scheme: light;",
        *common,
        *light,
        "}",
        "",
        "/* Dark theme: opt-in only, until the dark mode is designed for every view. */",
        ":root[data-theme=\"dark\"] {",
        "  color-scheme: dark;",
        *dark,
        "}",
        "",
    ]
    OUT.write_text("\n".join(css), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
