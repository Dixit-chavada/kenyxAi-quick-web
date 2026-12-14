import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type Api } from '../src/lib/api.ts';
import { ClipCutter, CLIP_RATE, type Clip } from '../src/recorder/clips.ts';
import { MeetingRecorder } from '../src/recorder/recorder.ts';

class FakeTrack {
  onended: (() => void) | null = null;
  stop = vi.fn();
}
class FakeMediaRecorder {
  static last: FakeMediaRecorder;
  static isTypeSupported = (m: string) => m === 'audio/mp4';
  state = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_s: unknown, o: { mimeType?: string }) {
    this.mimeType = o.mimeType ?? '';
    FakeMediaRecorder.last = this;
  }
  start() {
    this.state = 'recording';
  }
  data(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => {
      this.data('last');
      this.onstop?.();
    });
  }
}

const offline = () => new ApiError(0, 'OFFLINE', 'x');
let track: FakeTrack;
let getUserMedia: ReturnType<typeof vi.fn>;
let api: {
  [
    K in
      | 'startRecording'
      | 'uploadPart'
      | 'liveSegment'
      | 'stopRecording'
      | 'completeRecording'
      | 'saveTranscript'
  ]: ReturnType<typeof vi.fn>;
};
let rec: MeetingRecorder;
const options = { sessionId: 's1', live: true, maxSeconds: 3600, text: '', revision: 0 };
const status = () => rec.getState().status;

beforeEach(() => {
  track = new FakeTrack();
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }));
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  api = {
    startRecording: vi.fn(async () => ({ recordingId: 'r1' })),
    uploadPart: vi.fn(async () => ({ ok: true })),
    liveSegment: vi.fn(async () => ({ text: 'hi' })),
    stopRecording: vi.fn(async () => ({ ok: true })),
    completeRecording: vi.fn(async () => ({ ok: true })),
    saveTranscript: vi.fn(async () => ({ revision: 1, sections: [] })),
  };
  rec = new MeetingRecorder(api as unknown as Api, 1);
});
afterEach(() => vi.unstubAllGlobals());

describe('microphone', () => {
  it('asks only when started, and starts once even when pressed twice', async () => {
    expect(getUserMedia).not.toHaveBeenCalled();
    const first = rec.start(options);
    await rec.start(options);
    await first;
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(status()).toBe('RECORDING');
    expect(api.startRecording).toHaveBeenCalledWith('s1', 'audio/mp4');
  });

  it.each([
    ['NotAllowedError', 'MICROPHONE_PERMISSION_DENIED'],
    ['NotFoundError', 'MICROPHONE_UNAVAILABLE'],
    ['NotReadableError', 'MICROPHONE_UNAVAILABLE'],
  ])('reports %s as %s and can be tried again', async (name, expected) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('x', name));
    await rec.start(options);
    expect(status()).toBe(expected);
    expect(api.startRecording).not.toHaveBeenCalled();
    await rec.start(options);
    expect(status()).toBe('RECORDING');
  });

  it('reports a browser without recording support', async () => {
    vi.stubGlobal('navigator', {});
    await rec.start(options);
    expect(status()).toBe('MICROPHONE_UNAVAILABLE');
  });

  it('releases the microphone when the server refuses to start', async () => {
    api.startRecording.mockRejectedValueOnce(new ApiError(409, 'INVALID_STATE', 'x'));
    await rec.start(options);
    expect(status()).toBe('RECORDING_FAILED');
    expect(track.stop).toHaveBeenCalled();
  });
});

describe('cancelling', () => {
  it('switches the microphone off at once and sends nothing more', async () => {
    await rec.start(options);
    FakeMediaRecorder.last.data('first');
    await new Promise((r) => setTimeout(r, 5));
    const sentBefore = api.uploadPart.mock.calls.length;
    rec.cancel();
    await new Promise((r) => setTimeout(r, 20));
    expect(track.stop).toHaveBeenCalled();
    expect(status()).toBe('IDLE');
    expect(rec.getState().text).toBe('');
    expect(rec.busy).toBe(false);
    // The last piece the browser hands over after stopping is not uploaded, and nothing is completed.
    expect(api.uploadPart.mock.calls.length).toBe(sentBefore);
    expect(api.stopRecording).not.toHaveBeenCalled();
    expect(api.completeRecording).not.toHaveBeenCalled();
  });
});

describe('saving audio', () => {
  it('stops once, releases the microphone and hands over every part in order', async () => {
    await rec.start(options);
    FakeMediaRecorder.last.data('one');
    FakeMediaRecorder.last.data('two');
    await Promise.all([rec.stop(), rec.stop()]);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(api.uploadPart.mock.calls.map((c) => c[2])).toEqual([0, 1, 2]);
    expect(api.stopRecording).toHaveBeenCalledTimes(1);
    expect(api.completeRecording).toHaveBeenCalledWith('s1', {
      recordingId: 'r1',
      expectedParts: 3,
      acceptMissing: false,
    });
    expect(status()).toBe('TRANSCRIPTION_FINALIZATION');
    expect(rec.busy).toBe(false);
  });

  it('keeps audio through an outage and resends the same part', async () => {
    api.uploadPart.mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline());
    let troubled = false;
    rec.subscribe(() => (troubled ||= rec.getState().uploadTrouble));
    await rec.start(options);
    FakeMediaRecorder.last.data('one');
    await vi.waitFor(() => expect(rec.getState().waitingParts).toBe(0));
    expect(troubled).toBe(true);
    expect(rec.getState().uploadTrouble).toBe(false);
    expect(api.uploadPart.mock.calls.map((c) => c[2])).toEqual([0, 0, 0]);
    expect(status()).toBe('RECORDING');
  });

  it('offers another try, or continuing without the lost parts, when uploading fails', async () => {
    await rec.start(options);
    api.uploadPart.mockRejectedValue(offline());
    await rec.stop();
    expect(rec.getState()).toMatchObject({ status: 'AUDIO_UPLOAD_FAILED', missingParts: 1 });
    expect(rec.busy).toBe(true);
    api.uploadPart.mockResolvedValue({ ok: true });
    await rec.finish();
    expect(status()).toBe('TRANSCRIPTION_FINALIZATION');

    await rec.start(options);
    api.uploadPart.mockRejectedValue(offline());
    await rec.stop();
    await rec.finish(true);
    expect(api.completeRecording).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({ acceptMissing: true }),
    );
  });

  it('saves what was recorded when the microphone disappears', async () => {
    await rec.start(options);
    const media = FakeMediaRecorder.last;
    media.state = 'inactive';
    track.onended!();
    media.data('tail');
    media.onstop!();
    await vi.waitFor(() => expect(status()).toBe('TRANSCRIPTION_FINALIZATION'));
    expect(rec.getState().microphoneLost).toBe(true);
    expect(api.uploadPart).toHaveBeenCalledTimes(1);
  });

  it('keeps recording when live text is not available', async () => {
    await rec.start(options); // jsdom has no AudioContext
    expect(rec.getState()).toMatchObject({ status: 'RECORDING', liveAvailable: false });
  });
});

describe('live text', () => {
  const transcribe = (n: number) =>
    (rec as unknown as { transcribe(c: Clip): void }).transcribe({
      startMs: n,
      endMs: n + 1,
      wav: new Blob(),
    });
  const listening = async (o = {}) => {
    const context = {
      sampleRate: 48_000,
      createMediaStreamSource: () => ({ connect() {} }),
      close: async () => {},
    };
    vi.stubGlobal('AudioContext', function () {
      return { ...context, audioWorklet: { addModule: async () => {} } };
    });
    vi.stubGlobal('AudioWorkletNode', function () {
      return { port: {} };
    });
    await rec.start({ ...options, ...o });
  };

  it('adds clips in spoken order, once each, after earlier text', async () => {
    let first!: (v: { text: string }) => void;
    api.liveSegment
      .mockImplementationOnce(() => new Promise((ok) => (first = ok)))
      .mockResolvedValueOnce({ text: 'two' })
      .mockRejectedValueOnce(new ApiError(400, 'X', 'x'))
      .mockResolvedValueOnce({ text: 'four' });
    await listening({ text: 'Earlier.' });
    [0, 1, 2, 3].forEach(transcribe);
    await vi.waitFor(() => expect(rec.getState().livePending).toBe(1));
    expect(rec.getState().text).toBe('Earlier.');
    first({ text: 'one' });
    await vi.waitFor(() => expect(rec.getState().text).toBe('Earlier. one two four'));
    expect(rec.getState().liveLost).toBe(1);
  });

  it('keeps and saves corrections while more text arrives', async () => {
    let revision = 0;
    api.saveTranscript = vi.fn(async () => ({ revision: ++revision, sections: [] }));
    api.liveSegment
      .mockResolvedValueOnce({ text: 'prime enginering' })
      .mockResolvedValueOnce({ text: 'in Rajkot' });
    await listening();
    transcribe(0);
    await vi.waitFor(() => expect(rec.getState().text).toBe('prime enginering'));
    rec.editText('Prime Engineering');
    transcribe(1);
    await vi.waitFor(() => expect(rec.getState().text).toBe('Prime Engineering in Rajkot'));
    await rec.stop();
    expect(api.saveTranscript.mock.lastCall![1].text).toBe('Prime Engineering in Rajkot');
    expect(api.saveTranscript.mock.calls.map((c) => c[1].revision)).toEqual(
      api.saveTranscript.mock.calls.map((_, i) => i),
    );
  });
});

describe('live clips', () => {
  const tone = (seconds: number, rate: number, volume = 0.3) =>
    Float32Array.from(
      { length: seconds * rate },
      (_, i) => volume * Math.sin((2 * Math.PI * 300 * i) / rate),
    );
  const feed = (cutter: ClipCutter, samples: Float32Array) => {
    for (let i = 0; i < samples.length; i += 2048) cutter.push(samples.slice(i, i + 2048));
  };

  it.each([44_100, 48_000, 16_000])('cuts at a pause at %i Hz without losing time', (rate) => {
    const clips: Clip[] = [];
    const cutter = new ClipCutter(rate, (c) => clips.push(c));
    feed(cutter, tone(7, rate));
    feed(cutter, new Float32Array(rate));
    feed(cutter, tone(3, rate));
    cutter.flush();
    expect(clips).toHaveLength(2);
    expect(clips[0]!.startMs).toBe(0);
    expect(clips[0]!.endMs).toBeGreaterThan(7000);
    expect(clips[1]!.startMs).toBe(clips[0]!.endMs);
    expect(Math.abs(clips[1]!.endMs - 11_000)).toBeLessThan(20);
  });

  it('drops silence and limits the length of uninterrupted speech', async () => {
    const clips: Clip[] = [];
    const cutter = new ClipCutter(CLIP_RATE, (c) => clips.push(c));
    feed(cutter, new Float32Array(20 * CLIP_RATE));
    expect(clips).toHaveLength(0);
    feed(cutter, tone(30, CLIP_RATE));
    expect(clips.length).toBeGreaterThanOrEqual(2);
    expect(clips.every((c) => c.endMs - c.startMs < 15_000)).toBe(true);
    const bytes = new Uint8Array(await clips[0]!.wav.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('RIFF');
  });
});
