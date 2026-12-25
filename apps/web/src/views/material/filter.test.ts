import type { DocumentSummary } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { filterDocuments, PAGE_SIZE, pageOf, siteCounts, sortDocuments, UNRATED } from "./filter.ts";

const doc = (title: string, patch: Partial<DocumentSummary> = {}): DocumentSummary => ({
  id: title,
  title,
  moduleId: "a",
  moduleName: "Analysis II",
  pageCount: 4,
  kind: "script",
  status: "ready",
  progress: 4,
  error: null,
  visionPages: 0,
  sectionCount: 1,
  linkedSections: 0,
  createdAt: "2026-12-18T10:00:00.000Z",
  url: null,
  site: null,
  trust: null,
  fetchedAt: null,
  ...patch,
});
const web = (title: string, site: string, patch: Partial<DocumentSummary> = {}) =>
  doc(title, { kind: "web", site, trust: "primary", moduleId: "d", moduleName: "DevOps", ...patch });

const DOCS = [
  doc("Problem set 10", { status: "queued", kind: null, createdAt: "2026-12-21T10:00:00.000Z" }),
  doc("Problem set 9", { pageCount: 3 }),
  doc("Übungsblatt Schrödinger", { status: "failed" }),
  web("Storage drivers", "docs.docker.com", { pageCount: 12 }),
  web("Dockerfile best practices", "docs.docker.com"),
  web("Docker layers explained", "devopscube.top", { trust: "unrated" }),
];
const titles = (docs: DocumentSummary[]) => docs.map((d) => d.title);

describe("filtering documents", () => {
  it("finds words of the name and the site, in any order, case and accents", () => {
    expect(titles(filterDocuments(DOCS, { q: "docker" }))).toHaveLength(3);
    expect(titles(filterDocuments(DOCS, { q: "drivers DOCKER.com" }))).toEqual(["Storage drivers"]);
    expect(titles(filterDocuments(DOCS, { q: "ubungsblatt schrodinger" }))).toHaveLength(1);
    expect(filterDocuments(DOCS, { q: "  " })).toHaveLength(DOCS.length);
  });

  it("combines type, module, site and state", () => {
    expect(filterDocuments(DOCS, { type: "file" })).toHaveLength(3);
    expect(filterDocuments(DOCS, { type: "file", state: "busy" })).toHaveLength(1);
    expect(filterDocuments(DOCS, { moduleId: "d", site: "docs.docker.com" })).toHaveLength(2);
    expect(titles(filterDocuments(DOCS, { site: UNRATED }))).toEqual(["Docker layers explained"]);
  });

  it("counts a filter's options under every other filter", () => {
    const filters = { q: "docker", site: "devopscube.top" };
    expect(siteCounts(filterDocuments(DOCS, filters, "site"))).toEqual([
      { site: "docs.docker.com", count: 2 },
      { site: "devopscube.top", count: 1 },
    ]);
  });
});

describe("sorting documents", () => {
  const source = (d: DocumentSummary) => d.site ?? "Script";
  it("puts the newest first, then by name with numbers in order", () => {
    expect(titles(sortDocuments(DOCS, {}, source))[0]).toBe("Problem set 10");
    const names = titles(sortDocuments(DOCS, { sort: "name" }, source));
    expect(names.indexOf("Problem set 9")).toBeLessThan(names.indexOf("Problem set 10"));
  });

  it("sorts by pages and by what needs attention", () => {
    expect(titles(sortDocuments(DOCS, { sort: "pages" }, source))[0]).toBe("Storage drivers");
    expect(titles(sortDocuments(DOCS, { sort: "pages", dir: "asc" }, source))[0]).toBe("Problem set 9");
    expect(titles(sortDocuments(DOCS, { sort: "status" }, source)).slice(0, 2)).toEqual([
      "Problem set 10",
      "Übungsblatt Schrödinger",
    ]);
  });
});

describe("paging documents", () => {
  const many = Array.from({ length: PAGE_SIZE * 2 + 1 }, (_, i) => doc(`Sheet ${i}`));

  it("stays within the pages there are", () => {
    expect(pageOf(many, {})).toBe(1);
    expect(pageOf(many, { page: 2 })).toBe(2);
    expect(pageOf(many, { page: 9 })).toBe(3);
    expect(pageOf([], { page: 2 })).toBe(1);
  });

  it("shows the page of the open document unless one is asked for", () => {
    expect(pageOf(many, { doc: `Sheet ${PAGE_SIZE}` })).toBe(2);
    expect(pageOf(many, { doc: `Sheet ${PAGE_SIZE}`, page: 1 })).toBe(1);
    expect(pageOf(many, { doc: "gone" })).toBe(1);
  });
});
