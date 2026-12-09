import { PROVIDER_IDS, type ProviderId, type ProviderStatus } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { Section } from "./Section.tsx";

export const providerName = (t: ReturnType<typeof useT>, id: ProviderId) =>
  t(`provider.${id}.name` as MessageKey);

/** Providers whose key is optional and whose address can be changed. */
const HAS_BASE_URL: ProviderId[] = ["ollama", "openai-compatible"];

function StatusDot({ status }: { status: ProviderStatus }) {
  const t = useT();
  if (!status.ready)
    return <span className="type-small text-muted-foreground">{t("provider.status.notSetUp")}</span>;
  return (
    <span className="flex items-center gap-1.5 type-label text-rate-good">
      <span aria-hidden className="size-2 rounded-full bg-rate-good" />
      {status.local ? t("provider.status.local") : t("provider.status.connected")}
    </span>
  );
}

function ProviderDialog({ status, onClose }: { status: ProviderStatus; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState(status.baseURL ?? "");
  const withBaseURL = HAS_BASE_URL.includes(status.id);

  const save = useMutation({
    mutationFn: (body: Parameters<typeof api.updateProvider>[1]) => api.updateProvider(status.id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["provider-models"] });
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(withBaseURL ? { baseURL: baseURL.trim() || null } : {}),
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t("provider.dialog.title", { provider: providerName(t, status.id) })}</DialogTitle>
            <DialogDescription>{t("provider.dialog.description")}</DialogDescription>
          </DialogHeader>
          {withBaseURL && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="provider-url">{t("provider.dialog.baseURL")}</Label>
              <Input
                id="provider-url"
                type="url"
                className="type-mono"
                placeholder="http://localhost:11434/v1"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
              />
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="provider-key">
              {withBaseURL ? t("provider.dialog.apiKeyOptional") : t("provider.dialog.apiKey")}
            </Label>
            <Input
              id="provider-key"
              type="password"
              autoComplete="off"
              placeholder={status.keyHint ? t("provider.dialog.keepKey") : undefined}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>
          {save.isError && <p className="type-small text-rate-again">{t("provider.dialog.error")}</p>}
          <DialogFooter>
            {status.keyHint && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-rate-again"
                onClick={() => save.mutate({ apiKey: null })}
              >
                {t("provider.dialog.removeKey")}
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {t("provider.dialog.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProviderCard({ status, onEdit }: { status: ProviderStatus; onEdit: () => void }) {
  const t = useT();
  const detail = status.keyHint
    ? t("provider.keyHint", { hint: status.keyHint })
    : status.local && status.baseURL
      ? new URL(status.baseURL).host
      : null;
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-card p-4" data-testid={`provider-${status.id}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="type-heading">{providerName(t, status.id)}</h3>
        <StatusDot status={status} />
      </div>
      <p className={cn("type-small text-muted-foreground", status.local && !status.keyHint && "type-mono")}>
        {detail ?? " "}
      </p>
      <p className="type-small text-muted-foreground">{t(`provider.${status.id}.uses` as MessageKey)}</p>
      <Button variant="link" className="mt-1 h-auto self-start p-0" onClick={onEdit}>
        {status.ready ? t("provider.edit") : t("provider.connect")}
      </Button>
    </div>
  );
}

export function ProvidersSection({ children }: { children?: React.ReactNode }) {
  const t = useT();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const [editing, setEditing] = useState<ProviderId | null>(null);
  const editingStatus = providers.data?.find((p) => p.id === editing);

  return (
    <Section
      id="providers"
      title={t("settings.providers.title")}
      description={t("settings.providers.description")}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        {PROVIDER_IDS.map((id) => {
          const status = providers.data?.find((p) => p.id === id);
          return status ? <ProviderCard key={id} status={status} onEdit={() => setEditing(id)} /> : null;
        })}
      </div>
      {children}
      {editingStatus && <ProviderDialog status={editingStatus} onClose={() => setEditing(null)} />}
    </Section>
  );
}
