import type { ChatMessageDto, SessionDetail, SessionVisual, SourceView, ToolActivity } from "@sokra/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  AudioLines,
  BookOpen,
  FileSearch,
  GitBranch,
  Highlighter,
  LoaderCircle,
  MessageCircleQuestion,
  Mic as MicIcon,
  Pencil,
  PhoneOff,
  Search,
  SendHorizontal,
  Shapes,
  Square,
  SquareStack,
  Type as TypeIcon,
  Undo2,
  X,
} from "lucide-react";
import {
  createContext,
  Fragment,
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { MathText } from "@/components/MathText.tsx";
import { MathEditor, type MathEditorHandle } from "@/components/math-editor/MathEditor.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useAgentLocale, useAgentT, useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { staggerIndex } from "@/lib/motion.ts";
import { TextPacer } from "@/lib/textPacer.ts";
import { cn } from "@/lib/utils.ts";
import { LectureStart, lectureKey, UnlockProposal, useLecturePlan } from "@/views/lectures/parts.tsx";
import { useDictation } from "@/voice/useDictation.ts";
import { useVoice, type VoiceStatus } from "@/voice/useVoice.ts";
import { CompactionCard, ContextMeter, SessionDetails, useCompaction } from "./SessionDetails.tsx";

/** Lets an activity line open its visual in the main panel. */
export const OpenVisual = createContext<(visual: SessionVisual) => void>(() => {});

/** Answers the tutor's unlock proposals: message, index of the proposal in its activity, yes or no. */
const DecideProposal = createContext<{
  decide: ((messageId: string, index: number, accept: boolean) => void) | null;
  busy: boolean;
}>({ decide: null, busy: false });

/** Chat commands, typed as the first word of a message. */
export const COMMANDS = ["btw", "deepen", "compact", "fork"] as const;
type Command = (typeof COMMANDS)[number];

/** Reads "/btw question" as the command and its text; null when the draft is no known command. */
export function parseCommand(draft: string): { command: Command; rest: string } | null {
  const match = /^\/(\w+)(?:\s+([\s\S]*))?$/.exec(draft.trim());
  const name = match?.[1]?.toLowerCase();
  const command = COMMANDS.find((c) => c === name);
  return command ? { command, rest: (match?.[2] ?? "").trim() } : null;
}

const WIDTH_KEY = "sokra.session.chatWidth";
const MIN_WIDTH = 320;
const DEFAULT_WIDTH = 416;
const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.7));
const clampWidth = (w: number) => Math.min(Math.max(MIN_WIDTH, Math.round(w)), maxWidth());

/** The chat column's width, dragged by the learner and remembered across sessions. */
function useChatWidth() {
  const [width, setWidth] = useState(() => {
    const stored = Number(localStorage.getItem(WIDTH_KEY));
    return clampWidth(Number.isFinite(stored) && stored > 0 ? stored : DEFAULT_WIDTH);
  });
  const update = (w: number) => {
    const next = clampWidth(w);
    setWidth(next);
    localStorage.setItem(WIDTH_KEY, String(next));
  };
  return [width, update] as const;
}

function ResizeHandle({ width, onWidth }: { width: number; onWidth: (w: number) => void }) {
  const t = useT();
  const start = useRef<{ x: number; width: number } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    // The handle sits on the left edge: dragging left makes the chat wider.
    if (start.current) onWidth(start.current.width + start.current.x - e.clientX);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") onWidth(width + 32);
    else if (e.key === "ArrowRight") onWidth(width - 32);
    else return;
    e.preventDefault();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable splitter has no native element
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("session.resize")}
      aria-valuenow={width}
      aria-valuemin={MIN_WIDTH}
      tabIndex={0}
      data-testid="chat-resize"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        start.current = null;
      }}
      onKeyDown={onKeyDown}
      className="group absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize outline-none"
    >
      <span className="mx-auto block h-full w-px bg-border transition-colors group-hover:w-0.5 group-hover:bg-primary group-focus-visible:w-0.5 group-focus-visible:bg-primary" />
    </div>
  );
}

function VisualLine({
  activity,
  appear,
}: {
  activity: Extract<ToolActivity, { tool: "visualize" }>;
  appear: boolean;
}) {
  const t = useAgentT();
  const open = useContext(OpenVisual);
  const { visual } = activity;
  return (
    <li
      className={cn("flex items-start gap-2 type-small text-muted-foreground", appear && "animate-fade-up")}
      data-testid="activity"
    >
      {visual ? (
        <Shapes
          aria-hidden
          className={cn("mt-0.5 size-3.5 shrink-0 text-primary", appear && "animate-pop")}
        />
      ) : activity.failed ? (
        <Shapes aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      ) : (
        <LoaderCircle aria-hidden className="mt-0.5 size-3.5 shrink-0 animate-spin text-primary" />
      )}
      {visual ? (
        <button
          type="button"
          className="text-left text-primary underline-offset-4 hover:underline"
          onClick={() => open(visual)}
        >
          {t("session.activity.visualized", { title: visual.title })}
        </button>
      ) : (
        <MathText
          text={
            activity.failed
              ? t("session.activity.visualFailed", { topic: activity.topic })
              : t("session.activity.visualize", { topic: activity.topic })
          }
          className="line-clamp-2"
        />
      )}
    </li>
  );
}

function ActivityLine({
  activity,
  appear,
  messageId,
  index,
}: {
  activity: ToolActivity;
  appear: boolean;
  messageId: string | null;
  index: number;
}) {
  const t = useAgentT();
  const { decide, busy } = useContext(DecideProposal);
  if (activity.tool === "visualize") return <VisualLine activity={activity} appear={appear} />;
  if (activity.tool === "propose_unlock")
    return (
      <UnlockProposal
        activity={activity}
        busy={busy}
        onDecide={decide && messageId ? (accept) => decide(messageId, index, accept) : null}
      />
    );
  if (activity.tool === "propose_card")
    return (
      <li
        className={cn("flex items-start gap-2 type-small text-muted-foreground", appear && "animate-fade-up")}
        data-testid="activity"
      >
        <SquareStack aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span className="min-w-0">
          <MathText text={t("session.activity.card", { front: activity.front })} className="line-clamp-2" />{" "}
          <Link to="/flashcards/edit" className="text-primary underline-offset-4 hover:underline">
            {t("session.activity.cardReview")}
          </Link>
        </span>
      </li>
    );
  const [icon, text] =
    activity.tool === "search_material"
      ? [Search, t("session.activity.search", { query: activity.query, hits: activity.hits })]
      : activity.tool === "read_section"
        ? [BookOpen, t("session.activity.read", { title: activity.title, page: activity.page })]
        : activity.tool === "show_source"
          ? [
              FileSearch,
              t("session.activity.show", {
                document: activity.source.documentTitle,
                page: activity.source.page,
              }),
            ]
          : [Highlighter, t("session.activity.highlight", { quote: activity.source.quote ?? "" })];
  const Icon = icon;
  return (
    <li
      className={cn("flex items-start gap-2 type-small text-muted-foreground", appear && "animate-fade-up")}
      data-testid="activity"
    >
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <MathText text={text} className="line-clamp-2" />
    </li>
  );
}

/** `appear`: lines fade in as they arrive, while an answer streams; stored answers just stand there. */
function Activity({
  activity,
  appear = false,
  messageId = null,
  part = "all",
}: {
  activity: ToolActivity[];
  appear?: boolean;
  /** The stored message, so proposals in it can be answered. */
  messageId?: string | null;
  /** Tool lines go above the text, unlock proposals below it (they follow from the answer). */
  part?: "lines" | "proposals" | "all";
}) {
  const shown = activity
    .map((a, i) => [a, i] as const)
    .filter(([a]) => part === "all" || (a.tool === "propose_unlock") === (part === "proposals"));
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 py-0.5">
      {shown.map(([a, i]) => (
        <ActivityLine key={i} activity={a} appear={appear} messageId={messageId} index={i} />
      ))}
    </ul>
  );
}

/** The learner's own words, in an accent box so they are easy to find when scrolling. */
function UserBubble({ text, className }: { text: string; className?: string }) {
  return (
    <p
      className={cn(
        "self-end rounded-lg rounded-br-sm border border-primary/25 bg-accent px-3.5 py-2 whitespace-pre-wrap",
        className,
      )}
    >
      <MathText text={text} />
    </p>
  );
}

interface MessageActions {
  onEdit: (message: ChatMessageDto, text: string) => void;
  onRewind: (message: ChatMessageDto) => void;
  onFork: (message: ChatMessageDto) => void;
}

function ActionButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 text-muted-foreground"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const FADES = "transition-opacity duration-500";
const PAST = "opacity-60 focus-within:opacity-100 hover:opacity-100";

/** Memoized: the chat re-renders on every keystroke in the input, the messages need not. */
const Message = memo(function Message({
  message,
  actions,
  appear = false,
  past = false,
}: {
  message: ChatMessageDto;
  actions: MessageActions | null;
  /** Before the newest compaction: the tutor has it only as a summary, so it steps back. */
  past?: boolean;
  /** Fade up on arrival. Only for the message just sent: the stored copy that replaces it must not flash. */
  appear?: boolean;
}) {
  const t = useT();
  const mine = message.role === "user";
  const [editing, setEditing] = useState<string | null>(null);

  if (mine) {
    return (
      <li
        className={cn(
          "group flex flex-col items-end gap-1",
          appear && "animate-fade-up",
          FADES,
          past && PAST,
        )}
        data-testid="message-user"
      >
        <span className="sr-only">{t("session.you")}</span>
        {editing === null ? (
          <div className="flex max-w-[90%] items-center gap-1">
            {actions && (
              <div className="shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <ActionButton label={t("session.action.edit")} onClick={() => setEditing(message.text)}>
                  <Pencil />
                </ActionButton>
              </div>
            )}
            {message.channel === "voice" && (
              <MicIcon
                aria-label={t("session.voice.spoken")}
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            {message.dictated && (
              <MicIcon
                aria-label={t("session.dictated")}
                data-testid="dictated"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <UserBubble text={message.text} className="min-w-0" />
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2 rounded-lg border border-primary/40 bg-accent p-2">
            <MathEditor
              value={editing}
              onChange={setEditing}
              label={t("session.action.edit")}
              autoFocus
              reading={false}
              className="max-h-64 min-h-16 bg-card"
              onKeyDown={(e) => {
                if (e.key === "Escape") setEditing(null);
                if (e.key === "Enter" && !e.shiftKey && !e.isComposing && editing.trim()) {
                  e.preventDefault();
                  actions?.onEdit(message, editing.trim());
                  setEditing(null);
                }
              }}
            />
            <div className="flex items-center gap-2">
              <span className="flex-1 type-small text-muted-foreground">{t("session.edit.note")}</span>
              <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                disabled={!editing.trim()}
                onClick={() => {
                  actions?.onEdit(message, editing.trim());
                  setEditing(null);
                }}
              >
                {t("session.send")}
              </Button>
            </div>
          </div>
        )}
      </li>
    );
  }
  return (
    <li className={cn("group flex flex-col gap-1", FADES, past && PAST)} data-testid="message-tutor">
      <span className="flex items-center gap-1.5 type-label text-primary">
        {t("session.tutor")}
        {message.channel === "voice" && (
          <MicIcon aria-label={t("session.voice.spoken")} className="size-3.5 text-muted-foreground" />
        )}
      </span>
      <Activity activity={message.activity} messageId={message.id} part="lines" />
      {message.text && <Markdown text={message.text} />}
      <Activity activity={message.activity} messageId={message.id} part="proposals" />
      {actions && (
        <div className="-mt-1 -ml-1.5 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <ActionButton label={t("session.action.rewind")} onClick={() => actions.onRewind(message)}>
            <Undo2 />
          </ActionButton>
          <ActionButton label={t("session.action.forkHere")} onClick={() => actions.onFork(message)}>
            <GitBranch />
          </ActionButton>
        </div>
      )}
    </li>
  );
});

/**
 * Keeps the newest text in view while it streams in, unless the learner scrolled up to read. Only the
 * scroller moves, never the page.
 */
function useStickToBottom(key: string) {
  const scroller = useRef<HTMLDivElement>(null);
  const sticking = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    if (key && el && sticking.current) el.scrollTop = el.scrollHeight;
  }, [key]);
  const onScroll = () => {
    const el = scroller.current;
    if (el) sticking.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };
  /** Back to the bottom with the next change, e.g. for a message just sent. */
  const stick = () => {
    sticking.current = true;
  };
  /** For content that grows on its own, such as a card unfolding. */
  const follow = useCallback(() => {
    const el = scroller.current;
    if (el && sticking.current) el.scrollTop = el.scrollHeight;
  }, []);
  return { scroller, onScroll, stick, follow };
}

interface Pending {
  user: ChatMessageDto | null;
  text: string;
  activity: ToolActivity[];
}

function PendingAnswer({ pending }: { pending: Pending }) {
  const t = useT();
  return (
    <li
      className="flex animate-fade-up flex-col gap-1 stagger"
      style={staggerIndex(2)}
      data-testid="message-pending"
    >
      <span className="type-label text-primary">{t("session.tutor")}</span>
      <Activity activity={pending.activity} appear />
      {pending.text ? (
        <Markdown text={pending.text} streaming />
      ) : (
        <LoaderCircle aria-label={t("session.thinking")} className="size-4 animate-spin text-primary" />
      )}
    </li>
  );
}

interface AsideTurn {
  role: "user" | "assistant";
  text: string;
}

/** The /btw side conversation: floats over the chat, never touches the sources or the transcript. */
const ASIDE_HEIGHT_KEY = "sokra.session.asideHeight";
const ASIDE_MIN = 160;

/**
 * The /btw side conversation: floats over the bottom of the chat, never touches the sources or the
 * transcript. Its top edge can be dragged to make it taller.
 */
function AsidePanel({
  turns,
  pending,
  onClose,
  mode = "btw",
  concept = null,
}: {
  turns: AsideTurn[];
  pending: Pending | null;
  onClose: () => void;
  /** /deepen: going deeper on the current concept, else a /btw side question. */
  mode?: "btw" | "deepen";
  concept?: string | null;
}) {
  const t = useT();
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; height: number } | null>(null);
  // Fits its content until the learner drags it; from then on it keeps the dragged height.
  const [height, setHeight] = useState<number | null>(
    () => Number(localStorage.getItem(ASIDE_HEIGHT_KEY)) || null,
  );
  const maxHeight = () => (panel.current?.parentElement?.clientHeight ?? 600) - 16;
  const resize = (h: number) => {
    const next = Math.round(Math.min(Math.max(ASIDE_MIN, h), Math.max(ASIDE_MIN, maxHeight())));
    setHeight(next);
    localStorage.setItem(ASIDE_HEIGHT_KEY, String(next));
  };
  const { scroller, onScroll } = useStickToBottom(
    `${turns.length}:${pending?.text.length ?? 0}:${pending ? 1 : 0}`,
  );
  return (
    <section
      ref={panel}
      className="absolute right-3 bottom-3 left-3 z-20 flex min-h-0 animate-rise flex-col rounded-lg border border-primary/30 bg-card shadow-xl"
      style={height ? { height, maxHeight: "calc(100% - 1rem)" } : { maxHeight: "60%" }}
      aria-label={mode === "deepen" ? t("session.deepen.title") : t("session.btw.title")}
      data-testid="aside-panel"
      data-mode={mode}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable splitter has no native element */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("session.btw.resize")}
        aria-valuenow={height ?? undefined}
        tabIndex={0}
        data-testid="aside-resize"
        className="group absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-row-resize justify-center outline-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, height: panel.current?.offsetHeight ?? ASIDE_MIN };
        }}
        onPointerMove={(e) => {
          if (drag.current) resize(drag.current.height + drag.current.y - e.clientY);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          const current = panel.current?.offsetHeight ?? ASIDE_MIN;
          if (e.key === "ArrowUp") resize(current + 40);
          else if (e.key === "ArrowDown") resize(current - 40);
          else return;
          e.preventDefault();
        }}
      >
        <span className="mt-1 h-1 w-10 rounded-full bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary" />
      </div>
      <header className="flex items-start gap-2 border-b px-3 py-2">
        {mode === "deepen" ? (
          <ArrowDownToLine aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        ) : (
          <MessageCircleQuestion aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="type-label">
            {mode === "deepen"
              ? concept
                ? t("session.deepen.titleConcept", { concept })
                : t("session.deepen.title")
              : t("session.btw.title")}
          </h3>
          <p className="type-small text-muted-foreground">
            {mode === "deepen" ? t("session.deepen.note") : t("session.btw.note")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={mode === "deepen" ? t("session.deepen.close") : t("session.btw.close")}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <ol className="flex flex-col gap-3">
          {turns.map((turn, i) =>
            turn.role === "user" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: the side conversation only grows
              <li key={i} className="flex flex-col">
                <UserBubble text={turn.text} className="max-w-[90%]" />
              </li>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: the side conversation only grows
              <li key={i}>
                <Markdown text={turn.text} />
              </li>
            ),
          )}
          {pending?.user && (
            <li className="flex animate-fade-up flex-col">
              <UserBubble text={pending.user.text} className="max-w-[90%]" />
            </li>
          )}
          {pending && (
            <li
              className="flex animate-fade-up flex-col gap-1 stagger"
              style={staggerIndex(2)}
              data-testid="aside-pending"
            >
              <Activity activity={pending.activity} appear />
              {pending.text ? (
                <Markdown text={pending.text} streaming />
              ) : (
                <LoaderCircle
                  aria-label={t("session.thinking")}
                  className="size-4 animate-spin text-primary"
                />
              )}
            </li>
          )}
        </ol>
      </div>
    </section>
  );
}

/** Starts voice mode; without a voice model it explains where to choose one. */
function VoiceButton({
  available,
  connecting,
  disabled,
  onStart,
  className,
}: {
  available: boolean;
  connecting: boolean;
  disabled: boolean;
  onStart: () => void;
  className?: string;
}) {
  const t = useT();
  const [hint, setHint] = useState(false);
  return (
    <div className="relative shrink-0">
      {hint && (
        <p
          role="status"
          className="absolute bottom-full left-0 z-10 mb-2 w-64 rounded-lg border bg-popover p-3 type-small shadow-md"
        >
          {t("session.voice.noModel")}{" "}
          <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
            {t("extraction.toSettings")}
          </Link>
        </p>
      )}
      <button
        type="button"
        className={className}
        aria-label={t("session.voice.start")}
        title={t("session.voice.start")}
        disabled={disabled || connecting}
        onClick={() => (available ? onStart() : setHint((h) => !h))}
      >
        {connecting ? (
          <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        ) : (
          <AudioLines aria-hidden className="size-3.5" />
        )}
        {t("session.mode.voice")}
      </button>
    </div>
  );
}

/** Shows that the tutor is listening or speaking, with a level meter and the button to hang up. */
function VoiceBar({
  status,
  level,
  speaking,
  error,
  onStop,
}: {
  status: VoiceStatus;
  level: number;
  speaking: boolean;
  error: string | null;
  onStop: () => void;
}) {
  const t = useT();
  if (status === "idle") {
    return (
      <p className="type-small text-rate-again" role="alert">
        {error === "mic_denied"
          ? t("session.voice.micDenied")
          : t("session.voice.error", { message: error ?? "" })}
      </p>
    );
  }
  const bars = [0.55, 0.85, 1, 0.75, 0.5];
  return (
    <div
      className="flex items-center gap-3 rounded-lg border border-primary/30 bg-accent px-3 py-2"
      data-testid="voice-bar"
      role="status"
    >
      <span className="flex h-5 items-center gap-0.5" aria-hidden>
        {bars.map((b, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed set of meter bars
            key={i}
            className="w-1 rounded-full bg-primary transition-[height] duration-100"
            style={{ height: `${Math.max(15, Math.min(100, level * 260 * b))}%` }}
          />
        ))}
      </span>
      <span className="flex-1 type-small">
        {status === "connecting"
          ? t("session.voice.connecting")
          : speaking
            ? t("session.voice.speaking")
            : t("session.voice.listening")}
      </span>
      <Button size="sm" variant="outline" onClick={onStop} className="gap-1.5">
        <PhoneOff />
        {t("session.voice.stop")}
      </Button>
    </div>
  );
}

/**
 * How the learner talks to the tutor: typing, dictation (speech transcribed in the browser and sent
 * as text to the text model) or realtime voice (the voice model).
 */
function InputModes({
  mode,
  dictation,
  voiceAvailable,
  voiceConnecting,
  disabled,
  onMode,
  onVoice,
  children,
}: {
  mode: "type" | "dictate";
  dictation: ReturnType<typeof useDictation>;
  voiceAvailable: boolean;
  voiceConnecting: boolean;
  disabled: boolean;
  onMode: (mode: "type" | "dictate") => void;
  onVoice: () => void;
  /** At the end of the row. */
  children?: React.ReactNode;
}) {
  const t = useT();
  const listening = mode === "dictate" && dictation.listening;
  const segment =
    "inline-flex h-7 items-center gap-1.5 px-2.5 type-small text-muted-foreground transition-colors aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-primary disabled:opacity-50";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of a form */}
      <div
        role="group"
        aria-label={t("session.mode.label")}
        className="inline-flex shrink-0 rounded-md border [&>*:first-child]:rounded-l-md [&>*:last-child_button]:rounded-r-md"
      >
        <button
          type="button"
          className={segment}
          aria-pressed={mode === "type"}
          onClick={() => onMode("type")}
        >
          <TypeIcon aria-hidden className="size-3.5" />
          {t("session.mode.type")}
        </button>
        {dictation.supported && (
          <button
            type="button"
            className={cn(segment, "border-l")}
            aria-pressed={mode === "dictate"}
            disabled={disabled}
            onClick={() => (listening ? dictation.stop() : onMode("dictate"))}
            data-testid="mode-dictate"
          >
            <MicIcon aria-hidden className="size-3.5" />
            {t("session.mode.dictate")}
          </button>
        )}
        <VoiceButton
          available={voiceAvailable}
          connecting={voiceConnecting}
          disabled={disabled}
          onStart={onVoice}
          className={cn(segment, "border-l")}
        />
      </div>
      <span
        className="flex min-w-0 flex-1 items-center gap-1.5 truncate type-small text-muted-foreground"
        role="status"
      >
        {listening && (
          <span className="flex h-3.5 items-center gap-0.5" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <i
                key={i}
                className="w-0.5 animate-pulse rounded-[1px] bg-live"
                style={{ height: `${5 + ((i * 5) % 9)}px`, animationDelay: `${i * 90}ms` }}
              />
            ))}
          </span>
        )}
        {mode === "dictate" &&
          (dictation.error
            ? t(dictation.error === "not-allowed" ? "research.dictate.denied" : "research.dictate.failed")
            : dictation.interim ||
              (listening
                ? t("session.dictate.listening", { seconds: dictation.seconds })
                : t("session.dictate.sentAsText")))}
      </span>
      {children}
    </div>
  );
}

export function ChatPanel({
  session,
  source,
  onSource,
  onVisual,
  fullWidth = false,
  listHidden = false,
  className,
}: {
  session: SessionDetail;
  /** On phones the chat fills the screen: no resize handle, no own header (the view has one). */
  fullWidth?: boolean;
  /** Only the message field shows (phones, while the visual or the source is on screen). */
  listHidden?: boolean;
  className?: string;
  /** The page shown right now; voice highlights apply to it. */
  source: SourceView | null;
  onSource: (source: SourceView | null) => void;
  /** A visual started drawing (null) or finished (the visual), with the topic. */
  onVisual: (topic: string, visual: SessionVisual | null, failed: boolean) => void;
}) {
  const t = useT();
  const at = useAgentT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [width, setWidth] = useChatWidth();
  const voice = useVoice({
    session,
    source,
    onSource,
    onVisual,
    onSaved: (detail) => {
      queryClient.setQueryData(["session", detail.id], detail);
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
  const talking = voice.status !== "idle";
  const { ask } = useSearch({ from: "/sessions/$sessionId" });
  const [draft, setDraft] = useState(ask ?? "");
  // The question is in the input now; drop it from the URL so a reload does not bring it back.
  useEffect(() => {
    if (ask)
      void navigate({
        to: "/sessions/$sessionId",
        params: { sessionId: session.id },
        search: {},
        replace: true,
      });
  }, [ask, navigate, session.id]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aside, setAside] = useState<{
    turns: AsideTurn[];
    pending: Pending | null;
    mode: "btw" | "deepen";
  } | null>(null);
  const lecture = session.kind === "lecture";
  const plan = useLecturePlan(session);
  const currentConcept = plan.data?.concepts.find((c) => c.now)?.label ?? null;
  const locale = useAgentLocale();
  const [mode, setMode] = useState<"type" | "dictate">("type");
  // Set while the draft holds dictated text, so the message is stored as dictated.
  const [dictated, setDictated] = useState(false);
  const dictation = useDictation({
    lang: locale === "de" ? "de-DE" : "en-US",
    onText: (text) => {
      setDictated(true);
      setDraft((d: string) => (d.trim() ? `${d.trimEnd()} ${text}` : text));
    },
  });
  const [deciding, setDeciding] = useState(false);
  const decide = async (messageId: string, index: number, accept: boolean) => {
    setDeciding(true);
    try {
      setDetail(await api.decideProposal(session.id, { messageId, index, accept }));
      queryClient.invalidateQueries({ queryKey: lectureKey(session.id) });
      if (session.moduleId) queryClient.invalidateQueries({ queryKey: ["module", session.moduleId] });
    } catch (e) {
      showError(e);
    } finally {
      setDeciding(false);
    }
  };
  const [rewindTo, setRewindTo] = useState<ChatMessageDto | null>(null);
  const [selected, setSelected] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<MathEditorHandle>(null);
  const busy = pending !== null || Boolean(aside?.pending);
  // Set while an answer has fully arrived and only its last words still fade in.
  const finishing = useRef<TextPacer | null>(null);
  // Enter pressed in that moment: the message goes out as soon as the answer stands.
  const sendNext = useRef(false);

  const { scroller, onScroll, stick, follow } = useStickToBottom(
    `${session.messages.length}:${pending ? 1 : 0}:${pending?.text.length ?? 0}:${pending?.activity.length ?? 0}`,
  );
  // A refetch can bring the message just sent, and its answer, while both still show as pending.
  const sentIndex = session.messages.findIndex((m) => m.id === pending?.user?.id);
  const stored = sentIndex >= 0 ? session.messages.slice(0, sentIndex) : session.messages;

  const setDetail = (detail: SessionDetail) => queryClient.setQueryData(["session", detail.id], detail);
  const compaction = useCompaction(session, setDetail);
  // While the panel still shows the squeeze, the chat behind it waits with the card.
  const compactedUpTo = stored.findLastIndex((m) => m.compaction && m.compaction.at !== compaction.held);

  const showError = (e: unknown, signal?: AbortSignal) => {
    if (!signal?.aborted) setError(e instanceof ApiError ? (e.code ?? e.message) : String(e));
  };

  const sendMain = async (text: string, spoken = false) => {
    setError(null);
    // The message shows at once; the server's copy replaces it as soon as it is stored.
    const sent: ChatMessageDto = {
      id: "sending",
      role: "user",
      channel: "text",
      ...(spoken ? { dictated: true } : {}),
      text,
      activity: [],
      createdAt: "",
    };
    let arrived = false;
    let answered = false;
    stick();
    setPending({ user: sent, text: "", activity: [] });
    const controller = new AbortController();
    abort.current = controller;
    const pacer = new TextPacer((piece) => setPending((p) => p && { ...p, text: p.text + piece }));
    controller.signal.addEventListener("abort", () => pacer.stop());
    try {
      await api.sendMessage(
        session.id,
        text,
        (event) => {
          if (event.type === "user") {
            arrived = true;
            setPending((p) => p && { ...p, user: event.message });
          } else if (event.type === "text") pacer.push(event.text);
          else if (event.type === "activity") {
            setPending((p) => p && { ...p, activity: [...p.activity, event.activity] });
            if (event.activity.tool === "show_source" || event.activity.tool === "highlight")
              onSource(event.activity.source);
            if (event.activity.tool === "visualize") onVisual(event.activity.topic, null, false);
          } else if (event.type === "activity_update") {
            const updated = event.activity;
            setPending(
              (p) => p && { ...p, activity: p.activity.map((a, i) => (i === event.index ? updated : a)) },
            );
            if (updated.tool === "visualize")
              onVisual(updated.topic, updated.visual, Boolean(updated.failed));
          } else if (event.type === "error") setError(event.error);
          else if (event.type === "done") answered = true;
        },
        controller.signal,
        spoken,
      );
      finishing.current = pacer;
      await pacer.drained();
    } catch (e) {
      pacer.stop();
      showError(e, controller.signal);
      // The server never got it: back into the input, so nothing typed is lost.
      if (!arrived && !controller.signal.aborted) setDraft((d: string) => d || text);
    } finally {
      abort.current = null;
      if (lecture) queryClient.invalidateQueries({ queryKey: lectureKey(session.id) });
      await queryClient.invalidateQueries({ queryKey: ["session", session.id] });
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      finishing.current = null;
      setPending(null);
      if (answered) compaction.whenFull();
    }
  };

  const sendAside = async (turns: AsideTurn[], text: string, asideMode: "btw" | "deepen") => {
    setError(null);
    const question: AsideTurn = { role: "user", text };
    const user: ChatMessageDto = {
      id: "aside",
      role: "user",
      channel: "text",
      text,
      activity: [],
      createdAt: "",
    };
    setAside({ turns, pending: { user, text: "", activity: [] }, mode: asideMode });
    const controller = new AbortController();
    abort.current = controller;
    let answer = "";
    const pacer = new TextPacer((piece) =>
      setAside((a) => a && { ...a, pending: a.pending && { ...a.pending, text: a.pending.text + piece } }),
    );
    controller.signal.addEventListener("abort", () => pacer.stop());
    try {
      await api.askAside(
        session.id,
        { messages: [...turns, question], mode: asideMode },
        (event) => {
          if (event.type === "text") {
            answer += event.text;
            pacer.push(event.text);
          } else if (event.type === "activity") {
            setAside(
              (a) =>
                a && {
                  ...a,
                  pending: a.pending && { ...a.pending, activity: [...a.pending.activity, event.activity] },
                },
            );
          } else if (event.type === "done") answer = event.message.text;
          else if (event.type === "error") setError(event.error);
        },
        controller.signal,
      );
      finishing.current = pacer;
      await pacer.drained();
    } catch (e) {
      pacer.stop();
      showError(e, controller.signal);
    } finally {
      abort.current = null;
      finishing.current = null;
      setAside((a) =>
        a
          ? {
              ...a,
              turns: answer ? [...turns, question, { role: "assistant", text: answer }] : turns,
              pending: null,
            }
          : a,
      );
    }
  };

  const fork = async (upToMessageId?: string) => {
    try {
      const copy = await api.forkSession(session.id, upToMessageId ? { upToMessageId } : {});
      setDetail(copy);
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      await navigate({ to: "/sessions/$sessionId", params: { sessionId: copy.id } });
    } catch (e) {
      showError(e);
    }
  };

  const rewind = async (message: ChatMessageDto, keep: boolean) => {
    const detail = await api.rewindSession(session.id, { messageId: message.id, keep });
    setDetail(detail);
    onSource(detail.source);
    return detail;
  };

  // Stable across keystrokes so the memoized messages do not re-render; the handlers read the latest
  // functions through a ref.
  const latest = useRef({ rewind, sendMain, fork, showError });
  latest.current = { rewind, sendMain, fork, showError };
  const canAct = !busy && session.available && !talking && !compaction.running;
  const actions = useMemo<MessageActions | null>(
    () =>
      canAct
        ? {
            onEdit: (message, text) => {
              const { rewind, sendMain, showError } = latest.current;
              void rewind(message, false)
                .then(() => sendMain(text))
                .catch((e) => showError(e));
            },
            onRewind: (message) => setRewindTo(message),
            onFork: (message) => void latest.current.fork(message.id),
          }
        : null,
    [canAct],
  );

  const typing = draft.startsWith("/") && !/\s/.test(draft) && !aside;
  const suggestions = typing ? COMMANDS.filter((c) => c.startsWith(draft.slice(1).toLowerCase())) : [];
  const pick = (command: Command) => {
    setDraft(`/${command} `);
    setSelected(0);
    input.current?.focus();
  };

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    if (busy) {
      if (finishing.current) {
        sendNext.current = true;
        finishing.current.flush();
      }
      return;
    }
    if (aside) {
      setDraft("");
      void sendAside(aside.turns, text, aside.mode);
      return;
    }
    const command = parseCommand(text);
    const spoken = dictated;
    setDraft("");
    setDictated(false);
    dictation.stop();
    if (!command && talking) {
      voice.sendText(text);
      return;
    }
    if (command?.command === "btw") {
      if (command.rest) void sendAside([], command.rest, "btw");
      else setAside({ turns: [], pending: null, mode: "btw" });
    } else if (command?.command === "deepen") {
      // Going deeper on the concept being taught; with no question, on the concept as a whole.
      const question =
        command.rest || (currentConcept ? t("session.deepen.default", { concept: currentConcept }) : "");
      if (question) void sendAside([], question, "deepen");
      else setAside({ turns: [], pending: null, mode: "deepen" });
    } else if (command?.command === "fork") void fork();
    else if (command?.command === "compact") compaction.command(!talking);
    else void sendMain(text, spoken);
  };

  const submitLatest = useRef(submit);
  submitLatest.current = submit;
  useEffect(() => {
    if (busy || !sendNext.current) return;
    sendNext.current = false;
    submitLatest.current();
  }, [busy]);

  const onKey = (e: globalThis.KeyboardEvent) => {
    if (suggestions.length > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setSelected((s) => (s + step + suggestions.length) % suggestions.length);
        return;
      }
      const choice = suggestions[Math.min(selected, suggestions.length - 1)];
      if ((e.key === "Tab" || e.key === "Enter") && choice && draft !== `/${choice}`) {
        e.preventDefault();
        pick(choice);
        return;
      }
    }
    if (e.key === "Escape" && aside && !aside.pending) {
      e.preventDefault();
      setAside(null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const later = rewindTo
    ? session.messages.length - session.messages.findIndex((m) => m.id === rewindTo.id) - 1
    : 0;

  return (
    <aside
      className={cn(
        "relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-card",
        fullWidth && "w-full bg-background",
        className,
      )}
      style={fullWidth ? undefined : { width }}
      aria-label={t("session.chat")}
    >
      {!fullWidth && <ResizeHandle width={width} onWidth={setWidth} />}
      <header className={cn("flex items-center gap-2 border-b p-5", fullWidth && "hidden")}>
        {lecture ? (
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="truncate type-heading">
              {plan.data?.repeat
                ? t("lecture.repeatTitle", { concept: plan.data.repeat.label })
                : t("lecture.title", { chapter: session.title })}
            </h2>
            {plan.data && (
              <span className="truncate type-small text-muted-foreground">
                {t("lecture.subtitle", {
                  module: plan.data.moduleName,
                  number: plan.data.chapterNumber,
                  count: plan.data.chapterCount,
                })}
              </span>
            )}
          </div>
        ) : (
          <h2 className="min-w-0 flex-1 truncate type-heading">{session.chapterLabel ?? session.title}</h2>
        )}
        {lecture && session.moduleId && session.messages.length > 0 && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/modules/$moduleId" params={{ moduleId: session.moduleId }}>
              {t("lecture.pause")}
            </Link>
          </Button>
        )}
        {session.forkedFromId && (
          <Link
            to="/sessions/$sessionId"
            params={{ sessionId: session.forkedFromId }}
            title={t("session.fork.original")}
            aria-label={t("session.fork.original")}
          >
            <Badge variant="outline" className="gap-1">
              <GitBranch aria-hidden />
              {t("session.fork.badge")}
            </Badge>
          </Link>
        )}
      </header>
      <div className={cn("relative min-h-0 flex-1", listHidden && "hidden")}>
        <div ref={scroller} onScroll={onScroll} className="relative h-full overflow-y-auto px-4 py-4 md:px-5">
          {session.messages.length === 0 && !pending && !lecture && (
            <p className="text-muted-foreground">{t("session.start", { topic: session.title })}</p>
          )}
          {session.messages.length === 0 && !pending && lecture && plan.data && (
            <LectureStart
              plan={plan.data}
              disabled={!session.available || busy}
              onBegin={() => void sendMain(at("lecture.begin"))}
            />
          )}
          <ol className="flex flex-col gap-5">
            <DecideProposal.Provider value={{ decide: canAct ? decide : null, busy: deciding }}>
              {stored.map((m, i) => (
                <Fragment key={m.id}>
                  <Message message={m} actions={actions} past={i <= compactedUpTo} />
                  {m.compaction && m.compaction.at !== compaction.held && (
                    <CompactionCard
                      compaction={m.compaction}
                      appear={m.compaction.at === compaction.fresh}
                      past={i < compactedUpTo}
                      onGrow={follow}
                    />
                  )}
                </Fragment>
              ))}
            </DecideProposal.Provider>
            {pending?.user && <Message message={pending.user} actions={null} appear />}
            {pending && <PendingAnswer pending={pending} />}
            {voice.turns.map((turn, i) => (
              <Message
                // biome-ignore lint/suspicious/noArrayIndexKey: live turns only grow until they are saved
                key={`live-${i}`}
                message={{
                  id: `live-${i}`,
                  role: turn.role,
                  channel: "voice",
                  text: turn.text,
                  activity: turn.activity,
                  createdAt: "",
                }}
                actions={null}
              />
            ))}
          </ol>
          {error && (
            <p className="mt-4 type-small text-rate-again" role="alert">
              {t("session.error", { message: error })}
            </p>
          )}
        </div>
        {aside && (
          <AsidePanel
            mode={aside.mode}
            concept={currentConcept}
            turns={aside.turns}
            pending={aside.pending}
            onClose={() => {
              abort.current?.abort();
              setAside(null);
            }}
          />
        )}
        <SessionDetails
          context={session.context}
          state={compaction}
          sheet={fullWidth}
          blocked={talking ? "voice" : busy ? "answering" : null}
        />
      </div>
      <footer
        className={cn(
          "flex flex-col gap-2 border-t p-4",
          fullWidth && "bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        )}
      >
        {(talking || voice.error) && (
          <VoiceBar
            status={voice.status}
            level={voice.level}
            speaking={voice.speaking}
            error={voice.error}
            onStop={() => void voice.stop()}
          />
        )}
        {!session.available && !talking && (
          <p className="type-small text-muted-foreground">
            {t("session.noModel")}{" "}
            <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
              {t("extraction.toSettings")}
            </Link>
          </p>
        )}
        <div className="relative flex items-end gap-2">
          {suggestions.length > 0 && (
            <ul
              className="absolute right-0 bottom-full left-0 mb-2 flex flex-col rounded-lg border bg-popover p-1 shadow-md"
              aria-label={t("session.commands")}
              data-testid="command-menu"
            >
              {suggestions.map((c, i) => (
                <li key={c}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full flex-col items-start gap-0.5 rounded-md px-2.5 py-1.5 text-left",
                      i === Math.min(selected, suggestions.length - 1) ? "bg-accent" : "hover:bg-muted",
                    )}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(c)}
                  >
                    <span className="type-mono text-primary">/{c}</span>
                    <span className="type-small text-muted-foreground">{t(`session.command.${c}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <MathEditor
            handle={input}
            value={draft}
            onChange={(next) => {
              setDraft(next);
              setSelected(0);
            }}
            onKeyDown={onKey}
            placeholder={
              aside
                ? aside.mode === "deepen"
                  ? t("session.deepen.placeholder")
                  : t("session.btw.placeholder")
                : talking
                  ? t("session.voice.placeholder")
                  : mode === "dictate"
                    ? t("session.dictate.placeholder")
                    : lecture
                      ? t("lecture.placeholder")
                      : t("session.placeholder")
            }
            label={t("session.message")}
            disabled={!session.available && !talking}
            reading={false}
            className={cn("max-h-48 min-h-11 min-w-0 flex-1", aside && "border-primary/50")}
          />
          {busy ? (
            <Button
              size="icon"
              variant="outline"
              className="shrink-0"
              aria-label={t("session.stop")}
              onClick={() => abort.current?.abort()}
            >
              <Square />
            </Button>
          ) : (
            <Button
              size="icon"
              className="shrink-0"
              aria-label={t("session.send")}
              disabled={!draft.trim() || !session.available}
              onClick={submit}
            >
              <SendHorizontal />
            </Button>
          )}
        </div>
        {!talking && (
          <InputModes
            mode={mode}
            dictation={dictation}
            voiceAvailable={session.voiceAvailable}
            voiceConnecting={voice.status === "connecting"}
            disabled={busy || !session.available}
            onMode={(next) => {
              setMode(next);
              if (next === "dictate") dictation.start();
              else dictation.stop();
              input.current?.focus();
            }}
            onVoice={() => {
              dictation.stop();
              setMode("type");
              void voice.start();
            }}
          >
            <ContextMeter context={session.context} state={compaction} />
          </InputModes>
        )}
      </footer>
      <AlertDialog open={rewindTo !== null} onOpenChange={(open) => !open && setRewindTo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("session.rewind.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("session.rewind.body", { count: later })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (rewindTo) {
                  // The learner's next message comes back into the input, so nothing typed is lost.
                  const index = session.messages.findIndex((m) => m.id === rewindTo.id);
                  const next = session.messages.slice(index + 1).find((m) => m.role === "user");
                  void rewind(rewindTo, true)
                    .then(() => {
                      if (next) {
                        setDraft(next.text);
                        input.current?.focus();
                      }
                    })
                    .catch((e) => showError(e));
                }
                setRewindTo(null);
              }}
            >
              {t("session.rewind.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
