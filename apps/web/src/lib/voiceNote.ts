import { SpeechGate, type GateClip, type GateHint } from './speechGate.ts';

/** Nobody spoke close to the phone for this long: the microphone is let go */
export const IDLE_STOP_MS = 180_000;
/** No samples from the microphone for this long: it is not working (a call came in, it was taken) */
const STALLED_MS = 3000;

/**
 * What the microphone is asked for. Automatic gain is off on purpose: in a quiet gap it turns distant
 * voices up until they are as loud as someone close, and then nothing can tell them apart (the clip is
 * brought to an even loudness afterwards instead). All of these are wishes, so no browser refuses
 * over one; `voiceIsolation` is known to some only.
 */
export const MIC_WISHES = {
  channelCount: { ideal: 1 },
  noiseSuppression: { ideal: true },
  echoCancellation: { ideal: true },
  autoGainControl: { ideal: false },
  voiceIsolation: { ideal: true },
} as MediaTrackConstraints;

/** Why listening ended by itself */
export type MicEnd = 'hidden' | 'lost' | 'silence';
export type MicFailure = 'blocked' | 'missing' | 'unsupported';

export class MicError extends Error {
  constructor(readonly reason: MicFailure) {
    super(reason);
  }
}

export interface MicView {
  /** Someone close to the phone is speaking */
  speaking: boolean;
  /** What they said is being taken down (also in a pause between words) */
  capturing: boolean;
  hint: GateHint;
}

type Ctx = typeof AudioContext;

async function openStream(): Promise<MediaStream> {
  const { mediaDevices } = navigator;
  try {
    return await mediaDevices.getUserMedia({ audio: MIC_WISHES });
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('blocked');
    // A browser that does not take the wishes: any microphone, as it is
    try {
      return await mediaDevices.getUserMedia({ audio: true });
    } catch (again) {
      throw new MicError((again as { name?: string }).name === 'NotAllowedError' ? 'blocked' : 'missing');
    }
  }
}

/**
 * The microphone of the quick lead page, listening until it is closed. The samples go through SpeechGate
 * in the page; only what someone close to the phone said comes out, through `clip`.
 */
export class Microphone {
  stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private gate: SpeechGate | null = null;
  private timer = 0;
  private closed = false;
  private paused = false;
  private pausedAt = 0;
  private lastBlock = 0;
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(
    private readonly on: {
      clip(clip: GateClip): void;
      view(view: MicView): void;
      end(why: MicEnd): void;
    },
  ) {}

  /** Throws MicError. To be called in the tap itself: an iPhone starts audio only from a tap. */
  async open(): Promise<void> {
    const AudioCtx =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctx }).webkitAudioContext;
    if (!AudioCtx || typeof AudioWorkletNode === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new MicError('unsupported');
    }
    const ctx = new AudioCtx();
    this.ctx = ctx;
    void ctx.resume().catch(() => undefined);
    try {
      const stream = await openStream();
      this.stream = stream;
      if (this.closed) return this.release();
      await ctx.audioWorklet.addModule('/clip-worklet.js');
      if (this.closed) return this.release();
      const gate = new SpeechGate(ctx.sampleRate, (c) => this.on.clip(c));
      this.gate = gate;
      const tap = new AudioWorkletNode(ctx, 'clip-tap', { numberOfOutputs: 1 });
      tap.port.onmessage = (e: MessageEvent<Float32Array | 'flushed'>) => {
        this.lastBlock = performance.now();
        if (!this.paused && !this.closed && typeof e.data !== 'string') gate.push(e.data);
      };
      ctx.createMediaStreamSource(stream).connect(tap);
      // The tap gives out silence; Safari runs only what leads to the speaker
      tap.connect(ctx.destination);
      for (const track of stream.getAudioTracks()) track.onended = () => this.stop('lost');
      document.addEventListener('visibilitychange', this.hidden);
      window.addEventListener('pagehide', this.hidden);
      this.lastBlock = performance.now();
      this.timer = window.setInterval(() => this.look(), 150);
      this.keepAwake();
    } catch (err) {
      this.close();
      throw err instanceof MicError ? err : new MicError('unsupported');
    }
  }

  /** Hears nothing until `resume`, without giving the microphone back (so it is not asked for again). */
  pause(): void {
    this.paused = true;
    this.pausedAt = performance.now();
    this.enable(false);
  }
  resume(): void {
    this.paused = false;
    this.gate?.reset();
    this.lastBlock = performance.now();
    this.enable(true);
  }
  /** What was said so far becomes a clip now. */
  finish(): void {
    this.gate?.finish();
  }
  close(): void {
    this.closed = true;
    this.release();
  }

  private enable(on: boolean): void {
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
  }

  private look(): void {
    const { gate, ctx } = this;
    if (!gate || !ctx) return;
    if (this.paused) {
      // Left like this: the microphone is not kept for nothing
      if (performance.now() - this.pausedAt >= IDLE_STOP_MS) this.stop('silence');
      return;
    }
    const stalled = performance.now() - this.lastBlock > STALLED_MS;
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    this.on.view({
      speaking: gate.speaking,
      capturing: gate.capturing,
      hint: stalled ? 'dead' : gate.hint,
    });
    if (gate.silentMs >= IDLE_STOP_MS) this.stop('silence');
  }

  private readonly hidden = (e: Event) => {
    if (e.type === 'pagehide' || document.visibilityState === 'hidden') this.stop('hidden');
  };

  private stop(why: MicEnd): void {
    if (this.closed) return;
    this.close();
    this.on.end(why);
  }

  /** The screen stays on while listening: when it goes dark, the phone takes the microphone away. */
  private keepAwake(): void {
    void navigator.wakeLock
      ?.request('screen')
      .then((lock) => {
        if (this.closed) void lock.release();
        else this.wakeLock = lock;
      })
      .catch(() => undefined);
  }

  private release(): void {
    window.clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.hidden);
    window.removeEventListener('pagehide', this.hidden);
    this.stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.gate = null;
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
  }
}
