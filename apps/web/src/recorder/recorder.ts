import { LIVE_RATE, type ClientStatus, type LiveMessage } from '@kenyx/shared';
import { api as realApi, ApiError, type Api } from '../lib/api.ts';
import { ClipCutter, type Clip } from './clips.ts';
import { LiveText, type Splice } from './live-text.ts';
import { LiveStream, PcmFramer, type LiveStatus } from './stream.ts';
import { Surroundings } from './surroundings.ts';

const PART_MS = 5000;
/** A little longer than the server waits for the last texts */
const LAST_TEXT_MS = 13_000;
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

export type RecorderStatus = Extract<
  ClientStatus,
  | 'IDLE'
  | 'REQUESTING_MICROPHONE_PERMISSION'
  | 'RECORDING'
  | 'STOPPING'
  | 'FINALIZING_AUDIO'
  | 'TRANSCRIPTION_FINALIZATION'
  | 'MICROPHONE_PERMISSION_DENIED'
  | 'MICROPHONE_UNAVAILABLE'
  | 'RECORDING_FAILED'
  | 'AUDIO_UPLOAD_FAILED'
>;
export interface RecorderState {
  status: RecorderStatus;
  sessionId: string | null;
  startedAt: number | null;
  /** Audio parts recorded but not yet stored on the server */
  waitingParts: number;
  uploadTrouble: boolean;
  /** Earlier reviewed text, followed by live text in spoken order, including the operator's edits */
  text: string;
  textEdited: boolean;
  textSave: 'saved' | 'saving' | 'failed';
  livePending: number;
  /** Live passages that could not be recognised. The saved recording covers them after Stop. */
  liveLost: number;
  liveAvailable: boolean;
  /** The connection for text while people speak. Always "off" when short clips are used instead. */
  liveStatus: LiveStatus;
  microphoneLost: boolean;
  /** The voices are hardly louder than what is around them */
  noisy: boolean;
  /** Parts the server never received, after retrying */
  missingParts: number;
  error: unknown;
}
const INITIAL: RecorderState = {
  status: 'IDLE',
  sessionId: null,
  startedAt: null,
  waitingParts: 0,
  uploadTrouble: false,
  text: '',
  textEdited: false,
  textSave: 'saved',
  livePending: 0,
  liveLost: 0,
  liveAvailable: true,
  liveStatus: 'off',
  microphoneLost: false,
  noisy: false,
  missingParts: 0,
  error: null,
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function checksum(data: Blob): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const hash = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface StartOptions {
  sessionId: string;
  live: boolean;
  maxSeconds: number;
  /** The transcript this recording continues */
  text: string;
  revision: number;
}

/**
 * Records one meeting from one microphone. It lives outside React, so moving between
 * pages never interrupts a recording.
 *
 * The stream goes two ways: MediaRecorder produces the audio that is kept, and a tap feeds live
 * transcription. Where that is not set up, the tap produces short clips for text instead.
 */
export class MeetingRecorder {
  private state = INITIAL;
  private listeners = new Set<() => void>();
  /** Current loudness, 0 to 1. Read on every animation frame, so it is not part of the state. */
  level = 0;

  private media: MediaRecorder | null = null;
  private ended: Promise<void> = Promise.resolve();
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private cutter: ClipCutter | null = null;
  private tap: AudioWorkletNode | null = null;
  private live: LiveStream | null = null;
  private doc: LiveText | null = null;
  private liveSession = '';
  private spliceListeners = new Set<(s: Splice) => void>();
  private surroundings = new Surroundings();
  private recordedSince = 0;
  private limit: ReturnType<typeof setTimeout> | undefined;
  private wakeLock: { release(): Promise<void> } | null = null;

  private recordingId = '';
  private partCount = 0;
  private parts = new Map<number, Blob>();
  private uploading: Promise<void> | null = null;
  private clipCount = 0;
  private clips: { sequence: number; clip: Clip }[] = [];
  private clipWorkers = 0;
  private recognised = new Map<number, string>();
  private nextClip = 0;
  private revision = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private unsaved = false;

  constructor(
    private readonly api: Api = realApi,
    private readonly retryMs = 1000,
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getState = () => this.state;
  private set(patch: Partial<RecorderState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Recording now, or holding audio the server does not have yet. */
  get busy(): boolean {
    return (
      ['REQUESTING_MICROPHONE_PERMISSION', 'RECORDING', 'STOPPING', 'FINALIZING_AUDIO'].includes(
        this.state.status,
      ) || this.parts.size > 0
    );
  }

  async start({ sessionId, live, maxSeconds, text, revision }: StartOptions): Promise<void> {
    if (this.busy) return;
    this.set({
      ...INITIAL,
      sessionId,
      text,
      liveAvailable: live,
      status: 'REQUESTING_MICROPHONE_PERMISSION',
    });
    this.partCount = 0;
    this.clipCount = 0;
    this.clips = [];
    this.doc = null;
    this.liveSession = '';
    this.recognised.clear();
    this.nextClip = 0;
    this.revision = revision;
    this.unsaved = false;
    this.surroundings = new Surroundings();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      return this.set({ status: 'MICROPHONE_UNAVAILABLE' });
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      const name = (error as DOMException).name;
      const denied = name === 'NotAllowedError' || name === 'SecurityError';
      return this.set({ status: denied ? 'MICROPHONE_PERMISSION_DENIED' : 'MICROPHONE_UNAVAILABLE', error });
    }

    try {
      const mimeType = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
      const media = new MediaRecorder(this.stream, { mimeType, audioBitsPerSecond: 64_000 });
      const started = await this.api.startRecording(sessionId, media.mimeType || mimeType || '');
      const { recordingId } = started;
      const streaming = started.live === 'stream';
      if (started.live) this.set({ liveAvailable: started.live !== 'none' });
      this.recordingId = recordingId;
      this.media = media;
      media.ondataavailable = (e) => {
        if (!e.data.size) return;
        this.parts.set(this.partCount++, e.data);
        this.set({ waitingParts: this.parts.size });
        this.upload();
      };
      this.ended = new Promise((done) => {
        media.onstop = () => done();
      });
      media.onerror = () => void this.stop();
      this.stream.getAudioTracks()[0]!.onended = () => {
        this.set({ microphoneLost: true });
        void this.stop();
      };
      // Listening first, so that the first word is in the live text as well. It must not hold up recording.
      const listening = streaming ? this.streamLive(this.stream) : null;
      if (listening) await Promise.race([listening, wait(2000)]);
      media.start(PART_MS);
      this.recordedSince = performance.now();
      this.set({ status: 'RECORDING', startedAt: Date.now() });
      this.limit = setTimeout(() => void this.stop(), maxSeconds * 1000);
      if (!streaming) await this.listen(this.stream);
      this.wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
    } catch (error) {
      this.release();
      this.set({ status: 'RECORDING_FAILED', error });
    }
  }

  /** Live text and the level display. Both are extras: if they fail, recording goes on. */
  private async listen(stream: MediaStream): Promise<void> {
    try {
      this.audio = new AudioContext();
      const source = this.audio.createMediaStreamSource(stream);
      await this.audio.audioWorklet.addModule('/clip-worklet.js');
      const tap = new AudioWorkletNode(this.audio, 'clip-tap', { numberOfOutputs: 0 });
      const cutter = new ClipCutter(this.audio.sampleRate, (clip) => this.transcribe(clip));
      this.cutter = cutter;
      tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
        if (this.state.status !== 'RECORDING') return;
        this.hear(cutter.push(e.data), e.data.length / tap.context.sampleRate);
      };
      source.connect(tap);
    } catch {
      this.set({ liveAvailable: false });
    }
  }

  /** Text while people speak: a continuous stream to the API, and text back. */
  private async streamLive(stream: MediaStream): Promise<void> {
    const { sessionId, text } = this.state;
    this.doc = new LiveText(text, (s) => this.spliceListeners.forEach((l) => l(s)));
    try {
      let source: MediaStreamAudioSourceNode;
      try {
        this.audio = new AudioContext({ sampleRate: LIVE_RATE });
        source = this.audio.createMediaStreamSource(stream);
      } catch {
        // Some browsers do not resample a microphone.
        void this.audio?.close().catch(() => undefined);
        this.audio = new AudioContext();
        source = this.audio.createMediaStreamSource(stream);
      }
      const { audio, recordingId } = this;
      await audio.audioWorklet.addModule('/clip-worklet.js');
      if (this.audio !== audio) return;
      const url = this.api.liveUrl(sessionId!, recordingId, crypto.randomUUID());
      const live = new LiveStream(
        url,
        {
          message: (m) => this.receive(m),
          gap: () => this.set({ liveLost: this.state.liveLost + 1 }),
          status: (liveStatus) => {
            // Without any text there is nothing to keep on the screen.
            const gone = liveStatus === 'off' && this.state.status === 'RECORDING' && !this.state.text;
            this.set({ liveStatus, ...(gone && { liveAvailable: false }) });
          },
        },
        { retryMs: this.retryMs / 2 },
      );
      this.live = live;
      const framer = new PcmFramer(audio.sampleRate, (ms, pcm) => live.push(ms, pcm));
      // The position in the recording, also when the computer slept or listening began late.
      let anchored = false;
      audio.onstatechange = () => {
        if (audio.state === 'running') return;
        anchored = false;
        if (this.state.status === 'RECORDING') void audio.resume().catch(() => undefined);
      };
      const tap = new AudioWorkletNode(audio, 'clip-tap', { numberOfOutputs: 0 });
      this.tap = tap;
      tap.port.onmessage = (e: MessageEvent<Float32Array | 'flushed'>) => {
        if (e.data === 'flushed') return framer.flush();
        if (!['RECORDING', 'STOPPING'].includes(this.state.status)) return;
        if (!anchored) {
          const block = (e.data.length / audio.sampleRate) * 1000;
          framer.moveTo(performance.now() - this.recordedSince - block);
          anchored = true;
        }
        this.hear(framer.push(e.data), e.data.length / audio.sampleRate);
      };
      source.connect(tap);
    } catch {
      this.live?.end();
      this.set({ liveAvailable: false });
    }
  }

  /** Loudness for the display, and whether to ask for the phone to be held closer. The sound is not touched. */
  private hear(loudness: number, seconds: number): void {
    this.level = Math.min(1, loudness * 6);
    const noisy = this.surroundings.push(loudness, seconds * 1000);
    if (noisy !== this.state.noisy && this.state.status === 'RECORDING') this.set({ noisy });
  }

  private receive(m: LiveMessage): void {
    const { doc } = this;
    if (!doc) return;
    if (m.type === 'ready') {
      if (this.liveSession && this.liveSession !== m.session) doc.restart();
      this.liveSession = m.session;
      return;
    }
    if (m.type === 'partial' || m.type === 'final') doc.apply(m, m.type === 'final');
    if (m.type === 'lost') {
      doc.giveUp(m.turn);
      this.set({ liveLost: this.state.liveLost + 1 });
    }
    this.showText();
    if (m.type === 'final' && this.state.textEdited) {
      this.unsaved = true;
      this.scheduleSave();
    }
  }

  private showText(): void {
    if (this.doc) this.set({ text: this.doc.text, livePending: this.doc.pending });
  }

  /**
   * Connects the text box that shows the live text: `ref={recorder.attachEditor}`. New words go
   * straight into it, so the cursor, the selection and the scroll position of somebody who is
   * correcting the text stay where they are.
   */
  attachEditor = (box: HTMLTextAreaElement | null): (() => void) | undefined => {
    if (!box) return undefined;
    const write = ({ at, removed, text }: Splice) => {
      const following = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      const top = box.scrollTop;
      box.setRangeText(text, at, at + removed, 'preserve');
      box.scrollTop = following ? box.scrollHeight : top;
    };
    const hold = (held: boolean) => () => {
      this.doc?.hold(held);
      this.showText();
    };
    const composing = hold(true);
    const composed = hold(false);
    this.spliceListeners.add(write);
    box.addEventListener('compositionstart', composing);
    box.addEventListener('compositionend', composed);
    box.addEventListener('blur', composed);
    return () => {
      this.spliceListeners.delete(write);
      box.removeEventListener('compositionstart', composing);
      box.removeEventListener('compositionend', composed);
      box.removeEventListener('blur', composed);
      composed();
    };
  };

  /** Sends the last words and waits a bounded time for their text. */
  private async finishLive(): Promise<void> {
    const { live, tap } = this;
    if (!live) return;
    if (tap) {
      const flushed = new Promise((ok) =>
        tap.port.addEventListener('message', (e) => e.data === 'flushed' && ok(0)),
      );
      tap.port.postMessage('flush');
      await Promise.race([flushed, wait(200)]);
    }
    this.stopListening();
    await live.finish(LAST_TEXT_MS);
    this.doc?.hold(false);
    this.showText();
    this.set({ livePending: 0 });
  }

  async stop(): Promise<void> {
    if (this.state.status !== 'RECORDING' || !this.media) return;
    this.set({ status: 'STOPPING' });
    const media = this.media;
    // A lost microphone stops the recorder by itself, but its last audio still arrives first.
    if (media.state !== 'inactive') media.stop();
    await this.ended;
    this.cutter?.flush();
    const { live } = this;
    if (live) await this.finishLive();
    this.release();
    await this.finish();
  }

  /** Sends what is left and hands the recording over. Also used for "try again". */
  async finish(acceptMissing = false): Promise<void> {
    const { sessionId } = this.state;
    if (!sessionId) return;
    this.set({ status: 'FINALIZING_AUDIO', error: null });
    try {
      await this.untilSent(() => this.api.stopRecording(sessionId));
      if (!acceptMissing) {
        this.upload();
        while (this.uploading) await this.uploading;
        if (this.parts.size) throw new ApiError(0, 'OFFLINE', 'Some audio could not be uploaded.');
      }
      // Edited text is kept after the final pass, so it needs the last live words too.
      if (this.state.textEdited) {
        for (let i = 0; i < 100 && this.state.livePending > 0; i++) await wait(this.retryMs / 5);
        await this.saveText();
      }
      await this.untilSent(() =>
        this.api.completeRecording(sessionId, {
          recordingId: this.recordingId,
          expectedParts: this.partCount,
          acceptMissing,
        }),
      );
      this.parts.clear();
      this.set({ status: 'TRANSCRIPTION_FINALIZATION', waitingParts: 0, missingParts: 0 });
    } catch (error) {
      this.set({ status: 'AUDIO_UPLOAD_FAILED', error, missingParts: this.parts.size });
    }
  }

  /** The operator corrects live text while the meeting goes on. */
  editText(text: string): void {
    this.unsaved = true;
    this.doc?.edit(text);
    this.set({ text, textEdited: true });
    this.scheduleSave();
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveText(), this.retryMs * 1.5);
  }

  private async saveText(): Promise<void> {
    clearTimeout(this.saveTimer);
    while (this.saving) await this.saving;
    if (!this.unsaved) return;
    this.unsaved = false;
    this.set({ textSave: 'saving' });
    const edit = { revision: this.revision, text: this.state.text, sections: [] };
    this.saving = this.api.saveTranscript(this.state.sessionId!, edit).then(
      (saved) => {
        this.revision = saved.revision;
        this.saving = null;
        this.set({ textSave: 'saved' });
      },
      () => {
        this.unsaved = true;
        this.saving = null;
        this.set({ textSave: 'failed' });
        if (this.state.status === 'RECORDING') setTimeout(() => this.scheduleSave(), this.retryMs * 3);
      },
    );
    await this.saving;
  }

  /** Back to a clean state once the meeting page has taken over. */
  reset(): void {
    if (!this.busy) this.set(INITIAL);
  }

  /**
   * Throws the recording away at once: the microphone goes off, and nothing more is uploaded or saved.
   * The server is told separately (`api.cancelMeeting`).
   */
  cancel(): void {
    clearTimeout(this.saveTimer);
    this.unsaved = false;
    const media = this.media;
    if (media) {
      media.ondataavailable = null;
      media.onerror = null;
      if (media.state !== 'inactive') media.stop();
    }
    this.release();
    this.parts.clear();
    this.set(INITIAL);
  }

  /** Gives up on audio that could not be sent. */
  discard(): void {
    this.parts.clear();
    this.set(INITIAL);
  }

  /** Switches the microphone off. Waiting for the last text must not keep it on. */
  private stopListening(): void {
    this.stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    if (this.audio) this.audio.onstatechange = null;
    void this.audio?.close().catch(() => undefined);
    this.stream = this.audio = this.tap = null;
    this.level = 0;
  }

  private release(): void {
    clearTimeout(this.limit);
    this.stopListening();
    this.live?.end();
    void this.wakeLock?.release().catch(() => undefined);
    this.media = this.cutter = this.wakeLock = this.live = null;
  }

  private async untilSent(send: () => Promise<unknown>): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await send();
        return;
      } catch (err) {
        if (!(err instanceof ApiError && err.temporary) || attempt >= 5) throw err;
        await wait(this.retryMs * attempt);
      }
    }
  }

  private upload(): void {
    this.uploading ??= this.uploadParts().finally(() => {
      this.uploading = null;
    });
  }

  /** Sends parts in order. While recording it keeps trying, because the network may return. */
  private async uploadParts(): Promise<void> {
    let failures = 0;
    for (;;) {
      const next = this.parts.entries().next().value;
      if (!next) return;
      const [sequence, data] = next;
      try {
        const sum = await checksum(data);
        // Thrown away in the meantime (a cancelled recording): nothing more is sent.
        if (!this.parts.has(sequence)) return;
        await this.api.uploadPart(this.state.sessionId!, this.recordingId, sequence, data, sum);
        this.parts.delete(sequence);
        failures = 0;
        this.set({ waitingParts: this.parts.size, uploadTrouble: false });
      } catch (err) {
        failures++;
        this.set({ uploadTrouble: true });
        const refused = err instanceof ApiError && !err.temporary;
        if (refused && this.state.status === 'RECORDING') {
          // For example the size limit: finish with what is already stored.
          void this.stop();
          return;
        }
        if (refused || (this.state.status !== 'RECORDING' && failures >= 6)) return;
        await wait(Math.min(10_000, this.retryMs * failures));
      }
    }
  }

  private transcribe(clip: Clip): void {
    if (!this.state.liveAvailable) return;
    this.clips.push({ sequence: this.clipCount++, clip });
    this.set({ livePending: this.state.livePending + 1 });
    if (this.clipWorkers < 2) void this.sendClips();
  }

  /** Adds clips in spoken order, even when a later one was recognised first. */
  private withRecognised(): string {
    let { text } = this.state;
    for (;;) {
      const next = this.recognised.get(this.nextClip);
      if (next === undefined) return text;
      this.recognised.delete(this.nextClip++);
      if (next) text = text.trim() ? `${text.trimEnd()} ${next}` : next;
    }
  }

  private async sendClips(): Promise<void> {
    this.clipWorkers++;
    const { recordingId } = this;
    const sessionId = this.state.sessionId!;
    for (let job = this.clips.shift(); job; job = this.clips.shift()) {
      const { sequence, clip } = job;
      let text: string | null = null;
      for (let attempt = 1; attempt <= 3 && text === null; attempt++) {
        try {
          const q = { recordingId, sequence, startMs: clip.startMs, endMs: clip.endMs };
          text = (await this.api.liveSegment(sessionId, q, clip.wav)).text;
        } catch (err) {
          if (err instanceof ApiError && err.code === 'STT_NOT_CONFIGURED')
            this.set({ liveAvailable: false });
          if (!(err instanceof ApiError && err.temporary) || this.state.status !== 'RECORDING') break;
          await wait(this.retryMs * attempt);
        }
      }
      if (recordingId !== this.recordingId) break;
      this.recognised.set(sequence, text ?? '');
      this.set({
        text: this.withRecognised(),
        livePending: Math.max(0, this.state.livePending - 1),
        liveLost: this.state.liveLost + (text === null ? 1 : 0),
      });
      if (this.state.textEdited && text) {
        this.unsaved = true;
        this.scheduleSave();
      }
    }
    this.clipWorkers--;
  }
}

export const recorder = new MeetingRecorder();
