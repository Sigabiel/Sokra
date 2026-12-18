import type { CardDto, ModuleDetail, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Trash2, X } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { useIntl } from "react-intl";
import { Combobox, type ComboboxOption } from "@/components/Combobox.tsx";
import { MathEditor } from "@/components/math-editor/MathEditor.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { flyCardsToFlashcards } from "@/lib/cardFlight.ts";
import { celebrationsOn } from "@/lib/particles.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

const NONE = "none";

/** Concepts of a module's terms, grouped by top-level chapter, for binding a card to one. */
export function moduleConcepts(module: ModuleDetail | undefined): ComboboxOption[] {
  const seen = new Map<string, ComboboxOption>();
  const walk = (nodes: OutlineNodeDto[], chapter: string | null) => {
    nodes.forEach((node, i) => {
      const group = chapter ?? `${i + 1} ${node.title}`;
      for (const term of node.terms)
        if (term.conceptId && term.goal !== "reference" && !seen.has(term.conceptId))
          seen.set(term.conceptId, { value: term.conceptId, label: term.label, group });
      walk(node.children, group);
    });
  };
  if (module) walk(module.outline, null);
  return [...seen.values()];
}

/**
 * A card opened in place in the list: front and back on the left, growing with their text up to
 * 800 px, concept and where the card comes from on the right. Esc closes without saving.
 */
export function CardEditor({
  card,
  moduleId: initialModuleId,
  onClose,
  onSaved,
}: {
  /** null writes a new card. */
  card: CardDto | null;
  moduleId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const intl = useIntl();
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [conceptId, setConceptId] = useState(card?.conceptId ?? null);
  const [moduleId, setModuleId] = useState(initialModuleId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules, enabled: !card });
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId ?? ""),
    enabled: Boolean(moduleId),
  });
  const concepts = moduleConcepts(module.data);
  if (card?.conceptId && card.conceptName && !concepts.some((c) => c.value === card.conceptId))
    concepts.unshift({ value: card.conceptId, label: card.conceptName });

  const changed = !card || front !== card.front || back !== card.back || conceptId !== card.conceptId;
  const valid = front.trim().length > 0 && back.trim().length > 0 && Boolean(moduleId);

  const animate = celebrationsOn(useStreakSettings().animations);
  const save = useMutation({
    mutationFn: async (accept: boolean) => {
      if (!card) {
        await api.createCard({ moduleId: moduleId ?? "", front, back, conceptId });
        return;
      }
      if (changed) await api.updateCard(card.id, { front, back, conceptId });
      if (accept) await api.acceptCard(card.id);
    },
    onMutate: (accept) => {
      if (accept && card && animate) flyCardsToFlashcards([card.id]);
    },
    onSuccess: onSaved,
  });
  const dismiss = useMutation({ mutationFn: () => api.dismissCard(card?.id ?? ""), onSuccess: onSaved });
  const remove = useMutation({ mutationFn: () => api.deleteCard(card?.id ?? ""), onSuccess: onSaved });
  const busy = save.isPending || dismiss.isPending || remove.isPending;

  function onKeyDown(e: KeyboardEvent) {
    // Popups (formula, concept search) sit in portals but bubble here through React; they close themselves.
    if (e.target instanceof Element && e.target.closest("[role=dialog]")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && valid && !busy) {
      e.preventDefault();
      save.mutate(card?.status === "proposed");
    }
  }

  const fmtDate = (iso: string) => intl.formatDate(iso, { dateStyle: "medium" });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc and Ctrl+Enter for everything inside the editor
    <div
      className="grid grid-cols-1 gap-x-6 gap-y-4 border-t border-b bg-card px-4 pt-4 pb-3 shadow-sm md:grid-cols-[minmax(0,1fr)_17rem] md:px-5"
      onKeyDown={onKeyDown}
      data-testid="card-editor"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-front" className="type-label text-muted-foreground">
            {t("cards.front")}
          </Label>
          <MathEditor
            id="card-front"
            label={t("cards.front")}
            value={front}
            onChange={setFront}
            placeholder={t("editCards.frontPlaceholder")}
            className="max-h-[800px] min-h-11"
            reading
            autoFocus={!card}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-back" className="type-label text-muted-foreground">
            {t("cards.back")}
          </Label>
          <MathEditor
            id="card-back"
            label={t("cards.back")}
            value={back}
            onChange={setBack}
            placeholder={t("editCards.backPlaceholder")}
            className="max-h-[800px] min-h-11"
            reading
          />
        </div>
      </div>

      <aside className="flex flex-col gap-4">
        {card?.kind === "definition" && (
          <p className="type-small text-muted-foreground">{t("editCards.definitionNote")}</p>
        )}
        {!card && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="card-module" className="type-label text-muted-foreground">
              {t("sessions.module")}
            </Label>
            <Combobox
              id="card-module"
              value={moduleId}
              onChange={(id) => {
                setModuleId(id);
                setConceptId(null);
              }}
              options={(modules.data ?? [])
                .filter((m) => !m.archivedAt)
                .map((m) => ({ value: m.id, label: m.name }))}
              className="w-full"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-concept" className="type-label text-muted-foreground">
            {t("cards.concept")}
          </Label>
          <Combobox
            id="card-concept"
            value={conceptId ?? NONE}
            onChange={(v) => setConceptId(v === NONE ? null : v)}
            options={[{ value: NONE, label: t("cards.noConcept") }, ...concepts]}
            searchPlaceholder={t("cards.searchConcept")}
            className="w-full"
          />
        </div>
        {card && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 type-small">
            {card.moduleName && (
              <>
                <dt className="text-muted-foreground">{t("sessions.module")}</dt>
                <dd>{card.moduleName}</dd>
              </>
            )}
            {card.source && (
              <>
                <dt className="text-muted-foreground">{t("editCards.meta.source")}</dt>
                <dd>
                  {t("editCards.meta.sourceValue", { document: card.source.label, page: card.source.page })}
                </dd>
              </>
            )}
            {card.sessionId && card.sessionTitle && (
              <>
                <dt className="text-muted-foreground">{t("editCards.meta.session")}</dt>
                <dd>
                  <Link
                    to="/sessions/$sessionId"
                    params={{ sessionId: card.sessionId }}
                    className="underline underline-offset-2"
                  >
                    {card.sessionTitle}
                  </Link>
                </dd>
              </>
            )}
            {card.status === "active" && (
              <>
                <dt className="text-muted-foreground">{t("editCards.meta.history")}</dt>
                <dd>
                  {card.schedule.reps === 0
                    ? t("editCards.meta.notReviewed")
                    : t("editCards.meta.historyValue", {
                        reviews: card.schedule.reps,
                        rating: t(`cards.rating.${card.schedule.lastRating ?? "good"}`),
                        date: fmtDate(card.schedule.due),
                      })}
                </dd>
              </>
            )}
          </dl>
        )}
      </aside>

      <footer className="flex flex-wrap items-center gap-2 border-t pt-3 md:col-span-2">
        <span className="mr-auto type-small text-muted-foreground">
          {save.isError ? (
            <span className="text-destructive">{save.error.message}</span>
          ) : (
            t("editCards.editorHint")
          )}
        </span>
        {card?.status === "active" && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
            disabled={busy}
          >
            <Trash2 aria-hidden />
            {t("editCards.delete")}
          </Button>
        )}
        {card?.status === "proposed" ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => dismiss.mutate()} disabled={busy}>
              <X aria-hidden />
              {t("editCards.discard")}
            </Button>
            <Button size="sm" onClick={() => save.mutate(true)} disabled={busy || !valid}>
              <Check aria-hidden />
              {t("editCards.accept")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" onClick={() => save.mutate(false)} disabled={busy || !changed || !valid}>
              {card ? t("editCards.save") : t("editCards.create")}
            </Button>
          </>
        )}
      </footer>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("editCards.deleteTitle")}
        body={t("editCards.deleteBody")}
        action={t("editCards.delete")}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
