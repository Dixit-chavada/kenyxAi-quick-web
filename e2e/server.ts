// The real application for browser tests: real server, queue, database, audio handling and
// renderer. Only the paid external providers are replaced by scripted ones.
// With `without-speech` the server has no speech service, like a new installation.
import { resolve } from 'node:path';
import { FakeStt, GUJARATI_OWNER, harness, OWNER_2, transient } from '../apps/api/tests/helpers.ts';
import { buildServer } from '../apps/api/src/server.ts';
import { Worker } from '../apps/api/src/pipeline/worker.ts';
import { OpenAiLive } from '../apps/api/src/providers/live.ts';
import type { AudioInput } from '../apps/api/src/providers/types.ts';
import { FakeRealtime } from '../apps/api/tests/fake-realtime.ts';

class ScriptedStt extends FakeStt {
  override async transcribe(input: AudioInput) {
    this.text = input.filename.startsWith('lead.')
      ? // A quick lead said at the stall
        'Maru naam Ramesh Patel chhe, mobile number nav aath saat chha paanch chaar tran be ek shunya'
      : input.mimeType === 'audio/wav'
        ? 'provisional words'
        : `${GUJARATI_OWNER}\nNext Business Owner.\n${OWNER_2}`;
    return super.transcribe(input);
  }
}

// With E2E_LIVE, live transcription runs against a local stand-in for OpenAI that turns every
// beep of Chromium's fake microphone into the next word of a sentence.
const LIVE = !!process.env.E2E_LIVE;
const bare = process.argv.includes('without-speech');
const PORT = LIVE ? 8191 : bare ? 8192 : 8190;
let live: OpenAiLive | undefined;
if (LIVE) {
  const fake = await FakeRealtime.start();
  fake.script = 'Hello everyone. My business name is Prime Engineering. We make CNC machines.'.split(' ');
  live = new OpenAiLive('sk-e2e-not-a-key', undefined, undefined, undefined, fake.url);
}
const h = await harness(
  // Each test signs up its own organization: sign-up is on here, explicitly (it is off by default).
  { APP_BASE_URL: `http://127.0.0.1:${PORT}`, PORT: String(PORT), ALLOW_SIGNUP: 'true' },
  { stt: bare ? null : new ScriptedStt(), ...(live && { live }) },
);
// The AI answers take a moment, as real ones do, so the steps of a run can be seen on screen;
// the second owner's take longer, so that one website is ready while the other is still made.
h.text.intercept = (task, user) =>
  new Promise((done, fail) =>
    setTimeout(
      // A business of this name never gets a website (edit-text.spec.ts).
      () => (task.startsWith('website') && user.includes('Breakdown') ? fail(transient()) : done(undefined)),
      user.includes('ABC') ? 4000 : 1500,
    ),
  );
const app = await buildServer(h.ctx, { webRoot: resolve('apps/web/dist'), logger: false });
new Worker(h.ctx, { retryBaseMs: 100 }).start();
await app.listen({ port: PORT, host: '127.0.0.1' });
console.log('ready');
