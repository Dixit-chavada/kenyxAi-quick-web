import { ApiError } from './api.ts';
import { clearDraft, readDraft, writeDraft } from './draft.ts';
import { answered } from './voiceLead.ts';

// Leads heard by voice on their way to the server. They are saved by themselves, so one that cannot be
// saved now (no connection, too many requests, an error of the server) is kept and sent again until it is.
// Sending twice is harmless: the server makes one lead of one voice note, and one of one number.
// Kept for this tab (text only, like every draft), so a reload does not lose them either.

export interface Pending {
  /** The voice note: the server knows a lead sent twice by it */
  noteId: string;
  name: string;
  phone: string;
  /** Heard with a doubt: the team should check it */
  check: boolean;
}
interface Item extends Pending {
  /** Not sent yet: what is being said right now may correct it */
  waits: boolean;
  tries: number;
  /** Sent again at this time */
  at: number;
}

/** Why leads are still waiting */
export type Trouble = 'offline' | 'busy' | 'refused' | 'server';
export interface QueueView {
  /** Leads that could not be saved yet */
  waiting: number;
  trouble: Trouble | null;
}

/** Seconds until the next try */
const AGAIN = [2, 4, 8, 15, 30, 60];
/** An answer that takes longer is no answer: the connection is gone */
const ANSWER_MS = 25_000;

export class SaveQueue<R> {
  private items: Item[] = [];
  private view: QueueView = { waiting: 0, trouble: null };
  private listeners = new Set<() => void>();
  private timer = 0;
  private sending = false;
  private running = false;
  send: ((p: Pending) => Promise<R>) | null = null;
  saved: ((r: R, p: Pending) => void) | null = null;

  constructor(private readonly key: string) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getView = () => this.view;

  /** Takes up what was left of this tab, and sends whatever waits. */
  start(): void {
    if (this.running) return;
    this.running = true;
    const left = readDraft<Pending[]>(this.key);
    for (const p of Array.isArray(left) ? left : []) {
      if (!this.items.some((i) => i.noteId === p.noteId)) this.items.push(this.item(p, false));
    }
    window.addEventListener('online', this.now);
    void this.run();
  }
  /** The page is left: one more try for what is there; the rest is kept for this tab. */
  stop(): void {
    for (const i of this.items) i.waits = false;
    this.now();
    this.running = false;
    window.clearTimeout(this.timer);
    window.removeEventListener('online', this.now);
  }

  /** `waits`: kept, but not sent until `settle` */
  add(p: Pending, waits = false): void {
    this.items.push(this.item(p, waits));
    this.changed();
    void this.run();
  }
  /** Nothing said after it changes it: it may be sent. */
  settle(noteId: string, check = false): void {
    const item = this.items.find((i) => i.noteId === noteId && i.waits);
    if (!item) return;
    item.waits = false;
    item.check ||= check;
    this.changed();
    void this.run();
  }
  /** It was corrected before it was sent. */
  withdraw(noteId: string): void {
    this.items = this.items.filter((i) => !(i.noteId === noteId && i.waits));
    this.changed();
  }

  private item = ({ noteId, name, phone, check }: Pending, waits: boolean): Item => ({
    noteId,
    name,
    phone,
    check,
    waits,
    tries: 0,
    at: 0,
  });

  private now = () => {
    for (const i of this.items) i.at = 0;
    void this.run();
  };

  private changed(trouble = this.view.trouble) {
    if (this.items.length) {
      writeDraft(
        this.key,
        this.items.map(({ noteId, name, phone, check }) => ({ noteId, name, phone, check })),
      );
    } else clearDraft(this.key);
    const waiting = this.items.filter((i) => i.tries > 0).length;
    const next = { waiting, trouble: waiting ? trouble : null };
    if (next.waiting === this.view.waiting && next.trouble === this.view.trouble) return;
    this.view = next;
    this.listeners.forEach((l) => l());
  }

  private async run(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    for (;;) {
      const item = this.items.find((i) => !i.waits && i.at <= Date.now());
      if (!item || !this.send) break;
      const { noteId, name, phone, check } = item;
      try {
        const r = await answered(this.send({ noteId, name, phone, check }), ANSWER_MS);
        this.items = this.items.filter((i) => i !== item);
        this.changed();
        this.saved?.(r, item);
      } catch (err) {
        const status = err instanceof ApiError ? err.status : -1;
        item.tries++;
        const at = Date.now() + AGAIN[Math.min(item.tries, AGAIN.length) - 1]! * 1000;
        item.at = at;
        // Nothing gets through now: the others wait as long
        if (status === 0 || status === 429) for (const i of this.items) i.at = Math.max(i.at, at);
        const refused = [401, 403, 404, 410].includes(status);
        this.changed(status === 0 ? 'offline' : status === 429 ? 'busy' : refused ? 'refused' : 'server');
      }
    }
    this.sending = false;
    window.clearTimeout(this.timer);
    const next = this.items.filter((i) => !i.waits).map((i) => i.at);
    if (this.running && next.length) {
      this.timer = window.setTimeout(() => void this.run(), Math.max(0, Math.min(...next) - Date.now()) + 20);
    }
  }
}
