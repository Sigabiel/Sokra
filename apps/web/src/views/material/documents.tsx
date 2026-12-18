import type { DocumentDetail, DocumentSummary, ModuleDetail, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  Circle,
  ExternalLink,
  FileText,
  Globe,
  LoaderCircle,
  RotateCw,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { SiteLabel, TrustBadge, WebPageView } from "@/components/sources.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { SectionList } from "./SectionList.tsx";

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
        "flex flex-wrap items-center gap-4 rounded-lg border border-dashed border-line-strong p-4 max-md:gap-x-2 max-md:gap-y-0 max-md:border-0 max-md:p-0 md:p-5",
        dragging && "border-primary bg-accent",
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-md bg-accent text-primary max-md:hidden">
        {upload.isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Upload aria-hidden />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col max-md:order-last max-md:basis-full md:min-w-60">
        <p className="type-body font-medium max-md:hidden">{t("material.upload.title")}</p>
        <p className="type-small text-muted-foreground max-md:hidden">{t("material.upload.note")}</p>
        {upload.isError && <p className="type-small text-rate-again">{t("material.upload.error")}</p>}
        {rejected.length > 0 && (
          <p className="type-small text-rate-again">
            {t("material.upload.rejected", { files: rejected.join(", ") })}
          </p>
        )}
      </div>
      {!fixedModule && (
        <Select value={moduleId} onValueChange={setChosen}>
          <SelectTrigger
            className="w-full max-md:h-11 max-md:w-auto max-md:flex-1 md:w-56"
            aria-label={t("material.upload.module")}
          >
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
      <Button
        variant="outline"
        className="max-md:h-11 max-md:flex-1"
        onClick={() => input.current?.click()}
        disabled={upload.isPending}
      >
        <Upload aria-hidden className="md:hidden" />
        {t("material.upload.choose")}
      </Button>
    </section>
  );
}

/** Saves a web page as material of a module: its text is kept as a copy, searchable and citable. */
export function WebPageForm({ moduleId: fixedModule }: { moduleId?: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules, enabled: !fixedModule });
  const active = modules.data?.filter((m) => !m.archivedAt) ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const moduleId = fixedModule ?? chosen ?? active[0]?.id ?? null;
  const [url, setUrl] = useState("");
  const save = useMutation({
    mutationFn: () => api.addWebPage(url.trim(), moduleId ?? ""),
    onSuccess: () => {
      setUrl("");
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim() && moduleId) save.mutate();
  };
  const code = save.error instanceof ApiError ? save.error.code : "failed";
  const error = save.error ? (WEB_ERRORS.find((e) => e === code) ?? "failed") : null;
  return (
    <form
      onSubmit={submit}
      aria-label={t("material.web.label")}
      className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-5 py-4"
    >
      <span className="flex size-10 items-center justify-center rounded-md bg-accent text-primary">
        {save.isPending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Globe aria-hidden />}
      </span>
      <div className="flex min-w-60 flex-1 flex-col gap-1">
        <Input
          type="url"
          inputMode="url"
          placeholder={t("material.web.placeholder")}
          aria-label={t("material.web.placeholder")}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          data-testid="web-url"
        />
        <p className={cn("type-small", error ? "text-rate-again" : "text-muted-foreground")}>
          {error ? t(`sources.error.${error}`) : t("material.web.note")}
        </p>
      </div>
      {!fixedModule && active.length > 0 && (
        <Select value={moduleId ?? undefined} onValueChange={setChosen}>
          <SelectTrigger className="w-56" aria-label={t("material.upload.module")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {active.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button type="submit" variant="outline" disabled={!url.trim() || !moduleId || save.isPending}>
        {t("material.web.add")}
      </Button>
    </form>
  );
}

/** Reasons a web page could not be saved, each with its own message. */
export const WEB_ERRORS = ["not_allowed", "blocked", "not_readable", "fetch_failed", "failed"] as const;

/** Opens the uploaded PDF itself (or a web page at its address) in a new tab, to page through the original. */
function OpenOriginal({ doc }: { doc: DocumentSummary }) {
  const t = useT();
  const web = doc.kind === "web";
  if (web && !doc.url) return null;
  const label = `${t("material.openOriginal")}: ${doc.title}`;
  return (
    <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
      <a
        href={web && doc.url ? doc.url : api.documentFileUrl(doc.id)}
        target="_blank"
        rel="noreferrer"
        aria-label={label}
        title={label}
        onClick={(e) => e.stopPropagation()}
      >
        {web ? <ExternalLink aria-hidden /> : <BookOpen aria-hidden />}
      </a>
    </Button>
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
  doc.kind === "web"
    ? t("material.kind.web", { site: doc.site ?? "" })
    : doc.kind === null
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
    <div className="bleed! overflow-hidden rounded-lg border bg-card max-md:bg-transparent">
      <table className="w-full text-left">
        <thead className="max-md:hidden">
          <tr className="border-b type-label text-muted-foreground">
            <th className="py-3 pl-4 font-normal">{t("material.table.document")}</th>
            {showModule && <th className="py-3 font-normal max-md:hidden">{t("material.table.module")}</th>}
            <th className="py-3 font-normal max-md:hidden">{t("material.table.pages")}</th>
            <th className="py-3 font-normal">{t("material.table.status")}</th>
            <th className="py-3 pr-4">
              <span className="sr-only">{t("material.openOriginal")}</span>
            </th>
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
                  {doc.kind === "web" ? (
                    <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex flex-col">
                    <span className="font-medium">{doc.title}</span>
                    <span className="type-small text-muted-foreground">{methodLabel(t, doc)}</span>
                  </span>
                </button>
              </td>
              {showModule && (
                <td className="py-3 text-muted-foreground max-md:hidden">{doc.moduleName ?? "–"}</td>
              )}
              <td className="py-3 type-mono max-md:hidden">{doc.pageCount ?? "–"}</td>
              <td className="py-3">
                <StatusBadge doc={doc} />
              </td>
              <td className="w-px py-1 pr-2 text-right">
                <OpenOriginal doc={doc} />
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
            className="w-full rounded-md border"
          />
        )}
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
        {d.kind === "web" && d.url && (
          <div className="flex flex-col gap-2 type-small">
            <div className="flex flex-wrap items-center gap-2">
              <SiteLabel site={d.site ?? ""} />
              <TrustBadge trust={d.trust} />
            </div>
            <a
              href={d.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 break-all text-primary underline-offset-4 hover:underline"
            >
              <ExternalLink aria-hidden className="size-3.5 shrink-0" />
              {d.url}
            </a>
          </div>
        )}
        {d.kind === "web" ? (
          <ul className="flex flex-col gap-2 type-small">
            <Step state={ready ? "done" : d.status === "failed" ? "warn" : "running"}>
              {t("material.web.saved", {
                parts: d.pageCount ?? 0,
                date: Date.parse(d.fetchedAt ?? d.createdAt),
              })}
            </Step>
            <Step state={ready ? "done" : "todo"}>
              {t("material.step.sections", { count: d.sectionCount, linked: d.linkedSections })}
            </Step>
          </ul>
        ) : (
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
        )}
        {d.status === "failed" && (
          <p className="type-small text-rate-again">{t("material.failed", { message: d.error ?? "" })}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <a href={api.documentFileUrl(d.id)} target="_blank" rel="noreferrer">
              <BookOpen aria-hidden />
              {t("material.openOriginal")}
            </a>
          </Button>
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

      {d.sections.length > 0 && <SectionList doc={d} outline={outline} onPage={setPage} />}
      {page !== null && <PageDialog doc={d} page={page} onClose={() => setPage(null)} />}
    </aside>
  );
}
