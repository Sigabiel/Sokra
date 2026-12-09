import type { DocumentDetail, SectionDto, SectionUpdate } from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";

const UNLINKED = "none";

interface Props {
  doc: DocumentDetail;
  outline: { id: string; label: string }[];
  onPage: (page: number) => void;
}

/**
 * Sections of a document: content first, as topics with their slides beneath, each topic linked to
 * the module outline; frame sections (title slide, learning outcomes, recap, reading) apart below,
 * since they are never learned.
 */
export function SectionList({ doc, outline, onPage }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (v: { id: string } & SectionUpdate) =>
      api.updateSection(v.id, { outlineNodeId: v.outlineNodeId, role: v.role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["document", doc.id] });
    },
  });
  const top = doc.sections.filter((s) => !s.parentId);
  const childrenOf = (id: string) => doc.sections.filter((s) => s.parentId === id);
  const content = top.filter((s) => s.role === "content");
  const frame = top.filter((s) => s.role === "frame");

  const pages = (s: SectionDto) => (
    <Button variant="link" size="sm" className="h-auto shrink-0 p-0" onClick={() => onPage(s.pageStart)}>
      {s.pageStart === s.pageEnd
        ? t("material.sections.page", { page: s.pageStart })
        : t("material.sections.pages", { start: s.pageStart, end: s.pageEnd })}
    </Button>
  );
  const roleToggle = (s: SectionDto) => {
    const toFrame = s.role === "content";
    const label = t(toFrame ? "material.sections.toFrame" : "material.sections.toContent", {
      section: s.title,
    });
    return (
      <Button
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 text-muted-foreground"
        aria-label={label}
        title={label}
        onClick={() => update.mutate({ id: s.id, role: toFrame ? "frame" : "content" })}
      >
        {toFrame ? <EyeOff /> : <Eye />}
      </Button>
    );
  };

  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-labelledby="sections-title">
      <h3 id="sections-title" className="px-4 pt-4 pb-2 type-heading">
        {t("material.sections.title")}
      </h3>
      <ul>
        {content.map((s) => {
          const children = childrenOf(s.id);
          return (
            <li key={s.id} className="flex flex-col gap-1.5 border-t px-4 py-3" data-testid="section">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{s.title}</span>
                <span className="flex items-center gap-1">
                  {pages(s)}
                  {roleToggle(s)}
                </span>
              </div>
              {children.length > 0 && (
                <ul className="flex flex-col gap-0.5 border-l pl-3 type-small text-muted-foreground">
                  {children.map((c) => (
                    <li key={c.id} className="flex items-baseline justify-between gap-2" data-testid="slide">
                      <span>{c.title}</span>
                      {pages(c)}
                    </li>
                  ))}
                </ul>
              )}
              {doc.moduleId && (
                <Select
                  value={s.outlineNodeId ?? UNLINKED}
                  onValueChange={(v) => update.mutate({ id: s.id, outlineNodeId: v === UNLINKED ? null : v })}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full"
                    aria-label={t("material.sections.linkFor", { section: s.title })}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNLINKED}>{t("material.sections.unlinked")}</SelectItem>
                    {outline.map((node) => (
                      <SelectItem key={node.id} value={node.id}>
                        {node.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </li>
          );
        })}
      </ul>
      {frame.length > 0 && (
        <div className="flex flex-col border-t bg-muted/40 px-4 py-3" data-testid="frame-sections">
          <h4 className="type-label text-muted-foreground">{t("material.sections.frame")}</h4>
          <p className="mb-1 type-small text-muted-foreground">{t("material.sections.frameNote")}</p>
          <ul className="flex flex-col">
            {frame.map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-2 type-small text-muted-foreground"
              >
                <span>{s.title}</span>
                <span className="flex items-center gap-1">
                  {pages(s)}
                  {roleToggle(s)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
