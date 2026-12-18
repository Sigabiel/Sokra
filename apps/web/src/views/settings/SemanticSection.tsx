import type { SemanticStatus } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { Section } from "./Section.tsx";

/**
 * Local embeddings: off by default, because turning them on downloads a model of about 310 MB.
 * Shows the download, then how many passages are indexed; polls while something is running.
 */
export function SemanticSection() {
  const t = useT();
  const client = useQueryClient();
  const status = useQuery({
    queryKey: ["semantic"],
    queryFn: api.semantic,
    refetchInterval: (query) => {
      const s = query.state.data;
      return s && (s.model === "downloading" || s.model === "loading" || s.pending > 0) ? 1000 : false;
    },
  });
  const set = useMutation({
    mutationFn: (enabled: boolean) => (enabled ? api.enableSemantic() : api.disableSemantic()),
    onSuccess: (data) => client.setQueryData(["semantic"], data),
  });
  const s = status.data;

  return (
    <Section
      id="semantic"
      title={t("settings.semantic.title")}
      description={t("settings.semantic.description")}
    >
      <Card className="py-4 shadow-none">
        <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5" aria-live="polite">
            <p className="font-medium">{s ? statusLine(t, s) : "…"}</p>
            {s?.model === "downloading" && (
              <div
                role="progressbar"
                aria-label={t("settings.semantic.download")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((s.progress ?? 0) * 100)}
                className="h-1.5 w-full max-w-96 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full bg-primary transition-[width]"
                  style={{ width: `${(s.progress ?? 0) * 100}%` }}
                />
              </div>
            )}
            {s?.error && (
              <p className="type-small text-rate-again">{t("settings.semantic.error", { error: s.error })}</p>
            )}
            {s && !s.enabled && (
              <p className="type-small text-muted-foreground">{t("settings.semantic.offHint")}</p>
            )}
          </div>
          {s &&
            (s.enabled ? (
              <Button variant="outline" disabled={set.isPending} onClick={() => set.mutate(false)}>
                {t("settings.semantic.disable")}
              </Button>
            ) : (
              <Button disabled={set.isPending} onClick={() => set.mutate(true)}>
                {t("settings.semantic.enable")}
              </Button>
            ))}
        </CardContent>
      </Card>
    </Section>
  );
}

function statusLine(t: ReturnType<typeof useT>, s: SemanticStatus) {
  switch (s.model) {
    case "off":
      return t("settings.semantic.off");
    case "downloading":
      return t("settings.semantic.downloading", { percent: Math.round((s.progress ?? 0) * 100) });
    case "loading":
      return t("settings.semantic.loading");
    case "error":
      return t("settings.semantic.failed");
    case "ready":
      return s.pending > 0
        ? t("settings.semantic.indexing", { pending: s.pending })
        : t("settings.semantic.ready", { count: s.indexed });
  }
}
