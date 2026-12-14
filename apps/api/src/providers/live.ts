import { LIVE_RATE } from '@kenyx/shared';
import WebSocket from 'ws';
import { z } from 'zod';
import type { LiveConnection, LiveHandlers, LiveTranscriptionProvider } from './types.ts';

// OpenAI Realtime transcription.
// https://developers.openai.com/api/docs/guides/realtime-transcription
// The model has no voice activity detection: the caller commits each turn. Text of a turn arrives
// while it is being spoken; finished texts of different turns may arrive out of order.

const READY_MS = 15_000;
const PING_MS = 20_000;

const TRANSCRIPTION = 'conversation.item.input_audio_transcription';
const event = z.object({
  type: z.string(),
  item_id: z.string().optional(),
  delta: z.string().optional(),
  transcript: z.string().optional(),
  error: z
    .object({ type: z.string().nullish(), code: z.string().nullish(), event_id: z.string().nullish() })
    .optional(),
});

/** Codes and types are short identifiers. Messages are left out: they can quote keys or input. */
const reasonOf = (e: z.infer<typeof event>['error']) =>
  [e?.type, e?.code].filter(Boolean).join('/').slice(0, 100) || 'unknown';

export type LiveDelay = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export class OpenAiLive implements LiveTranscriptionProvider {
  readonly name = 'openai';
  // A Realtime session may last 60 minutes.
  readonly renewAfterMs = 50 * 60_000;
  constructor(
    private readonly apiKey: string,
    readonly model = 'gpt-live-transcribe',
    private readonly languages: string[] = ['gu', 'hi', 'en'],
    private readonly delay?: LiveDelay,
    private readonly url = 'wss://api.openai.com/v1/realtime?intent=transcription',
  ) {}

  private sessionUpdate(hints: boolean): string {
    return JSON.stringify({
      type: 'session.update',
      session: {
        type: 'transcription',
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: LIVE_RATE },
            transcription: {
              model: this.model,
              ...(hints && {
                prompt:
                  'A business interview in Gujarati, Hindi and English, often mixed. The interviewer asks for name, contact number, business name and business details, and says "Next Business Owner" between people. English words and business terms are written in English letters.',
                keywords: ['Next Business Owner'],
                languages: this.languages,
                ...(this.delay && { delay: this.delay }),
              }),
            },
            turn_detection: null,
          },
        },
      },
    });
  }

  connect(on: LiveHandlers, safetyId: string): LiveConnection {
    const ws = new WebSocket(this.url, {
      headers: { Authorization: `Bearer ${this.apiKey}`, 'OpenAI-Safety-Identifier': safetyId },
      handshakeTimeout: READY_MS,
      maxPayload: 4 * 1024 * 1024,
      perMessageDeflate: false,
    });
    let ready = false;
    let hints = true;
    let alive = true;
    let closed = false;
    const end = (permanent: boolean, reason: string) => {
      if (closed) return;
      closed = true;
      clearTimeout(readyTimer);
      clearInterval(ping);
      ws.terminate();
      on.closed(permanent, reason);
    };
    const readyTimer = setTimeout(() => end(false, 'session was not ready in time'), READY_MS);
    const ping = setInterval(() => {
      if (!alive) return end(false, 'connection went silent');
      alive = false;
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }, PING_MS);

    ws.on('open', () => ws.send(this.sessionUpdate(true)));
    ws.on('pong', () => (alive = true));
    ws.on('error', () => end(false, 'network error'));
    ws.on('close', (code) => end(false, `closed with ${code}`));
    ws.on('unexpected-response', (_req, res) => {
      const status = res.statusCode ?? 0;
      res.resume();
      end([400, 401, 403, 404].includes(status), `HTTP ${status}`);
    });
    ws.on('message', (data) => {
      if (closed) return;
      alive = true;
      let e: z.infer<typeof event>;
      try {
        e = event.parse(JSON.parse((data as Buffer).toString('utf8')));
      } catch {
        return;
      }
      switch (e.type) {
        case 'session.updated':
          if (ready) return;
          ready = true;
          clearTimeout(readyTimer);
          return on.ready();
        case 'input_audio_buffer.committed':
          return e.item_id ? on.committed(e.item_id) : undefined;
        case `${TRANSCRIPTION}.delta`:
          return e.item_id && e.delta ? on.delta(e.item_id, e.delta) : undefined;
        case `${TRANSCRIPTION}.completed`:
          return e.item_id ? on.completed(e.item_id, e.transcript ?? '') : undefined;
        case `${TRANSCRIPTION}.failed`:
          return e.item_id ? on.failed(e.item_id, null, reasonOf(e.error)) : undefined;
        case 'error': {
          const reason = reasonOf(e.error);
          if (ready) return on.failed(null, e.error?.event_id ?? null, reason);
          // A language code or hint the model does not know must not cost the whole live text.
          if (hints && e.error?.type === 'invalid_request_error') {
            hints = false;
            on.warn(`session hints refused: ${reason}`);
            return ws.send(this.sessionUpdate(false));
          }
          return end(e.error?.type !== 'server_error', reason);
        }
      }
    });

    const send = (message: object) => {
      if (!closed && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    };
    return {
      append: (pcm) => send({ type: 'input_audio_buffer.append', audio: pcm.toString('base64') }),
      commit: (ref) => send({ type: 'input_audio_buffer.commit', event_id: ref }),
      waitingBytes: () => ws.bufferedAmount,
      close: () => {
        if (closed) return;
        closed = true;
        clearTimeout(readyTimer);
        clearInterval(ping);
        // A connection still being opened cannot say goodbye.
        if (ws.readyState === WebSocket.OPEN) ws.close(1000);
        else ws.terminate();
      },
    };
  }
}
