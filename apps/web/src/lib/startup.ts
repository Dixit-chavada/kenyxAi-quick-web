import type { BusinessDto } from '@kenyx/shared';

/** Set until a person has confirmed the business name; approval waits for it. */
export const NAME_NOT_CONFIRMED = 'NAME_NOT_CONFIRMED';

export const nameUnconfirmed = (flags?: readonly { code: string }[]) =>
  !!flags?.some((f) => f.code === NAME_NOT_CONFIRMED);

/**
 * Whether the business does not exist yet (a new business, or only an idea such as a digital product),
 * how to call that, and the names the AI suggests for it.
 */
export const stageOf = (b: BusinessDto) => ({
  startup: b.businessStage === 'startup' || b.businessStage === 'idea',
  label: b.businessStage === 'idea' ? 'Business idea' : b.businessStage === 'startup' ? 'New business' : null,
  // A server from before startup mode sends neither field.
  suggestions: b.nameSuggestions ?? [],
});
