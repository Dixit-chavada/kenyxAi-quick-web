import { turnSeparator, type LiveTurn } from '@kenyx/shared';

/** A change that did not come from the operator: `removed` characters at `at` become `text`. */
export interface Splice {
  at: number;
  removed: number;
  text: string;
}

interface Chunk {
  id: number;
  startMs: number;
  endMs: number;
  /** All the text of the turn, as transcription reports it now */
  latest: string;
  final: boolean;
  /** Finished and shown: transcription will not change it any more */
  settled: boolean;
  /** The part of the editor this turn still writes to, or null before it is shown */
  range: { from: number; to: number } | null;
  /** Words in front of the range that the operator has changed or confirmed by changing later ones */
  ownedWords: number;
  /** From an earlier connection whose unfinished turns are recognised again */
  stale: boolean;
}

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean);
const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/**
 * The text in the editor while people speak. Transcription and the operator both write to it:
 * partial text replaces itself, a finished turn replaces its partial once, turns stay in spoken
 * order, and words the operator changed are never touched again.
 */
export class LiveText {
  private chunks: Chunk[] = [];
  private held = false;

  constructor(
    public text: string,
    private readonly onSplice: (s: Splice) => void = () => undefined,
  ) {}

  /** Turns whose final text has not arrived. */
  get pending(): number {
    return this.chunks.filter((c) => !c.final).length;
  }

  apply({ turn: id, startMs, endMs, text }: LiveTurn, final: boolean): void {
    let chunk = this.chunks.find((c) => c.id === id) ?? this.adopt(id, startMs);
    if (chunk?.final) return;
    if (!chunk) {
      if (!text) return;
      chunk = {
        id,
        startMs,
        endMs,
        latest: text,
        final,
        settled: false,
        range: null,
        ownedWords: 0,
        stale: false,
      };
      const later = this.chunks.findIndex((c) => c.startMs > startMs);
      this.chunks.splice(later === -1 ? this.chunks.length : later, 0, chunk);
    }
    chunk.endMs = endMs;
    chunk.final = final;
    // An empty final never takes back words people have already read. An empty partial does: the
    // server moved text that it had shown under the wrong turn.
    if (text || !final) chunk.latest = text;
    this.render();
  }

  /** The text of this turn so far stays. The saved recording covers the rest. */
  giveUp(id: number): void {
    const chunk = this.chunks.find((c) => c.id === id);
    if (chunk) chunk.final = true;
    this.render();
  }

  /** The server starts unfinished turns over, under new numbers. */
  restart(): void {
    for (const c of this.chunks) if (!c.final) c.stale = true;
  }

  private adopt(id: number, startMs: number): Chunk | undefined {
    const chunk = this.chunks.find((c) => c.stale && !c.final && Math.abs(c.startMs - startMs) < 1500);
    if (chunk) Object.assign(chunk, { id, startMs, stale: false });
    return chunk;
  }

  /** Keeps the editor still, for example while an input method composes a Gujarati word. */
  hold(held: boolean): void {
    this.held = held;
    this.render();
  }

  /** The operator changed the text. */
  edit(next: string): void {
    const old = this.text;
    if (old === next) return;
    const max = Math.min(old.length, next.length);
    let a = 0;
    while (a < max && old[a] === next[a]) a++;
    let tail = 0;
    while (tail < max - a && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
    const b = old.length - tail;
    const delta = next.length - old.length;
    for (const c of this.chunks) {
      const r = c.range;
      // Typing straight after a turn's words also takes them over: what is said next goes after it.
      if (!r || r.to < a || (r.to === a && b !== a)) continue;
      if (r.from >= b) {
        r.from += delta;
        r.to += delta;
        continue;
      }
      // The operator now owns the turn up to the end of the word they touched.
      let end = Math.min(b, r.to);
      while (end < r.to && !isSpace(old[end])) end++;
      while (end < r.to && isSpace(old[end])) end++;
      c.ownedWords += wordsOf(old.slice(r.from, end)).length;
      r.from = Math.max(end, b) + delta;
      r.to = Math.max(r.to, b) + delta;
    }
    this.text = next;
  }

  private render(): void {
    if (this.held) return;
    this.chunks.forEach((c, i) => {
      if (c.settled) return;
      if (!c.range) this.place(c, i);
      else if (!c.ownedWords) this.replace(c, i, c.latest);
      else {
        const { from, to } = c.range;
        const more = wordsOf(c.latest).slice(c.ownedWords).join(' ');
        if (more && from === to && !isSpace(this.text[from - 1])) {
          this.splice(i, from, 0, ' ');
          c.range = { from: from + 1, to: from + 1 };
        }
        this.replace(c, i, more);
      }
      c.settled = c.final;
    });
  }

  /** Shows a turn for the first time, between its neighbours. */
  private place(c: Chunk, index: number): void {
    const prev = this.chunks.slice(0, index).findLast((x) => x.range);
    const next = this.chunks.slice(index + 1).find((x) => x.range);
    const before = { text: c.latest, startMs: c.startMs };
    const after = { text: c.latest, endMs: c.endMs };
    let at: number;
    if (!next) {
      // The newest turn goes to the very end, also after something the operator typed there.
      at = this.text.length;
      if (!isSpace(this.text[at - 1])) {
        const separator = prev ? turnSeparator({ text: prev.latest, endMs: prev.endMs }, before) : '\n';
        this.splice(index, at, 0, separator);
        at += 1;
      }
    } else if (prev) {
      at = prev.range!.to;
      this.splice(index, at, 0, turnSeparator({ text: prev.latest, endMs: prev.endMs }, before));
      at += 1;
    } else {
      at = next.range!.from;
      this.splice(index, at, 0, turnSeparator(after, { text: next.latest, startMs: next.startMs }));
    }
    this.splice(index, at, 0, c.latest);
    c.range = { from: at, to: at + c.latest.length };
  }

  /** Changes only what differs, so the cursor and the rest of the text stay where they are. */
  private replace(c: Chunk, index: number, text: string): void {
    const { from, to } = c.range!;
    const current = this.text.slice(from, to);
    if (current === text) return;
    let same = 0;
    while (same < current.length && same < text.length && current[same] === text[same]) same++;
    this.splice(index, from + same, current.length - same, text.slice(same));
    c.range = { from, to: from + text.length };
  }

  private splice(index: number, at: number, removed: number, text: string): void {
    this.text = this.text.slice(0, at) + text + this.text.slice(at + removed);
    const delta = text.length - removed;
    this.chunks.forEach((c, i) => {
      if (i <= index || !c.range) return;
      c.range = { from: c.range.from + delta, to: c.range.to + delta };
    });
    this.onSplice({ at, removed, text });
  }
}
