import { refusal } from './micPermission.ts';
import { SpeechGate, type GateClip, type GateHint } from './speechGate.ts';

/** No samples from the microphone for this long: it is not working (a call came in, it was taken) */
const STALLED_MS = 3000;
/** … and for this long: it will not come back by itself, it has to be opened again */
const LOST_MS = 12_000;
/** The screen is asked to stay on again this often, when the browser let it go */
const AWAKE_MS = 10_000;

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

/** Why the microphone is gone, without anybody having stopped it */
export type MicEnd = 'hidden' | 'lost';
/**
 * Why the microphone cannot be opened. unsupported: never in this browser; the others a person can put
 * right: blocked or dismissed in the browser, refused by the system, or no microphone (or one in use)
 */
export type MicProblem = 'blocked' | 'dismissed' | 'system' | 'missing';
export type MicFailure = MicProblem | 'unsupported';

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
type WakeLock = { release(): Promise<void>; addEventListener?(type: 'release', l: () => void): void };

async function openStream(): Promise<MediaStream> {
  const { mediaDevices } = navigator;
  const asked = performance.now();
  const refused = (err: unknown) =>
    ['NotAllowedError', 'SecurityError'].includes((err as { name?: string }).name ?? '');
  const why = async (err: unknown) => new MicError(await refusal(err, performance.now() - asked));
  try {
    return await mediaDevices.getUserMedia({ audio: MIC_WISHES });
  } catch (err) {
    if (refused(err)) throw await why(err);
    // A browser that does not take the wishes: any microphone, as it is
    try {
      return await mediaDevices.getUserMedia({ audio: true });
    } catch (again) {
      throw refused(again) ? await why(again) : new MicError('missing');
    }
  }
}

/**
 * The microphone of the quick lead page, listening until it is closed. The samples go through SpeechGate
 * in the page; only what someone close to the phone said comes out, through `clip`. It listens for hours:
 * nothing in it grows with time, and quiet does not end it.
 */
export class Microphone {
  stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private gate: SpeechGate | null = null;
  private timer = 0;
  private closed = false;
  private paused = false;
  private lastBlock = 0;
  private wakeLock: WakeLock | null = null;
  private askedAwake = 0;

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
    this.enable(false);
  }
  resume(): void {
    this.paused = false;
    this.gate?.reset();
    this.lastBlock = performance.now();
    this.enable(true);
  }
  /**
   * Whether the browser really lets the audio run. Opened without a tap (back on the page), an iPhone may
   * refuse until the screen is touched.
   */
  async running(ms = 1500): Promise<boolean> {
    const until = performance.now() + ms;
    while (this.ctx && !this.closed) {
      if (this.ctx.state === 'running') return true;
      if (performance.now() > until) return false;
      await new Promise((r) => window.setTimeout(r, 100));
    }
    return false;
  }
  /** Part of a name and number was said: the rest is waited for longer. */
  patient(on: boolean): void {
    if (this.gate) this.gate.patient = on;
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
    if (!this.wakeLock && performance.now() - this.askedAwake > AWAKE_MS) this.keepAwake();
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    if (this.paused) return;
    const silent = performance.now() - this.lastBlock;
    if (silent > LOST_MS) return this.stop('lost');
    const stalled = silent > STALLED_MS;
    this.on.view({
      speaking: gate.speaking,
      capturing: gate.capturing,
      hint: stalled ? 'dead' : gate.hint,
    });
  }

  private readonly hidden = (e: Event) => {
    if (e.type === 'pagehide' || document.visibilityState === 'hidden') this.stop('hidden');
  };

  private stop(why: MicEnd): void {
    if (this.closed) return;
    // Words that were being said are not lost
    if (!this.paused) this.gate?.finish();
    this.close();
    this.on.end(why);
  }

  /** The screen stays on while listening: when it goes dark, the phone takes the microphone away. */
  private keepAwake(): void {
    this.askedAwake = performance.now();
    void navigator.wakeLock
      ?.request('screen')
      .then((lock: WakeLock) => {
        if (this.closed) return lock.release();
        this.wakeLock = lock;
        // Let go by the browser (low battery, another window in front): asked for again in look()
        lock.addEventListener?.('release', () => {
          if (this.wakeLock === lock) this.wakeLock = null;
        });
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
