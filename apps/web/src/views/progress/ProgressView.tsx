import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Combobox } from "@/components/Combobox.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { CardsChart, TimeChart } from "./Columns.tsx";
import { GrowthChart } from "./Growth.tsx";
import { LearningCalendar } from "./LearningCalendar.tsx";
import { Lectures } from "./Lectures.tsx";
import { Memory } from "./Memory.tsx";
import { Recap } from "./Recap.tsx";
import { buildStats, DEFAULT_RANGE, lastActiveDay, RANGES, type Range, windowOf } from "./stats.ts";
import "./progress.css";

export const PROGRESS_KEY = ["progress"] as const;
const ALL = "all";
const route = getRouteApi("/progress");

/** Statistics on lectures, concepts and cards (docs/mockups/Progress.html). */
export function ProgressView() {
  const t = useT();
  const { range = DEFAULT_RANGE, moduleId } = route.useSearch();
  const navigate = useNavigate();
  const setSearch = (change: { range?: Range; moduleId?: string }) =>
    void navigate({ to: "/progress", search: { range, moduleId, ...change }, replace: true });
  const { data, isError, refetch } = useQuery({ queryKey: PROGRESS_KEY, queryFn: api.progress });
  const stats = useMemo(() => data && buildStats(data, moduleId), [data, moduleId]);
  const [picked, setPicked] = useState<number | null>(null);
  const shown = useRef<Record<string, number>>({});
  const frame = { title: t("view.progress.title"), back: "/more" as const };

  if (!data || !stats)
    return (
      <Page {...frame} description={t("view.progress.description")}>
        {isError && (
          <Placeholder>
            <p>{t("progress.failed")}</p>
            <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
              {t("progress.retry")}
            </Button>
          </Placeholder>
        )}
      </Page>
    );
  if (data.first === null)
    return (
      <Page {...frame} description={t("view.progress.description")}>
        <Placeholder>
          <p>{t("progress.empty")}</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/modules">{t("progress.empty.action")}</Link>
          </Button>
        </Placeholder>
      </Page>
    );

  const window = windowOf(stats, range);
  // Another range or module builds the panels up again.
  const build = `${range}:${moduleId ?? ""}`;
  return (
    <Page
      {...frame}
      className="md:gap-6"
      description={t("view.progress.description")}
      actions={
        <div className="flex flex-wrap items-center gap-3 max-md:w-full max-md:flex-col-reverse max-md:items-stretch max-md:gap-2">
          <Combobox
            aria-label={t("progress.module")}
            value={moduleId ?? ALL}
            onChange={(v) => setSearch({ moduleId: v === ALL ? undefined : v })}
            options={[
              { value: ALL, label: t("editCards.allModules") },
              ...data.modules.map((m) => ({ value: m.id, label: m.name })),
            ]}
            className="w-48 max-md:h-11 max-md:w-full"
          />
          <RangeControl value={range} onChange={(next) => setSearch({ range: next })} />
        </div>
      }
    >
      <Recap key={`recap:${build}`} stats={stats} window={window} shown={shown} />
      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
        <CardsChart key={`cards:${build}`} stats={stats} window={window} />
        <TimeChart key={`time:${build}`} stats={stats} window={window} />
      </div>
      <Memory key={`memory:${build}`} stats={stats} window={window} />
      <LearningCalendar
        key={`calendar:${build}`}
        stats={stats}
        window={window}
        picked={picked ?? lastActiveDay(stats)}
        onPick={setPicked}
      />
      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
        <Lectures key={`lectures:${build}`} stats={stats} window={window} />
        <GrowthChart key={`growth:${build}`} stats={stats} window={window} />
      </div>
    </Page>
  );
}

/** The ranges in a row; the thumb slides to the chosen one. */
function RangeControl({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  const t = useT();
  const box = useRef<HTMLFieldSetElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when another range is active
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const active = el.querySelector<HTMLElement>("[aria-pressed=true]");
      if (active) setThumb({ left: active.offsetLeft, width: active.offsetWidth });
    };
    measure();
    // Its width also changes when the fonts arrive or the language switches.
    const sizes = new ResizeObserver(measure);
    for (const button of el.querySelectorAll("button")) sizes.observe(button);
    return () => sizes.disconnect();
  }, [value]);

  return (
    <fieldset
      ref={box}
      aria-label={t("progress.range")}
      className="relative m-0 flex min-w-0 gap-[3px] rounded-md bg-muted p-[3px]"
    >
      {thumb && (
        <i
          aria-hidden
          className="absolute inset-y-[3px] left-0 rounded-[7px] bg-card shadow-[0_0_0_1px_var(--line)] transition-[transform,width] duration-(--duration-slow) ease-(--ease-out)"
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
        />
      )}
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={r === value}
          onClick={() => r !== value && onChange(r)}
          className={cn(
            "relative rounded-[7px] px-3 py-[5px] text-sm leading-5 font-medium whitespace-nowrap max-md:min-h-[38px] max-md:flex-auto max-md:px-1.5",
            r === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(`progress.range.${r}`)}
        </button>
      ))}
    </fieldset>
  );
}
