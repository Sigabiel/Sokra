import type { SessionCompaction, SessionContext, SessionDetail } from "@sokra/shared";
import { useQueryClient } from "@tanstack/react-query";
import { FoldVertical, X } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { MathText } from "@/components/MathText.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { motionMs, prefersReducedMotion, staggerIndex } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";
import { useFormat } from "@/views/settings/format.ts";

/** The squeeze of the bar when a session is compacted, how long its end stays, and the fold into the meter. */
const SQUEEZE_MS = 1100;
const HOLD_MS = 700;
const FOLD_MS = 320;
/** The bar filling up when the panel opens, and the meter following an ordinary answer. */
const FILL_MS = 700;
const FILL_DELAY_MS = 200;
const FOLLOW_MS = 500;

type Parts = SessionContext["parts"];
/** Order in the bar and the legend. Colors are validated together in both themes, always with the legend. */
const PARTS = [
  { key: "material", color: "bg-chart-1" },
  { key: "state", color: "bg-concept" },
  { key: "talk", color: "bg-chart-2" },
  { key: "rules", color: "bg-chart-3" },
] as const;
const NONE: Parts = { material: 0, state: 0, talk: 0, rules: 0 };
const total = (p: Parts) => p.material + p.state + p.talk + p.rules;
const each = (fn: (key: keyof Parts) => number): Parts => ({
  material: fn("material"),
  state: fn("state"),
  talk: fn("talk"),
  rules: fn("rules"),
});
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** One part after the other fills up to its size; `amount` is how much of everything is in. */
export function fillInTurn(parts: Parts, amount: number): Parts {
  let left = amount;
  return each((key) => {
    const shown = Math.min(parts[key], Math.max(0, left));
    left -= parts[key];
    return shown;
  });
}

/**
 * The parts as shown, moving to new values instead of jumping. `rows` says which parts the legend
 * lists: halfway through a squeeze the material's row hands over to the summary's.
 */
function useShownParts(parts: Parts, intro: boolean): { shown: Parts; rows: Parts } {
  const [state, setState] = useState(() => ({ shown: intro ? NONE : parts, rows: parts }));
  const latest = useRef(state);
  const opening = useRef(intro);
  const { material, state: summary, talk, rules } = parts;
  useEffect(() => {
    const to: Parts = { material, state: summary, talk, rules };
    const from = latest.current;
    const show = (next: typeof state) => {
      latest.current = next;
      setState(next);
    };
    if (PARTS.every(({ key }) => from.shown[key] === to[key])) return;
    if (prefersReducedMotion()) {
      opening.current = false;
      show({ shown: to, rows: to });
      return;
    }
    const filling = opening.current;
    const ms = filling ? FILL_MS : total(to) < total(from.shown) ? SQUEEZE_MS : FOLLOW_MS;
    const start = performance.now() + (filling ? FILL_DELAY_MS : 0);
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / ms));
      const x = ease(progress);
      if (progress === 1) {
        opening.current = false;
        show({ shown: to, rows: to });
        return;
      }
      show({
        shown: filling
          ? fillInTurn(to, x * total(to))
          : each((key) => from.shown[key] + (to[key] - from.shown[key]) * x),
        rows: filling || progress >= 0.5 ? to : from.rows,
      });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [material, summary, talk, rules]);
  return state;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, motionMs(ms)));

/**
 * The session details and compacting. When the learner watches it in the panel, the squeeze plays
 * there first, the panel folds back into the meter, and only then does the summary unfold in the chat.
 */
export function useCompaction(session: SessionDetail, setDetail: (detail: SessionDetail) => void) {
  const queryClient = useQueryClient();
  const meter = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<"closed" | "open" | "closing">("closed");
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The compaction (by its time) whose card waits for the panel to fold away, and the one that just ran. */
  const [held, setHeld] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = useRef(false);
  const busy = useRef(false);

  const show = () => {
    open.current = true;
    setFailed(false);
    setPanel("open");
  };
  const hide = async () => {
    if (!open.current) return;
    open.current = false;
    setPanel("closing");
    await wait(FOLD_MS);
    setPanel((p) => (p === "closing" ? "closed" : p));
  };

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    setFailed(false);
    try {
      const detail = await api.compactSession(session.id);
      const at = detail.context.compactedAt;
      const watched = open.current;
      setFresh(at);
      if (watched) setHeld(at);
      setDetail(detail);
      setRunning(false);
      if (watched) {
        await wait(SQUEEZE_MS + HOLD_MS);
        await hide();
        setHeld(null);
      }
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setRunning(false);
      // A message sent meanwhile may be newer than the answer above.
      void queryClient.invalidateQueries({ queryKey: ["session", session.id] });
    }
  };

  const isReady = () =>
    queryClient.getQueryData<SessionDetail>(["session", session.id])?.context ?? session.context;

  return {
    meter,
    panel,
    running,
    failed,
    held,
    fresh,
    show,
    hide: () => {
      void hide();
      meter.current?.focus();
    },
    toggle: () => (open.current ? void hide() : show()),
    run: () => void run(),
    /** /compact: always opens the details, which say so when there is nothing to compact. */
    command: (allowed: boolean) => {
      show();
      if (allowed && isReady().canCompact) void run();
    },
    /** After an answer: compacts on its own once the budget is used up. Tried again after the next one. */
    whenFull: () => {
      const context = isReady();
      const { material, talk } = context.parts;
      // When the instructions alone fill the budget, it would run after every answer and gain little.
      if (context.percent >= 100 && context.canCompact && material + talk >= context.budget / 2) void run();
    },
  };
}
/** An answer is on its way or voice is on: compacting has to wait. */
type Blocked = "answering" | "voice" | null;
type Compaction = ReturnType<typeof useCompaction>;

const RING = 2 * Math.PI * 7;

/** How full the tutor's context is: a small ring and a percentage that opens the session details. */
export function ContextMeter({ context, state }: { context: SessionContext; state: Compaction }) {
  const t = useT();
  const format = useFormat();
  const { shown } = useShownParts(context.parts, false);
  const share = total(shown) / context.budget;
  const label = state.running
    ? t("session.context.meterCompacting")
    : t("session.context.meter", { percent: format.percent(context.used / context.budget) });
  return (
    <button
      ref={state.meter}
      type="button"
      className={cn(
        "relative ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 type-small text-muted-foreground tabular-nums transition-colors after:absolute after:-inset-2 hover:bg-muted hover:text-foreground md:after:hidden",
        state.panel === "open" && "bg-muted text-foreground",
      )}
      aria-label={label}
      title={label}
      aria-expanded={state.panel === "open"}
      data-testid="context-meter"
      onClick={state.toggle}
    >
      <svg
        viewBox="0 0 18 18"
        fill="none"
        strokeWidth={2.5}
        aria-hidden
        className={cn("size-[18px] -rotate-90", state.running && "animate-pulse")}
      >
        <circle cx={9} cy={9} r={7} className="stroke-line-strong/45" />
        <circle
          cx={9}
          cy={9}
          r={7}
          className="stroke-primary"
          strokeDasharray={`${RING * Math.min(1, share)} ${RING}`}
        />
      </svg>
      {format.percent(share)}
    </button>
  );
}

function DetailsBody({
  context,
  state,
  blocked,
}: {
  context: SessionContext;
  state: Compaction;
  blocked: Blocked;
}) {
  const t = useT();
  const intl = useIntl();
  const format = useFormat();
  const { shown, rows } = useShownParts(context.parts, true);
  const used = total(shown);
  // Past the budget the bar stays full and its parts share it.
  const scale = Math.max(context.budget, total(context.parts), used);
  const done = state.held !== null;
  // Estimates: the last two digits would pretend to a precision they do not have.
  const tokens = (n: number) => intl.formatNumber(n < 1000 ? Math.round(n) : Math.round(n / 100) * 100);
  const day = (iso: string) => intl.formatDate(iso, { day: "numeric", month: "short" });
  const full = format.percent(1);
  const cost = context.costUsd === null ? null : format.usd(context.costUsd);
  const facts = [
    [t("session.context.model"), context.model ?? t("session.context.unknown")],
    [
      t("session.context.limit"),
      context.modelLimit
        ? t("session.context.limitValue", { tokens: intl.formatNumber(context.modelLimit) })
        : t("session.context.unknown"),
    ],
    ...(context.lastAnswer
      ? [
          [
            t("session.context.last"),
            t("session.context.lastValue", {
              input: intl.formatNumber(context.lastAnswer.input),
              output: intl.formatNumber(context.lastAnswer.output),
            }),
          ],
        ]
      : []),
    [
      t("session.context.cost"),
      cost === null
        ? t("session.context.unknown")
        : context.costSince
          ? t("session.context.costSince", { cost, date: day(context.costSince) })
          : cost,
    ],
    [
      t("session.context.compactedAt"),
      context.compactedAt
        ? intl.formatDate(context.compactedAt, {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
          })
        : t("session.context.notYet"),
    ],
  ];
  const arrive = (i: number) => ({ className: "animate-fade-up stagger", style: staggerIndex(i + 2) });
  return (
    <div className="flex flex-col gap-3 p-4">
      <div {...arrive(0)}>
        <p className="flex flex-wrap items-baseline gap-x-2.5 tabular-nums">
          <span className="min-w-[2.1em] type-display" data-testid="context-percent">
            {format.percent(used / context.budget)}
          </span>
          <span className="type-small text-muted-foreground">
            {t("session.context.used", { used: tokens(used), budget: tokens(context.budget) })}
          </span>
        </p>
      </div>
      <div {...arrive(1)}>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          {PARTS.map(({ key, color }) => (
            <span
              key={key}
              className={cn(
                "relative h-full overflow-hidden",
                color,
                shown[key] / scale > 0.004 && "border-r-2 border-card",
              )}
              style={{ width: `${(shown[key] / scale) * 100}%` }}
            >
              {state.running && (key === "material" || key === "talk") && (
                <span className="absolute inset-0 shimmer" />
              )}
            </span>
          ))}
        </div>
      </div>
      <div {...arrive(2)}>
        <ul className="flex flex-col gap-1.5 type-small">
          {PARTS.filter(({ key }) => rows[key] > 0).map(({ key, color }) => (
            <li
              key={key}
              className="flex animate-fade-in items-center gap-2.5"
              data-testid={`context-${key}`}
            >
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px]", color)} />
              <span className="min-w-0 flex-1">{t(`session.context.part.${key}`)}</span>
              <span className="text-muted-foreground tabular-nums">{tokens(shown[key])}</span>
            </li>
          ))}
        </ul>
      </div>
      <div {...arrive(3)}>
        <Button
          variant="outline"
          className="w-full max-md:min-h-11"
          disabled={blocked !== null || state.running || done || !context.canCompact}
          onClick={state.run}
          data-testid="compact-now"
        >
          <FoldVertical />
          {state.running
            ? t("session.context.compacting")
            : done
              ? t("session.context.compacted")
              : t("session.context.compact")}
        </Button>
        <p className="mt-2 type-small text-muted-foreground">
          {state.running || done || (context.canCompact && !blocked)
            ? t("session.context.note", { percent: full })
            : context.model === null
              ? t("session.noModel")
              : context.canCompact && blocked
                ? t(`session.context.wait.${blocked}`)
                : context.compactedAt
                  ? t("session.context.nothingNew", { percent: full })
                  : t("session.context.nothing", { percent: full })}
        </p>
        {state.failed && (
          <p className="mt-2 type-small text-rate-again" role="alert">
            {t("session.context.failed")}
          </p>
        )}
      </div>
      <div {...arrive(4)}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t pt-3 type-small">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right break-words tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** Lets the panel grow out of the meter, wherever that is right now. */
function useOriginAt(panel: RefObject<HTMLElement | null>, target: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = panel.current;
    const from = target.current?.getBoundingClientRect();
    if (!el || !from) return;
    // offsetWidth and the parent's box: the panel itself is already scaled down by the animation.
    const parent = el.offsetParent?.getBoundingClientRect();
    if (!parent) return;
    const x = from.left + from.width / 2 - parent.left - el.offsetLeft;
    const y = from.top + from.height / 2 - parent.top - el.offsetTop;
    el.style.transformOrigin = `${x}px ${y}px`;
  }, [panel, target]);
}

function Panel(props: { context: SessionContext; state: Compaction; blocked: Blocked }) {
  const t = useT();
  const { state } = props;
  const panel = useRef<HTMLElement>(null);
  useOriginAt(panel, state.meter);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={cn(
        "absolute right-3 bottom-3 left-3 z-30 flex max-h-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border border-line-strong bg-card shadow-xl outline-none",
        state.panel === "closing" ? "pointer-events-none animate-shrink" : "animate-grow",
      )}
      aria-label={t("session.context.title")}
      data-testid="session-details"
      onKeyDown={(e) => {
        if (e.key === "Escape") state.hide();
      }}
    >
      <header className="flex items-center gap-2 border-b py-2 pr-2 pl-4">
        <h3 className="flex-1 font-semibold">{t("session.context.title")}</h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t("session.context.close")}
          onClick={state.hide}
        >
          <X />
        </Button>
      </header>
      <div className="min-h-0 overflow-y-auto">
        <DetailsBody {...props} />
      </div>
    </section>
  );
}

/** What fills the tutor's context and the facts of the session: over the chat, or as a sheet on phones. */
export function SessionDetails({
  sheet,
  ...props
}: {
  context: SessionContext;
  state: Compaction;
  sheet: boolean;
  blocked: Blocked;
}) {
  const t = useT();
  const format = useFormat();
  const { state } = props;
  if (sheet)
    return (
      <Sheet open={state.panel === "open"} onOpenChange={(open) => !open && state.hide()}>
        <SheetContent side="bottom" className="gap-0 bg-card" data-testid="session-details">
          <SheetHeader className="border-b">
            <SheetTitle>{t("session.context.title")}</SheetTitle>
            <SheetDescription className="sr-only">
              {t("session.context.note", { percent: format.percent(1) })}
            </SheetDescription>
          </SheetHeader>
          <DetailsBody {...props} />
        </SheetContent>
      </Sheet>
    );
  return state.panel === "closed" ? null : <Panel {...props} />;
}

/** Where the session was compacted: what the tutor remembers of everything above. */
export function CompactionCard({
  compaction,
  appear,
  past,
  onGrow,
}: {
  compaction: SessionCompaction;
  /** Unfolds: it was compacted just now. */
  appear: boolean;
  /** A newer compaction has replaced this summary. */
  past: boolean;
  onGrow: () => void;
}) {
  const t = useT();
  const format = useFormat();
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!appear || !item.current) return;
    const observer = new ResizeObserver(onGrow);
    observer.observe(item.current);
    return () => observer.disconnect();
  }, [appear, onGrow]);
  const rows = [
    { key: "understood" as const, items: compaction.understood },
    { key: "shaky" as const, items: compaction.shaky },
    { key: "open" as const, items: compaction.open ? [compaction.open] : [] },
  ].filter((row) => row.items.length > 0);
  return (
    <li
      ref={item}
      className={cn("grid", appear && "animate-unfold", past && "opacity-60")}
      data-testid="compaction-card"
    >
      <div className="min-h-0 overflow-hidden rounded-md border bg-muted">
        <div className="flex flex-col gap-2.5 px-3.5 py-3">
          <p className="flex items-center gap-2">
            <FoldVertical aria-hidden className="size-4 shrink-0" />
            <span className="flex-1 font-semibold">{t("session.compaction.title")}</span>
            <span className="type-small text-muted-foreground tabular-nums">
              {t("session.compaction.share", {
                from: format.percent(compaction.from / 100),
                to: format.percent(compaction.to / 100),
              })}
            </span>
          </p>
          <p className="type-small text-muted-foreground">{t("session.compaction.note")}</p>
          <dl className="flex flex-col gap-2 type-small">
            {rows.map(({ key, items }, i) => (
              <div
                key={key}
                className={cn(appear && "animate-fade-up")}
                style={appear ? { animationDelay: `${260 + i * 80}ms` } : undefined}
              >
                <dt className="font-semibold">{t(`session.compaction.${key}`)}</dt>
                {items.map((text) => (
                  <dd key={text}>
                    <MathText text={text} />
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </div>
      </div>
    </li>
  );
}
