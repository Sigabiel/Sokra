import type { ModuleDetail } from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { DatePicker } from "@/components/DatePicker.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { OutlineFormatHint } from "./NewModulePanel.tsx";
import { useModuleMutation, useSemesterSuggestions } from "./shared.tsx";

export function ModuleSettingsDialog({ module, onClose }: { module: ModuleDetail; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const semesters = useSemesterSuggestions();
  const [name, setName] = useState(module.name);
  const [semester, setSemester] = useState(module.semester ?? "");
  const [examDate, setExamDate] = useState(module.examDate ?? "");
  const [lecturer, setLecturer] = useState(module.lecturer ?? "");
  const [unlocking, setUnlocking] = useState(module.unlocking);

  const update = useModuleMutation(module.id, (body: Parameters<typeof api.updateModule>[1]) =>
    api.updateModule(module.id, body),
  );
  const remove = useMutation({
    mutationFn: () => api.deleteModule(module.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["modules"] });
      queryClient.removeQueries({ queryKey: ["module", module.id] });
      navigate({ to: "/modules" });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate(
      {
        name,
        semester: semester || null,
        examDate: examDate || null,
        lecturer: lecturer || null,
        ...(unlocking !== module.unlocking ? { unlocking } : {}),
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t("module.settings.title")}</DialogTitle>
            <DialogDescription>{t("module.settings.description")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="settings-name">{t("module.field.name")}</Label>
            <Input
              id="settings-name"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-semester">{t("module.field.semester")}</Label>
              <Input
                id="settings-semester"
                list="settings-semesters"
                maxLength={60}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
              />
              <datalist id="settings-semesters">
                {semesters.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-exam">{t("module.field.examDate")}</Label>
              <DatePicker
                id="settings-exam"
                value={examDate}
                onChange={setExamDate}
                placeholder={t("datePicker.placeholder")}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="settings-lecturer">{t("module.field.lecturer")}</Label>
            <Input
              id="settings-lecturer"
              maxLength={120}
              value={lecturer}
              onChange={(e) => setLecturer(e.target.value)}
            />
          </div>
          <div className="flex items-start gap-3 rounded-md border p-3">
            <Switch
              id="settings-unlocking"
              checked={unlocking}
              onCheckedChange={setUnlocking}
              className="mt-0.5"
            />
            <div className="flex flex-col gap-1">
              <Label htmlFor="settings-unlocking">{t("module.settings.unlocking")}</Label>
              <p className="type-small text-muted-foreground">{t("module.settings.unlockingNote")}</p>
            </div>
          </div>
          {(update.isError || remove.isError) && (
            <p className="type-small text-rate-again">{t("module.saveError")}</p>
          )}
          <DialogFooter className="sm:justify-start">
            <Button
              type="button"
              variant="ghost"
              onClick={() => update.mutate({ archived: !module.archivedAt }, { onSuccess: onClose })}
            >
              {module.archivedAt ? t("module.settings.restore") : t("module.settings.archive")}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" className="text-rate-again">
                  {t("module.settings.delete")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("module.delete.title", { name: module.name })}</AlertDialogTitle>
                  <AlertDialogDescription>{t("module.delete.description")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
                    {t("module.delete.confirm")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button type="submit" className="sm:ml-auto" disabled={update.isPending || !name.trim()}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PasteOutlineDialog({ moduleId, onClose }: { moduleId: string; onClose: () => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const paste = useModuleMutation(moduleId, (value: string) => api.importOutline(moduleId, value));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            paste.mutate(text, { onSuccess: onClose });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("outline.paste.title")}</DialogTitle>
            <DialogDescription>{t("outline.paste.description")}</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label={t("outline.paste.label")}
            rows={10}
            className="type-mono"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <OutlineFormatHint />
          {paste.isError && <p className="type-small text-rate-again">{t("module.saveError")}</p>}
          <DialogFooter>
            <Button type="submit" disabled={paste.isPending || !text.trim()}>
              {t("outline.paste.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
