import { useMemo } from "react";
import { useIntl } from "react-intl";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { dayDate } from "./stats.ts";

/** Dates (day numbers), durations and shares in the interface language. */
export function useFormat() {
  const t = useT();
  const intl = useIntl();
  return useMemo(() => {
    const date = (day: number, options: Intl.DateTimeFormatOptions) =>
      // Formatted here rather than by react-intl, which has no option for every combination.
      new Intl.DateTimeFormat(intl.locale, { ...options, timeZone: "UTC" }).format(dayDate(day));
    return {
      date,
      long: (day: number) => date(day, { weekday: "long", month: "long", day: "numeric" }),
      short: (day: number) => date(day, { month: "short", day: "numeric" }),
      month: (day: number) => date(day, { month: "long", year: "numeric" }),
      number: (value: number) => intl.formatNumber(Math.round(value)),
      percent: (value: number) => intl.formatNumber(value, { style: "percent", maximumFractionDigits: 0 }),
      /** "47 min", "2 h 05". Anything above zero is at least a minute. */
      time: (ms: number) => {
        const total = ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0;
        if (total < 60) return t("progress.minutes", { minutes: total });
        return t("progress.hoursMinutes", {
          hours: intl.formatNumber(Math.floor(total / 60)),
          minutes: String(total % 60).padStart(2, "0"),
        });
      },
    };
  }, [t, intl]);
}
export type Format = ReturnType<typeof useFormat>;
