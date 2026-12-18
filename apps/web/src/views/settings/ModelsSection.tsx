import {
  MODEL_PURPOSES,
  type ModelOption,
  type ModelPurpose,
  type ModelTestResult,
  type ProviderId,
  type ProviderStatus,
} from "@sokra/shared";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Combobox } from "@/components/Combobox.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { useFormat } from "./format.ts";
import { providerName } from "./ProvidersSection.tsx";

/** Voice needs a realtime model; only Gemini Live is wired up so far. */
const kindFor = (purpose: ModelPurpose) => (purpose === "voice" ? "live" : "text");

/** Model lists of every ready provider, for one kind (text or live). */
function useModelLists(providers: ProviderStatus[] | undefined, kind: "text" | "live") {
  const ready = (providers ?? []).filter((p) => p.ready && (kind === "text" || p.id === "google"));
  const results = useQueries({
    queries: ready.map((p) => ({
      queryKey: ["provider-models", p.id, kind],
      queryFn: () => api.providerModels(p.id, kind),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  return ready.map((p, i) => ({ provider: p.id, query: results[i] ?? { data: undefined, error: null } }));
}

function TestButton({ purpose }: { purpose: ModelPurpose }) {
  const t = useT();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const test = useMutation<ModelTestResult, Error>({
    mutationFn: () => api.testModel(purpose),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["usage"] }),
  });
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={test.isPending}
        aria-label={t("settings.models.testFor", { purpose: t(`purpose.${purpose}.label` as MessageKey) })}
        onClick={() => test.mutate()}
      >
        {t("settings.models.test")}
      </Button>
      <span className="type-small text-muted-foreground" role="status" data-testid={`test-${purpose}`}>
        {test.isSuccess &&
          (test.data.costUsd === null
            ? t("settings.models.testUnknownCost", { ms: test.data.ms })
            : t("settings.models.testResult", { ms: test.data.ms, cost: fmt.usd(test.data.costUsd) }))}
        {test.isError && (
          <span className="text-rate-again">
            {t("settings.models.testFailed", { message: test.error.message })}
          </span>
        )}
      </span>
    </div>
  );
}

function ModelRow({
  purpose,
  value,
  lists,
}: {
  purpose: ModelPurpose;
  value: string | null;
  lists: { provider: ProviderId; query: { data?: ModelOption[]; error: Error | null } }[];
}) {
  const t = useT();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (spec: string) => api.setModel(purpose, spec),
    onSuccess: (choices) => queryClient.setQueryData(["models"], choices),
  });
  const known = lists.some((l) => l.query.data?.some((m) => m.spec === value));
  const errors = lists.filter((l) => l.query.error);

  return (
    <tr className="border-t align-top max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:gap-y-1 max-md:px-4 max-md:py-3 max-md:first:border-t-0">
      <th
        scope="row"
        className="py-3 pr-4 pl-4 text-left font-normal max-md:basis-full max-md:p-0 max-md:font-medium"
      >
        {t(`purpose.${purpose}.label` as MessageKey)}
      </th>
      <td className="py-2 pr-4 max-md:order-2 max-md:min-w-0 max-md:flex-1 max-md:p-0 max-md:pt-1">
        <Combobox
          value={value}
          onChange={(spec) => save.mutate(spec)}
          disabled={lists.length === 0}
          aria-label={t(`purpose.${purpose}.label` as MessageKey)}
          placeholder={lists.length === 0 ? t("settings.models.noProvider") : t("settings.models.choose")}
          searchPlaceholder={t("combobox.searchModel")}
          className="w-full"
          options={[
            ...(value && !known ? [{ value, label: value }] : []),
            ...lists.flatMap(({ provider, query }) =>
              (query.data ?? []).map((m) => ({
                value: m.spec,
                label: m.label,
                group: providerName(t, provider),
                hint: m.price
                  ? t("settings.models.price", {
                      input: fmt.usd(m.price.inputPerMTok),
                      output: fmt.usd(m.price.outputPerMTok),
                    })
                  : undefined,
              })),
            ),
          ]}
        />
        {errors.map(({ provider, query }) => (
          <p key={provider} className="mt-1 type-small text-rate-again">
            {t("settings.models.loadError", {
              provider: providerName(t, provider),
              message: query.error?.message ?? "",
            })}
          </p>
        ))}
      </td>
      <td className="py-3 pr-4 type-small text-muted-foreground max-md:order-1 max-md:basis-full max-md:p-0">
        {t(`purpose.${purpose}.note` as MessageKey)}
      </td>
      <td className="py-2 pr-4 max-md:order-3 max-md:p-0 max-md:pt-1">
        {purpose !== "voice" && value && <TestButton purpose={purpose} />}
      </td>
    </tr>
  );
}

export function ModelsTable() {
  const t = useT();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const choices = useQuery({ queryKey: ["models"], queryFn: api.models });
  const textLists = useModelLists(providers.data, "text");
  const liveLists = useModelLists(providers.data, "live");

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <table className="w-full table-fixed max-md:block">
        <colgroup className="max-md:hidden">
          <col className="w-[20%]" />
          <col className="w-[34%]" />
          <col />
          <col className="w-36" />
        </colgroup>
        <thead className="max-md:hidden">
          <tr className="text-left type-label text-muted-foreground uppercase">
            <th scope="col" className="py-2.5 pr-4 pl-4 font-medium">
              {t("settings.models.purpose")}
            </th>
            <th scope="col" className="py-2.5 pr-4 font-medium">
              {t("settings.models.model")}
            </th>
            <th scope="col" className="py-2.5 pr-4 font-medium">
              {t("settings.models.note")}
            </th>
            <th scope="col" />
          </tr>
        </thead>
        <tbody className="max-md:block">
          {MODEL_PURPOSES.map((purpose) => (
            <ModelRow
              key={purpose}
              purpose={purpose}
              value={choices.data?.[purpose] ?? null}
              lists={kindFor(purpose) === "live" ? liveLists : textLists}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
