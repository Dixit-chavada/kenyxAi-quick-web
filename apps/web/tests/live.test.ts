import { LIVE_CLOSE, LIVE_STOP, type LiveMessage } from '@kenyx/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../src/lib/api.ts';
import { LiveText, type Splice } from '../src/recorder/live-text.ts';
import { MeetingRecorder } from '../src/recorder/recorder.ts';
import { LiveStream, PcmFramer } from '../src/recorder/stream.ts';

const turn = (n: number, text: string) => ({
  turn: n,
  startMs: n * 5000,
  endMs: n * 5000 + 2000,
  text,
});

describe('text from transcription and from the operator', () => {
  let doc: LiveText;
  let shown: string;
  const partial = (n: number, text: string) => doc.apply(turn(n, text), false);
  const final = (n: number, text: string) => doc.apply(turn(n, text), true);
  const replace = (from: string, to: string) => {
    shown = doc.text.replace(from, to);
    doc.edit(shown);
  };
  beforeEach(() => {
    shown = '';
    doc = new LiveText('', (s: Splice) => {
      shown = shown.slice(0, s.at) + s.text + shown.slice(s.at + s.removed);
    });
  });
  // The text box receives single changes; it must always show exactly the same text.
  afterEach(() => expect(shown).toBe(doc.text));

  it('replaces partial text and confirms it exactly once', () => {
    partial(0, 'Hello');
    partial(0, 'Hello every');
    expect(doc.text).toBe('Hello every');
    final(0, 'Hello everyone.');
    final(0, 'Hello everyone.');
    partial(0, 'Hello late');
    expect(doc.text).toBe('Hello everyone.');
    partial(1, 'My business');
    final(1, 'My business name is Prime Engineering.');
    expect(doc.text).toBe('Hello everyone.\nMy business name is Prime Engineering.');
    expect(doc.pending).toBe(0);
  });

  it('keeps spoken order when later turns are finished first', () => {
    partial(0, 'one');
    partial(2, 'three');
    final(2, 'three.');
    final(1, 'two.');
    final(0, 'one.');
    expect(doc.text.split(/\s+/)).toEqual(['one.', 'two.', 'three.']);
    doc = new LiveText('');
    final(1, 'b.');
    final(0, 'a.');
    shown = doc.text;
    expect(doc.text).toBe('a.\nb.');
  });

  it('never takes back words when a finished text is empty or a turn is given up', () => {
    partial(0, 'heard this');
    final(0, '');
    partial(1, 'and this');
    doc.giveUp(1);
    expect(doc.text.split(/\s+/).join(' ')).toBe('heard this and this');
  });

  it('continues after an earlier transcript', () => {
    doc = new LiveText('Earlier.');
    final(0, 'New.');
    shown = doc.text;
    expect(doc.text).toBe('Earlier.\nNew.');
  });

  it('keeps a correction in finished text while more text arrives', () => {
    final(0, 'prime enginering makes gears.');
    partial(1, 'we are');
    replace('prime enginering', 'Prime Engineering');
    partial(1, 'we are in');
    final(1, 'We are in Rajkot.');
    expect(doc.text).toBe('Prime Engineering makes gears.\nWe are in Rajkot.');
  });

  it('keeps a correction inside a sentence that is still being spoken', () => {
    partial(0, 'prime enginering makes');
    replace('enginering', 'Engineering');
    partial(0, 'prime enginering makes gears and');
    expect(doc.text).toBe('prime Engineering makes gears and');
    final(0, 'Prime enginering makes gears and shafts.');
    expect(doc.text).toBe('prime Engineering makes gears and shafts.');
  });

  it('keeps a correction of the newest word and text typed at the end', () => {
    partial(0, 'call rahul');
    replace('rahul', 'Rahul Patel');
    partial(0, 'call rahul tomorrow');
    expect(doc.text).toBe('call Rahul Patel tomorrow');
    replace('tomorrow', 'tomorrow [note]');
    final(0, 'call rahul tomorrow morning');
    final(1, 'Next sentence.');
    expect(doc.text).toContain('call Rahul Patel tomorrow [note]');
    expect(doc.text.match(/tomorrow/g)).toHaveLength(1);
    expect(doc.text).toContain('morning');
    expect(doc.text.endsWith('Next sentence.')).toBe(true);
  });

  it('does not bring deleted text back', () => {
    final(0, 'Delete me.');
    partial(1, 'private words');
    replace('Delete me.\nprivate words', '');
    partial(1, 'private words then');
    final(1, 'private words then business');
    expect(doc.text).toBe('then business');
  });

  it('stands still while a word is being composed and catches up afterwards', () => {
    partial(0, 'one');
    doc.hold(true);
    partial(0, 'one two');
    final(1, 'three.');
    expect(doc.text).toBe('one');
    replace('one', 'one ક');
    doc.hold(false);
    expect(doc.text).toContain('one ક');
    expect(doc.text).toContain('three.');
  });

  it('does not repeat unfinished text after the server started over', () => {
    final(0, 'done.');
    partial(1, 'half a sent');
    doc.restart();
    expect(doc.text).toContain('half a sent');
    doc.apply({ ...turn(1, 'half a sentence'), turn: 7, startMs: 5100 }, false);
    doc.apply({ ...turn(1, 'Half a sentence.'), turn: 7, startMs: 5100 }, true);
    expect(doc.text).toBe('done.\nHalf a sentence.');
  });

  it('stays fast in a long meeting', () => {
    const began = performance.now();
    for (let i = 0; i < 2000; i++) {
      partial(i, 'some words that are');
      final(i, 'Some words that are said in a meeting.');
    }
    // The text box of this test is a string as well, so this covers both.
    expect(performance.now() - began).toBeLessThan(5000);
    expect(doc.text.split('\n')).toHaveLength(2000);
  });
});

describe('microphone frames', () => {
  it.each([24_000, 44_100, 48_000])('makes 24 kHz frames from %i Hz without losing time', (rate) => {
    const out: { ms: number; samples: number }[] = [];
    const framer = new PcmFramer(rate, (ms, pcm) => out.push({ ms, samples: pcm.length }));
    for (let i = 0; i < rate * 3; i += 2048)
      framer.push(new Float32Array(Math.min(2048, rate * 3 - i)).fill(0.5));
    framer.flush();
    expect(out[0]).toEqual({ ms: 0, samples: 2400 });
    out.slice(1).forEach((f, i) => expect(f.ms).toBe(out[i]!.ms + out[i]!.samples / 24));
    const end = out.at(-1)!.ms + out.at(-1)!.samples / 24;
    expect(Math.abs(end - 3000)).toBeLessThanOrEqual(1);
  });

  it('keeps its position in the recording after a pause of the computer', () => {
    const at: number[] = [];
    const framer = new PcmFramer(24_000, (ms) => at.push(ms));
    framer.push(new Float32Array(2400));
    framer.moveTo(9000.4);
    framer.push(new Float32Array(2400));
    framer.moveTo(5);
    framer.push(new Float32Array(2400));
    expect(at).toEqual([0, 9000, 9100]);
  });
});

class FakeSocket {
  static all: FakeSocket[] = [];
  bufferedAmount = 0;
  sent: (ArrayBuffer | string)[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(readonly url = '') {
    FakeSocket.all.push(this);
  }
  send(d: ArrayBuffer | string) {
    this.sent.push(d);
  }
  close() {}
  get positions() {
    return this.sent.filter((d) => typeof d !== 'string').map((d) => new DataView(d).getUint32(0, true));
  }
  say(m: LiveMessage) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  ready(resumeMs = 0, session = 'a') {
    this.say({ type: 'ready', session, resumeMs });
    this.say({ type: 'status', state: 'live' });
  }
}
const last = () => FakeSocket.all.at(-1)!;
beforeEach(() => {
  FakeSocket.all = [];
});

describe('connection', () => {
  const open = (keepMs?: number) => {
    const status: string[] = [];
    const gap = vi.fn();
    const stream = new LiveStream(
      'ws://x',
      { message: () => undefined, status: (s) => status.push(s), gap },
      { retryMs: 1, keepMs, open: (url) => new FakeSocket(url) as unknown as WebSocket },
    );
    const push = (from: number, to: number) => {
      for (let ms = from; ms < to; ms += 100) stream.push(ms, new Int16Array(2400));
    };
    return { stream, status, push, gap };
  };
  const reconnected = (n: number) => vi.waitFor(() => expect(FakeSocket.all).toHaveLength(n));

  it('repeats only what the server has not received after a reconnect', async () => {
    const { stream, status, push, gap } = open();
    push(0, 300);
    expect(last().sent).toHaveLength(0); // nothing before the server is ready
    last().ready();
    push(300, 1000);
    expect(last().positions).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800, 900]);
    last().say({ type: 'saved', ms: 500 });
    last().onclose!({ code: 1006 });
    push(1000, 1200);
    await reconnected(2);
    last().ready(800);
    expect(last().positions).toEqual([800, 900, 1000, 1100]);
    expect(status).toEqual(['connecting', 'live', 'reconnecting', 'live']);
    expect(gap).not.toHaveBeenCalled();
    stream.end();
  });

  it('keeps a bounded amount of audio and reports the gap once', () => {
    const { stream, push, gap } = open(1000);
    push(0, 5000);
    expect(gap).toHaveBeenCalledTimes(1);
    last().ready();
    expect(last().positions[0]).toBe(3900);
    stream.end();
  });

  it('stops trying when live text is not available', async () => {
    const { stream, status } = open();
    last().onclose!({ code: LIVE_CLOSE.unavailable });
    await new Promise((ok) => setTimeout(ok, 30));
    expect(FakeSocket.all).toHaveLength(1);
    expect(status).toEqual(['connecting', 'off']);
    await stream.finish(10_000); // returns at once
  });

  it('waits for the last text on stop, also through a reconnect, but not forever', async () => {
    const { stream, push } = open();
    last().ready();
    push(0, 200);
    let done = false;
    const finishing = stream.finish(5000).then(() => (done = true));
    expect(last().sent.at(-1)).toBe(LIVE_STOP);
    last().onclose!({ code: 1006 });
    await reconnected(2);
    expect(done).toBe(false);
    last().ready(100);
    expect(last().positions).toEqual([100]);
    expect(last().sent.at(-1)).toBe(LIVE_STOP);
    last().say({ type: 'finished' });
    await finishing;

    const other = open();
    last().ready();
    await other.stream.finish(20);
    expect(other.status.at(-1)).toBe('off');
  });
});

describe('recording with live text', () => {
  let port: {
    onmessage?: (e: { data: unknown }) => void;
    addEventListener: () => void;
    postMessage: (m: string) => void;
  };
  let media: { ondataavailable?: (e: { data: Blob }) => void; onstop?: () => void; state: string };
  let rec: MeetingRecorder;
  const order: string[] = [];
  const saveTranscript = vi.fn();

  beforeEach(async () => {
    order.length = 0;
    saveTranscript.mockReset().mockImplementation(async () => ({ revision: 1, sections: [] }));
    const track = { onended: null, stop: () => order.push('microphone off') };
    const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('AudioContext', function () {
      return {
        sampleRate: 24_000,
        state: 'running',
        createMediaStreamSource: () => ({ connect() {} }),
        audioWorklet: { addModule: async () => {} },
        close: async () => {},
      };
    });
    vi.stubGlobal('AudioWorkletNode', function () {
      port = {
        addEventListener: () => undefined,
        postMessage: () => port.onmessage!({ data: 'flushed' }),
      };
      return { port };
    });
    const FakeMedia = function () {
      media = {
        state: 'inactive',
        start: () => (media.state = 'recording'),
        stop: () => {
          media.state = 'inactive';
          queueMicrotask(() => {
            media.ondataavailable!({ data: new Blob(['x']) });
            media.onstop!();
          });
        },
      } as never;
      return media;
    };
    vi.stubGlobal('MediaRecorder', Object.assign(FakeMedia, { isTypeSupported: () => true }));
    const ok = (name: string) => async () => {
      order.push(name);
      return { ok: true };
    };
    const api = {
      startRecording: async () => ({ recordingId: 'r1', live: 'stream' }),
      liveUrl: () => 'ws://x/live',
      uploadPart: ok('upload'),
      stopRecording: ok('stop'),
      completeRecording: ok('complete'),
      saveTranscript,
    };
    rec = new MeetingRecorder(api as unknown as Api, 1);
    await rec.start({ sessionId: 's1', live: true, maxSeconds: 3600, text: '', revision: 0 });
  });
  afterEach(() => vi.unstubAllGlobals());

  const speak = (ms: number) => port.onmessage!({ data: new Float32Array(ms * 24).fill(0.2) });
  const state = () => rec.getState();

  it('shows growing text during recording and finishes the last words before handing over', async () => {
    last().ready();
    expect(state()).toMatchObject({ status: 'RECORDING', liveAvailable: true, liveStatus: 'live' });
    speak(250);
    expect(last().positions).toHaveLength(2);
    expect(rec.level).toBeGreaterThan(0.5);
    last().say({ type: 'partial', ...turn(0, 'Hello') });
    expect(state()).toMatchObject({ status: 'RECORDING', text: 'Hello', livePending: 1 });

    const stopping = rec.stop();
    await vi.waitFor(() => expect(last().sent.at(-1)).toBe(LIVE_STOP));
    expect(last().positions).toHaveLength(3); // the samples that did not fill a frame
    expect(order).toContain('microphone off');
    expect(order).not.toContain('stop');
    expect(state().status).toBe('STOPPING');
    last().say({ type: 'final', ...turn(0, 'Hello everyone.') });
    last().say({ type: 'finished' });
    await stopping;
    expect(state()).toMatchObject({
      status: 'TRANSCRIPTION_FINALIZATION',
      text: 'Hello everyone.',
      livePending: 0,
    });
    expect(order.slice(-2)).toEqual(['stop', 'complete']);
  });

  it('keeps recording and the text when the connection is lost for good', async () => {
    last().ready();
    last().say({ type: 'final', ...turn(0, 'Kept.') });
    last().onclose!({ code: LIVE_CLOSE.unavailable });
    expect(state()).toMatchObject({
      status: 'RECORDING',
      text: 'Kept.',
      liveAvailable: true,
      liveStatus: 'off',
    });
    await rec.stop();
    expect(state().status).toBe('TRANSCRIPTION_FINALIZATION');
  });

  it('says that live text is not available when it never started', () => {
    last().onclose!({ code: LIVE_CLOSE.unavailable });
    expect(state()).toMatchObject({ status: 'RECORDING', liveAvailable: false });
  });

  it('saves corrections together with text that arrives later', async () => {
    last().ready();
    last().say({ type: 'final', ...turn(0, 'prime enginering.') });
    rec.editText('Prime Engineering.');
    last().say({ type: 'final', ...turn(1, 'In Rajkot.') });
    await vi.waitFor(() =>
      expect(saveTranscript.mock.lastCall?.[1].text).toBe('Prime Engineering.\nIn Rajkot.'),
    );
  });

  it('writes into the text box without moving the cursor of the operator', () => {
    const box = document.createElement('textarea');
    const detach = rec.attachEditor(box)!;
    last().ready();
    last().say({ type: 'partial', ...turn(0, 'one two three') });
    expect(box.value).toBe('one two three');
    box.setSelectionRange(4, 7);
    last().say({ type: 'partial', ...turn(0, 'one two three four') });
    last().say({ type: 'final', ...turn(1, 'five.') });
    expect(box.value).toBe(state().text);
    expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe('two');

    box.dispatchEvent(new Event('compositionstart'));
    last().say({ type: 'final', ...turn(2, 'six.') });
    expect(box.value).not.toContain('six.');
    box.dispatchEvent(new Event('compositionend'));
    expect(box.value).toContain('six.');
    detach();
  });
});
