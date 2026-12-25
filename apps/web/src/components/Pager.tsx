import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";
import { pageNumbers } from "./pageNumbers.ts";

/** Page numbers with previous and next; phones show "Page 2 of 5" between the arrows. */
export function Pager({
  page,
  pages,
  onPage,
  className,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  const t = useT();
  const step = (to: number, label: string, Icon: typeof ChevronLeft) => (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 max-md:size-11"
      aria-label={label}
      disabled={to < 1 || to > pages}
      onClick={() => onPage(to)}
    >
      <Icon aria-hidden />
    </Button>
  );
  return (
    <nav aria-label={t("pager.label")} className={cn("flex items-center gap-0.5", className)}>
      {step(page - 1, t("pager.previous"), ChevronLeft)}
      <span className="px-2 md:hidden">{t("pager.position", { page, pages })}</span>
      {pageNumbers(page, pages).map((n, i) =>
        n === null ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a gap has no identity but its place
          <span key={`gap-${i}`} aria-hidden className="w-6 text-center max-md:hidden">
            …
          </span>
        ) : (
          <Button
            key={n}
            variant="ghost"
            size="sm"
            aria-label={t("pager.page", { page: n })}
            aria-current={n === page ? "page" : undefined}
            onClick={() => onPage(n)}
            className={cn(
              "min-w-8 px-2 tabular-nums max-md:hidden",
              n === page && "bg-accent text-foreground hover:bg-accent",
            )}
          >
            {n}
          </Button>
        ),
      )}
      {step(page + 1, t("pager.next"), ChevronRight)}
    </nav>
  );
}
