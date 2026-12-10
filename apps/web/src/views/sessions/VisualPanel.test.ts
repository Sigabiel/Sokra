import { describe, expect, it } from "vitest";
import { visualDocument } from "./VisualPanel.tsx";

describe("visualDocument", () => {
  it("puts the CSP first in head", () => {
    const doc = visualDocument(
      '<!doctype html><html lang="de"><head><script>x()</script></head><body></body></html>',
    );
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<script>"));
    expect(doc).toContain("connect-src 'none'");
  });

  it("wraps a fragment into a document with the CSP", () => {
    expect(visualDocument("<svg></svg>")).toMatch(
      /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"[^>]*><\/head><body><svg><\/svg><\/body><\/html>$/,
    );
    expect(visualDocument("<html><body>x</body></html>")).toContain("<html><head><meta charset");
  });
});
