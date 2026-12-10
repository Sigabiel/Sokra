import { Check, ChevronsUpDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Options with the same group are listed under it, in the order they first appear. */
  group?: string;
  /** Shown under the label, and searched too. */
  hint?: string;
}

/** Every word of the search must occur in the label, hint or group, in any order. */
function filter(_value: string, search: string, keywords?: string[]): number {
  const haystack = (keywords ?? []).join(" ").toLocaleLowerCase();
  return search
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
    ? 1
    : 0;
}

/** A select with a search field (shadcn combobox), for long lists such as concepts or chapters. */
export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder,
  className,
  disabled,
  "aria-label": ariaLabel,
  renderValue,
}: {
  id?: string;
  value: string | null;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
  renderValue?: (option: ComboboxOption) => ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  const groups = [...new Set(options.map((o) => o.group ?? ""))];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn("justify-between font-normal", !selected && "text-muted-foreground", className)}
        >
          <span className="truncate">
            {selected ? (renderValue?.(selected) ?? selected.label) : (placeholder ?? "")}
          </span>
          <ChevronsUpDown aria-hidden className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
        <Command filter={filter}>
          <CommandInput placeholder={searchPlaceholder ?? t("combobox.search")} />
          <CommandList>
            <CommandEmpty>{t("combobox.empty")}</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group || "-"} heading={group || undefined}>
                {options
                  .filter((o) => (o.group ?? "") === group)
                  .map((o) => (
                    <CommandItem
                      key={o.value}
                      value={o.value}
                      keywords={[o.label, o.hint ?? "", o.group ?? ""]}
                      onSelect={() => {
                        onChange(o.value);
                        setOpen(false);
                      }}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{o.label}</span>
                        {o.hint && (
                          <span className="truncate type-small text-muted-foreground">{o.hint}</span>
                        )}
                      </span>
                      <Check
                        aria-hidden
                        className={cn("ml-auto", o.value === value ? "opacity-100" : "opacity-0")}
                      />
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
