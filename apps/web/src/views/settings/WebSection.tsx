import type { WebSettings, WebStatus } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { Section } from "./Section.tsx";

const KEY = ["settings", "web"] as const;

/** Lists of sites, one per line; saved when the field loses focus. */
function DomainList({
  field,
  status,
  onSave,
}: {
  field: keyof WebSettings;
  status: WebStatus;
  onSave: (change: Partial<WebSettings>) => void;
}) {
  const t = useT();
  const current = status[field].join("\n");
  return (
    <div className="flex flex-col gap-1.5 py-4">
      <Label htmlFor={`web-${field}`} className="font-semibold">
        {t(`settings.web.${field}`)}
      </Label>
      <span className="type-small text-muted-foreground">{t(`settings.web.${field}Hint`)}</span>
      <Textarea
        id={`web-${field}`}
        key={current}
        defaultValue={current}
        rows={3}
        className="type-mono"
        placeholder={field === "allow" ? "docs.mycompany.com" : "example-content-farm.com"}
        onBlur={(e) => {
          if (e.target.value.trim() !== current) onSave({ [field]: e.target.value.split("\n") });
        }}
      />
    </div>
  );
}

/** How Sokra searches and reads the web, and which sites it always trusts or never uses. */
export function WebSection() {
  const t = useT();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: KEY, queryFn: api.webSettings });
  const save = useMutation({
    mutationFn: (change: Partial<WebSettings>) => api.setWebSettings(change),
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  });
  const s = status.data;
  return (
    <Section id="web" title={t("settings.web.title")} description={t("settings.web.description")}>
      <Card className="py-2 shadow-none">
        <CardContent className="flex flex-col divide-y">
          <div className="flex items-start gap-3 py-4" data-testid="web-status">
            <span
              aria-hidden
              className={cn(
                "mt-1.5 size-2 shrink-0 rounded-full",
                s?.search ? "bg-rate-good" : "bg-line-strong",
              )}
            />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">
                {s?.search ? t("settings.web.searchOn") : t("settings.web.searchOff")}
              </span>
              <span className="type-small text-muted-foreground">
                {s?.search ? t("settings.web.searchOnHint") : t("settings.web.searchOffHint")}
              </span>
            </div>
          </div>
          {s && <DomainList field="allow" status={s} onSave={save.mutate} />}
          {s && <DomainList field="block" status={s} onSave={save.mutate} />}
        </CardContent>
      </Card>
    </Section>
  );
}
