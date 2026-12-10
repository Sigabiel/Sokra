import { type SessionVisual, VISUAL_KIT } from "@sokra/shared";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";

/**
 * Generated HTML is untrusted. It runs in an iframe with `sandbox="allow-scripts"` and without
 * `allow-same-origin`, so it gets an opaque origin: no access to the app, its cookies or storage.
 * The CSP blocks every network request; only inline CSS and JS and data: URIs work.
 */
const CSP = [
  '<meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="',
  "default-src 'none'; ",
  "style-src 'unsafe-inline'; ",
  "script-src 'unsafe-inline'; ",
  "img-src data: blob:; ",
  "font-src data:; ",
  "media-src data: blob:; ",
  "connect-src 'none'; ",
  "form-action 'none'",
  '">',
].join("");

/** Escapes the kit for an inline <script>: it must not end the element early. */
const KIT = `<script>${VISUAL_KIT.split("</").join("<\\/")}</script>`;

/**
 * Puts the CSP first in <head>, so it applies before any of the model's markup, followed by the
 * drawing kit (`window.Sokra`) the visual model is told to use.
 */
export function visualDocument(html: string): string {
  const prelude = `${CSP}${KIT}`;
  const head = /<head[^>]*>/i.exec(html);
  if (head) return html.replace(head[0], () => `${head[0]}${prelude}`);
  const root = /<html[^>]*>/i.exec(html);
  if (root) return html.replace(root[0], () => `${root[0]}<head>${prelude}</head>`);
  return `<!doctype html><html><head>${prelude}</head><body>${html}</body></html>`;
}

export function VisualFrame({ visual }: { visual: SessionVisual }) {
  const t = useT();
  return (
    <iframe
      key={visual.id}
      title={t("session.visual.frame", { title: visual.title })}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={visualDocument(visual.html)}
      className="size-full rounded-md border bg-card"
      data-testid="visual-frame"
    />
  );
}

/** The visuals of this session, newest on request, one at a time. */
export function VisualPanel({
  visuals,
  index,
  drawing,
  onIndex,
}: {
  visuals: SessionVisual[];
  index: number;
  drawing: string | null;
  onIndex: (index: number) => void;
}) {
  const t = useT();
  const visual = visuals[index];
  if (!visual) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-10 text-center text-muted-foreground">
        {drawing ? (
          <>
            <LoaderCircle aria-hidden className="size-5 animate-spin text-primary" />
            {t("session.visual.drawing", { topic: drawing })}
          </>
        ) : (
          t("session.visual.empty")
        )}
      </div>
    );
  }
  return (
    <section
      className="flex min-h-0 flex-1 flex-col gap-3 rounded-lg bg-muted/60 p-4"
      aria-label={t("session.view.visual")}
      data-testid="visual-panel"
    >
      <header className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate type-heading">{visual.title}</h2>
          {visual.caption && <p className="type-small text-muted-foreground">{visual.caption}</p>}
        </div>
        {drawing && (
          <span className="flex items-center gap-1.5 type-small text-muted-foreground">
            <LoaderCircle aria-hidden className="size-3.5 animate-spin text-primary" />
            {t("session.visual.drawing", { topic: drawing })}
          </span>
        )}
        {visuals.length > 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t("session.visual.previous")}
              disabled={index <= 0}
              onClick={() => onIndex(index - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="type-small text-muted-foreground tabular-nums">
              {t("session.visual.count", { index: index + 1, total: visuals.length })}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t("session.visual.next")}
              disabled={index >= visuals.length - 1}
              onClick={() => onIndex(index + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1">
        <VisualFrame visual={visual} />
      </div>
    </section>
  );
}
