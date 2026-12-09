import { CalendarIcon, X } from "lucide-react";
import { useState } from "react";
import { de, enUS } from "react-day-picker/locale";
import { useIntl } from "react-intl";
import { Button } from "@/components/ui/button.tsx";
import { Calendar } from "@/components/ui/calendar.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";

/** Calendar dates travel as YYYY-MM-DD; the picker works with local Date objects. */
const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
};
const toDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** shadcn date picker (Calendar in a Popover) for a single calendar date, in the interface language. */
export function DatePicker({
  id,
  value,
  onChange,
  placeholder,
}: {
  id?: string;
  /** YYYY-MM-DD or "" for none. */
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const t = useT();
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const selected = value ? toDate(value) : undefined;
  const year = new Date().getFullYear();

  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            className={cn("w-full justify-start pr-9 font-normal", !selected && "text-muted-foreground")}
          >
            <CalendarIcon aria-hidden />
            <span className="truncate">
              {selected
                ? intl.formatDate(selected, { year: "numeric", month: "short", day: "numeric" })
                : placeholder}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            locale={intl.locale.startsWith("de") ? de : enUS}
            selected={selected}
            defaultMonth={selected}
            captionLayout="dropdown"
            startMonth={new Date(year - 2, 0)}
            endMonth={new Date(year + 4, 11)}
            onSelect={(date) => {
              onChange(date ? toDay(date) : "");
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {selected && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute top-1/2 right-1 size-7 -translate-y-1/2 text-muted-foreground"
          aria-label={t("datePicker.clear")}
          onClick={() => onChange("")}
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}
