import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { useFormat } from "@/views/progress/format.ts";
import { PROGRESS_KEY } from "@/views/progress/ProgressView.tsx";
import { buildStats, dayOf, timeOf, totals, windowOf } from "@/views/progress/stats.ts";

const HEIGHT = 52;

/** The last seven days on the hub: what was new, what was repeated, and the time per day. */
export function WeekCard() {
  const t = useT();
  const f = useFormat();
  const { data } = useQuery({ queryKey: PROGRESS_KEY, queryFn: api.progress });
  if (!data?.first) return null;
  const stats = buildStats(data);
  const week = windowOf(stats, "7");
  const sum = totals(stats, week);
  // After a longer break the hub does not point at the empty week.
  if (!sum.activeDays) return null;

  const { added: concepts, addedInLectures, lectures, repeated } = sum;
  const time = t("hub.week.time", { time: f.time(sum.ms) });
  const [title, rest] = concepts
    ? [
        // Only when they are all from lectures, else the sentence would claim too much.
        lectures && addedInLectures === concepts
          ? t("hub.week.both", { concepts, lectures })
          : t("hub.week.concepts", { concepts }),
        repeated > 0 && t("hub.week.cards", { concepts: repeated, cards: sum.reviews }),
      ]
    : repeated
      ? [t("hub.week.repeated", { concepts: repeated }), t("progress.day.cards", { count: sum.reviews })]
      : [time, false];
  const days = Array.from({ length: 7 }, (_, i) => week.from + i);
  const max = Math.max(...days.map((d) => timeOf(dayOf(stats, d))), 1);

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-4 md:flex-row md:items-center md:gap-6 md:px-6 md:py-5"
      aria-labelledby="hub-week"
      data-testid="hub-week"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 id="hub-week" className="type-label text-muted-foreground">
          {t("hub.week")}
        </h2>
        <span className="type-heading">{title}</span>
        <span className="type-small text-muted-foreground">
          {[rest, title !== time && time].filter(Boolean).join(" · ")}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${t("hub.week.aria")}: ${days.map((d) => `${f.date(d, { weekday: "long" })} ${f.time(timeOf(dayOf(stats, d)))}`).join(", ")}`}
        className="flex shrink-0 justify-between gap-4"
      >
        {days.map((d) => {
          const ms = timeOf(dayOf(stats, d));
          return (
            <span key={d} className="flex w-4 flex-col items-center justify-end gap-1">
              <i
                className={ms ? "w-full rounded-[3px] bg-primary" : "w-full bg-line-strong"}
                style={{ height: ms ? Math.max(3, (ms / max) * HEIGHT) : 1 }}
              />
              <span className="text-[11px] leading-4 text-muted-foreground">
                {f.date(d, { weekday: "narrow" })}
              </span>
            </span>
          );
        })}
      </div>
      <Button asChild variant="outline" className="max-md:h-11">
        <Link to="/progress" search={{ range: "7" }}>
          {t("hub.week.open")}
        </Link>
      </Button>
    </section>
  );
}
