import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";

/** One-line form for adding or renaming an outline entry. Enter saves, Escape cancels. */
export function InlineInput({
  label,
  initial = "",
  placeholder,
  onSave,
  onCancel,
  submitLabel,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  onSave: (value: string) => void;
  onCancel: () => void;
  submitLabel?: string;
}) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || trimmed === initial) return onCancel();
    onSave(trimmed);
    // When adding (no initial value) the field stays open for the next entry.
    if (!initial) setValue("");
  };
  return (
    <form onSubmit={submit} className="flex flex-1 items-center gap-2">
      <Input
        aria-label={label}
        autoFocus
        maxLength={200}
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        className="h-8"
      />
      <Button type="submit" size="sm">
        {submitLabel ?? t("common.save")}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
    </form>
  );
}
