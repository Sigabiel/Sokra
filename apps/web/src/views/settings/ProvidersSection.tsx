import { PROVIDER_IDS, type ProviderId, type ProviderStatus } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Layers, Plus, Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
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
import { Section } from "./Section.tsx";

export const providerName = (t: ReturnType<typeof useT>, id: ProviderId) =>
  t(`provider.${id}.name` as MessageKey);
const providerUses = (t: ReturnType<typeof useT>, id: ProviderId) => t(`provider.${id}.uses` as MessageKey);

/** Providers whose key is optional and whose address can be changed. */
const HAS_BASE_URL: ProviderId[] = ["ollama", "openai-compatible"];

/** Same query key as the model table, so cards and table share one request per provider. */
function useModelCount(id: ProviderId) {
  const models = useQuery({
    queryKey: ["provider-models", id, "text"],
    queryFn: () => api.providerModels(id, "text"),
    staleTime: 10 * 60_000,
    retry: false,
  });
  return models.isError ? null : models.data?.length;
}

/** Key and address form for one provider: used to connect a new one and to edit a connected one. */
function ProviderForm({
  status,
  onDone,
  onBack,
}: {
  status: ProviderStatus;
  onDone: () => void;
  onBack?: () => void;
}) {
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
      onDone();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(withBaseURL ? { baseURL: baseURL.trim() || null } : {}),
    });
  };
  const disconnect = () => save.mutate({ apiKey: null, ...(withBaseURL ? { baseURL: null } : {}) });

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>
          {t(status.ready ? "provider.dialog.editTitle" : "provider.dialog.title", {
            provider: providerName(t, status.id),
          })}
        </DialogTitle>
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
      <DialogFooter className="sm:justify-start">
        {onBack && (
          <Button type="button" variant="ghost" onClick={onBack}>
            <ChevronLeft aria-hidden />
            {t("provider.dialog.back")}
          </Button>
        )}
        {status.ready && (
          <Button type="button" variant="ghost" className="text-rate-again" onClick={disconnect}>
            {t("provider.dialog.disconnect")}
          </Button>
        )}
        <Button type="submit" className="sm:ml-auto" disabled={save.isPending}>
          {status.ready ? t("provider.dialog.save") : t("provider.dialog.connect")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Pick a provider that isn't connected yet, then enter its key or address. */
function ConnectDialog({ providers, onClose }: { providers: ProviderStatus[]; onClose: () => void }) {
  const t = useT();
  const [chosen, setChosen] = useState<ProviderId | null>(null);
  const [query, setQuery] = useState("");
  const available = providers.filter((p) => !p.ready);
  const needle = query.trim().toLowerCase();
  const matches = available.filter(
    (p) =>
      !needle ||
      providerName(t, p.id).toLowerCase().includes(needle) ||
      providerUses(t, p.id).toLowerCase().includes(needle),
  );
  const chosenStatus = providers.find((p) => p.id === chosen);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {chosenStatus ? (
          <ProviderForm status={chosenStatus} onDone={onClose} onBack={() => setChosen(null)} />
        ) : (
          <div className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t("provider.add.title")}</DialogTitle>
              <DialogDescription>{t("provider.add.description")}</DialogDescription>
            </DialogHeader>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                className="pl-8"
                placeholder={t("provider.add.search")}
                aria-label={t("provider.add.search")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <ul className="flex flex-col gap-1">
              {matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => setChosen(p.id)}
                  >
                    <span className="flex-1">
                      <span className="block type-body font-medium">{providerName(t, p.id)}</span>
                      <span className="block type-small text-muted-foreground">{providerUses(t, p.id)}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
              {matches.length === 0 && (
                <li className="px-3 py-2.5 type-small text-muted-foreground">
                  {available.length === 0 ? t("provider.add.allConnected") : t("provider.add.noMatch")}
                </li>
              )}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProviderCard({ status, onEdit }: { status: ProviderStatus; onEdit: () => void }) {
  const t = useT();
  const count = useModelCount(status.id);
  const detail = status.keyHint
    ? t("provider.keyHint", { hint: status.keyHint })
    : status.baseURL
      ? new URL(status.baseURL).host
      : null;
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={t("provider.editLabel", { provider: providerName(t, status.id) })}
      className="flex min-h-36 flex-col gap-1 rounded-lg border bg-card p-4 text-left transition-colors hover:border-ring/50 focus-visible:outline-2 focus-visible:outline-ring"
      data-testid={`provider-${status.id}`}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="type-heading">{providerName(t, status.id)}</span>
        <Badge variant="secondary" className="text-rate-good">
          {status.local ? t("provider.status.local") : t("provider.status.connected")}
        </Badge>
      </span>
      <span className="type-small text-muted-foreground">{providerUses(t, status.id)}</span>
      {detail && <span className="type-small text-muted-foreground type-mono">{detail}</span>}
      <span className="mt-auto flex items-center gap-1.5 pt-2 type-small text-muted-foreground">
        <Layers aria-hidden className="size-3.5" />
        {count === null
          ? t("provider.modelsFailed")
          : count === undefined
            ? t("provider.modelsLoading")
            : t("provider.models", { count })}
      </span>
    </button>
  );
}

function AddProviderCard({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-muted-foreground transition-colors hover:border-ring/50 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="provider-add"
    >
      <span className="flex size-9 items-center justify-center rounded-md bg-muted">
        <Plus aria-hidden className="size-4" />
      </span>
      <span className="type-body font-medium text-foreground">{t("provider.add.card")}</span>
      <span className="type-small">{t("provider.add.cardNote")}</span>
    </button>
  );
}

export function ProvidersSection({ children }: { children?: React.ReactNode }) {
  const t = useT();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const [editing, setEditing] = useState<ProviderId | null>(null);
  const [adding, setAdding] = useState(false);
  const all = PROVIDER_IDS.flatMap((id) => providers.data?.find((p) => p.id === id) ?? []);
  const connected = all.filter((p) => p.ready);
  const editingStatus = connected.find((p) => p.id === editing);

  return (
    <Section
      id="providers"
      title={t("settings.providers.title")}
      description={t("settings.providers.description")}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        <AddProviderCard onClick={() => setAdding(true)} />
        {connected.map((status) => (
          <ProviderCard key={status.id} status={status} onEdit={() => setEditing(status.id)} />
        ))}
      </div>
      {children}
      {adding && <ConnectDialog providers={all} onClose={() => setAdding(false)} />}
      {editingStatus && (
        <Dialog open onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent>
            <ProviderForm status={editingStatus} onDone={() => setEditing(null)} />
          </DialogContent>
        </Dialog>
      )}
    </Section>
  );
}
