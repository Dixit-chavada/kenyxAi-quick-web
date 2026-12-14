import type { FeatureStatus } from '@kenyx/shared';
import type { Config } from '../config.ts';
import { OpenAiImage } from './image.ts';
import { OpenAiLive } from './live.ts';
import { AnthropicResearch } from './research.ts';
import { OpenAiStt } from './stt.ts';
import { AnthropicText } from './text.ts';
import { AnthropicLatin } from './latin.ts';
import type { Providers } from './types.ts';

const list = (s: string | undefined) =>
  s
    ?.split(',')
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * OpenAI turns speech into text and makes the images; Claude writes the websites.
 * A missing key yields null, which the UI reports plainly.
 */
export function createProviders(c: Config): Providers {
  const openai = c.OPENAI_API_KEY;
  const anthropic = c.ANTHROPIC_API_KEY;
  return {
    stt: openai ? new OpenAiStt(openai, c.STT_MODEL, c.STT_LANGUAGE?.split(',')) : null,
    live:
      openai && c.LIVE_STT
        ? new OpenAiLive(openai, c.LIVE_STT_MODEL, list(c.LIVE_STT_LANGUAGES), c.LIVE_STT_DELAY)
        : null,
    latin:
      anthropic && c.LATIN_SCRIPT
        ? new AnthropicLatin(anthropic, c.LATIN_SCRIPT_MODEL, c.LATIN_SCRIPT_EFFORT)
        : null,
    text: anthropic ? new AnthropicText(anthropic, c.TEXT_AI_MODEL) : null,
    image: openai ? new OpenAiImage(openai, c.IMAGE_MODEL) : null,
    research:
      anthropic && c.BUSINESS_RESEARCH ? new AnthropicResearch(anthropic, c.BUSINESS_RESEARCH_MODEL) : null,
  };
}

/** `setting` names what to add to .env, for example "OPENAI_API_KEY". */
export function featureStatus(p: { name: string } | null, what: string, setting: string): FeatureStatus {
  return p
    ? { configured: true, provider: p.name, message: null }
    : {
        configured: false,
        provider: null,
        message: `${what} is not set up. Add ${setting} to the server's .env file.`,
      };
}
