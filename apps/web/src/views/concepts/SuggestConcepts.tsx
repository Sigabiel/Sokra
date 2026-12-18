import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useState } from "react";
import { Combobox } from "@/components/Combobox.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { allTerms } from "@/views/modules/guide.ts";
import { useExtraction } from "@/views/modules/useExtraction.ts";

/** "Propose concepts" in the Concepts view: runs extraction for a module chosen here. */
export function SuggestConceptsButton({ moduleId }: { moduleId?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="suggest-concepts">
        <Sparkles aria-hidden />
        {t("concepts.suggest.open")}
      </Button>
      {open && <SuggestConceptsDialog initialModule={moduleId} onClose={() => setOpen(false)} />}
    </>
  );
}

function SuggestConceptsDialog({ initialModule, onClose }: { initialModule?: string; onClose: () => void }) {
  const t = useT();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const active = (modules.data ?? []).filter((m) => !m.archivedAt);
  const [chosen, setChosen] = useState<string | undefined>(initialModule);
  const moduleId = chosen ?? active[0]?.id;
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId ?? ""),
    enabled: Boolean(moduleId),
  });
  const { status: s, start, running } = useExtraction(moduleId);
  const open = module.data ? allTerms(module.data).filter((term) => term.suggested).length : 0;

  let note: string | null = null;
  if (s && !s.available) note = t("extraction.noModel");
  else if (s && s.chaptersWithMaterial === 0) note = t("extraction.noMaterial");
  else if (s) note = t("extraction.intro", { chapters: s.chaptersWithMaterial });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("concepts.suggest.title")}</DialogTitle>
          <DialogDescription>{t("concepts.suggest.description")}</DialogDescription>
        </DialogHeader>
        {active.length === 0 ? (
          <p className="type-small text-muted-foreground">
            {t("concepts.suggest.noModules")}{" "}
            <Link to="/modules" className="text-primary underline-offset-4 hover:underline">
              {t("nav.modules")}
            </Link>
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="suggest-module">{t("concepts.suggest.module")}</Label>
              <Combobox
                id="suggest-module"
                value={moduleId ?? null}
                onChange={setChosen}
                disabled={running}
                options={active.map((m) => ({ value: m.id, label: m.name }))}
                className="w-full"
              />
            </div>
            {note && <p className="type-small text-muted-foreground">{note}</p>}
            {running && s && (
              <p className="flex items-center gap-2 type-small" role="status">
                <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
                {t("extraction.running", { done: s.chaptersDone, total: s.chaptersTotal })}
              </p>
            )}
            {s?.state === "done" && (
              <p className="type-small" role="status">
                {t("extraction.done", { count: s.proposed })}
              </p>
            )}
            {s?.state === "failed" && (
              <p className="type-small text-rate-again" role="alert">
                {t("extraction.failed", { message: s.error ?? "" })}
              </p>
            )}
            {open > 0 && !running && (
              <p className="type-small text-muted-foreground">{t("extraction.review", { count: open })}</p>
            )}
          </div>
        )}
        <DialogFooter className="sm:justify-start">
          {open > 0 && !running && moduleId ? (
            <Button asChild>
              <Link to="/modules/$moduleId" params={{ moduleId }} search={{ review: "proposals" }}>
                {t("concepts.suggest.review")}
              </Link>
            </Button>
          ) : null}
          {s?.available === false ? (
            <Button variant={open > 0 ? "outline" : "default"} asChild>
              <Link to="/settings">{t("extraction.toSettings")}</Link>
            </Button>
          ) : (
            <Button
              variant={open > 0 && !running ? "outline" : "default"}
              disabled={!s || running || start.isPending || s.chaptersWithMaterial === 0}
              onClick={() => start.mutate()}
            >
              <Sparkles aria-hidden />
              {t(s?.state === "idle" || !s ? "extraction.start" : "extraction.again")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("concepts.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
