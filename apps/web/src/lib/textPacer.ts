/** Time between two steps of the reveal; the fade of the new words covers the gap. */
const STEP_MS = 40;
/** Share of the waiting text shown per step: a large chunk speeds up instead of lagging behind. */
const CATCH_UP = 12;

/** How much of `waiting` to show next: at least one word, always ending at a word boundary. */
export function nextPiece(waiting: string): string {
  const size = Math.ceil(waiting.length / CATCH_UP);
  const word = /^\s*\S+\s*/.exec(waiting.slice(size - 1));
  return word ? waiting.slice(0, size - 1 + word[0].length) : waiting;
}

/**
 * Evens out a streamed answer: providers and proxies send text in uneven chunks, this hands it on
 * word by word. While the page is hidden there is nobody to watch, so everything goes through at once.
 */
export class TextPacer {
  private waiting = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private idle: (() => void)[] = [];

  constructor(private readonly show: (text: string) => void) {}

  push(text: string) {
    this.waiting += text;
    if (this.timer === null) this.step();
  }

  /** Resolves once everything pushed so far is shown. */
  drained(): Promise<void> {
    return this.timer === null ? Promise.resolve() : new Promise((resolve) => this.idle.push(resolve));
  }

  /** Shows everything waiting at once. */
  flush() {
    if (this.waiting) this.show(this.waiting);
    this.stop();
  }

  /** Drops what is not shown yet, e.g. when the learner stops the answer. */
  stop() {
    this.waiting = "";
    if (this.timer !== null) clearTimeout(this.timer);
    this.finish();
  }

  private step = () => {
    if (!this.waiting) return this.finish();
    const hidden = typeof document !== "undefined" && document.hidden;
    const piece = hidden ? this.waiting : nextPiece(this.waiting);
    this.waiting = this.waiting.slice(piece.length);
    this.show(piece);
    this.timer = setTimeout(this.step, STEP_MS);
  };

  private finish() {
    this.timer = null;
    for (const resolve of this.idle.splice(0)) resolve();
  }
}
