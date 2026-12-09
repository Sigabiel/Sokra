import type { DocumentDetail, DocumentSummary, ModuleDetail, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Circle, FileText, LoaderCircle, RotateCw, Trash2, TriangleAlert, Upload } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

const NO_MODULE = "none";
const busy = (d: DocumentSummary) => d.status === "queued" || d.status === "processing";

/** Documents of one module or all of them; refreshes itself while something is being indexed. */
export function useDocuments(moduleId?: string) {
  return useQuery({
    queryKey: ["documents", moduleId ?? "all"],
    queryFn: () => api.documents(moduleId),
    refetchInterval: (query) => (query.state.data?.some(busy) ? 1500 : false),
  });
}

/** Drop zone and file picker. Without a fixed module, the learner picks one first. */
export function UploadZone({ moduleId: fixedModule }: { moduleId?: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules, enabled: !fixedModule });
  const active = modules.data?.filter((m) => !m.archivedAt) ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const moduleId = fixedModule ?? chosen ?? active[0]?.id ?? NO_MODULE;
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) await api.uploadDocument(file, moduleId === NO_MODULE ? null : moduleId);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
  });

  const take = (list: FileList | null) => {
    const files = [...(list ?? [])];
    const pdfs = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    setRejected(files.filter((f) => !pdfs.includes(f)).map((f) => f.name));
    if (pdfs.length) upload.mutate(pdfs);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    take(event.dataTransfer.files);
  };

  return (
    <section
      aria-label={t("material.upload.label")}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex flex-wrap items-center gap-4 rounded-lg border border-dashed border-line-strong p-5",
        dragging && "border-primary bg-accent",
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-md bg-accent text-primary">
        {upload.isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Upload aria-hidden />}
      </span>
      <div className="flex min-w-60 flex-1 flex-col">
        <p className="type-body font-medium">{t("material.upload.title")}</p>
        <p className="type-small text-muted-foreground">{t("material.upload.note")}</p>
        {upload.isError && <p className="type-small text-rate-again">{t("material.upload.error")}</p>}
        {rejected.length > 0 && (
          <p className="type-small text-rate-again">
            {t("material.upload.rejected", { files: rejected.join(", ") })}
          </p>
        )}
      </div>
      {!fixedModule && (
        <Select value={moduleId} onValueChange={setChosen}>
          <SelectTrigger className="w-56" aria-label={t("material.upload.module")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {active.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
            <SelectItem value={NO_MODULE}>{t("material.noModule")}</SelectItem>
          </SelectContent>
        </Select>
      )}
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        data-testid="upload-input"
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      <Button variant="outline" onClick={() => input.current?.click()} disabled={upload.isPending}>
        {t("material.upload.choose")}
      </Button>
    </section>
  );
}

export function StatusBadge({ doc }: { doc: DocumentSummary }) {
  const t = useT();
  if (doc.status === "ready") {
    return (
      <Badge variant="secondary" className="text-rate-good">
        {t("material.status.ready")}
      </Badge>
    );
  }
  if (doc.status === "failed") {
    return (
      <Badge variant="secondary" className="text-rate-again">
        {t("material.status.failed")}
      </Badge>
    );
  }
  if (doc.status === "queued") return <Badge variant="outline">{t("material.status.queued")}</Badge>;
  const percent = doc.pageCount ? Math.round((doc.progress / doc.pageCount) * 100) : 0;
  return (
    <Badge variant="secondary" className="bg-accent text-primary">
      {t("material.status.processing", { percent })}
    </Badge>
  );
}

const methodLabel = (t: ReturnType<typeof useT>, doc: DocumentSummary) =>
  doc.kind === null
    ? t("material.kind.pending")
    : doc.kind === "slides"
      ? doc.visionPages > 0
        ? t("material.kind.slidesVision")
        : t("material.kind.slides")
      : t("material.kind.script");

export function DocumentsTable({
  documents,
  selected,
  onSelect,
  showModule,
}: {
  documents: DocumentSummary[];
  selected: string | null;
  onSelect: (id: string) => void;
  showModule: boolean;
}) {
  const t = useT();
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b type-label text-muted-foreground">
            <th className="py-3 pl-4 font-normal">{t("material.table.document")}</th>
            {showModule && <th className="py-3 font-normal">{t("material.table.module")}</th>}
            <th className="py-3 font-normal">{t("material.table.pages")}</th>
            <th className="py-3 pr-4 font-normal">{t("material.table.status")}</th>
          </tr>
        </thead>
        <tbody>
          {documents.map((doc) => (
            <tr
              key={doc.id}
              className={cn(
                "cursor-pointer border-b last:border-b-0 hover:bg-muted/60",
                selected === doc.id && "bg-accent",
              )}
              onClick={() => onSelect(doc.id)}
              data-testid="document-row"
            >
              <td className="py-3 pl-4">
                <button
                  type="button"
                  className="flex items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(doc.id);
                  }}
                  aria-pressed={selected === doc.id}
                >
                  <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex flex-col">
                    <span className="font-medium">{doc.title}</span>
                    <span className="type-small text-muted-foreground">{methodLabel(t, doc)}</span>
                  </span>
                </button>
              </td>
              {showModule && <td className="py-3 text-muted-foreground">{doc.moduleName ?? "–"}</td>}
              <td className="py-3 type-mono">{doc.pageCount ?? "–"}</td>
              <td className="py-3 pr-4">
                <StatusBadge doc={doc} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Step({
  state,
  children,
}: {
  state: "done" | "running" | "todo" | "warn";
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2">
      {state === "done" && <Check aria-hidden className="size-4 text-rate-good" />}
      {state === "running" && <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />}
      {state === "todo" && <Circle aria-hidden className="size-4 text-muted-foreground" />}
      {state === "warn" && <TriangleAlert aria-hidden className="size-4 text-rate-hard" />}
      <span className={cn(state === "todo" && "text-muted-foreground")}>{children}</span>
    </li>
  );
}

const flattenOutline = (nodes: OutlineNodeDto[], prefix = ""): { id: string; label: string }[] =>
  nodes.flatMap((node, i) => {
    const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
    return [{ id: node.id, label: `${number} ${node.title}` }, ...flattenOutline(node.children, number)];
  });

export function PageDialog({
  doc,
  page,
  onClose,
}: {
  doc: { id: string; title: string };
  page: number;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("material.page.title", { document: doc.title, page })}</DialogTitle>
          <DialogDescription>
            <a
              href={api.documentFileUrl(doc.id)}
              target="_blank"
              rel="noreferrer"
              className="underline-offset-4 hover:underline"
            >
              {t("material.page.openPdf")}
            </a>
          </DialogDescription>
        </DialogHeader>
        <img
          src={api.pageImageUrl(doc.id, page)}
          alt={t("material.page.alt", { document: doc.title, page })}
          className="w-full rounded-md border"
        />
      </DialogContent>
    </Dialog>
  );
}

/** Pipeline steps and sections of one document, with the outline link per section. */
export function DocumentPanel({ id, onDeleted }: { id: string; onDeleted: () => void }) {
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
  const [page, setPage] = useState<number | null>(null);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["documents"] });
    queryClient.invalidateQueries({ queryKey: ["document", id] });
  };
  const reindex = useMutation({ mutationFn: () => api.reindexDocument(id), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.deleteDocument(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      onDeleted();
    },
  });
  const link = useMutation({
    mutationFn: (v: { sectionId: string; nodeId: string | null }) => api.linkSection(v.sectionId, v.nodeId),
    onSuccess: refresh,
  });

  if (!doc.data) return null;
  const d: DocumentDetail = doc.data;
  const ready = d.status === "ready";
  const reading = d.status === "processing" && d.pageCount !== null;
  const outline = module.data ? flattenOutline((module.data as ModuleDetail).outline) : [];

  return (
    <aside className="flex flex-col gap-4" aria-labelledby="document-title">
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <h2 id="document-title" className="type-heading">
          {d.title}
        </h2>
        <ul className="flex flex-col gap-2 type-small">
          <Step state={d.pageCount ? "done" : d.status === "failed" ? "warn" : "running"}>
            {d.pageCount ? t("material.step.opened", { pages: d.pageCount }) : t("material.step.opening")}
          </Step>
          <Step state={ready ? "done" : reading ? "running" : "todo"}>
            {t("material.step.pages", { done: d.progress, total: d.pageCount ?? 0 })}
          </Step>
          <Step state={ready ? "done" : "todo"}>{t("material.step.vision", { count: d.visionPages })}</Step>
          <Step state={ready ? "done" : "todo"}>
            {t("material.step.sections", { count: d.sectionCount, linked: d.linkedSections })}
          </Step>
          <Step state="todo">{t("material.step.later")}</Step>
        </ul>
        {d.status === "failed" && (
          <p className="type-small text-rate-again">{t("material.failed", { message: d.error ?? "" })}</p>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => reindex.mutate()}
            disabled={busy(d) || reindex.isPending}
          >
            <RotateCw aria-hidden />
            {t("material.reindex")}
          </Button>
          <Button variant="ghost" size="sm" className="text-rate-again" onClick={() => remove.mutate()}>
            <Trash2 aria-hidden />
            {t("material.delete")}
          </Button>
        </div>
      </section>

      {d.sections.length > 0 && (
        <section className="flex flex-col rounded-lg border bg-card" aria-labelledby="sections-title">
          <h3 id="sections-title" className="px-4 pt-4 pb-2 type-heading">
            {t("material.sections.title")}
          </h3>
          <ul>
            {d.sections.map((s) => (
              <li key={s.id} className="flex flex-col gap-1.5 border-t px-4 py-3" data-testid="section">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{s.title}</span>
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto shrink-0 p-0"
                    onClick={() => setPage(s.pageStart)}
                  >
                    {s.pageStart === s.pageEnd
                      ? t("material.sections.page", { page: s.pageStart })
                      : t("material.sections.pages", { start: s.pageStart, end: s.pageEnd })}
                  </Button>
                </div>
                {d.moduleId && (
                  <Select
                    value={s.outlineNodeId ?? NO_MODULE}
                    onValueChange={(v) =>
                      link.mutate({ sectionId: s.id, nodeId: v === NO_MODULE ? null : v })
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-full"
                      aria-label={t("material.sections.linkFor", { section: s.title })}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_MODULE}>{t("material.sections.unlinked")}</SelectItem>
                      {outline.map((node) => (
                        <SelectItem key={node.id} value={node.id}>
                          {node.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {page !== null && <PageDialog doc={d} page={page} onClose={() => setPage(null)} />}
    </aside>
  );
}
