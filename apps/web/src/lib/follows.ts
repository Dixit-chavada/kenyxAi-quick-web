import { formatMobile, heardDigits, isMobile } from './mobileMask.ts';
import { phoneLabel } from '@kenyx/shared';
import { complete, countOf, joinDigits, SOME_DIGITS, withDoubt, type Heard } from './voiceLead.ts';

// What was said right after a lead: the next person, the same number again, or "no, wrong …".

/**
 * Words that take back what was said just before: "no no", "na na", "nahi", "sorry", or "wrong", "galat",
 * "khotu" among the first words. "No" alone is not one: "No. 98765…" is a number.
 */
const CORRECTS = [
  /^[^\p{L}]*(?:nahi|nahin|nahim|sorry|correction)(?!\p{L})/iu,
  /^[^\p{L}]*(?:no|na|naa|nai)[^\p{L}\d]+(?:no|not|na|naa|nai|nahi|nahin|nahim|sorry)(?!\p{L})/iu,
  /^[^\p{L}]*(?:[\p{L}']+[^\p{L}\d]+){0,3}(?:wrong|incorrect|galat|khotu|khotun|khotum|khoto|khoti)(?!\p{L})/iu,
];
export const corrects = (heard: string) => CORRECTS.some((c) => c.test(heard));

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{M} ]/gu, '')
    .trim();
/** "Ramesh" and "Ramesh Patel" are one person */
export const sameName = (a: string, b: string) =>
  `${plain(a)} `.startsWith(`${plain(b)} `) || `${plain(b)} `.startsWith(`${plain(a)} `);

/** Whether two rows of digits differ by two digits at most: the same number, heard twice */
function nearly(a: string, b: string): boolean {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]! <= 2;
}

export type Follows =
  /** Somebody else, or something else */
  | { as: 'next' }
  /** The same number again: one lead, perhaps with the name that was missing */
  | { as: 'again'; heard: Heard }
  /** The same person corrects it: this takes its place */
  | { as: 'instead'; heard: Heard }
  /** Called wrong, but not what is right: the lead before is marked, what was said now stands alone */
  | { as: 'unsure' };

/**
 * How what was said now goes with the lead just before. Only the plain cases are put together: the same
 * number, a number said again because it was not heard completely, or words that begin with "no, wrong"
 * and change the name or the number, not both. All else is the next person.
 */
export function follows(before: Heard, now: Heard): Follows {
  const number = countOf(now) >= SOME_DIGITS;
  const digits = (h: Heard) => heardDigits(h.phone) || h.phone.replace(/\D/g, '');
  const heard = [before.heard, now.heard].filter(Boolean).join(' … ');
  const wrong = corrects(now.heard);
  const otherName = !!now.name && !!before.name && !sameName(now.name, before.name);
  if (complete(now) && heardDigits(now.phone) === heardDigits(before.phone)) {
    if (wrong && now.name) return { as: 'instead', heard: now };
    if (otherName) return { as: 'again', heard: { ...before, doubt: withDoubt(before, 'name') } };
    if (!before.name && now.name) return { as: 'again', heard: { ...before, name: now.name, heard } };
    return { as: 'again', heard: before };
  }
  if (wrong) {
    if (now.name && number) return otherName ? { as: 'unsure' } : { as: 'instead', heard: now };
    const doubt = withDoubt(now.name ? before : now, 'parts');
    if (number) return { as: 'instead', heard: { ...now, name: before.name, heard, doubt } };
    if (now.name) return { as: 'instead', heard: { ...before, name: now.name, heard, doubt } };
    return { as: 'unsure' };
  }
  if (number && !complete(before) && !otherName && nearly(digits(before), digits(now))) {
    if (now.name || !before.name) return { as: 'instead', heard: now };
    return {
      as: 'instead',
      heard: { ...now, name: before.name, heard, doubt: withDoubt(now, 'parts') },
    };
  }
  // The rest of a number that was not complete, after a long pause
  if (!number && countOf(now) && !otherName && countOf(before) && countOf(before) < 10) {
    const all = joinDigits(before.phone.replace(/\D/g, ''), now.phone.replace(/\D/g, ''));
    if (all) {
      const phone = isMobile(all) ? phoneLabel(`+91${all}`) : formatMobile(all);
      const name = before.name || now.name;
      return { as: 'instead', heard: { ...before, name, phone, heard, doubt: withDoubt(before, 'parts') } };
    }
  }
  return { as: 'next' };
}
