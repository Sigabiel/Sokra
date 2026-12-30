import { type CSSProperties, Fragment, type ReactNode } from "react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { type Format, useFormat } from "./format.ts";
import { BuildPanel, Counter, type Shown } from "./motion.tsx";
import { type Stats, type Totals, totals, type Window } from "./stats.ts";

/** The headline: what happened in this range, in one sentence. */
export function useSentence(stats: Stats, w: Window, sum: Totals, f: Format): string {
  const t = useT();
  const when =
    w.range === "all"
      ? t("progress.when.all", { month: f.month(stats.first ?? w.from) })
      : t(`progress.when.${w.range}`);
  const { lectures, added: concepts } = sum;
  if (lectures && concepts) return t("progress.recap.both", { lectures, concepts, when });
  if (concepts) return t("progress.recap.concepts", { concepts, when });
  if (lectures) return t("progress.recap.lectures", { lectures, when });
  if (sum.repeated) return t("progress.recap.repeated", { concepts: sum.repeated, when });
  if (sum.activeDays) return t("progress.recap.days", { days: sum.activeDays, when });
  return t("progress.recap.none", { when });
}

/** What the learner achieved: a sentence, then the numbers behind it. */
export function Recap({ stats, window: w, shown }: { stats: Stats; window: Window; shown: Shown }) {
  const t = useT();
  const f = useFormat();
  const sum = totals(stats, w);
  const previous = w.previous && totals(stats, w.previous);
  const sentence = useSentence(stats, w, sum, f);
  const compare = (now: number, before: number | undefined, otherwise: string) => {
    if (before === undefined) return otherwise;
    if (now === before) return t("progress.same");
    return t(now > before ? "progress.more" : "progress.fewer", { count: f.number(Math.abs(now - before)) });
  };
  const richest = stats.lectures
    .filter((l) => l.day >= w.from && l.concepts.length > 0)
    .reduce<Stats["lectures"][number] | null>(
      (best, l) => (best && best.concepts.length >= l.concepts.length ? best : l),
      null,
    );
  const details = [
    sum.lectures > 1 &&
      richest &&
      t("progress.recap.most", { lecture: richest.title, count: richest.concepts.length }),
    sum.remembered !== null &&
      t("progress.recap.remembered", { percent: f.percent(sum.remembered), days: sum.activeDays }),
  ].filter(Boolean);
  const remembered = t("progress.cards.note", { percent: f.percent(sum.remembered ?? 0) });

  const numbers: {
    name: string;
    label: string;
    value: number;
    format: (v: number) => string;
    note: ReactNode;
  }[] = [
    {
      name: "added",
      label: t("progress.new"),
      value: sum.added,
      format: f.number,
      note: compare(sum.added, previous?.added, t("progress.new.note", { count: sum.addedInLectures })),
    },
    {
      name: "repeated",
      label: t("progress.repeated"),
      value: sum.repeated,
      format: f.number,
      note: compare(sum.repeated, previous?.repeated, t("progress.repeated.note")),
    },
    {
      name: "learned",
      label: t("progress.learned"),
      value: sum.learned,
      format: f.number,
      note: compare(sum.learned, previous?.learned, t("progress.learned.note")),
    },
    {
      name: "cards",
      label: t("progress.cards"),
      value: sum.reviews,
      format: f.number,
      note: compare(sum.reviews, previous?.reviews, sum.remembered === null ? "" : remembered),
    },
    {
      name: "time",
      label: t("progress.time"),
      value: sum.ms,
      format: f.time,
      note: t("progress.time.note", { time: f.time(sum.lectureMs) }),
    },
  ];

  return (
    <BuildPanel aria-label={t("progress.recap.title")}>
      <div className="flex flex-col gap-2 px-4 pt-4 pb-3.5 md:px-6 md:pt-6 md:pb-5">
        <p
          className="max-w-[860px] text-[22px] leading-7 font-semibold text-balance md:text-[28px] md:leading-9"
          data-testid="progress-sentence"
        >
          {sentence.split(" ").map((word, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the words of one fixed sentence
            <Fragment key={i}>
              {i > 0 && " "}
              <span className="pg-word" style={{ "--i": i } as CSSProperties}>
                {word}
              </span>
            </Fragment>
          ))}
        </p>
        {details.length > 0 && <p className="text-muted-foreground max-md:type-small">{details.join(" ")}</p>}
      </div>
      <dl className="grid grid-cols-2 border-t lg:grid-cols-5" data-testid="progress-numbers">
        {numbers.map((n, i) => (
          <div
            key={n.name}
            className="pg-number flex min-w-0 flex-col gap-0.5 border-line px-4 pt-2.5 pb-3 max-lg:not-first:nth-[n+3]:border-t max-lg:even:border-l max-lg:last:col-span-2 md:px-6 md:pt-3.5 md:pb-4 lg:not-first:border-l"
            style={{ "--i": i } as CSSProperties}
          >
            <dt className="type-small text-muted-foreground">{n.label}</dt>
            <dd className="text-[26px] leading-8 font-semibold whitespace-nowrap tabular-nums">
              <Counter name={n.name} value={n.value} format={n.format} order={i} shown={shown} />
            </dd>
            <dd className="type-small text-muted-foreground">{n.note}</dd>
          </div>
        ))}
      </dl>
    </BuildPanel>
  );
}
