import type { CardDto, ModuleDetail, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Check, LoaderCircle, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { Markdown } from "@/components/Markdown.tsx";
import { MathText } from "@/components/MathText.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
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
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { CardStateBadge, ConceptChip, proposeErrorText, useProposeCards } from "./shared.tsx";

const ALL = "all";
const NONE = "none";
/** Placeholder id for a card that is being written by hand and not saved yet. */
const NEW = "new";

/** Concepts of a module's terms, for binding a card to one. */
function moduleConcepts(module: ModuleDetail | undefined): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  const walk = (nodes: OutlineNodeDto[]) => {
    for (const node of nodes) {
      for (const term of node.terms)
        if (term.conceptId && term.goal !== "reference" && !seen.has(term.conceptId))
          seen.set(term.conceptId, term.label);
      walk(node.children);
    }
  };
  if (module) walk(module.outline);
  return [...seen].map(([id, label]) => ({ id, label }));
}

/** Review and edit cards: proposals from a session, or all cards of a module. Nothing is saved without the learner. */
export function EditCardsView() {
  const t = useT();
  const { sessionId, moduleId } = useSearch({ from: "/flashcards/edit" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => api.session(sessionId ?? ""),
    enabled: Boolean(sessionId),
  });
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const cards = useQuery({
    queryKey: ["cards", "list", sessionId ?? null, moduleId ?? null],
    queryFn: () => api.cards({ sessionId, moduleId }),
  });
  const [selected, setSelected] = useState<string | null>(null);
  const list = cards.data ?? [];
  const proposals = list.filter((c) => c.status === "proposed");
  // Proposals first, in the order they were written; then the learner's cards.
  const ordered = [...proposals, ...list.filter((c) => c.status !== "proposed")];
  const current = selected === NEW ? null : (ordered.find((c) => c.id === selected) ?? ordered[0] ?? null);
  const newModuleId = moduleId ?? session.data?.moduleId ?? modules.data?.find((m) => !m.archivedAt)?.id;
  const propose = useProposeCards();

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["cards"] });
  const acceptAll = useMutation({
    mutationFn: () => api.acceptCards(proposals.map((c) => c.id)),
    onSuccess: refresh,
  });

  const title = sessionId
    ? t("editCards.fromSession", { title: session.data?.title ?? "" })
    : t("view.editCards.title");

  return (
    <Page
      title={title}
      description={t("view.editCards.description")}
      actions={
        <div className="flex gap-2">
          {newModuleId && (
            <Button variant="outline" onClick={() => setSelected(NEW)}>
              <Plus aria-hidden />
              {t("editCards.new")}
            </Button>
          )}
          {proposals.length > 0 && (
            <Button onClick={() => acceptAll.mutate()} disabled={acceptAll.isPending}>
              <Check aria-hidden />
              {t("editCards.acceptAll", { count: proposals.length })}
            </Button>
          )}
        </div>
      }
    >
      {!sessionId && (
        <div className="flex items-center gap-2">
          <Label htmlFor="cards-module">{t("sessions.module")}</Label>
          <Select
            value={moduleId ?? ALL}
            onValueChange={(v) =>
              navigate({ to: "/flashcards/edit", search: v === ALL ? {} : { moduleId: v } })
            }
          >
            <SelectTrigger id="cards-module" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("editCards.allModules")}</SelectItem>
              {modules.data?.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {cards.isSuccess && list.length === 0 && selected !== NEW && (
        <Placeholder>
          <div className="flex flex-col items-center gap-3">
            <p>{sessionId ? t("editCards.noneFromSession") : t("editCards.none")}</p>
            {sessionId && (
              <Button onClick={() => propose.mutate(sessionId)} disabled={propose.isPending}>
                {propose.isPending ? (
                  <LoaderCircle aria-hidden className="animate-spin" />
                ) : (
                  <Sparkles aria-hidden />
                )}
                {propose.isPending ? t("cards.proposing") : t("cards.propose")}
              </Button>
            )}
            {propose.isError && <p className="text-destructive">{proposeErrorText(propose.error, t)}</p>}
          </div>
        </Placeholder>
      )}

      {(list.length > 0 || selected === NEW) && (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-6">
          <section className="flex flex-col rounded-lg border bg-card" aria-label={t("editCards.list")}>
            <header className="flex items-center justify-between border-b px-4 py-2.5">
              <span className="type-label text-muted-foreground">
                {t("editCards.count", { count: list.length })}
              </span>
              {sessionId && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => propose.mutate(sessionId)}
                  disabled={propose.isPending}
                >
                  {propose.isPending ? (
                    <LoaderCircle aria-hidden className="animate-spin" />
                  ) : (
                    <Sparkles aria-hidden />
                  )}
                  {propose.isPending ? t("cards.proposing") : t("cards.proposeMore")}
                </Button>
              )}
            </header>
            <ul className="flex flex-col divide-y">
              {ordered.map((card) => (
                <li key={card.id}>
                  <button
                    type="button"
                    data-testid="card-row"
                    onClick={() => setSelected(card.id)}
                    className={cn(
                      "flex w-full flex-col gap-1.5 px-4 py-3 text-left hover:bg-muted",
                      current?.id === card.id && "bg-accent hover:bg-accent",
                    )}
                  >
                    <span className="flex items-start gap-3">
                      <MathText text={card.front} className="type-reading flex-1" />
                      <CardStateBadge card={card} />
                    </span>
                    {(card.conceptName || (!moduleId && card.moduleName && !sessionId)) && (
                      <span className="flex items-center gap-2 type-small text-muted-foreground">
                        {card.conceptName && <ConceptChip name={card.conceptName} />}
                        {!moduleId && !sessionId && card.moduleName}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <div className="sticky top-6 flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h2 className="type-heading">
                {selected === NEW
                  ? t("editCards.new")
                  : current?.status === "proposed"
                    ? t("editCards.proposal")
                    : t("editCards.card")}
              </h2>
              <span className="type-small text-muted-foreground">{t("editCards.nothingSaved")}</span>
            </div>
            {selected === NEW && newModuleId ? (
              <CardEditor
                key={NEW}
                card={null}
                moduleId={newModuleId}
                onDone={(id) => {
                  void refresh();
                  setSelected(id);
                }}
              />
            ) : (
              current && (
                <CardEditor
                  key={current.id}
                  card={current}
                  moduleId={current.moduleId}
                  onDone={(id) => {
                    void refresh();
                    setSelected(id);
                  }}
                />
              )
            )}
          </div>
        </div>
      )}
    </Page>
  );
}

/** Front and back with a rendered preview, the concept, and the actions that fit the card's state. */
function CardEditor({
  card,
  moduleId,
  onDone,
}: {
  card: CardDto | null;
  moduleId: string | null;
  onDone: (nextId: string | null) => void;
}) {
  const t = useT();
  const intl = useIntl();
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [conceptId, setConceptId] = useState(card?.conceptId ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId ?? ""),
    enabled: Boolean(moduleId),
  });
  const concepts = moduleConcepts(module.data);
  if (card?.conceptId && card.conceptName && !concepts.some((c) => c.id === card.conceptId))
    concepts.unshift({ id: card.conceptId, label: card.conceptName });

  useEffect(() => {
    setFront(card?.front ?? "");
    setBack(card?.back ?? "");
    setConceptId(card?.conceptId ?? null);
  }, [card?.front, card?.back, card?.conceptId]);

  const changed = !card || front !== card.front || back !== card.back || conceptId !== card.conceptId;
  const valid = front.trim().length > 0 && back.trim().length > 0;

  const save = useMutation({
    mutationFn: async (accept: boolean) => {
      if (!card) {
        const created = await api.createCard({ moduleId: moduleId ?? "", front, back, conceptId });
        return created.id;
      }
      if (changed) await api.updateCard(card.id, { front, back, conceptId });
      if (accept) await api.acceptCard(card.id);
      return card.id;
    },
    onSuccess: (id) => onDone(id),
  });
  const dismiss = useMutation({
    mutationFn: () => api.dismissCard(card?.id ?? ""),
    onSuccess: () => onDone(null),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteCard(card?.id ?? ""),
    onSuccess: () => onDone(null),
  });
  const busy = save.isPending || dismiss.isPending || remove.isPending;

  return (
    <section
      className="flex flex-col overflow-hidden rounded-lg border bg-card"
      aria-label={t("editCards.editor")}
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-front">{t("cards.front")}</Label>
          <Textarea id="card-front" value={front} onChange={(e) => setFront(e.target.value)} rows={2} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-back">{t("cards.back")}</Label>
          <Textarea id="card-back" value={back} onChange={(e) => setBack(e.target.value)} rows={4} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-concept">{t("cards.concept")}</Label>
          <Select value={conceptId ?? NONE} onValueChange={(v) => setConceptId(v === NONE ? null : v)}>
            <SelectTrigger id="card-concept" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("cards.noConcept")}</SelectItem>
              {concepts.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2 rounded-md bg-muted px-4 py-3">
          <span className="type-label text-muted-foreground">{t("editCards.preview")}</span>
          <div className="type-reading">
            <Markdown text={front || "…"} />
          </div>
          <hr />
          <div className="type-reading">
            <Markdown text={back || "…"} />
          </div>
        </div>
        {card && (
          <p className="type-small text-muted-foreground">
            {card.sessionId && card.sessionTitle && (
              <Link to="/sessions/$sessionId" params={{ sessionId: card.sessionId }} className="underline">
                {t("cards.fromSession", { title: card.sessionTitle })}
              </Link>
            )}
            {card.source && (
              <span>
                {card.sessionId && " · "}
                {t("cards.source", { document: card.source.label, page: card.source.page })}
              </span>
            )}
            {card.status === "active" && card.schedule.reps > 0 && (
              <span>
                {(card.sessionId || card.source) && " · "}
                {t("editCards.dueOn", { date: intl.formatDate(card.schedule.due, { dateStyle: "medium" }) })}
              </span>
            )}
          </p>
        )}
      </div>
      <footer className="flex items-center justify-end gap-2 border-t bg-muted/60 px-4 py-2.5">
        {save.isError && <span className="mr-auto text-destructive">{save.error.message}</span>}
        {card?.status === "proposed" && (
          <>
            <Button variant="ghost" onClick={() => dismiss.mutate()} disabled={busy}>
              <X aria-hidden />
              {t("editCards.discard")}
            </Button>
            <Button onClick={() => save.mutate(true)} disabled={busy || !valid}>
              <Check aria-hidden />
              {t("editCards.accept")}
            </Button>
          </>
        )}
        {card?.status === "active" && (
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={busy}>
              <Trash2 aria-hidden />
              {t("editCards.delete")}
            </Button>
            <Button onClick={() => save.mutate(false)} disabled={busy || !changed || !valid}>
              {t("editCards.save")}
            </Button>
          </>
        )}
        {!card && (
          <Button onClick={() => save.mutate(false)} disabled={busy || !valid}>
            {t("editCards.create")}
          </Button>
        )}
      </footer>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("editCards.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("editCards.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => remove.mutate()}>{t("editCards.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
