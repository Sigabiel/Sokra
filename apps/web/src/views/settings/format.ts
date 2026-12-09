import { useIntl } from "react-intl";

/** Money and token formatting with the active locale ("$1.23" / „1,23 $“, "1.9 M" / „1,9 Mio.“). */
export function useFormat() {
  const intl = useIntl();
  return {
    usd: (value: number) =>
      intl.formatNumber(value, {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        // Tiny test calls still show a non-zero amount.
        maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
      }),
    compact: (value: number) => intl.formatNumber(value, { notation: "compact", maximumFractionDigits: 1 }),
    percent: (value: number) => intl.formatNumber(value, { style: "percent", maximumFractionDigits: 0 }),
    date: (iso: string, options: Intl.DateTimeFormatOptions) =>
      intl.formatDate(new Date(`${iso}T00:00:00`), options),
  };
}
