import { describe, expect, it } from "vitest";
import { visualDocument } from "./VisualPanel.tsx";

describe("visualDocument", () => {
  it("puts the CSP first in head, then the drawing kit", () => {
    const doc = visualDocument(
      '<!doctype html><html lang="de"><head><script>x()</script></head><body></body></html>',
    );
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("window.Sokra"));
    expect(doc.indexOf("window.Sokra")).toBeLessThan(doc.indexOf("<script>x()"));
    expect(doc).toContain("connect-src 'none'");
  });

  it("wraps a fragment into a document with the CSP and the kit", () => {
    const doc = visualDocument("<svg></svg>");
    expect(doc).toMatch(
      /^<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/,
    );
    expect(doc).toMatch(/<\/head><body><svg><\/svg><\/body><\/html>$/);
    // The kit sits in one inline script that nothing inside it closes early.
    expect(doc.match(/<\/script>/g)).toHaveLength(1);
    expect(visualDocument("<html><body>x</body></html>")).toContain("<html><head><meta charset");
  });
});
