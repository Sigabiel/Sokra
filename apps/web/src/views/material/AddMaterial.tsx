import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, LoaderCircle, Plus, Upload, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { appBarIcon } from "@/components/AppBar.tsx";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { webErrorOf } from "./documents.tsx";

const NO_MODULE = "none";
const isPdf = (file: File) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

function useActiveModules() {
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  return modules.data?.filter((m) => !m.archivedAt) ?? [];
}

function ModuleSelect({
  value,
  onChange,
  allowNone,
  className,
}: {
  value: string | undefined;
  onChange: (value: string) => void;
  allowNone?: boolean;
  className?: string;
}) {
  const t = useT();
  const modules = useActiveModules();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("max-md:h-11!", className)} aria-label={t("material.upload.module")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {modules.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {m.name}
          </SelectItem>
        ))}
        {allowNone && <SelectItem value={NO_MODULE}>{t("material.noModule")}</SelectItem>}
      </SelectContent>
    </Select>
  );
}

/**
 * Everything that adds material: the buttons for the view's header, the same as one icon with a
 * sheet for the phone's app bar, and a panel with the web page form, messages, the module question
 * and the drop area. `moduleId` is the module the learner is looking at; without one, uploads ask.
 */
export function useAddMaterial(moduleId?: string): {
  buttons: ReactNode;
  mobileButton: ReactNode;
  panel: ReactNode;
} {
  const t = useT();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const modules = useActiveModules();
  const moduleName = modules.find((m) => m.id === moduleId)?.name;
  const [sheet, setSheet] = useState(false);
  const [web, setWeb] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  /** Files that wait for the learner to say which module they belong to. */
  const [waiting, setWaiting] = useState<File[]>([]);

  const upload = useMutation({
    mutationFn: async ({ files, to }: { files: File[]; to: string | null }) => {
      const failed: string[] = [];
      for (const file of files) {
        // One broken file does not keep the others from being uploaded.
        await api.uploadDocument(file, to).catch(() => failed.push(file.name));
        void queryClient.invalidateQueries({ queryKey: ["documents"] });
      }
      return failed;
    },
  });

  const take = (list: Iterable<File>) => {
    const files = [...list];
    const pdfs = files.filter(isPdf);
    setRejected(files.filter((f) => !isPdf(f)).map((f) => f.name));
    if (pdfs.length === 0) return;
    if (moduleId) upload.mutate({ files: pdfs, to: moduleId });
    else if (modules.length === 0) upload.mutate({ files: pdfs, to: null });
    else setWaiting(pdfs);
  };

  const dragging = useFileDrop(take);
  const choose = () => input.current?.click();
  const uploadIcon = upload.isPending ? (
    <LoaderCircle aria-hidden className="animate-spin" />
  ) : (
    <Upload aria-hidden />
  );

  return {
    buttons: (
      <>
        <Button variant="outline" onClick={() => setWeb((open) => !open)} aria-expanded={web}>
          <Globe aria-hidden />
          {t("material.web.open")}
        </Button>
        <Button onClick={choose} disabled={upload.isPending}>
          {uploadIcon}
          {t("material.upload.choose")}
        </Button>
      </>
    ),
    mobileButton: (
      <Button
        variant="ghost"
        size="icon"
        className={appBarIcon}
        aria-label={t("material.add")}
        onClick={() => setSheet(true)}
      >
        <Plus className="text-primary" aria-hidden />
      </Button>
    ),
    panel: (
      <>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          data-testid="upload-input"
          onChange={(e) => {
            take(e.target.files ?? []);
            e.target.value = "";
          }}
        />
        {web && <WebPageForm key={moduleId} moduleId={moduleId} onClose={() => setWeb(false)} />}
        {(rejected.length > 0 || (upload.data?.length ?? 0) > 0) && (
          <div role="alert" className="flex flex-col gap-1 type-small text-rate-again">
            {rejected.length > 0 && <p>{t("material.upload.rejected", { files: rejected.join(", ") })}</p>}
            {upload.data && upload.data.length > 0 && (
              <p>{t("material.upload.error", { files: upload.data.join(", ") })}</p>
            )}
          </div>
        )}
        {waiting.length > 0 && (
          <UploadDialog
            count={waiting.length}
            onClose={() => setWaiting([])}
            onUpload={(to) => {
              upload.mutate({ files: waiting, to });
              setWaiting([]);
            }}
          />
        )}
        {dragging && (
          <div className="pointer-events-none fixed inset-3 z-50 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary bg-accent/95 p-6 text-center">
            <Upload aria-hidden className="size-8 text-primary" />
            <p className="type-heading">{t("material.drop.title")}</p>
            <p className="text-muted-foreground">
              {moduleName ? t("material.drop.into", { module: moduleName }) : t("material.drop.ask")}
            </p>
          </div>
        )}
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side="bottom" showCloseButton={false}>
            <SheetHeader className="pb-0">
              <SheetTitle>{t("material.add")}</SheetTitle>
              <SheetDescription>{t("material.upload.note")}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-2 px-4">
              <Button
                className="h-11"
                onClick={() => {
                  setSheet(false);
                  choose();
                }}
              >
                <Upload aria-hidden />
                {t("material.upload.choose")}
              </Button>
              <Button
                variant="outline"
                className="h-11"
                onClick={() => {
                  setSheet(false);
                  setWeb(true);
                }}
              >
                <Globe aria-hidden />
                {t("material.web.open")}
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      </>
    ),
  };
}

/** Lets files be dropped anywhere on the page. Returns whether files are being dragged over it. */
function useFileDrop(onFiles: (files: Iterable<File>) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onFiles);
  handler.current = onFiles;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    // Without a related target the pointer has left the window.
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      handler.current(e.dataTransfer?.files ?? []);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return dragging;
}

/** Asks which module the chosen files belong to. */
function UploadDialog({
  count,
  onClose,
  onUpload,
}: {
  count: number;
  onClose: () => void;
  onUpload: (moduleId: string | null) => void;
}) {
  const t = useT();
  const [first] = useActiveModules();
  const [chosen, setChosen] = useState<string | undefined>(first?.id);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("material.upload.askTitle", { count })}</DialogTitle>
          <DialogDescription>{t("material.upload.askNote")}</DialogDescription>
        </DialogHeader>
        <ModuleSelect value={chosen} onChange={setChosen} allowNone className="w-full" />
        <DialogFooter>
          <Button variant="outline" className="max-md:h-11" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            className="max-md:h-11"
            onClick={() => onUpload(!chosen || chosen === NO_MODULE ? null : chosen)}
          >
            {t("material.upload.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Saves a web page as material of a module: its text is kept as a copy, searchable and citable. */
function WebPageForm({ moduleId, onClose }: { moduleId?: string; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const modules = useActiveModules();
  const [chosen, setChosen] = useState<string | null>(null);
  const target = moduleId ?? chosen ?? modules[0]?.id ?? null;
  const [url, setUrl] = useState("");
  const save = useMutation({
    mutationFn: () => api.addWebPage(url.trim(), target ?? ""),
    onSuccess: () => {
      setUrl("");
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim() && target) save.mutate();
  };
  return (
    <form
      onSubmit={submit}
      aria-label={t("material.web.label")}
      className="flex flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="url"
          inputMode="url"
          autoFocus
          placeholder={t("material.web.placeholder")}
          aria-label={t("material.web.address")}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="min-w-48 flex-1 max-md:h-11 max-md:basis-full"
          data-testid="web-url"
        />
        {!moduleId && modules.length > 0 && (
          <ModuleSelect value={target ?? undefined} onChange={setChosen} className="w-52 max-md:flex-1" />
        )}
        <Button type="submit" className="max-md:h-11" disabled={!url.trim() || !target || save.isPending}>
          {save.isPending && <LoaderCircle aria-hidden className="animate-spin" />}
          {t("material.web.add")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="max-md:size-11"
          aria-label={t("sheet.close")}
          onClick={onClose}
        >
          <X aria-hidden />
        </Button>
      </div>
      <p className={cn("type-small", save.error ? "text-rate-again" : "text-muted-foreground")}>
        {save.error ? t(`sources.error.${webErrorOf(save.error)}`) : t("material.web.note")}
      </p>
    </form>
  );
}
