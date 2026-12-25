import type { DocumentSummary } from "@sokra/shared";

export const DOCUMENT_TYPES = ["file", "web"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_STATES = ["busy", "failed", "ready"] as const;
export type DocumentState = (typeof DOCUMENT_STATES)[number];
export const DOCUMENT_SORTS = ["added", "name", "module", "source", "pages", "status"] as const;
export type DocumentSort = (typeof DOCUMENT_SORTS)[number];
export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

/** Value of the site filter for every site that no trust list knows. No domain looks like this. */
export const UNRATED = "unrated";

/** What the raw material table shows. The Raw material view keeps it in the address. */
export interface MaterialFilters {
  q?: string;
  type?: DocumentType;
  moduleId?: string;
  site?: string;
  state?: DocumentState;
  sort?: DocumentSort;
  dir?: SortDirection;
  /** The open document. */
  doc?: string;
  /** Page of the table, from 1. Without one, the page of the open document. */
  page?: number;
}

/** The filters that narrow the list, as opposed to its order and the open row. */
export const FILTER_KEYS = ["q", "type", "moduleId", "site", "state"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

export const typeOf = (doc: DocumentSummary): DocumentType => (doc.kind === "web" ? "web" : "file");
export const stateOf = (doc: DocumentSummary): DocumentState =>
  doc.status === "queued" || doc.status === "processing" ? "busy" : doc.status;

/** Lowercase without accents, so "schrodinger" finds "Schrödinger". */
const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word must occur in the name or the site, in any order. */
function matchesName(doc: DocumentSummary, query: string): boolean {
  const haystack = fold(`${doc.title} ${doc.site ?? ""}`);
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

const MATCH: Record<FilterKey, (doc: DocumentSummary, value: string) => boolean> = {
  q: matchesName,
  type: (doc, value) => typeOf(doc) === value,
  moduleId: (doc, value) => doc.moduleId === value,
  site: (doc, value) => (value === UNRATED ? doc.trust === "unrated" : doc.site === value),
  state: (doc, value) => stateOf(doc) === value,
};

/**
 * Documents that pass the filters. `except` leaves one filter out: the counts next to a filter's
 * options respect every other filter, so an option with a count never leads to an empty list.
 */
export function filterDocuments(
  documents: DocumentSummary[],
  filters: MaterialFilters,
  except?: FilterKey,
): DocumentSummary[] {
  const active = FILTER_KEYS.filter((key) => key !== except && filters[key]);
  return documents.filter((doc) => active.every((key) => MATCH[key](doc, filters[key] ?? "")));
}

/** Newest and longest first; everything else from A to Z. */
export const defaultDirection = (sort: DocumentSort): SortDirection =>
  sort === "added" || sort === "pages" ? "desc" : "asc";

const STATUS_ORDER = { processing: 0, queued: 1, failed: 2, ready: 3 };

export function sortDocuments(
  documents: DocumentSummary[],
  { sort = "added", dir = defaultDirection(sort) }: MaterialFilters,
  sourceLabel: (doc: DocumentSummary) => string,
): DocumentSummary[] {
  const text = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const compare: Record<DocumentSort, (a: DocumentSummary, b: DocumentSummary) => number> = {
    added: (a, b) => a.createdAt.localeCompare(b.createdAt),
    name: (a, b) => text(a.title, b.title),
    module: (a, b) => text(a.moduleName ?? "", b.moduleName ?? ""),
    source: (a, b) => text(sourceLabel(a), sourceLabel(b)),
    pages: (a, b) => (a.pageCount ?? 0) - (b.pageCount ?? 0),
    status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...documents].sort((a, b) => sign * compare[sort](a, b) || text(a.title, b.title));
}

/** Documents per page of the table. */
export const PAGE_SIZE = 25;

/** The page to show: the requested one if it exists, else the one with the open document. */
export function pageOf(documents: DocumentSummary[], { page, doc }: MaterialFilters): number {
  const last = Math.max(1, Math.ceil(documents.length / PAGE_SIZE));
  if (page) return Math.min(page, last);
  const index = doc ? documents.findIndex((d) => d.id === doc) : -1;
  return index < 0 ? 1 : Math.floor(index / PAGE_SIZE) + 1;
}

/** Sites of the web pages with how many pages each has, the most used first. */
export function siteCounts(documents: DocumentSummary[]): { site: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { site } of documents) if (site) counts.set(site, (counts.get(site) ?? 0) + 1);
  return [...counts]
    .map(([site, count]) => ({ site, count }))
    .sort((a, b) => b.count - a.count || a.site.localeCompare(b.site));
}
