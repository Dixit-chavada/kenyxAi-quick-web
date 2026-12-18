import { z } from 'zod';
import { ProviderError } from '../errors.ts';
import { blob, providerFetch } from './http.ts';
import type { AudioInput, SpeechToTextProvider, TranscriptResult } from './types.ts';

function read<T>(provider: string, schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  throw new ProviderError(
    'permanent',
    `${provider} returned an unexpected response.`,
    `${provider}: ${parsed.error.message}`,
  );
}
// Browsers report codecs in the type ("audio/webm;codecs=opus"); providers want the bare type.
const bareType = (a: AudioInput) => a.mimeType.split(';')[0]!;

const openAiResponse = z.object({
  text: z.string(),
  languages: z.array(z.object({ code: z.string() })).optional(),
});

/** What recordings are, unless the request says otherwise */
const INTERVIEW =
  'A business interview in Gujarati, Hindi and English, often mixed. The interviewer asks for name, contact number, business name and business details, and says "Next Business Owner" between people.';

export class OpenAiStt implements SpeechToTextProvider {
  readonly name = 'openai';
  readonly maxSecondsPerRequest = 600;
  constructor(
    private readonly apiKey: string,
    readonly model = 'gpt-transcribe',
    private readonly languages: string[] = ['gu', 'hi', 'en'],
    private readonly baseUrl = 'https://api.openai.com/v1',
  ) {}

  async transcribe(input: AudioInput): Promise<TranscriptResult> {
    const form = new FormData();
    form.append('model', this.model);
    form.append('file', blob(input.data, bareType(input)), input.filename);
    form.append('prompt', input.about ?? INTERVIEW);
    // Said between the people of an interview; in anything else it could only be invented
    if (input.about === undefined) form.append('keywords[]', 'Next Business Owner');
    for (const l of this.languages) form.append('languages[]', l);
    const body = await providerFetch('OpenAI', `${this.baseUrl}/audio/transcriptions`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
    });
    const r = read('OpenAI', openAiResponse, body);
    return {
      text: r.text.trim(),
      language: r.languages?.map((l) => l.code).join(',') || null,
      parts: [],
      raw: body,
    };
  }
}
