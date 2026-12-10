import type { ModuleDetail } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, LoaderCircle, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { useModuleMutation } from "./shared.tsx";

/**
 * Starts concept extraction for the module and shows its progress. Proposals land in the outline
 * as new terms without a learning goal, so reviewing them happens right there.
 */
export function ExtractionPanel({ module }: { module: ModuleDetail }) {
  const t = useT();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["extraction", module.id],
    queryFn: () => api.extraction(module.id),
    refetchInterval: (query) => (query.state.data?.state === "running" ? 1500 : false),
  });
  const restore = useModuleMutation(module.id, (id: string) => api.restoreTerm(id));
  const restoreAll = useModuleMutation(module.id, () => api.restoreDismissed(module.id));
  const remove = useModuleMutation(module.id, (id: string) => api.deleteTerm(id));
  const start = useMutation({
    mutationFn: () => api.startExtraction(module.id),
    onSuccess: (data) => queryClient.setQueryData(["extraction", module.id], data),
  });

  // Reload the outline while proposals arrive and once the run is over.
  const s = status.data;
  const seen = useRef("");
  useEffect(() => {
    const mark = s ? `${s.state}:${s.chaptersDone}` : "";
    if (s && mark !== seen.current && (s.state === "running" || seen.current.startsWith("running"))) {
      queryClient.invalidateQueries({ queryKey: ["module", module.id] });
      queryClient.invalidateQueries({ queryKey: ["modules"] });
    }
    seen.current = mark;
  }, [s, module.id, queryClient]);

  if (!s) return null;
  const running = s.state === "running";
  const suggested = module.outline
    .flatMap(function all(n): ModuleDetail["outline"] {
      return [n, ...n.children.flatMap(all)];
    })
    .flatMap((n) => n.terms)
    .filter((term) => term.suggested).length;

  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-labelledby="extraction-title">
      <h2 id="extraction-title" className="type-heading">
        {t("extraction.title")}
      </h2>
      <p className="type-small text-muted-foreground">
        {s.chaptersWithMaterial > 0
          ? t("extraction.intro", { chapters: s.chaptersWithMaterial })
          : t("extraction.noMaterial")}
      </p>
      {running && (
        <p className="flex items-center gap-2 type-small" role="status">
          <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
          {t("extraction.running", { done: s.chaptersDone, total: s.chaptersTotal })}
        </p>
      )}
      {s.state === "done" && (
        <p className="type-small" role="status">
          {t("extraction.done", { count: s.proposed })}
          {s.proposed === 0 && module.dismissed.length > 0 && (
            <> {t("extraction.dismissedSkipped", { count: module.dismissed.length })}</>
          )}
        </p>
      )}
      {s.state === "failed" && (
        <p className="type-small text-rate-again" role="alert">
          {t("extraction.failed", { message: s.error ?? "" })}
        </p>
      )}
      {suggested > 0 && !running && (
        <p className="type-small text-muted-foreground">{t("extraction.review", { count: suggested })}</p>
      )}
      {s.available ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={running || start.isPending || s.chaptersWithMaterial === 0}
          onClick={() => start.mutate()}
        >
          <Sparkles aria-hidden />
          {t(s.state === "idle" ? "extraction.start" : "extraction.again")}
        </Button>
      ) : (
        <p className="type-small text-muted-foreground">
          {t("extraction.noModel")}{" "}
          <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
            {t("extraction.toSettings")}
          </Link>
        </p>
      )}
      {module.dismissed.length > 0 && (
        <details className="group border-t pt-3" data-testid="dismissed">
          <summary className="flex cursor-pointer list-none items-center gap-1 type-small font-medium">
            <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90" />
            {t("extraction.dismissed", { count: module.dismissed.length })}
          </summary>
          <ul className="mt-2 flex flex-col">
            {module.dismissed.map((d) => (
              <li key={d.id} className="flex items-center gap-2 type-small">
                <span className="min-w-0 flex-1 truncate">
                  {d.label} <span className="text-muted-foreground">· {d.chapter}</span>
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label={t("extraction.restore", { term: d.label })}
                  title={t("extraction.restore", { term: d.label })}
                  onClick={() => restore.mutate(d.id)}
                >
                  <RotateCcw />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label={t("extraction.delete", { term: d.label })}
                  title={t("extraction.delete", { term: d.label })}
                  onClick={() => remove.mutate(d.id)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={() => restoreAll.mutate(undefined)}
          >
            {t("extraction.restoreAll")}
          </Button>
        </details>
      )}
    </section>
  );
}
