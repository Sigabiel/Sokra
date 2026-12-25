import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { DatePicker } from "@/components/DatePicker.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useSemesterSuggestions } from "./shared.tsx";

type Structure = "empty" | "paste" | "material" | "research";

/** The format help shared by the create panel and the paste dialog. */
export function OutlineFormatHint() {
  const t = useT();
  return (
    <div className="flex flex-col gap-1 type-small text-muted-foreground">
      <p>{t("outline.paste.hint")}</p>
      <pre className="rounded-md bg-muted px-3 py-2 type-mono whitespace-pre-wrap">
        {t("outline.paste.example")}
      </pre>
    </div>
  );
}

function StructureOption({
  value,
  current,
  title,
  note,
  disabled,
  badge,
}: {
  value: Structure;
  current: Structure;
  title: string;
  note: string;
  disabled?: boolean;
  badge?: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex gap-3 rounded-lg border p-3",
        current === value && "border-primary bg-accent",
        disabled ? "opacity-60" : "cursor-pointer",
      )}
    >
      <RadioGroupItem id={id} value={value} disabled={disabled} className="mt-0.5" />
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2 type-body font-medium">
          {title}
          {badge && <Badge variant="secondary">{badge}</Badge>}
        </span>
        <span className="type-small text-muted-foreground">{note}</span>
      </span>
    </label>
  );
}

export function NewModulePanel({ onCancel }: { onCancel: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const semesters = useSemesterSuggestions();
  const [name, setName] = useState("");
  const [semester, setSemester] = useState(semesters[0] ?? "");
  const [examDate, setExamDate] = useState("");
  const [lecturer, setLecturer] = useState("");
  const [structure, setStructure] = useState<Structure>("empty");
  const [outline, setOutline] = useState("");

  const create = useMutation({
    mutationFn: api.createModule,
    onSuccess: (module) => {
      queryClient.setQueryData(["module", module.id], module);
      queryClient.invalidateQueries({ queryKey: ["modules"] });
      navigate({ to: "/modules/$moduleId", params: { moduleId: module.id } });
    },
  });

  const research = useMutation({
    mutationFn: api.createResearch,
    onSuccess: (run) => {
      queryClient.setQueryData(["research", run.id], run);
      navigate({ to: "/research/$runId", params: { runId: run.id } });
    },
  });
  const isResearch = structure === "research";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isResearch) {
      research.mutate(name.trim());
      return;
    }
    create.mutate({
      name,
      semester: semester || null,
      lecturer: lecturer || null,
      examDate: examDate || null,
      ...(structure === "paste" && outline.trim() ? { outline } : {}),
    });
  };

  return (
    <form
      onSubmit={submit}
      aria-labelledby="new-module-title"
      className="flex w-full flex-col gap-5 rounded-lg border bg-card p-5 lg:w-[22rem]"
    >
      <header className="flex items-center justify-between">
        <h2 id="new-module-title" className="type-heading">
          {t("modules.new")}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </header>

      <div className="flex flex-col gap-2">
        <Label htmlFor="module-name">{t(isResearch ? "module.field.topic" : "module.field.name")}</Label>
        <Input
          id="module-name"
          required
          maxLength={120}
          autoFocus
          placeholder={t(isResearch ? "module.field.topicPlaceholder" : "module.field.namePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {!isResearch && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="module-semester">{t("module.field.semester")}</Label>
              <Input
                id="module-semester"
                list="semester-suggestions"
                maxLength={60}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
              />
              <datalist id="semester-suggestions">
                {semesters.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="module-exam">{t("module.field.examDate")}</Label>
              <DatePicker
                id="module-exam"
                value={examDate}
                onChange={setExamDate}
                placeholder={t("datePicker.placeholder")}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="module-lecturer">{t("module.field.lecturer")}</Label>
            <Input
              id="module-lecturer"
              maxLength={120}
              placeholder={t("module.field.lecturerPlaceholder")}
              value={lecturer}
              onChange={(e) => setLecturer(e.target.value)}
            />
          </div>
        </>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 type-body font-medium">{t("module.structure.label")}</legend>
        <RadioGroup value={structure} onValueChange={(v) => setStructure(v as Structure)} className="gap-2">
          <StructureOption
            value="material"
            current={structure}
            title={t("module.structure.material")}
            note={t("module.structure.materialNote")}
            badge={t("common.later")}
            disabled
          />
          <StructureOption
            value="paste"
            current={structure}
            title={t("module.structure.paste")}
            note={t("module.structure.pasteNote")}
          />
          <StructureOption
            value="empty"
            current={structure}
            title={t("module.structure.empty")}
            note={t("module.structure.emptyNote")}
          />
          <StructureOption
            value="research"
            current={structure}
            title={t("module.structure.research")}
            note={t("module.structure.researchNote")}
          />
        </RadioGroup>
      </fieldset>

      {structure === "paste" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="module-outline">{t("outline.paste.label")}</Label>
          <Textarea
            id="module-outline"
            rows={8}
            className="type-mono"
            value={outline}
            onChange={(e) => setOutline(e.target.value)}
          />
          <OutlineFormatHint />
        </div>
      )}

      {(create.isError || research.isError) && (
        <p className="type-small text-rate-again">{t("module.saveError")}</p>
      )}
      <Button
        type="submit"
        variant="outline"
        className="self-start"
        disabled={create.isPending || research.isPending || !name.trim()}
      >
        {t(isResearch ? "research.begin" : "modules.create")}
      </Button>
    </form>
  );
}
