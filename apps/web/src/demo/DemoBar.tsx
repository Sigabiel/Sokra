import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";

const REPO_URL = "https://github.com/Sigabiel/Sokra";

/** Fired when the learner tries something the demo cannot do (needs a model, or creates content). */
export const BLOCKED_EVENT = "sokra:demo-blocked";

/** The bar above every view of the demo, and the dialog that explains what it cannot do. */
export function DemoBar() {
  const t = useT();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const show = () => setBlocked(true);
    window.addEventListener(BLOCKED_EVENT, show);
    return () => window.removeEventListener(BLOCKED_EVENT, show);
  }, []);

  return (
    <>
      <div
        role="note"
        className="type-small fixed inset-x-0 top-0 z-40 flex h-(--demo-bar-h) items-center justify-center gap-2 bg-foreground px-4 text-background"
      >
        <span className="truncate">
          <strong className="font-semibold">{t("demo.bar.title")}</strong>
          <span className="max-sm:hidden"> {t("demo.bar.body")}</span>
        </span>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 underline underline-offset-3 hover:no-underline"
        >
          {t("demo.get")}
        </a>
      </div>
      <Dialog open={blocked} onOpenChange={setBlocked}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("demo.dialog.title")}</DialogTitle>
            <DialogDescription>{t("demo.dialog.body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" asChild>
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                {t("demo.get")}
              </a>
            </Button>
            <Button onClick={() => setBlocked(false)}>{t("demo.dialog.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
