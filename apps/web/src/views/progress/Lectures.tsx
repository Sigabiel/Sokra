import type { ConceptStanding } from "@sokra/shared";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { useFormat } from "./format.ts";
import { BuildPanel } from "./motion.tsx";
import type { Stats, Window } from "./stats.ts";

const STANDINGS: ConceptStanding[] = ["learned", "kept", "forgot", "new"];
const FIRST = 5;

/** The newest lectures with one square per concept: which ones sit, which ones were forgotten. */
export function Lectures({ stats, window: w }: { stats: Stats; window: Window }) {
  const t = useT();
  const f = useFormat();
  const [all, setAll] = useState(false);
  const lectures = stats.lectures.filter((l) => l.day >= w.from);
  return (
    <BuildPanel className="px-4 py-3.5 md:px-5 md:py-4" aria-label={t("progress.lectures.title")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="type-heading">{t("progress.lectures.title")}</h2>
        {lectures.length > FIRST && (
          <button
            type="button"
            className="shrink-0 type-small text-primary underline-offset-4 hover:underline max-md:py-2"
            onClick={() => setAll((v) => !v)}
          >
            {all
              ? t("progress.lectures.showLess")
              : t("progress.lectures.showAll", { count: lectures.length })}
          </button>
        )}
      </div>
      <div className="mb-1 flex flex-wrap gap-x-3 gap-y-1 type-small text-muted-foreground">
        {STANDINGS.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <i className="pg-square size-3!" data-standing={s} />
            {t(`progress.standing.${s}`)}
          </span>
        ))}
      </div>
      {lectures.length === 0 && <p className="py-3 text-muted-foreground">{t("progress.lectures.none")}</p>}
      <ul className="max-h-[560px] overflow-y-auto">
        {(all ? lectures : lectures.slice(0, FIRST)).map((l, row) => {
          const stuck = l.concepts.filter((c) => c.standing === "learned" || c.standing === "kept").length;
          const repeated = l.concepts.some((c) => c.standing !== "new");
          return (
            <li
              key={l.id}
              className="pg-lecture grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 border-t py-2.5"
              style={{ "--r": Math.min(row, 8) } as CSSProperties}
            >
              <Link
                to="/sessions/$sessionId"
                params={{ sessionId: l.id }}
                className="truncate font-medium underline-offset-4 hover:underline"
              >
                {l.title}
              </Link>
              <span className="flex max-w-[156px] flex-wrap justify-end gap-1">
                {l.concepts.map((c, k) => {
                  const label = t("progress.standing.label", {
                    concept: c.name,
                    standing: t(`progress.standing.${c.standing}`),
                  });
                  return (
                    <span
                      key={c.id}
                      className="pg-square"
                      data-standing={c.standing}
                      style={{ "--k": k } as CSSProperties}
                      role="img"
                      aria-label={label}
                      title={label}
                    />
                  );
                })}
              </span>
              <span className="truncate type-small text-muted-foreground">
                {[l.module, f.short(l.day), f.time(l.ms)].filter(Boolean).join(" · ")}
              </span>
              <span className="text-right type-small text-muted-foreground">
                {l.concepts.length === 0
                  ? t("progress.lectures.noConcepts")
                  : repeated
                    ? t("progress.lectures.stuck", { count: stuck, total: l.concepts.length })
                    : t("progress.standing.new")}
              </span>
            </li>
          );
        })}
      </ul>
    </BuildPanel>
  );
}
