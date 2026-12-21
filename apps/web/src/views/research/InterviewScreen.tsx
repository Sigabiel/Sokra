import {
  type InterviewChoice,
  type InterviewMessage,
  RESEARCH_DEPTHS,
  type ResearchBriefUpdate,
  type ResearchDepth,
  type ResearchRunDetail,
} from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Mic, Pencil, SendHorizontal, Square } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useAgentLocale, useAgentT, useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useFormat } from "@/views/settings/format.ts";
import { useDictation } from "@/voice/useDictation.ts";
import { DepthScale } from "./parts.tsx";

function Bubble({
  message,
  onChoose,
  last,
}: {
  message: InterviewMessage;
  onChoose: (text: string) => void;
  last: boolean;
}) {
  const t = useAgentT();
  if (message.role === "user")
    return (
      <div className="max-w-[520px] self-end rounded-[14px_14px_4px_14px] bg-accent px-3.5 py-2.5 whitespace-pre-wrap">
        {message.text}
      </div>
    );
  return (
    <div className="flex max-w-[640px] flex-col gap-2 self-start" data-testid="interview-answer">
      <span className="type-label text-muted-foreground">Sokra</span>
      {message.pushback && (
        <div className="rounded-r-md border-l-[3px] border-concept bg-concept-soft px-4 py-3">
          <p>
            <b className="font-semibold">{t("research.pushback.title")}</b> {message.pushback}
          </p>
        </div>
      )}
      {message.text && (
        <p className="type-reading text-base leading-[26px] whitespace-pre-wrap">{message.text}</p>
      )}
      {message.choices?.kind === "depth" && <DepthChoices disabled={!last} onChoose={onChoose} />}
      {message.choices && message.choices.kind !== "depth" && message.choices.options.length > 0 && (
        <OptionChoices options={message.choices.options} disabled={!last} onChoose={onChoose} />
      )}
    </div>
  );
}

function DepthChoices({ onChoose, disabled }: { onChoose: (text: string) => void; disabled: boolean }) {
  const t = useAgentT();
  return (
    <div className="mt-1 grid grid-cols-3 gap-2">
      {RESEARCH_DEPTHS.map((depth) => (
        <button
          key={depth}
          type="button"
          disabled={disabled}
          onClick={() => onChoose(t(`research.depth.${depth}`))}
          className="flex flex-col items-start gap-1.5 rounded-md border bg-card px-3.5 py-3 text-left hover:border-line-strong disabled:cursor-default disabled:opacity-70 disabled:hover:border-border"
        >
          <DepthScale depth={depth} />
          <b className="font-semibold">{t(`research.depth.${depth}`)}</b>
          <span className="type-small text-muted-foreground">{t(`research.depth.${depth}.note`)}</span>
        </button>
      ))}
    </div>
  );
}

function OptionChoices({
  options,
  onChoose,
  disabled,
}: {
  options: InterviewChoice[];
  onChoose: (text: string) => void;
  disabled: boolean;
}) {
  const t = useAgentT();
  return (
    <div className="mt-1 flex flex-col gap-2">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          disabled={disabled}
          onClick={() => onChoose(o.label)}
          className={cn(
            "flex items-start gap-3 rounded-md border bg-card px-3.5 py-3 text-left hover:border-line-strong disabled:cursor-default disabled:opacity-70",
            o.recommended && "border-primary shadow-[0_0_0_1px_var(--accent)]",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "mt-[3px] size-4 shrink-0 rounded-full border-[1.5px] border-line-strong",
              o.recommended && "border-[5px] border-primary",
            )}
          />
          <span className="flex flex-col">
            <span>
              <b className="font-semibold">{o.label}</b>
              {o.recommended && (
                <span className="text-muted-foreground"> · {t("research.choice.recommended")}</span>
              )}
            </span>
            {o.note && <span className="type-small text-muted-foreground">{o.note}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

function Composer({ busy, onSend }: { busy: boolean; onSend: (text: string) => void }) {
  const t = useT();
  const locale = useAgentLocale();
  const [draft, setDraft] = useState("");
  const dictation = useDictation({
    lang: locale === "de" ? "de-DE" : "en-US",
    onText: (text) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${text}` : text)),
  });
  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    dictation.stop();
    onSend(text);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  const shown = dictation.interim ? `${draft}${draft ? " " : ""}${dictation.interim}` : draft;
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className={cn(
          "flex items-end gap-2.5 rounded-lg border border-line-strong bg-card py-2.5 pr-2.5 pl-4",
          dictation.listening && "border-live",
        )}
      >
        {dictation.listening && (
          <span className="mb-3 flex h-4 items-center gap-0.5" aria-hidden>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <i
                key={i}
                className="w-0.5 animate-pulse rounded-[1px] bg-live"
                style={{ height: `${6 + ((i * 5) % 10)}px`, animationDelay: `${i * 90}ms` }}
              />
            ))}
          </span>
        )}
        <Textarea
          aria-label={t("research.composer.label")}
          placeholder={t(
            dictation.supported ? "research.composer.placeholder" : "research.composer.placeholderTyped",
          )}
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          rows={1}
          className="max-h-48 min-h-9 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 shadow-none focus-visible:ring-0"
        />
        {dictation.supported && (
          <Button
            type="button"
            variant="outline"
            onClick={dictation.listening ? dictation.stop : dictation.start}
            className={cn("shrink-0", dictation.listening && "border-live bg-live-soft text-live")}
            aria-pressed={dictation.listening}
          >
            {dictation.listening ? <Square /> : <Mic />}
            {dictation.listening
              ? t("research.dictate.listening", { seconds: dictation.seconds })
              : t("research.dictate")}
          </Button>
        )}
        <Button
          size="icon"
          className="shrink-0"
          aria-label={t("research.composer.send")}
          disabled={!draft.trim() || busy}
          onClick={send}
        >
          {busy ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
        </Button>
      </div>
      {dictation.error && (
        <p className="type-small text-rate-again">
          {t(dictation.error === "not-allowed" ? "research.dictate.denied" : "research.dictate.failed")}
        </p>
      )}
    </div>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function BriefEditor({ run, onDone }: { run: ResearchRunDetail; onDone: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const b = run.brief;
  const [topic, setTopic] = useState(b.topic);
  const [goal, setGoal] = useState(b.goal ?? "");
  const [known, setKnown] = useState(b.known.join("\n"));
  const [depth, setDepth] = useState<ResearchDepth | "">(b.depth ?? "");
  const [inScope, setInScope] = useState(b.inScope.join("\n"));
  const [later, setLater] = useState(b.later.join("\n"));
  const save = useMutation({
    mutationFn: (body: ResearchBriefUpdate) => api.updateBrief(run.id, body),
    onSuccess: (next) => {
      queryClient.setQueryData(["research", run.id], next);
      onDone();
    },
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          topic: topic.trim() || b.topic,
          goal: goal.trim() || null,
          known: lines(known),
          depth: depth || null,
          inScope: lines(inScope),
          later: lines(later),
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-topic">{t("research.brief.topic")}</Label>
        <Input id="brief-topic" maxLength={120} value={topic} onChange={(e) => setTopic(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-goal">{t("research.brief.goal")}</Label>
        <Textarea id="brief-goal" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-known">{t("research.brief.known")}</Label>
        <Textarea id="brief-known" rows={3} value={known} onChange={(e) => setKnown(e.target.value)} />
        <span className="type-small text-muted-foreground">{t("research.brief.onePerLine")}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="type-small font-medium">{t("research.brief.depth")}</span>
        <ToggleGroup
          type="single"
          variant="outline"
          value={depth}
          onValueChange={(v) => setDepth(v as ResearchDepth | "")}
          aria-label={t("research.brief.depth")}
          className="grid w-full grid-cols-3"
        >
          {RESEARCH_DEPTHS.map((d) => (
            <ToggleGroupItem
              key={d}
              value={d}
              className="h-auto min-h-9 w-full min-w-0 px-2 py-1.5 text-center leading-tight whitespace-normal"
            >
              {t(`research.depth.${d}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-scope">{t("research.brief.thisModule")}</Label>
        <Textarea id="brief-scope" rows={3} value={inScope} onChange={(e) => setInScope(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="brief-later">{t("research.brief.later")}</Label>
        <Textarea id="brief-later" rows={2} value={later} onChange={(e) => setLater(e.target.value)} />
      </div>
      {save.isError && <p className="type-small text-rate-again">{t("module.saveError")}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children, fresh }: { label: string; children: React.ReactNode; fresh?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-md", fresh && "animate-fade-in")}>
      <span className="type-label tracking-[.02em] text-muted-foreground uppercase">{label}</span>
      {children}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground italic">{children}</span>;
}

function BriefPanel({
  run,
  onStart,
  starting,
}: {
  run: ResearchRunDetail;
  onStart: () => void;
  starting: boolean;
}) {
  const t = useT();
  const format = useFormat();
  const [editing, setEditing] = useState(false);
  const b = run.brief;
  const e = run.estimate;
  const estimate = e.chapters
    ? [
        t("research.estimate.chapters", { min: e.chapters.min, max: e.chapters.max }),
        e.minutes ? t("research.estimate.minutes", { min: e.minutes.min, max: e.minutes.max }) : null,
        e.costUsd !== null ? t("research.estimate.cost", { cost: format.usd(e.costUsd) }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "–";
  return (
    <aside
      aria-label={t("research.brief.title")}
      className="flex flex-col gap-4 self-start rounded-lg border bg-card px-5.5 py-5 lg:sticky lg:top-6"
      data-testid="research-brief"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-heading">{t("research.brief.title")}</h2>
        {editing ? null : (
          <span className="flex items-center gap-1">
            <span className="type-small text-muted-foreground">
              {run.briefComplete ? t("research.brief.complete") : t("research.brief.filling")}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("research.brief.edit")}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
          </span>
        )}
      </div>
      {editing ? (
        <BriefEditor run={run} onDone={() => setEditing(false)} />
      ) : (
        <>
          <Field label={t("research.brief.topic")}>
            <span>{b.topic}</span>
          </Field>
          <Field label={t("research.brief.goal")}>
            {b.goal ? <span>{b.goal}</span> : <Empty>{t("research.brief.notSet")}</Empty>}
          </Field>
          <Field label={t("research.brief.known")}>
            {b.known.length ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {b.known.map((k) => (
                    <span
                      key={k}
                      className="rounded-sm bg-muted px-2 py-0.5 type-small font-medium text-muted-foreground"
                    >
                      {k}
                    </span>
                  ))}
                </div>
                <span className="type-small text-muted-foreground">{t("research.brief.knownNote")}</span>
              </>
            ) : (
              <Empty>{t("research.brief.nothingYet")}</Empty>
            )}
          </Field>
          <Field label={t("research.brief.depth")} fresh={Boolean(b.depth)} key={`depth-${b.depth}`}>
            {b.depth ? (
              <span className="flex items-center gap-2.5">
                <DepthScale depth={b.depth} />
                {t(`research.depth.${b.depth}`)}
              </span>
            ) : (
              <Empty>{t("research.brief.notSet")}</Empty>
            )}
          </Field>
          <Field
            label={t("research.brief.scope")}
            key={`scope-${b.inScope.join()}`}
            fresh={b.inScope.length > 0}
          >
            {b.inScope.length ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-0.5 rounded-md border border-primary bg-accent px-3 py-2.5">
                  <b className="text-sm font-semibold">{t("research.brief.thisModule")}</b>
                  <span className="type-small">{b.inScope.join(", ")}</span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-md border px-3 py-2.5">
                  <b className="text-sm font-semibold">{t("research.brief.later")}</b>
                  <span className="type-small text-muted-foreground">
                    {b.later.length ? b.later.join(", ") : t("research.brief.nothingLater")}
                  </span>
                </div>
              </div>
            ) : (
              <Empty>{t("research.brief.notSet")}</Empty>
            )}
          </Field>
          {b.timePerWeek && (
            <Field label={t("research.brief.time")}>
              <span>{b.timePerWeek}</span>
            </Field>
          )}
        </>
      )}
      <div className="flex justify-between gap-3 rounded-md bg-muted px-3.5 py-3 type-small">
        <span className="text-muted-foreground">{t("research.estimate")}</span>
        <span className="text-right tabular-nums">{estimate}</span>
      </div>
      <Button
        onClick={onStart}
        disabled={!run.briefComplete || starting || !run.searchReady || !e.model || editing}
        data-testid="start-research"
      >
        {starting && <LoaderCircle className="animate-spin" />}
        {t("research.start")}
      </Button>
      <span className="text-center type-small text-muted-foreground">
        {!run.searchReady ? (
          <>
            {t("research.needsSearch")}{" "}
            <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
              {t("nav.settings")}
            </Link>
          </>
        ) : !e.model ? (
          <>
            {t("research.needsModel")}{" "}
            <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
              {t("nav.settings")}
            </Link>
          </>
        ) : (
          t("research.uses", { model: e.model.slice(e.model.indexOf(":") + 1) })
        )}
      </span>
    </aside>
  );
}

export function InterviewScreen({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const at = useAgentT();
  const queryClient = useQueryClient();
  const bottom = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (text: string) => api.sendInterview(run.id, text),
    onMutate: (text) => setPending(text),
    onSuccess: (next) => queryClient.setQueryData(["research", run.id], next),
    onSettled: () => setPending(null),
  });
  const start = useMutation({
    mutationFn: () => api.startResearch(run.id),
    onSuccess: (next) => {
      queryClient.setQueryData(["research", run.id], next);
      queryClient.invalidateQueries({ queryKey: ["research"], exact: true });
      queryClient.invalidateQueries({ queryKey: ["modules"] });
    },
  });
  const count = run.messages.length + (pending ? 1 : 0);
  useEffect(() => {
    if (count) bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [count]);
  const lastAssistant = run.messages.findLastIndex((m) => m.role === "assistant");
  const error = send.error ?? start.error;

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <section className="flex min-h-[60vh] flex-col" aria-label={t("research.interview.label")}>
        <div className="flex flex-1 flex-col gap-[18px] px-1 pt-2 pb-5">
          <div className="flex max-w-[640px] flex-col gap-2 self-start">
            <span className="type-label text-muted-foreground">Sokra</span>
            <p className="type-reading text-base leading-[26px]">
              {at("research.interview.intro", { topic: run.brief.topic })}
            </p>
          </div>
          {run.messages.map((m, i) => (
            <Bubble
              key={m.id}
              message={m}
              last={i === lastAssistant && !pending}
              onChoose={(text) => send.mutate(text)}
            />
          ))}
          {pending && (
            <>
              <div className="max-w-[520px] self-end rounded-[14px_14px_4px_14px] bg-accent px-3.5 py-2.5 whitespace-pre-wrap">
                {pending}
              </div>
              <div className="flex items-center gap-2 self-start text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin" />
                <span className="type-small">{at("research.interview.thinking")}</span>
              </div>
            </>
          )}
          {error && (
            <p className="type-small text-rate-again" role="alert">
              {error instanceof ApiError && error.code === "not_configured"
                ? t("research.error.noModel")
                : error instanceof ApiError && error.code === "no_search"
                  ? t("research.needsSearch")
                  : t("research.error.generic")}
            </p>
          )}
          <div ref={bottom} />
        </div>
        <div className="sticky bottom-0 bg-background pt-2 pb-4">
          <Composer busy={send.isPending} onSend={(text) => send.mutate(text)} />
        </div>
      </section>
      <BriefPanel run={run} starting={start.isPending} onStart={() => start.mutate()} />
    </div>
  );
}
