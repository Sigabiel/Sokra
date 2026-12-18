import type { Budget, UsageRange } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { CostChart, SERIES } from "./CostChart.tsx";
import { useFormat } from "./format.ts";
import { Section } from "./Section.tsx";

const RANGES: UsageRange[] = ["week", "month", "all"];

function Tile({
  label,
  value,
  detail,
  warn,
}: {
  label: string;
  value: string;
  detail: string;
  warn?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-card p-4">
      <span className="type-label text-muted-foreground uppercase">{label}</span>
      <span className="type-title">{value}</span>
      <span className={cn("type-small text-muted-foreground", warn && "text-rate-hard")}>{detail}</span>
    </div>
  );
}

function BudgetForm({ budget }: { budget: Budget }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState(budget.monthlyLimitUsd?.toString() ?? "");
  const [warnAt, setWarnAt] = useState(budget.warnAtPercent.toString());
  useEffect(() => {
    setLimit(budget.monthlyLimitUsd?.toString() ?? "");
    setWarnAt(budget.warnAtPercent.toString());
  }, [budget]);

  const save = useMutation({
    mutationFn: api.setBudget,
    onSuccess: (saved) => queryClient.setQueryData(["budget"], saved),
  });
  const commit = () => {
    const monthlyLimitUsd = limit.trim() ? Number(limit) : null;
    const warnAtPercent = Math.round(Number(warnAt));
    if ((monthlyLimitUsd === null || monthlyLimitUsd > 0) && warnAtPercent >= 1 && warnAtPercent <= 100) {
      save.mutate({ monthlyLimitUsd, warnAtPercent });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <div className="flex items-center gap-2">
        <Label htmlFor="budget-limit">{t("settings.usage.limit")}</Label>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground">
            $
          </span>
          <Input
            id="budget-limit"
            inputMode="decimal"
            className="w-28 pl-6"
            placeholder={t("settings.usage.limitPlaceholder")}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            onBlur={commit}
          />
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor="budget-warn">{t("settings.usage.warnAt")}</Label>
        <span className="relative">
          <Input
            id="budget-warn"
            inputMode="numeric"
            className="w-20 pr-7"
            value={warnAt}
            onChange={(e) => setWarnAt(e.target.value)}
            onBlur={commit}
          />
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground">
            %
          </span>
        </span>
      </div>
      <p className="type-small text-muted-foreground">{t("settings.usage.limitHint")}</p>
    </div>
  );
}

export function UsageSection() {
  const t = useT();
  const fmt = useFormat();
  const [range, setRange] = useState<UsageRange>("month");
  const usage = useQuery({ queryKey: ["usage", range], queryFn: () => api.usage(range) });
  const budget = useQuery({ queryKey: ["budget"], queryFn: api.budget });
  const u = usage.data;
  const limit = budget.data?.monthlyLimitUsd ?? null;
  const share = u && limit ? u.monthUsd / limit : 0;
  const warn = !!budget.data && !!limit && share * 100 >= budget.data.warnAtPercent;

  return (
    <Section
      id="usage"
      title={t("settings.usage.title")}
      description={
        u
          ? t("settings.usage.description", { date: fmt.date(u.pricesChecked, { dateStyle: "medium" }) })
          : null
      }
      actions={
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={range}
          onValueChange={(v) => v && setRange(v as UsageRange)}
          aria-label={t("settings.usage.range")}
        >
          {RANGES.map((r) => (
            <ToggleGroupItem key={r} value={r} className="px-3">
              {t(`settings.usage.range.${r}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      {u && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile
              label={t("settings.usage.total")}
              value={fmt.usd(u.totalUsd)}
              warn={warn}
              detail={
                warn
                  ? t("settings.usage.warning", { percent: fmt.percent(share) })
                  : limit
                    ? t("settings.usage.ofLimit", { month: fmt.usd(u.monthUsd), limit: fmt.usd(limit) })
                    : t("settings.usage.noLimit")
              }
            />
            <Tile
              label={t("group.voice")}
              value={fmt.usd(u.groups.voice.costUsd)}
              detail={t("settings.usage.minutes", { minutes: Math.round(u.groups.voice.audioSeconds / 60) })}
            />
            <Tile
              label={t("group.text")}
              value={fmt.usd(u.groups.text.costUsd)}
              detail={t("settings.usage.tokens", {
                input: fmt.compact(u.groups.text.inputTokens),
                output: fmt.compact(u.groups.text.outputTokens),
              })}
            />
            <Tile
              label={t("group.ingestion")}
              value={fmt.usd(u.groups.ingestion.costUsd)}
              detail={t("settings.usage.tokens", {
                input: fmt.compact(u.groups.ingestion.inputTokens),
                output: fmt.compact(u.groups.ingestion.outputTokens),
              })}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="type-heading">{t("settings.usage.perDay")}</h3>
              <ul className="flex gap-4 type-small text-muted-foreground">
                {SERIES.map((s) => (
                  <li key={s.group} className="flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-2.5 rounded-xs", s.className)} />
                    {t(`group.${s.group}`)}
                  </li>
                ))}
              </ul>
            </div>
            <CostChart days={u.perDay} />
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            <table className="w-full">
              <thead>
                <tr className="text-left type-label text-muted-foreground uppercase">
                  <th scope="col" className="py-2.5 pr-4 pl-4 font-medium">
                    {t("settings.usage.table.model")}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium max-md:hidden">
                    {t("settings.usage.table.purposes")}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 text-right font-medium max-md:hidden">
                    {t("settings.usage.table.input")}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 text-right font-medium max-md:hidden">
                    {t("settings.usage.table.output")}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 text-right font-medium max-md:hidden">
                    {t("settings.usage.table.minutes")}
                  </th>
                  <th scope="col" className="py-2.5 pr-4 text-right font-medium">
                    {t("settings.usage.table.cost")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {u.byModel.length === 0 && (
                  <tr className="border-t">
                    <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                      {t("settings.usage.empty")}
                    </td>
                  </tr>
                )}
                {u.byModel.map((m) => (
                  <tr key={`${m.provider}:${m.model}`} className="border-t">
                    <td className="py-2.5 pr-4 pl-4">
                      {t(`provider.${m.provider}.name` as MessageKey)} · {m.model}
                    </td>
                    <td className="py-2.5 pr-4 text-muted-foreground max-md:hidden">
                      {m.purposes.map((p) => t(`usagePurpose.${p}` as MessageKey)).join(", ")}
                    </td>
                    <td className="py-2.5 pr-4 text-right type-mono max-md:hidden">
                      {m.inputTokens ? fmt.compact(m.inputTokens) : "–"}
                    </td>
                    <td className="py-2.5 pr-4 text-right type-mono max-md:hidden">
                      {m.outputTokens ? fmt.compact(m.outputTokens) : "–"}
                    </td>
                    <td className="py-2.5 pr-4 text-right type-mono max-md:hidden">
                      {m.audioSeconds ? Math.round(m.audioSeconds / 60) : "–"}
                    </td>
                    <td className="py-2.5 pr-4 text-right type-mono">
                      {m.costUsd === null ? t("settings.usage.table.unknown") : fmt.usd(m.costUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {budget.data && <BudgetForm budget={budget.data} />}
        </>
      )}
    </Section>
  );
}
