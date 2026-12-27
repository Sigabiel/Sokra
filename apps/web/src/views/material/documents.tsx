import type { DocumentDetail, DocumentSummary, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BookOpen, ExternalLink, FileText, LoaderCircle, RotateCw, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Combobox } from "@/components/Combobox.tsx";
import { TrustBadge, WebPageView } from "@/components/sources.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { ConfirmDialog } from "@/views/flashcards/ConfirmDialog.tsx";
import { SectionList } from "./SectionList.tsx";

const busy = (d: DocumentSummary) => d.status === "queued" || d.status === "processing";

/** Documents of one module or all of them; refreshes itself while something is being indexed. */
export function useDocuments(moduleId?: string) {
  return useQuery({
    queryKey: ["documents", moduleId ?? "all"],
    queryFn: () => api.documents(moduleId),
    refetchInterval: (query) => (query.state.data?.some(busy) ? 1500 : false),
  });
}

/** Reasons a web page could not be saved, each with its own message. */
const WEB_ERRORS = ["not_allowed", "blocked", "not_readable", "fetch_failed", "failed"] as const;

/** The reason a web page could not be saved, as the end of its message key (`sources.error.…`). */
export function webErrorOf(error: Error): (typeof WEB_ERRORS)[number] {
  const code = error instanceof ApiError ? error.code : "failed";
  return WEB_ERRORS.find((e) => e === code) ?? "failed";
}

/** What a document is, short: the site of a web page, else slides or script. */
export function sourceLabel(t: ReturnType<typeof useT>, doc: DocumentSummary): string {
  if (doc.kind === "web") return doc.site ?? "";
  return doc.kind ? t(`material.source.${doc.kind}`) : t("material.kind.pending");
}

const methodLabel = (t: ReturnType<typeof useT>, doc: DocumentSummary) =>
  doc.kind === "script"
    ? t("material.kind.script")
    : doc.kind === null
      ? t("material.kind.pending")
      : t(doc.visionPages > 0 ? "material.kind.slidesVision" : "material.kind.slides");

const flattenOutline = (nodes: OutlineNodeDto[], prefix = ""): { id: string; label: string }[] =>
  nodes.flatMap((node, i) => {
    const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
    return [{ id: node.id, label: `${number} ${node.title}` }, ...flattenOutline(node.children, number)];
  });

export function PageDialog({
  doc,
  page,
  quote,
  onClose,
}: {
  doc: { id: string; title: string; url?: string | null };
  page: number;
  /** Web pages: the passage to highlight and scroll to. */
  quote?: string | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {doc.url ? doc.title : t("material.page.title", { document: doc.title, page })}
          </DialogTitle>
          <DialogDescription>
            <a
              href={doc.url ?? api.documentFileUrl(doc.id)}
              target="_blank"
              rel="noreferrer"
              className="underline-offset-4 hover:underline"
            >
              {doc.url ? t("sources.openSite") : t("material.page.openPdf")}
            </a>
          </DialogDescription>
        </DialogHeader>
        {doc.url ? (
          <WebPageView documentId={doc.id} page={page} quote={quote} />
        ) : (
          <img
            src={api.pageImageUrl(doc.id, page)}
            alt={t("material.page.alt", { document: doc.title, page })}
            className="w-full rounded-md border dark:brightness-90"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const NO_MODULE = "none";
/** Citing concepts named before the rest is only counted. */
const CITED_SHOWN = 5;

/**
 * An open document: its sections with their place in the outline, where it comes from, which concepts
 * cite it, and what can be done with it. Opens inside the table; on phones it is a page of its own.
 */
export function DocumentDetails({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const doc = useQuery({
    queryKey: ["document", id],
    queryFn: () => api.document(id),
    refetchInterval: (query) => (query.state.data && busy(query.state.data) ? 1500 : false),
  });
  const moduleId = doc.data?.moduleId;
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId ?? ""),
    enabled: Boolean(moduleId),
  });
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const [page, setPage] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["documents"] });
    void queryClient.invalidateQueries({ queryKey: ["document", id] });
  };
  const again = useMutation({
    mutationFn: async (web: boolean) => {
      await (web ? api.refetchDocument(id) : api.reindexDocument(id));
    },
    onSuccess: refresh,
  });
  const move = useMutation({
    mutationFn: (to: string | null) => api.bulkDocuments({ action: "moveModule", ids: [id], moduleId: to }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteDocument(id),
    onSuccess: () => {
      onDeleted();
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
  if (doc.isError) return <p className="p-4 text-muted-foreground">{t("material.notFound")}</p>;
  if (!doc.data) return <div className="m-4 h-40 rounded-md shimmer" />;
  const d: DocumentDetail = doc.data;
  const web = d.kind === "web";
  const outline = module.data ? flattenOutline(module.data.outline) : [];

  return (
    <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="document-details">
      <div className="flex min-w-0 flex-col gap-3 max-lg:order-last">
        {d.status === "failed" && (
          <p className="type-small text-rate-again">{t("material.failed", { message: d.error ?? "" })}</p>
        )}
        {busy(d) && (
          <p className="flex items-center gap-2 type-small text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />
            {d.pageCount && !web
              ? t("material.step.pages", { done: d.progress, total: d.pageCount })
              : t("material.step.opening")}
          </p>
        )}
        {d.sections.length > 0 && <SectionList doc={d} outline={outline} onPage={setPage} />}
      </div>

      <aside className="flex min-w-0 flex-col gap-2" aria-label={t("material.details")}>
        <h3 className="type-label text-muted-foreground max-lg:sr-only">{t("material.details")}</h3>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 type-small">
          {web ? (
            <>
              <Fact label={t("material.fact.address")}>
                <a
                  href={d.url ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-primary underline-offset-4 hover:underline"
                >
                  {d.url?.replace(/^https?:\/\//, "")}
                </a>
              </Fact>
              <Fact label={t("material.fact.rating")}>
                <TrustBadge trust={d.trust} />
              </Fact>
              <Fact label={t("material.fact.saved")}>
                {t("material.web.saved", {
                  parts: d.pageCount ?? 0,
                  date: Date.parse(d.fetchedAt ?? d.createdAt),
                })}
              </Fact>
            </>
          ) : (
            <>
              <Fact label={t("material.fact.readAs")}>{methodLabel(t, d)}</Fact>
              <Fact label={t("material.column.pages")}>{d.pageCount ?? "–"}</Fact>
              <Fact label={t("material.fact.uploaded")}>
                {t("material.fact.date", { date: Date.parse(d.createdAt) })}
              </Fact>
            </>
          )}
          {d.citedBy.length > 0 && (
            <Fact label={t("material.fact.citedBy")}>
              {d.citedBy.slice(0, CITED_SHOWN).map((concept, i) => (
                <span key={concept.id}>
                  {i > 0 && ", "}
                  <Link
                    to="/concepts"
                    search={{ id: concept.id }}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {concept.name}
                  </Link>
                </span>
              ))}
              {d.citedBy.length > CITED_SHOWN &&
                ` ${t("material.fact.citedMore", { count: d.citedBy.length - CITED_SHOWN })}`}
            </Fact>
          )}
          <Fact label={t("material.column.module")}>
            <Combobox
              aria-label={t("material.column.module")}
              value={d.moduleId ?? NO_MODULE}
              onChange={(v) => v !== (d.moduleId ?? NO_MODULE) && move.mutate(v === NO_MODULE ? null : v)}
              options={[
                ...(modules.data ?? [])
                  .filter((m) => !m.archivedAt || m.id === d.moduleId)
                  .map((m) => ({ value: m.id, label: m.name })),
                { value: NO_MODULE, label: t("material.noModule") },
              ]}
              className="h-8 w-full max-md:h-11"
              disabled={move.isPending}
            />
          </Fact>
        </dl>
      </aside>

      <footer className="flex flex-wrap items-center gap-2 border-t border-dashed pt-3 max-lg:order-first max-lg:border-0 max-lg:pt-0 max-md:[&>*]:h-11 lg:col-span-2">
        <Button asChild size="sm" className="max-md:flex-1">
          <a href={(web && d.url) || api.documentFileUrl(d.id)} target="_blank" rel="noreferrer">
            {web ? <ExternalLink aria-hidden /> : <BookOpen aria-hidden />}
            {t(web ? "sources.openSite" : "material.openOriginal")}
          </a>
        </Button>
        {web && d.status === "ready" && (
          <Button variant="outline" size="sm" className="max-md:flex-1" onClick={() => setPage(1)}>
            <FileText aria-hidden />
            {t("material.web.showCopy")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => again.mutate(web)}
          disabled={busy(d) || again.isPending}
        >
          <RotateCw aria-hidden className={again.isPending ? "animate-spin" : undefined} />
          {t(web ? "material.web.refetch" : "material.reindex")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto text-rate-again hover:text-rate-again"
          onClick={() => setConfirmDelete(true)}
          disabled={remove.isPending}
        >
          <Trash2 aria-hidden />
          {t("material.delete")}
        </Button>
        {again.isError && (
          <p role="alert" className="h-auto! basis-full type-small text-rate-again">
            {t(web ? `sources.error.${webErrorOf(again.error)}` : "material.actionFailed")}
          </p>
        )}
        {(move.isError || remove.isError) && (
          <p role="alert" className="h-auto! basis-full type-small text-rate-again">
            {t("material.actionFailed")}
          </p>
        )}
      </footer>
      {page !== null && <PageDialog doc={d} page={page} onClose={() => setPage(null)} />}
      <DeleteDialog
        open={confirmDelete}
        count={1}
        onOpenChange={setConfirmDelete}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

export function DeleteDialog({
  open,
  count,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  count: number;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const t = useT();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("material.deleteTitle", { count })}
      body={t("material.deleteBody")}
      action={t("material.delete")}
      onConfirm={onConfirm}
    />
  );
}
