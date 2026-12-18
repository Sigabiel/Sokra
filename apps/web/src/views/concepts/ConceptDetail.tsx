import type { ConceptContextDto, ConceptDetail, ConceptGraph, RelationType } from "@sokra/shared";
import { RELATION_TYPES } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { GitMerge, Network, Pencil, Plus, Split, X } from "lucide-react";
import { useState } from "react";
import { Combobox } from "@/components/Combobox.tsx";
import { MathText } from "@/components/MathText.tsx";
import { MathEditor } from "@/components/math-editor/MathEditor.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { ConfirmDialog } from "@/views/flashcards/ConfirmDialog.tsx";
import { useConceptsSearch } from "./ConceptsView.tsx";
import { EgoGraph, type GraphNodeData } from "./graph.tsx";

/** Graph node data from the whole graph: module dots follow the order of modules. */
export function graphNodes(graph: ConceptGraph | undefined): Map<string, GraphNodeData> {
  const moduleIndex = new Map(graph?.modules.map((m, i) => [m.id, i]));
  return new Map(
    (graph?.nodes ?? []).map((n) => [
      n.id,
      {
        id: n.id,
        name: n.name,
        modules: n.moduleIds.map((m) => moduleIndex.get(m)).filter((i): i is number => i !== undefined),
      },
    ]),
  );
}

export function useInvalidateConcepts() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["concepts"] });
    void queryClient.invalidateQueries({ queryKey: ["concept"] });
    void queryClient.invalidateQueries({ queryKey: ["cards"] });
    void queryClient.invalidateQueries({ queryKey: ["module"] });
  };
}

/** One concept: definition and aliases, a card per module context, and its relations as a small graph. */
export function ConceptDetailView({ id }: { id: string }) {
  const t = useT();
  const concept = useQuery({ queryKey: ["concept", id], queryFn: () => api.concept(id) });
  const [editing, setEditing] = useState(false);
  if (!concept.data) return null;
  const c = concept.data;
  return (
    <div className="flex flex-col gap-5 px-4 pt-1 pb-8 md:px-9 md:py-7">
      <header className="flex flex-col items-start justify-between gap-4 md:flex-row">
        {editing ? (
          <EditForm concept={c} onDone={() => setEditing(false)} />
        ) : (
          <div className="flex max-w-2xl flex-col gap-1.5">
            <span className="type-label text-muted-foreground uppercase">
              {t("concepts.modules", { count: c.contexts.length })}
            </span>
            <h2 className="type-title" data-testid="concept-name">
              {c.name}
            </h2>
            {c.shortDefinition && <MathText text={c.shortDefinition} className="type-reading" />}
            <Aliases concept={c} />
          </div>
        )}
        {!editing && (
          <div className="flex shrink-0 flex-wrap gap-2 max-md:chip-row max-md:flex-nowrap max-md:*:h-9! max-md:*:shrink-0 max-md:*:rounded-full!">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden />
              {t("concepts.edit")}
            </Button>
            <MergeButton concept={c} />
            <Button asChild>
              <Link to="/flashcards/edit" search={{ conceptId: c.id }}>
                {t("concepts.cards", { count: c.cards })}
              </Link>
            </Button>
          </div>
        )}
      </header>

      {c.contexts.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
          {c.contexts.map((context) => (
            <ContextCard
              key={context.id}
              conceptId={c.id}
              context={context}
              canSplit={c.contexts.length > 1}
            />
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">{t("concepts.noContexts")}</p>
      )}

      <Relations concept={c} />
    </div>
  );
}

function Aliases({ concept }: { concept: ConceptDetail }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const invalidate = useInvalidateConcepts();
  const save = useMutation({
    mutationFn: (aliases: string[]) => api.updateConcept(concept.id, { aliases }),
    onSuccess: () => {
      setValue("");
      setAdding(false);
      invalidate();
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="type-small text-muted-foreground">{t("concepts.alsoCalled")}</span>
      {concept.aliases.map((alias) => (
        <Badge key={alias} variant="secondary" className="gap-1 font-normal">
          {alias}
          <button
            type="button"
            aria-label={t("concepts.removeAlias", { alias })}
            className="opacity-50 hover:opacity-100"
            onClick={() => save.mutate(concept.aliases.filter((a) => a !== alias))}
          >
            <X className="size-3" aria-hidden />
          </button>
        </Badge>
      ))}
      {adding ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) save.mutate([...concept.aliases, value.trim()]);
          }}
        >
          <Input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
            aria-label={t("concepts.newAlias")}
            className="h-7 w-40"
          />
          <Button type="submit" size="sm" variant="ghost" disabled={!value.trim()}>
            {t("concepts.addAlias")}
          </Button>
        </form>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-muted-foreground"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden />
          {t("concepts.alias")}
        </Button>
      )}
    </div>
  );
}

function EditForm({ concept, onDone }: { concept: ConceptDetail; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState(concept.name);
  const [definition, setDefinition] = useState(concept.shortDefinition);
  const invalidate = useInvalidateConcepts();
  const save = useMutation({
    mutationFn: () => api.updateConcept(concept.id, { name, shortDefinition: definition }),
    onSuccess: () => {
      invalidate();
      onDone();
    },
  });
  return (
    <form
      className="flex w-full max-w-2xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="concept-name">{t("concepts.name")}</Label>
        <Input
          id="concept-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="type-heading"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="concept-definition">{t("concepts.definition")}</Label>
        <MathEditor
          id="concept-definition"
          label={t("concepts.definition")}
          value={definition}
          onChange={setDefinition}
          className="max-h-[400px] min-h-20"
          reading
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={!name.trim() || save.isPending}>
          {t("editCards.save")}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function MergeButton({ concept }: { concept: ConceptDetail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [keepName, setKeepName] = useState<"this" | "other">("this");
  const all = useQuery({
    queryKey: ["concepts", "list", "", ""],
    queryFn: () => api.concepts(),
    enabled: open,
  });
  const other = all.data?.find((c) => c.id === otherId);
  const invalidate = useInvalidateConcepts();
  const merge = useMutation({
    mutationFn: () => api.mergeConcept(concept.id, { otherId: otherId ?? "", keepName }),
    onSuccess: () => {
      setOpen(false);
      setOtherId(null);
      invalidate();
    },
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <GitMerge aria-hidden />
          {t("concepts.mergeWith")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-96 flex-col gap-3">
        <p className="type-small text-muted-foreground">{t("concepts.mergeHint", { name: concept.name })}</p>
        <Combobox
          aria-label={t("concepts.mergeWith")}
          value={otherId}
          onChange={setOtherId}
          placeholder={t("concepts.pickConcept")}
          searchPlaceholder={t("concepts.search")}
          options={(all.data ?? [])
            .filter((c) => c.id !== concept.id)
            .map((c) => ({ value: c.id, label: c.name, hint: c.modules.map((m) => m.name).join(" · ") }))}
          className="w-full"
        />
        {other && (
          <RadioGroup value={keepName} onValueChange={(v) => setKeepName(v as "this" | "other")}>
            <span className="type-small text-muted-foreground">{t("concepts.keepName")}</span>
            {(
              [
                ["this", concept.name],
                ["other", other.name],
              ] as const
            ).map(([value, label]) => (
              <div key={value} className="flex items-center gap-2">
                <RadioGroupItem id={`keep-${value}`} value={value} />
                <Label htmlFor={`keep-${value}`} className="font-normal">
                  {label}
                </Label>
              </div>
            ))}
          </RadioGroup>
        )}
        <Button disabled={!other || merge.isPending} onClick={() => merge.mutate()}>
          {t("concepts.merge")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function ContextCard({
  conceptId,
  context,
  canSplit,
}: {
  conceptId: string;
  context: ConceptContextDto;
  canSplit: boolean;
}) {
  const t = useT();
  const [, setSearch] = useConceptsSearch();
  const [confirm, setConfirm] = useState(false);
  const invalidate = useInvalidateConcepts();
  const split = useMutation({
    mutationFn: () => api.splitConcept(conceptId, context.moduleId),
    onSuccess: (created) => {
      invalidate();
      void setSearch({ id: created.id });
    },
  });
  const retention = context.retention === null ? null : Math.round(context.retention * 100);
  return (
    <article
      className="flex flex-col gap-3 rounded-lg border bg-card px-5 py-4"
      data-testid="concept-context"
    >
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/modules/$moduleId"
          params={{ moduleId: context.moduleId }}
          className="font-semibold hover:underline"
        >
          {context.moduleName}
        </Link>
        {context.goal && (
          <Badge
            variant="outline"
            className={cn(context.goal === "long_term" && "border-primary text-primary")}
          >
            {t(`goal.${context.goal}.label`)}
          </Badge>
        )}
      </div>
      {context.definition && <MathText text={context.definition} className="type-reading" />}
      {context.notation && (
        <MathText
          text={context.notation}
          className="self-start rounded-md bg-muted px-2.5 py-1.5 type-mono"
        />
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 type-small">
        {context.terms.length > 0 && (
          <>
            <dt className="text-muted-foreground">{t("concepts.inOutline")}</dt>
            <dd>{context.terms.map((term) => term.chapter || term.label).join(" · ")}</dd>
          </>
        )}
        {context.sources.length > 0 && (
          <>
            <dt className="text-muted-foreground">{t("editCards.meta.source")}</dt>
            <dd>
              {context.sources
                .map((s) => t("editCards.meta.sourceValue", { document: s.label, page: s.page }))
                .join(", ")}
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">{t("concepts.cardsLabel")}</dt>
        <dd>
          {retention === null
            ? context.cards
            : t("concepts.cardsRetention", { count: context.cards, retention })}
        </dd>
      </dl>
      {retention !== null && (
        <span className="block h-1.5 rounded-full bg-muted">
          <span
            className={cn("block h-1.5 rounded-full", retention >= 80 ? "bg-primary" : "bg-rate-hard")}
            style={{ width: `${retention}%` }}
          />
        </span>
      )}
      {canSplit && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-auto self-start text-muted-foreground"
          onClick={() => setConfirm(true)}
        >
          <Split aria-hidden />
          {t("concepts.split")}
        </Button>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("concepts.splitTitle", { module: context.moduleName })}
        body={t("concepts.splitBody")}
        action={t("concepts.split")}
        onConfirm={() => split.mutate()}
      />
    </article>
  );
}

function Relations({ concept }: { concept: ConceptDetail }) {
  const isMobile = useIsMobile();
  const t = useT();
  const [, setSearch] = useConceptsSearch();
  const graph = useQuery({ queryKey: ["concepts", "graph"], queryFn: api.conceptGraph });
  const nodes = graphNodes(graph.data);
  const invalidate = useInvalidateConcepts();
  const remove = useMutation({
    mutationFn: (relationId: string) => api.removeRelation(concept.id, relationId),
    onSuccess: invalidate,
  });
  const center = nodes.get(concept.id) ?? { id: concept.id, name: concept.name, modules: [] };
  const neighbourIds = [...new Set(concept.relations.map((r) => r.concept.id))];
  const neighbours = neighbourIds.map(
    (id) =>
      nodes.get(id) ?? {
        id,
        name: concept.relations.find((r) => r.concept.id === id)?.concept.name ?? "",
        modules: [],
      },
  );
  const ego = new Set([concept.id, ...neighbourIds]);
  const edges = (graph.data?.edges ?? []).filter((e) => ego.has(e.from) && ego.has(e.to));

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-4 md:px-5"
      aria-labelledby="relations-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="relations-title" className="type-heading">
          {t("concepts.relations")}
        </h3>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/concepts" search={{ tab: "graph", id: concept.id }}>
              <Network aria-hidden />
              {t("concepts.openInGraph")}
            </Link>
          </Button>
          <AddRelation concept={concept} />
        </div>
      </div>
      {neighbours.length > 0 ? (
        <>
          <div className="rounded-md bg-[radial-gradient(circle,var(--line)_1px,transparent_1px)] bg-[length:22px_22px] py-2">
            <EgoGraph
              width={isMobile ? 400 : 900}
              center={center}
              neighbours={neighbours}
              edges={edges}
              onSelect={(id) => setSearch({ id })}
            />
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 type-small">
            {concept.relations.map((r) => (
              <li key={r.id} className="flex items-center gap-1 text-muted-foreground">
                <span className={cn(r.type === "distinct_from" && "text-destructive")}>
                  {t(`concepts.relation.${r.type}.${r.direction}`, { name: r.concept.name })}
                </span>
                <button
                  type="button"
                  aria-label={t("concepts.removeRelation", { name: r.concept.name })}
                  onClick={() => remove.mutate(r.id)}
                  className="opacity-50 hover:opacity-100"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="type-small text-muted-foreground">{t("concepts.noRelations")}</p>
      )}
    </section>
  );
}

function AddRelation({ concept }: { concept: ConceptDetail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<RelationType>("related");
  const [toId, setToId] = useState<string | null>(null);
  const all = useQuery({
    queryKey: ["concepts", "list", "", ""],
    queryFn: () => api.concepts(),
    enabled: open,
  });
  const invalidate = useInvalidateConcepts();
  const add = useMutation({
    mutationFn: () => api.addRelation(concept.id, { toId: toId ?? "", type }),
    onSuccess: () => {
      setOpen(false);
      setToId(null);
      invalidate();
    },
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus aria-hidden />
          {t("concepts.addRelation")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-96 flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label>{t("concepts.relationFrom", { name: concept.name })}</Label>
          <Select value={type} onValueChange={(v) => setType(v as RelationType)}>
            <SelectTrigger aria-label={t("concepts.relationTypeLabel")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RELATION_TYPES.map((r) => (
                <SelectItem key={r} value={r}>
                  {t(`concepts.relationType.${r}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Combobox
          aria-label={t("concepts.pickConcept")}
          value={toId}
          onChange={setToId}
          placeholder={t("concepts.pickConcept")}
          searchPlaceholder={t("concepts.search")}
          options={(all.data ?? [])
            .filter((c) => c.id !== concept.id)
            .map((c) => ({ value: c.id, label: c.name, hint: c.modules.map((m) => m.name).join(" · ") }))}
          className="w-full"
        />
        <Button disabled={!toId || add.isPending} onClick={() => add.mutate()}>
          {t("concepts.addRelation")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
