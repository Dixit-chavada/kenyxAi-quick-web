import {
  LIVE_BYTES_PER_MS,
  LIVE_CLOSE,
  LIVE_FRAME_MS,
  LIVE_HEADER_BYTES,
  LIVE_RATE,
  LIVE_STOP,
  type LiveMessage,
} from '@kenyx/shared';

const FRAME_SAMPLES = (LIVE_RATE / 1000) * LIVE_FRAME_MS;
const SAMPLES_PER_MS = LIVE_RATE / 1000;

/**
 * Turns microphone samples into 24 kHz PCM frames with their position in the recording.
 * The browser normally resamples; the conversion here is for browsers that refuse to.
 */
export class PcmFramer {
  private frame = new Int16Array(FRAME_SAMPLES);
  private filled = 0;
  private positionMs: number | null = null;
  private last = 0;
  private phase = 0;

  constructor(
    private readonly inputRate: number,
    private readonly emit: (ms: number, pcm: Int16Array) => void,
  ) {}

  /** Continues at this position of the recording, for example after the computer slept. */
  moveTo(ms: number): void {
    this.flush();
    this.positionMs = Math.max(this.positionMs ?? 0, Math.round(ms));
  }

  /** Returns the loudness of the block, for the level display. */
  push(input: Float32Array): number {
    this.positionMs ??= 0;
    let sum = 0;
    for (const v of input) sum += v * v;
    if (this.inputRate === LIVE_RATE) for (const v of input) this.add(v);
    else {
      const step = this.inputRate / LIVE_RATE;
      let at = this.phase;
      for (; at < input.length; at += step) {
        const i = Math.floor(at);
        const before = i ? input[i - 1]! : this.last;
        this.add(before + (input[i]! - before) * (at - i));
      }
      this.phase = at - input.length;
      this.last = input.at(-1) ?? this.last;
    }
    return Math.sqrt(sum / (input.length || 1));
  }

  private add(v: number): void {
    this.frame[this.filled++] = Math.max(-1, Math.min(1, v)) * 0x7fff;
    if (this.filled === FRAME_SAMPLES) this.flush();
  }

  /** Hands over a frame that is not full yet, filled up to a whole millisecond. */
  flush(): void {
    if (!this.filled) return;
    const samples = Math.ceil(this.filled / SAMPLES_PER_MS) * SAMPLES_PER_MS;
    const pcm = this.frame.slice(0, samples).fill(0, this.filled);
    this.filled = 0;
    this.emit(this.positionMs!, pcm);
    this.positionMs! += samples / SAMPLES_PER_MS;
  }
}

export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting';

export interface StreamHandlers {
  message(m: LiveMessage): void;
  status(s: LiveStatus): void;
  /** Audio had to be given up before it could be sent. Reported once per interruption. */
  gap(): void;
}
export interface StreamOptions {
  retryMs: number;
  /** Audio kept for a reconnect. Older audio is left to the saved recording. */
  keepMs?: number;
  open?: (url: string) => WebSocket;
}

const FINAL_CODES: number[] = [LIVE_CLOSE.unavailable, LIVE_CLOSE.refused, LIVE_CLOSE.recordingClosed];
const SILENT_MS = 30_000;

/**
 * The connection that carries microphone audio to the API and text back. Audio stays here until
 * the server confirms its text as saved, so a dropped connection loses nothing it can still send.
 */
export class LiveStream {
  private socket: WebSocket | null = null;
  private ready = false;
  private frames: { ms: number; length: number; data: ArrayBuffer }[] = [];
  private sent = 0;
  private gapReported = false;
  private attempts = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private watch: ReturnType<typeof setInterval> | undefined;
  private heardAt = 0;
  private stopping = false;
  private over = false;
  private done!: () => void;
  private readonly finished = new Promise<void>((ok) => (this.done = ok));
  private readonly keepMs: number;

  constructor(
    private readonly url: string,
    private readonly on: StreamHandlers,
    private readonly options: StreamOptions,
  ) {
    this.keepMs = options.keepMs ?? 60_000;
    on.status('connecting');
    this.connect();
    this.watch = setInterval(() => this.check(), 5000);
  }

  push(ms: number, pcm: Int16Array): void {
    if (this.over || this.stopping) return;
    const data = new ArrayBuffer(LIVE_HEADER_BYTES + pcm.length * 2);
    const view = new DataView(data);
    view.setUint32(0, ms, true);
    pcm.forEach((v, i) => view.setInt16(LIVE_HEADER_BYTES + i * 2, v, true));
    this.frames.push({ ms, length: pcm.length / SAMPLES_PER_MS, data });
    while (this.frames.length && ms - this.frames[0]!.ms > this.keepMs) {
      if (!this.sent && !this.gapReported) {
        this.gapReported = true;
        this.on.gap();
      }
      this.drop(1);
    }
    this.flush();
  }

  /** Sends the rest and waits for the last texts, but never longer than this. */
  async finish(timeoutMs: number): Promise<void> {
    this.stopping = true;
    if (this.ready) this.socket!.send(LIVE_STOP);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.finished, new Promise((ok) => (timer = setTimeout(ok, timeoutMs)))]);
    clearTimeout(timer);
    this.end();
  }

  end(): void {
    if (this.over) return;
    this.over = true;
    this.ready = false;
    clearTimeout(this.timer);
    clearInterval(this.watch);
    this.frames = [];
    this.socket?.close();
    this.on.status('off');
    this.done();
  }

  private connect(): void {
    let socket: WebSocket;
    try {
      socket = (this.options.open ?? ((url) => new WebSocket(url)))(this.url);
    } catch {
      return this.end();
    }
    this.socket = socket;
    this.heardAt = Date.now();
    socket.onmessage = (e: MessageEvent<string>) => {
      if (this.socket !== socket || this.over) return;
      this.heardAt = Date.now();
      this.receive(JSON.parse(e.data) as LiveMessage);
    };
    socket.onclose = (e) => this.lost(socket, e.code);
  }

  private lost(socket: WebSocket, code: number): void {
    if (this.socket !== socket || this.over) return;
    this.socket = null;
    this.ready = false;
    if (FINAL_CODES.includes(code)) return this.end();
    this.on.status('reconnecting');
    const wait = Math.min(10_000, this.options.retryMs * 2 ** this.attempts++);
    this.timer = setTimeout(() => this.connect(), wait * (0.5 + Math.random() / 2));
  }

  /** A connection can die without anybody telling the browser. */
  private check(): void {
    const { socket } = this;
    if (!socket) return;
    const stuck = socket.bufferedAmount > (this.keepMs / 2) * LIVE_BYTES_PER_MS;
    // The server confirms progress all the time while audio arrives.
    const silent = this.sent > 0 && Date.now() - this.heardAt > SILENT_MS;
    if (!stuck && !silent) return;
    socket.close();
    this.lost(socket, 1006);
  }

  private receive(m: LiveMessage): void {
    if (m.type === 'ready') {
      this.ready = true;
      this.gapReported = false;
      this.sent = 0;
      while (this.frames[0] && this.frames[0].ms + this.frames[0].length <= m.resumeMs) this.drop(1);
      this.on.message(m);
      this.flush();
      if (this.stopping) this.socket!.send(LIVE_STOP);
      return;
    }
    if (m.type === 'saved') {
      while (this.frames[0] && this.frames[0].ms + this.frames[0].length <= m.ms) this.drop(1);
      return;
    }
    if (m.type === 'status') {
      if (m.state === 'live') this.attempts = 0;
      return this.on.status(m.state);
    }
    if (m.type === 'finished') return this.end();
    this.on.message(m);
  }

  private drop(count: number): void {
    this.frames.splice(0, count);
    this.sent = Math.max(0, this.sent - count);
  }

  private flush(): void {
    if (!this.ready || !this.socket) return;
    for (; this.sent < this.frames.length; this.sent++) this.socket.send(this.frames[this.sent]!.data);
  }
}
