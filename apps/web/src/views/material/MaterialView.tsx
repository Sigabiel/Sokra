import type { SearchHit } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Search } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import {
  DocumentPanel,
  DocumentsTable,
  PageDialog,
  UploadZone,
  useDocuments,
  WebPageForm,
} from "./documents.tsx";

const HIT_START = "\u0002";
const HIT_END = "\u0003";

/** Splits a snippet at the server's hit marks into plain and marked parts. */
export function snippetParts(text: string): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  let rest = text;
  while (rest) {
    const start = rest.indexOf(HIT_START);
    if (start < 0) {
      parts.push({ text: rest, hit: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), hit: false });
    const end = rest.indexOf(HIT_END, start + 1);
    const stop = end < 0 ? rest.length : end;
    parts.push({ text: rest.slice(start + 1, stop), hit: true });
    rest = rest.slice(stop + 1);
  }
  return parts;
}

function Snippet({ text }: { text: string }) {
  return (
    <span>
      {snippetParts(text).map((part, i) =>
        part.hit ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <mark key={i} className="rounded-xs bg-concept-soft px-0.5 text-foreground">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </span>
  );
}

export function SearchResults({ query, moduleId }: { query: string; moduleId?: string }) {
  const t = useT();
  const deferred = useDeferredValue(query.trim());
  const hits = useQuery({
    queryKey: ["search", deferred, moduleId ?? "all"],
    queryFn: () => api.search(deferred, moduleId),
    enabled: deferred.length > 1,
  });
  const [open, setOpen] = useState<SearchHit | null>(null);
  if (deferred.length < 2) return null;
  return (
    <section aria-label={t("material.search.results")} className="flex flex-col gap-2">
      {hits.data?.length === 0 && <Placeholder>{t("material.search.none", { query: deferred })}</Placeholder>}
      <ul className="flex flex-col gap-2">
        {hits.data?.map((hit) => (
          <li key={hit.sectionId}>
            <button
              type="button"
              onClick={() => setOpen(hit)}
              className="flex w-full flex-col gap-1 rounded-lg border bg-card p-4 text-left hover:border-ring/50 focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="search-hit"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{hit.title}</span>
                <span className="shrink-0 type-small text-muted-foreground">
                  {t("material.search.where", { document: hit.documentTitle, page: hit.pageStart })}
                </span>
              </span>
              <span className="type-small text-muted-foreground">
                <Snippet text={hit.snippet} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <PageDialog
          doc={{ id: open.documentId, title: open.documentTitle, url: open.documentUrl }}
          page={open.pageStart}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

export function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <div className="relative w-full md:w-72">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        className="pl-8 max-md:h-11"
        placeholder={t("material.search.placeholder")}
        aria-label={t("material.search.placeholder")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Documents with their indexing state, the selected one's details, and search. */
export function MaterialBrowser({ moduleId }: { moduleId?: string }) {
  const t = useT();
  const documents = useDocuments(moduleId);
  const [selected, setSelected] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const current = selected ?? (isMobile ? null : (documents.data?.[0]?.id ?? null));

  // Phones: the list, and a picked document on its own page with a back arrow.
  if (isMobile && current)
    return (
      <div className="flex flex-col gap-2">
        <Button variant="ghost" className="-ml-3 self-start" onClick={() => setSelected(null)}>
          <ChevronLeft aria-hidden />
          {t("material.backToList")}
        </Button>
        <DocumentPanel key={current} id={current} onDeleted={() => setSelected(null)} />
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <UploadZone moduleId={moduleId} />
      <WebPageForm moduleId={moduleId} />
      {documents.data?.length === 0 ? (
        <Placeholder>{t("material.empty")}</Placeholder>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
          <DocumentsTable
            documents={documents.data ?? []}
            selected={current}
            onSelect={setSelected}
            showModule={!moduleId}
          />
          {current && <DocumentPanel key={current} id={current} onDeleted={() => setSelected(null)} />}
        </div>
      )}
    </div>
  );
}

export function MaterialView() {
  const t = useT();
  const [query, setQuery] = useState("");
  return (
    <Page
      title={t("view.material.title")}
      back="/more"
      description={t("view.material.description")}
      actions={<SearchField value={query} onChange={setQuery} />}
    >
      {query.trim().length > 1 ? <SearchResults query={query} /> : <MaterialBrowser />}
    </Page>
  );
}
