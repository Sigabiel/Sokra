import type { SourceTrust } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useEffect, useRef } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

/** How far a web source can be trusted, as a small label. */
export function TrustBadge({ trust, className }: { trust: SourceTrust | null; className?: string }) {
  const t = useT();
  if (!trust) return null;
  return (
    <Badge
      variant="secondary"
      className={cn(
        "font-medium",
        trust === "primary" && "bg-rate-good/10 text-rate-good",
        trust === "reference" && "bg-rate-easy/10 text-rate-easy",
        trust === "unrated" && "text-muted-foreground",
        className,
      )}
      title={t(`sources.trust.${trust}.hint`)}
    >
      {t(`sources.trust.${trust}`)}
    </Badge>
  );
}

/** A site's name with a globe, for web sources. */
export function SiteLabel({ site, className }: { site: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-muted-foreground", className)}>
      <Globe aria-hidden className="size-3.5 shrink-0" />
      {site}
    </span>
  );
}

/**
 * Web text is no study material written for KaTeX: a dollar sign is money or a shell variable, not
 * math. Escapes dollars outside code so the Markdown renderer leaves them as they are.
 */
export function webMarkdown(text: string): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) =>
      i % 2
        ? part
        : part
            // Copies saved before the server cleaned inline HTML still carry footnote markers and tags.
            .replace(/<sup[^>]*>\s*\[?[\w\s.,–-]{0,24}\]?\s*<\/sup>/gi, "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/?[a-z][\w-]*(\s[^<>]*)?\/?>/gi, "")
            .replace(/\$/g, "\\$"),
    )
    .join("");
}

const squash = (s: string) => s.replace(/\s+/g, " ").toLowerCase();

/**
 * The range of a quote in a container's text, compared without case and with spaces collapsed, so
 * a quote still matches across formatting (bold, links, line breaks). Null when it is not there.
 */
export function findQuote(container: Node, quote: string): Range | null {
  const needle = squash(quote).trim();
  if (needle.length < 3) return null;
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ node: n as Text, start: text.length });
    text += `${(n as Text).data} `;
  }
  // Map positions in the squashed text back to the raw text.
  const map: number[] = [];
  let squashed = "";
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (/\s/.test(ch)) {
      if (space) continue;
      space = true;
      squashed += " ";
    } else {
      space = false;
      squashed += ch.toLowerCase();
    }
    map.push(i);
  }
  const at = squashed.indexOf(needle);
  if (at < 0) return null;
  const from = map[at] ?? 0;
  const to = (map[at + needle.length - 1] ?? from) + 1;
  const locate = (pos: number) => {
    let hit = nodes[0];
    for (const n of nodes) if (n.start <= pos) hit = n;
    return hit ? { node: hit.node, offset: Math.min(pos - hit.start, hit.node.data.length) } : null;
  };
  const a = locate(from);
  const b = locate(to);
  if (!a || !b) return null;
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}

const HIGHLIGHT = "sokra-quote";

/** One part of a saved web page as text, with the quoted passage highlighted and scrolled to. */
export function WebPageView({
  documentId,
  page,
  quote,
  className,
}: {
  documentId: string;
  page: number;
  quote?: string | null;
  className?: string;
}) {
  const t = useT();
  const part = useQuery({
    queryKey: ["web-page", documentId, page],
    queryFn: () => api.webPageText(documentId, page),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const body = useRef<HTMLDivElement>(null);
  const text = part.data?.text;

  useEffect(() => {
    const highlights = (globalThis.CSS as { highlights?: Map<string, unknown> } | undefined)?.highlights;
    highlights?.delete(HIGHLIGHT);
    if (!text || !quote || !body.current) return;
    const range = findQuote(body.current, quote);
    if (!range) return;
    const Ctor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (highlights && Ctor) highlights.set(HIGHLIGHT, new Ctor(range));
    range.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
    return () => {
      highlights?.delete(HIGHLIGHT);
    };
  }, [text, quote]);

  if (!part.data) {
    return <div className={cn("h-64 w-full rounded-md shimmer bg-card", className)} />;
  }
  return (
    <article
      className={cn("animate-fade-up rounded-md border bg-card p-5 shadow-sm", className)}
      aria-label={t("sources.webPart", { title: part.data.title })}
      data-testid="web-page"
    >
      <div ref={body} className="type-reading">
        <Markdown text={webMarkdown(text ?? "")} />
      </div>
      <p className="mt-4 border-t pt-3 type-small text-muted-foreground">
        {t("sources.savedCopy", { site: part.data.site, date: Date.parse(part.data.fetchedAt) })}
      </p>
    </article>
  );
}
