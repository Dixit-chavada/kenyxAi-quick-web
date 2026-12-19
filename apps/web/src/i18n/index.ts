import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { en, type Dictionary } from './en.ts';
import { gu } from './gu.ts';
import { hi } from './hi.ts';

export type { Dictionary };

/** The languages of the client pages, each named in its own script */
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'gu', name: 'ગુજરાતી' },
  { code: 'hi', name: 'हिन्दी' },
] as const;
export type Language = (typeof LANGUAGES)[number]['code'];

const DICTIONARIES: Record<Language, Dictionary> = { en, gu, hi };

/** Where this device remembers the choice */
export const LANGUAGE_KEY = 'kenyx.language';

const known = (v: string | null): Language => LANGUAGES.find((l) => l.code === v)?.code ?? 'en';
const read = (): Language => {
  try {
    return known(localStorage.getItem(LANGUAGE_KEY));
  } catch {
    return 'en';
  }
};

let current = read();
const listeners = new Set<() => void>();
const change = (next: Language) => {
  if (next === current) return;
  current = next;
  for (const l of listeners) l();
};
export function setLanguage(next: Language): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, next);
  } catch {
    // Private windows may refuse storage: the choice holds until the page is loaded again.
  }
  change(next);
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // Changed in another tab of this device
  const other = (e: StorageEvent) => {
    if (e.key === LANGUAGE_KEY) change(known(e.newValue));
  };
  window.addEventListener('storage', other);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', other);
  };
};
const getLanguage = () => current;

/** Set around the admin panel, which is in English whatever was chosen */
export const AlwaysEnglish = createContext(false);

/** The language chosen on this device. It never reaches speech recognition, which takes all three. */
export function useLanguage(): Language {
  const chosen = useSyncExternalStore(subscribe, getLanguage);
  return useContext(AlwaysEnglish) ? 'en' : chosen;
}

/** Says the language of the page to the browser and screen readers: <html lang>. */
export function usePageLanguage(english = false): void {
  const language = useLanguage();
  const lang = english ? 'en' : language;
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** The texts in the language chosen; a change is drawn at once. */
export const useT = (): Dictionary => DICTIONARIES[useLanguage()];
