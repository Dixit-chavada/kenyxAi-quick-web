import { z } from 'zod';
import type { AspectRatio } from '@kenyx/shared';
import { ProviderError } from '../errors.ts';
import { providerFetch } from './http.ts';
import type { ImageGenerationInput, ImageGenerationProvider } from './types.ts';

const OPENAI_SIZES: Record<AspectRatio, string> = {
  '16:9': '1536x864',
  '4:3': '1280x960',
  '1:1': '1024x1024',
  '3:4': '960x1280',
};
const openAiResponse = z.object({ data: z.array(z.object({ b64_json: z.string() })).min(1) });

const unexpected = (provider: string, why: string) =>
  new ProviderError('permanent', `${provider} did not return an image.`, `${provider}: ${why}`);

export class OpenAiImage implements ImageGenerationProvider {
  readonly name = 'openai';
  constructor(
    private readonly apiKey: string,
    readonly model = 'gpt-image-2.6-flare',
    private readonly baseUrl = 'https://api.openai.com/v1',
  ) {}

  async generateImage({ prompt, aspectRatio }: ImageGenerationInput): Promise<{ data: Buffer }> {
    const body = await providerFetch(
      'OpenAI Images',
      `${this.baseUrl}/images/generations`,
      {
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt,
          size: OPENAI_SIZES[aspectRatio],
          quality: 'high',
          output_format: 'webp',
          n: 1,
        }),
      },
      300_000,
    );
    const parsed = openAiResponse.safeParse(body);
    if (!parsed.success) throw unexpected('OpenAI Images', parsed.error.message);
    return { data: Buffer.from(parsed.data.data[0]!.b64_json, 'base64') };
  }
}

const geminiResponse = z.object({
  steps: z.array(
    z.looseObject({
      type: z.string(),
      content: z.array(z.looseObject({ type: z.string(), data: z.string().optional() })).optional(),
    }),
  ),
});

export class GeminiImage implements ImageGenerationProvider {
  readonly name = 'gemini';
  constructor(
    private readonly apiKey: string,
    readonly model = 'gemini-nano-banana-3',
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta',
  ) {}

  async generateImage({ prompt, aspectRatio }: ImageGenerationInput): Promise<{ data: Buffer }> {
    const body = await providerFetch(
      'Gemini',
      `${this.baseUrl}/interactions`,
      {
        headers: {
          'x-goog-api-key': this.apiKey,
          'Content-Type': 'application/json',
          'Api-Revision': '2026-05-20',
        },
        body: JSON.stringify({
          model: this.model,
          input: prompt,
          response_format: {
            type: 'image',
            mime_type: 'image/jpeg',
            aspect_ratio: aspectRatio,
            image_size: '2K',
          },
        }),
      },
      300_000,
    );
    const parsed = geminiResponse.safeParse(body);
    if (!parsed.success) throw unexpected('Gemini', parsed.error.message);
    const image = parsed.data.steps
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .find((c) => c.type === 'image' && c.data);
    if (!image?.data) throw unexpected('Gemini', 'no image block in the response');
    return { data: Buffer.from(image.data, 'base64') };
  }
}
