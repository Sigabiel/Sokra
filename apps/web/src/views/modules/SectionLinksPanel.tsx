import type { ModuleDetail } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { useDocuments } from "@/views/material/documents.tsx";

/**
 * Links sections that have no chapter yet to the outline, by content. Shown in the module's Material
 * tab while there is something to link or a run to report.
 */
export function SectionLinksPanel({ module }: { module: ModuleDetail }) {
  const t = useT();
  const queryClient = useQueryClient();
  const queryKey = ["section-links", module.id];
  const documents = useDocuments(module.id);
  const status = useQuery({
    queryKey,
    queryFn: () => api.sectionLinks(module.id),
    refetchInterval: (query) => (query.state.data?.state === "running" ? 1500 : false),
  });
  const start = useMutation({
    mutationFn: () => api.startSectionLinks(module.id),
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  });

  const s = status.data;
  const mark = s ? `${s.state}:${s.documentsDone}` : "";
  const seen = useRef("");
  useEffect(() => {
    if (mark !== seen.current && (mark.startsWith("running") || seen.current.startsWith("running"))) {
      // Linked sections also change what concept extraction can read.
      for (const key of ["documents", "document", "extraction"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }
    seen.current = mark;
  }, [mark, queryClient]);

  if (!s || module.outline.length === 0) return null;
  const open = (documents.data ?? [])
    .filter((d) => d.status === "ready")
    .reduce((sum, d) => sum + d.sectionCount - d.linkedSections, 0);
  const running = s.state === "running";
  if (open === 0 && s.state === "idle") return null;

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 md:flex-row md:items-center md:justify-between"
      aria-label={t("sectionLinks.title")}
      data-testid="section-links"
    >
      <div className="flex flex-col gap-1 type-small">
        {running ? (
          <p className="flex items-center gap-2" role="status">
            <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
            {t("sectionLinks.running", { done: s.documentsDone, total: s.documentsTotal })}
          </p>
        ) : (
          <>
            {s.state === "done" && <p role="status">{t("sectionLinks.done", { count: s.linked })}</p>}
            {s.state === "failed" && (
              <p className="text-rate-again" role="alert">
                {t("sectionLinks.failed", { message: s.error ?? "" })}
              </p>
            )}
            {open > 0 && <p className="text-muted-foreground">{t("sectionLinks.open", { count: open })}</p>}
          </>
        )}
      </div>
      {open > 0 && (
        <Button
          variant="outline"
          className="shrink-0 max-md:self-start"
          disabled={running || start.isPending}
          onClick={() => start.mutate()}
        >
          <Link2 aria-hidden />
          {t("sectionLinks.start")}
        </Button>
      )}
    </section>
  );
}
