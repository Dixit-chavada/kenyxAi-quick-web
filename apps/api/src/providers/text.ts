import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import { ProviderError, providerHttpError } from '../errors.ts';
import type { BusinessTextAIProvider, StructuredRequest, TokenUsage } from './types.ts';

export function anthropicError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new ProviderError('transient', 'Claude took too long to answer.', `timeout: ${String(err)}`);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new ProviderError('transient', 'Claude could not be reached.', String(err));
  }
  if (err instanceof Anthropic.APIError && typeof err.status === 'number') {
    return providerHttpError('Claude', err.status, err.message);
  }
  return new ProviderError('transient', 'Claude returned an unusable answer.', String(err));
}

/**
 * Only the schema is passed on. With the SDK's own parser attached, a refused or truncated
 * answer would surface as a parse error and hide the real stop reason.
 */
export const outputFormat = (schema: z.ZodType) => ({
  type: 'json_schema' as const,
  schema: zodOutputFormat(schema).schema,
});

export class AnthropicText implements BusinessTextAIProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;
  constructor(
    apiKey: string,
    readonly model = 'claude-opus-5-5',
    baseURL?: string,
  ) {
    // Retries are handled by withRetry so there is a single, bounded policy.
    this.client = new Anthropic({ apiKey, baseURL, maxRetries: 0 });
  }

  async generate<T>({
    system,
    user,
    schema,
  }: StructuredRequest<T>): Promise<{ output: T; usage: TokenUsage }> {
    try {
      const stream = this.client.beta.messages.stream({
        model: this.model,
        max_tokens: 32_000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: outputFormat(schema) },
        system,
        messages: [{ role: 'user', content: user }],
      });
      const message = await stream.finalMessage();
      if (message.stop_reason === 'refusal') {
        throw new ProviderError(
          'refused',
          'The AI provider declined this content. Please review the text.',
          `refusal: ${message.stop_details?.category}`,
        );
      }
      if (message.stop_reason === 'max_tokens') {
        throw new ProviderError('permanent', 'The AI answer was too long to finish.', 'max_tokens reached');
      }
      const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      return {
        output: parseOutput(schema, text),
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      };
    } catch (err) {
      throw anthropicError(err);
    }
  }
}

export class OpenAiText implements BusinessTextAIProvider {
  readonly name = 'openai';
  private readonly client: OpenAI;
  constructor(
    apiKey: string,
    readonly model = 'gpt-6.3-astra',
    baseURL?: string,
  ) {
    this.client = new OpenAI({ apiKey, baseURL, maxRetries: 0 });
  }

  async generate<T>({
    task,
    system,
    user,
    schema,
  }: StructuredRequest<T>): Promise<{ output: T; usage: TokenUsage }> {
    let res: OpenAI.Responses.Response;
    try {
      res = await this.client.responses.create({
        model: this.model,
        instructions: system,
        input: user,
        max_output_tokens: 32_000,
        store: false,
        text: { format: zodTextFormat(schema, task) },
      });
    } catch (err) {
      if (err instanceof OpenAI.APIConnectionTimeoutError)
        throw new ProviderError('transient', 'OpenAI took too long to answer.', `timeout: ${String(err)}`);
      if (err instanceof OpenAI.APIConnectionError)
        throw new ProviderError('transient', 'OpenAI could not be reached.', String(err));
      if (err instanceof OpenAI.APIError && typeof err.status === 'number')
        throw providerHttpError('OpenAI', err.status, err.message);
      throw new ProviderError('transient', 'OpenAI returned an unusable answer.', String(err));
    }
    const refused = res.output.some(
      (o) => o.type === 'message' && o.content.some((c) => c.type === 'refusal'),
    );
    if (refused)
      throw new ProviderError(
        'refused',
        'The AI provider declined this content. Please review the text.',
        'refusal',
      );
    if (res.status === 'incomplete') {
      throw new ProviderError(
        'permanent',
        'The AI answer was too long to finish.',
        `incomplete: ${res.incomplete_details?.reason}`,
      );
    }
    return {
      output: parseOutput(schema, res.output_text),
      usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 },
    };
  }
}

function parseOutput<T>(schema: StructuredRequest<T>['schema'], text: string): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProviderError(
      'transient',
      'The AI returned an unreadable answer.',
      `not JSON: ${text.slice(0, 300)}`,
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ProviderError(
      'transient',
      'The AI answer did not match the required format.',
      parsed.error.message,
    );
  }
  return parsed.data;
}
