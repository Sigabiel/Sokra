import type { LearningGoal, ModuleDetail, ModuleTermDto, OutlineNodeDto } from "@sokra/shared";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  GraduationCap,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { MathText } from "@/components/MathText.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { PageDialog } from "@/views/material/documents.tsx";
import { SourceChip } from "@/views/research/parts.tsx";
import { useStartSession } from "@/views/sessions/SessionsView.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { GOALS, useModuleMutation } from "./shared.tsx";

export type GoalFilter = "all" | LearningGoal | "unassigned";

const matches = (term: ModuleTermDto, filter: GoalFilter) =>
  filter === "all" || (term.goal ?? "unassigned") === filter;

const hasMatch = (node: OutlineNodeDto, filter: GoalFilter): boolean =>
  filter === "all" ||
  node.terms.some((t) => matches(t, filter)) ||
  node.children.some((c) => hasMatch(c, filter));

const countTerms = (node: OutlineNodeDto): number =>
  node.terms.length + node.children.reduce((sum, c) => sum + countTerms(c), 0);

/** Sections are nested at most this deep below a chapter (as in the outline import). */
const MAX_DEPTH = 3;

function useOutlineActions(moduleId: string) {
  return {
    addNode: useModuleMutation(moduleId, (v: { title: string; parentId: string | null }) =>
      api.addOutlineNode(moduleId, v),
    ),
    updateNode: useModuleMutation(moduleId, (v: { id: string; title?: string; move?: "up" | "down" }) =>
      api.updateOutlineNode(v.id, { title: v.title, move: v.move }),
    ),
    deleteNode: useModuleMutation(moduleId, (id: string) => api.deleteOutlineNode(id)),
    addTerm: useModuleMutation(moduleId, (v: { nodeId: string; label: string }) =>
      api.addTerm(v.nodeId, { label: v.label }),
    ),
    updateTerm: useModuleMutation(
      moduleId,
      (v: { id: string; label?: string; goal?: LearningGoal | null; move?: "up" | "down" }) =>
        api.updateTerm(v.id, { label: v.label, goal: v.goal, move: v.move }),
    ),
    deleteTerm: useModuleMutation(moduleId, (id: string) => api.deleteTerm(id)),
    dismissTerm: useModuleMutation(moduleId, (id: string) => api.dismissTerm(id)),
  };
}
type Actions = ReturnType<typeof useOutlineActions>;

/** Which chapters and subchapters are folded, kept per module across visits. */
function useCollapsed(moduleId: string) {
  const key = `sokra.outline.collapsed.${moduleId}`;
  const [ids, setIds] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const save = (next: Set<string>) => {
    setIds(next);
    localStorage.setItem(key, JSON.stringify([...next]));
  };
  return {
    isCollapsed: (id: string) => ids.has(id),
    any: ids.size > 0,
    set: (id: string, collapsed: boolean) => {
      const next = new Set(ids);
      if (collapsed) next.add(id);
      else next.delete(id);
      save(next);
    },
    setAll: (allIds: string[]) => save(new Set(allIds)),
  };
}
type Collapse = ReturnType<typeof useCollapsed>;

const nodeIds = (nodes: OutlineNodeDto[]): string[] =>
  nodes.flatMap((n) => (n.children.length || n.terms.length ? [n.id, ...nodeIds(n.children)] : []));

export function RowMenu({
  label,
  onRename,
  onMove,
  onDelete,
  first,
  last,
  extra,
}: {
  label: string;
  onRename: () => void;
  onMove: (direction: "up" | "down") => void;
  onDelete: () => void;
  first: boolean;
  last: boolean;
  extra?: React.ReactNode;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label={label}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRename}>
          <Pencil aria-hidden />
          {t("outline.rename")}
        </DropdownMenuItem>
        {extra}
        <DropdownMenuItem disabled={first} onSelect={() => onMove("up")}>
          <ArrowUp aria-hidden />
          {t("outline.moveUp")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={last} onSelect={() => onMove("down")}>
          <ArrowDown aria-hidden />
          {t("outline.moveDown")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 aria-hidden />
          {t("outline.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shown once: the difference between deleting a proposal and dismissing it. */
const DELETE_NOTICE_KEY = "sokra.notice.deleteSuggestion";

function DeleteSuggestionNotice({
  term,
  onCancel,
  onConfirm,
  onDismiss,
}: {
  term: string;
  onCancel: () => void;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("outline.deleteSuggestion.title", { term })}</AlertDialogTitle>
          <AlertDialogDescription>{t("outline.deleteSuggestion.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <Button variant="outline" onClick={onDismiss}>
            {t("outline.deleteSuggestion.dismiss")}
          </Button>
          <AlertDialogAction onClick={onConfirm}>{t("outline.deleteSuggestion.confirm")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Source pages, grouped by document: "Lecture 14 · p. 10, 11". */
function SourceLinks({
  sources,
  onOpen,
}: {
  sources: ModuleTermDto["sources"];
  onOpen: (source: ModuleTermDto["sources"][number]) => void;
}) {
  const t = useT();
  const web = sources.filter((src) => src.documentUrl);
  const byDocument = new Map<string, ModuleTermDto["sources"]>();
  for (const src of sources)
    if (!src.documentUrl) byDocument.set(src.documentId, [...(byDocument.get(src.documentId) ?? []), src]);
  return (
    <span className="flex flex-col gap-1 type-small">
      {web.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {web.map((src) => (
            <SourceChip
              key={src.sectionId}
              site={src.site ?? src.documentTitle}
              trust={src.trust}
              title={src.documentTitle}
              onOpen={() => onOpen(src)}
            />
          ))}
        </span>
      )}
      {[...byDocument.values()].map((group) => (
        <span key={group[0]?.documentId} className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-muted-foreground">{group[0]?.documentTitle}</span>
          <span className="shrink-0">
            {t("outline.pages")}{" "}
            {group
              .sort((a, b) => a.page - b.page)
              .map((src, i) => (
                <span key={src.sectionId}>
                  {i > 0 && ", "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline"
                    aria-label={t("outline.source", { document: src.documentTitle, page: src.page })}
                    onClick={() => onOpen(src)}
                  >
                    {src.page}
                  </button>
                </span>
              ))}
          </span>
        </span>
      ))}
    </span>
  );
}

function TermRow({
  term,
  actions,
  first,
  last,
}: {
  term: ModuleTermDto;
  actions: Actions;
  first: boolean;
  last: boolean;
}) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  const [source, setSource] = useState<ModuleTermDto["sources"][number] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <li
      className={cn(
        "group flex min-h-12 items-center gap-3 border-t px-4 py-2",
        term.suggested && "bg-accent/40",
      )}
      data-testid="term"
    >
      {renaming ? (
        <InlineInput
          label={t("outline.termName")}
          initial={term.label}
          onSave={(label) => {
            actions.updateTerm.mutate({ id: term.id, label });
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pl-4">
          <span className="flex flex-wrap items-center gap-2">
            {term.label}
            {term.suggested && <Badge variant="secondary">{t("outline.suggested")}</Badge>}
            {term.state === "known" && (
              <Badge variant="secondary" title={t("outline.knownNote")}>
                {t("outline.known")}
              </Badge>
            )}
            {term.examHint && (
              <Badge variant="outline" title={t("outline.examHintNote")}>
                {t("outline.examHint")}
              </Badge>
            )}
          </span>
          {term.definition && (
            <MathText text={term.definition} className="line-clamp-2 type-small text-muted-foreground" />
          )}
          {term.sources.length > 0 && <SourceLinks sources={term.sources} onOpen={setSource} />}
        </div>
      )}
      {source && (
        <PageDialog
          doc={{ id: source.documentId, title: source.documentTitle, url: source.documentUrl }}
          page={source.page}
          quote={source.quote}
          onClose={() => setSource(null)}
        />
      )}
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={term.goal ?? ""}
        onValueChange={(goal) =>
          actions.updateTerm.mutate({ id: term.id, goal: (goal || null) as LearningGoal | null })
        }
        aria-label={t("outline.goalFor", { term: term.label })}
      >
        {GOALS.map((goal) => (
          <ToggleGroupItem key={goal} value={goal} className="px-2.5 type-small">
            {t(`goal.${goal}.label` as MessageKey)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {term.suggested && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label={t("outline.dismiss", { term: term.label })}
          title={t("outline.dismiss", { term: term.label })}
          onClick={() => actions.dismissTerm.mutate(term.id)}
        >
          <X />
        </Button>
      )}
      <RowMenu
        label={t("outline.termActions", { term: term.label })}
        first={first}
        last={last}
        onRename={() => setRenaming(true)}
        onMove={(move) => actions.updateTerm.mutate({ id: term.id, move })}
        onDelete={() =>
          term.suggested && !localStorage.getItem(DELETE_NOTICE_KEY)
            ? setConfirmDelete(true)
            : actions.deleteTerm.mutate(term.id)
        }
      />
      {confirmDelete && (
        <DeleteSuggestionNotice
          term={term.label}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            localStorage.setItem(DELETE_NOTICE_KEY, "seen");
            setConfirmDelete(false);
            actions.deleteTerm.mutate(term.id);
          }}
          onDismiss={() => {
            localStorage.setItem(DELETE_NOTICE_KEY, "seen");
            setConfirmDelete(false);
            actions.dismissTerm.mutate(term.id);
          }}
        />
      )}
    </li>
  );
}

function NodeBlock({
  moduleId,
  node,
  number,
  depth,
  filter,
  actions,
  collapse,
  first,
  last,
}: {
  moduleId: string;
  node: OutlineNodeDto;
  number: string;
  depth: number;
  filter: GoalFilter;
  actions: Actions;
  collapse: Collapse;
  first: boolean;
  last: boolean;
}) {
  const t = useT();
  const [mode, setMode] = useState<"idle" | "rename" | "addTerm" | "addSection">("idle");
  const [source, setSource] = useState<OutlineNodeDto["sources"][number] | null>(null);
  const start = useStartSession();
  const terms = node.terms.filter((term) => matches(term, filter));
  const children = node.children.filter((child) => hasMatch(child, filter));
  const chapter = depth === 0;
  const visibleTerms = node.terms.map((term, i) => ({ term, i })).filter(({ term }) => matches(term, filter));
  const foldable = terms.length > 0 || children.length > 0;
  const folded = foldable && collapse.isCollapsed(node.id);
  const open = (next: typeof mode) => {
    if (next === "addTerm" || next === "addSection") collapse.set(node.id, false);
    setMode(next);
  };

  return (
    <section
      className={cn(chapter ? "overflow-hidden rounded-lg border bg-card" : "")}
      aria-label={`${number} ${node.title}`}
      data-testid={chapter ? "chapter" : "section"}
    >
      <header
        className={cn(
          "group flex min-h-11 items-center gap-3 px-4",
          chapter ? "bg-muted py-2" : "border-t pt-3 pb-1 type-small text-muted-foreground",
          "pl-1.5",
        )}
      >
        {/* Titles stay aligned: a node without content keeps the space of the fold button. */}
        {!foldable && <span aria-hidden className="-mr-2 size-7 shrink-0" />}
        {foldable && (
          <Button
            variant="ghost"
            size="icon"
            className="-mr-2 size-7 text-muted-foreground"
            aria-expanded={!folded}
            aria-label={t(folded ? "outline.expand" : "outline.collapse", {
              node: `${number} ${node.title}`,
            })}
            onClick={() => collapse.set(node.id, !folded)}
          >
            <ChevronDown aria-hidden className={cn("transition-transform", folded && "-rotate-90")} />
          </Button>
        )}
        {mode === "rename" ? (
          <InlineInput
            label={t("outline.nodeName")}
            initial={node.title}
            onSave={(title) => {
              actions.updateNode.mutate({ id: node.id, title });
              setMode("idle");
            }}
            onCancel={() => setMode("idle")}
          />
        ) : (
          <h3 className={cn("flex-1", chapter ? "type-body font-medium" : "type-small")}>
            <span className={cn("mr-2", chapter && "font-semibold")}>{number}</span>
            {node.title}
          </h3>
        )}
        {mode !== "rename" && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-primary"
            aria-label={t("outline.learnChapter", { chapter: `${number} ${node.title}` })}
            disabled={start.isPending}
            onClick={() => start.mutate({ moduleId, outlineNodeId: node.id })}
          >
            <GraduationCap aria-hidden />
            {t("outline.learn")}
          </Button>
        )}
        {chapter && mode !== "rename" && (
          <span className="type-small text-muted-foreground">
            {t("outline.termCount", { count: countTerms(node) })}
          </span>
        )}
        <RowMenu
          label={t("outline.nodeActions", { node: node.title })}
          first={first}
          last={last}
          onRename={() => setMode("rename")}
          onMove={(move) => actions.updateNode.mutate({ id: node.id, move })}
          onDelete={() => actions.deleteNode.mutate(node.id)}
          extra={
            <>
              <DropdownMenuItem onSelect={() => open("addTerm")}>
                <Tag aria-hidden />
                {t("outline.addTerm")}
              </DropdownMenuItem>
              {depth < MAX_DEPTH - 1 && (
                <DropdownMenuItem onSelect={() => open("addSection")}>
                  <ListPlus aria-hidden />
                  {t("outline.addSection")}
                </DropdownMenuItem>
              )}
            </>
          }
        />
      </header>

      {chapter && node.sources.length > 0 && !folded && (
        <div
          className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2 pl-12"
          data-testid="chapter-sources"
        >
          <span className="mr-1 type-label tracking-[.02em] text-muted-foreground uppercase">
            {t("outline.chapterSources")}
          </span>
          {node.sources
            .filter((src, i, all) => all.findIndex((x) => x.documentId === src.documentId) === i)
            .map((src) => (
              <SourceChip
                key={src.sectionId}
                site={src.site ?? src.documentTitle}
                trust={src.trust}
                title={src.documentTitle}
                onOpen={() => setSource(src)}
              />
            ))}
        </div>
      )}
      {source && (
        <PageDialog
          doc={{ id: source.documentId, title: source.documentTitle, url: source.documentUrl }}
          page={source.page}
          onClose={() => setSource(null)}
        />
      )}
      {!folded && terms.length > 0 && (
        <ul>
          {visibleTerms.map(({ term, i }) => (
            <TermRow
              key={term.id}
              term={term}
              actions={actions}
              first={i === 0}
              last={i === node.terms.length - 1}
            />
          ))}
        </ul>
      )}
      {mode === "addTerm" && (
        <div className="flex items-center gap-3 border-t px-4 py-2 pl-8">
          <Tag aria-hidden className="size-4 text-muted-foreground" />
          <InlineInput
            label={t("outline.termName")}
            placeholder={t("outline.termPlaceholder")}
            submitLabel={t("common.add")}
            onSave={(label) => actions.addTerm.mutate({ nodeId: node.id, label })}
            onCancel={() => setMode("idle")}
          />
        </div>
      )}

      {(folded ? [] : children).map((child) => {
        const index = node.children.indexOf(child);
        return (
          <NodeBlock
            moduleId={moduleId}
            key={child.id}
            node={child}
            number={`${number}.${index + 1}`}
            depth={depth + 1}
            filter={filter}
            actions={actions}
            collapse={collapse}
            first={index === 0}
            last={index === node.children.length - 1}
          />
        );
      })}
      {mode === "addSection" && (
        <div className="flex items-center gap-3 border-t bg-muted/60 px-4 py-2">
          <span className="type-mono text-muted-foreground">{`${number}.${node.children.length + 1}`}</span>
          <InlineInput
            label={t("outline.sectionName")}
            placeholder={t("outline.sectionPlaceholder")}
            submitLabel={t("common.add")}
            onSave={(title) => {
              actions.addNode.mutate({ title, parentId: node.id });
              setMode("idle");
            }}
            onCancel={() => setMode("idle")}
          />
        </div>
      )}
      {filter === "all" && node.terms.length === 0 && node.children.length === 0 && mode === "idle" && (
        <div className="border-t px-4 py-2">
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setMode("addTerm")}>
            <Plus aria-hidden />
            {t("outline.addTerm")}
          </Button>
        </div>
      )}
    </section>
  );
}

export function OutlineEditor({
  module,
  filter,
  onPaste,
}: {
  module: ModuleDetail;
  filter: GoalFilter;
  onPaste: () => void;
}) {
  const t = useT();
  const actions = useOutlineActions(module.id);
  const collapse = useCollapsed(module.id);
  const foldable = nodeIds(module.outline);
  const [adding, setAdding] = useState(false);
  const chapters = module.outline.filter((node) => hasMatch(node, filter));
  const failed = Object.values(actions).some((a) => a.isError);

  return (
    <div className="flex flex-col gap-3">
      {failed && <p className="type-small text-rate-again">{t("module.saveError")}</p>}
      {foldable.length > 0 && (
        <div className="-mb-1 flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => collapse.setAll(collapse.any ? [] : module.outline.map((n) => n.id))}
          >
            {collapse.any ? <ChevronsUpDown aria-hidden /> : <ChevronsDownUp aria-hidden />}
            {t(collapse.any ? "outline.expandAll" : "outline.collapseAll")}
          </Button>
        </div>
      )}
      {chapters.map((node) => {
        const index = module.outline.indexOf(node);
        return (
          <NodeBlock
            moduleId={module.id}
            key={node.id}
            node={node}
            number={String(index + 1)}
            depth={0}
            filter={filter}
            actions={actions}
            collapse={collapse}
            first={index === 0}
            last={index === module.outline.length - 1}
          />
        );
      })}
      {filter !== "all" && chapters.length === 0 && (
        <p className="py-6 text-center text-muted-foreground">{t("outline.noMatch")}</p>
      )}
      {adding ? (
        <div className="flex rounded-lg border bg-card px-4 py-2">
          <InlineInput
            label={t("outline.chapterName")}
            placeholder={t("outline.chapterPlaceholder")}
            submitLabel={t("common.add")}
            onSave={(title) => {
              actions.addNode.mutate({ title, parentId: null });
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            {t("outline.addChapter")}
          </Button>
          <Button variant="ghost" onClick={onPaste}>
            {t("outline.paste.open")}
          </Button>
        </div>
      )}
    </div>
  );
}
