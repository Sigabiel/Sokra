import "katex/dist/katex.min.css";
import { Extension, InputRule, mergeAttributes, Node } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Fragment, Slice } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import {
  EditorContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
} from "@tiptap/react";
import katex from "katex";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";
import { fromDoc, toDoc } from "./format.ts";

function renderLatex(latex: string, display: boolean): string {
  return katex.renderToString(latex, {
    displayMode: display,
    throwOnError: false,
    trust: false,
    output: "html",
  });
}

/**
 * A formula in the text, shown rendered. Selecting it (click, or right after typing `$$`) opens a
 * popup with its LaTeX source, as in RemNote; Enter or "Done" closes it, an empty formula is removed.
 * The left and right arrow keys walk through a formula: into its source and out on the other side.
 */
function MathView({ node, selected, editor, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const t = useT();
  const latex = String(node.attrs.latex ?? "");
  const display = Boolean(node.attrs.display);
  const input = useRef<HTMLTextAreaElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  // Kept locally: changing the formula replaces the node, which ends the node selection.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (selected && editor.isEditable && editor.state.selection instanceof NodeSelection) setOpen(true);
  }, [selected, editor]);

  const close = (side: "before" | "after" = "after") => {
    setOpen(false);
    const pos = getPos();
    if (pos === undefined) return;
    if (!latex.trim()) {
      deleteNode();
      editor.commands.focus(pos);
      return;
    }
    editor
      .chain()
      .focus()
      .setTextSelection(side === "before" ? pos : pos + node.nodeSize)
      .run();
  };

  return (
    <NodeViewWrapper as="span" className="inline">
      <Popover open={open} onOpenChange={(next) => !next && close()}>
        <PopoverAnchor asChild>
          <span
            ref={anchor}
            data-testid="math-node"
            className={cn(
              "cursor-pointer rounded-sm px-0.5",
              display && "block py-1 text-center",
              (open || selected) && "bg-accent ring-1 ring-primary/40",
              !latex && "text-muted-foreground",
            )}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX output with trust off and errors as text
            dangerouslySetInnerHTML={{ __html: latex ? renderLatex(latex, display) : "∑" }}
          />
        </PopoverAnchor>
        <PopoverContent
          className="flex w-96 flex-col gap-2 p-3"
          align="start"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // The click that selected the formula ends with ProseMirror focusing the editor on
            // mouseup, after the popup opened; take the focus back once that has happened.
            const storage = editor.storage.math;
            const fromLeft = storage.enteredFromLeft;
            storage.enteredFromLeft = false;
            const focusInput = () => {
              const caret = fromLeft ? 0 : (input.current?.value.length ?? 0);
              input.current?.focus();
              input.current?.setSelectionRange(caret, caret);
            };
            focusInput();
            if (fromLeft) return;
            window.setTimeout(focusInput, 0);
            window.addEventListener("mouseup", () => window.setTimeout(focusInput, 0), { once: true });
          }}
          // Focus moving back to the editor is not a reason to close; a click elsewhere is.
          onFocusOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => {
            if (anchor.current?.contains(e.target as globalThis.Node)) e.preventDefault();
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <textarea
            ref={input}
            aria-label={t("mathEditor.latex")}
            value={latex}
            rows={Math.min(6, latex.split("\n").length)}
            spellCheck={false}
            onChange={(e) => updateAttributes({ latex: e.target.value })}
            onKeyDown={(e) => {
              if ((e.key === "Enter" && !e.shiftKey) || e.key === "Escape") {
                e.preventDefault();
                close();
              } else if (e.key === "b" && e.altKey) {
                e.preventDefault();
                updateAttributes({ display: !display });
              } else if (
                (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
                !(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing)
              ) {
                // At the edge of the source the arrow keys step out into the text on that side.
                const { selectionStart, selectionEnd, value } = e.currentTarget;
                const left = e.key === "ArrowLeft";
                if (selectionStart !== selectionEnd || selectionStart !== (left ? 0 : value.length)) return;
                e.preventDefault();
                close(left ? "before" : "after");
              }
            }}
            className="w-full resize-none rounded-md border bg-background px-2 py-1.5 type-mono outline-none focus:border-primary"
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => updateAttributes({ display: !display })}
              title="Alt+B"
            >
              {display ? t("mathEditor.block") : t("mathEditor.inline")}
            </Button>
            <span className="flex-1 type-small text-muted-foreground">{t("mathEditor.hint")}</span>
            <Button type="button" size="sm" onClick={() => close()}>
              {t("mathEditor.done")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  );
}

interface MathStorage {
  /** Set while a formula is entered with the right arrow key, so its popup puts the cursor first. */
  enteredFromLeft: boolean;
}

declare module "@tiptap/core" {
  interface Storage {
    math: MathStorage;
  }
}

const MathNode = Node.create<Record<string, never>, MathStorage>({
  name: "math",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: "" }, display: { default: false } };
  },
  parseHTML() {
    return [{ tag: "span[data-math]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-math": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathView);
  },
  addStorage() {
    return { enteredFromLeft: false };
  },
  addKeyboardShortcuts() {
    return {
      ArrowRight: () => {
        const { empty, $from } = this.editor.state.selection;
        if (!empty || $from.nodeAfter?.type !== this.type) return false;
        this.storage.enteredFromLeft = true;
        return this.editor.commands.setNodeSelection($from.pos);
      },
    };
  },
  addInputRules() {
    return [
      new InputRule({
        // Typing $$ opens a new formula and its source popup.
        find: /\$\$$/,
        handler: ({ range, chain }) => {
          chain()
            .deleteRange(range)
            .insertContentAt(range.from, { type: "math", attrs: { latex: "", display: false } })
            .setNodeSelection(range.from)
            .run();
        },
      }),
      new InputRule({
        // A formula typed out in full, $x^2$, is rendered when its closing dollar is typed.
        find: /(?:^|[\s(])\$([^$\s][^$\n]*)\$$/,
        handler: ({ range, match, chain }) => {
          const latex = match[1] ?? "";
          const start = range.from + (match[0].length - latex.length - 2);
          chain()
            .deleteRange({ from: start, to: range.to })
            .insertContentAt(start, { type: "math", attrs: { latex, display: false } })
            .run();
        },
      }),
    ];
  },
});

/**
 * Shift+Enter starts a new line (a new paragraph, which the value stores as a line break), so chat
 * input can hold several lines and paragraphs while plain Enter stays free to send.
 */
const ShiftEnterNewLine = Extension.create({
  name: "shiftEnterNewLine",
  addKeyboardShortcuts() {
    return { "Shift-Enter": () => this.editor.commands.splitBlock() };
  },
});

/** Turns pasted text with $…$ into formulas instead of plain dollars. */
const pasteMath = (text: string) => toDoc(text).content ?? [];

export interface MathEditorHandle {
  /** Focuses the field with the cursor at the end. */
  focus: () => void;
}

/**
 * A text field with formulas rendered in place and edited through a popup. The value is plain text
 * with `$…$` and `$$…$$` formulas, one line per paragraph.
 */
export function MathEditor({
  id,
  value,
  onChange,
  placeholder,
  className,
  label,
  disabled = false,
  autoFocus = false,
  reading = true,
  onKeyDown,
  handle,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  label?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Serif reading type, as on a card; off for chat input. */
  reading?: boolean;
  /** Runs before the editor handles a key; call preventDefault() to take the key over. */
  onKeyDown?: (event: KeyboardEvent) => void;
  handle?: Ref<MathEditorHandle>;
}) {
  const last = useRef(value);
  const [focused, setFocused] = useState(false);
  const props = useRef({ placeholder, disabled, onKeyDown });
  props.current = { placeholder, disabled, onKeyDown };
  const editor = useEditor({
    extensions: [
      Document,
      Paragraph,
      Text,
      UndoRedo,
      MathNode,
      ShiftEnterNewLine,
      Placeholder.configure({ placeholder: () => props.current.placeholder ?? "" }),
    ],
    content: toDoc(value),
    editable: !disabled,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: () => ({
        ...(id ? { id } : {}),
        ...(label ? { "aria-label": label } : {}),
        ...(props.current.disabled ? { "aria-disabled": "true" } : {}),
        role: "textbox",
        "aria-multiline": "true",
        class: "outline-none min-h-[1.5em]",
      }),
      handleKeyDown: (_view, event) => {
        props.current.onKeyDown?.(event);
        return event.defaultPrevented;
      },
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain");
        if (!text?.includes("$") && !text?.includes("\\(") && !text?.includes("\\[")) return false;
        event.preventDefault();
        const { schema } = view.state;
        const paragraphs = pasteMath(text).map((p) => schema.nodeFromJSON(p));
        view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(Fragment.fromArray(paragraphs))));
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      const next = fromDoc(editor.getJSON());
      last.current = next;
      onChange(next);
    },
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  });

  useImperativeHandle(handle, () => ({ focus: () => editor?.commands.focus("end") }), [editor]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  // A new placeholder shows on the next transaction; dispatch an empty one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the placeholder text changes
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder]);

  // Outside changes (another card selected, reset after saving) replace the content.
  useEffect(() => {
    if (!editor || value === last.current) return;
    last.current = value;
    editor.commands.setContent(toDoc(value), { emitUpdate: false });
    if (editor.isFocused) editor.commands.focus("end");
  }, [editor, value]);

  return (
    <div
      className={cn(
        "overflow-y-auto rounded-md border bg-background px-3 py-2 transition-colors",
        reading && "type-reading",
        disabled && "cursor-not-allowed opacity-50",
        focused && "border-primary ring-[3px] ring-ring/20",
        "[&_.is-editor-empty:first-child::before]:pointer-events-none [&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:text-muted-foreground [&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]",
        className,
      )}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
