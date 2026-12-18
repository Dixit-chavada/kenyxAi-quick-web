import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

// What a person has typed and not saved yet, kept for this tab (sessionStorage: per tab, gone when the
// tab is closed). Chrome may discard a tab in the background and load it again; the form then comes
// back as it was. Never for passwords or audio.

export const DRAFT_PREFIX = 'kenyx.draft:';

/**
 * Whose drafts these are: the account signed in (set as soon as the server says who it is), or none
 * on the Quick lead link. A draft of one account never shows for another.
 */
let scope = '';
export function setDraftScope(userId: string | null) {
  scope = userId ?? '';
}
const full = (key: string) => `${DRAFT_PREFIX}${scope ? `${scope}:` : ''}${key}`;

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function readDraft<T>(key: string): T | undefined {
  try {
    const raw = store()?.getItem(full(key));
    return raw == null ? undefined : (JSON.parse(raw) as T);
  } catch {
    return undefined;
  }
}

export function writeDraft(key: string, value: unknown) {
  try {
    store()?.setItem(full(key), JSON.stringify(value));
  } catch {
    // Full or refused storage: the draft is only a convenience.
  }
}

export function clearDraft(key: string) {
  try {
    store()?.removeItem(full(key));
  } catch {
    // Nothing kept, nothing to remove.
  }
}

export function clearAllDrafts() {
  const s = store();
  if (!s) return;
  for (const k of Object.keys(s)) if (k.startsWith(DRAFT_PREFIX)) s.removeItem(k);
}

/**
 * `useState` whose value is kept for this tab under `key` (null: not kept), and comes back after the
 * tab is loaded again. `keep` leaves out what must not be stored (a password); a stored object is laid
 * over `initial`, so what was left out starts empty again. Nothing is stored while the value is
 * `initial`. The third value forgets the draft: after saving, or when the person discards it.
 */
export function useDraft<T>(
  key: string | null,
  initial: T | (() => T),
  keep: (value: T) => T = (v) => v,
): [T, Dispatch<SetStateAction<T>>, () => void] {
  const first = useRef<{ value: T } | null>(null);
  first.current ??= { value: typeof initial === 'function' ? (initial as () => T)() : initial };
  const [value, setValue] = useState<T>(() => {
    const start = first.current!.value;
    const kept = key === null ? undefined : readDraft<T>(key);
    if (kept === undefined) return start;
    return isPlain(start) && isPlain(kept) ? ({ ...start, ...kept } as T) : kept;
  });
  const keepRef = useRef(keep);
  keepRef.current = keep;

  useEffect(() => {
    if (key === null) return;
    const stored = JSON.stringify(keepRef.current(value));
    if (stored === JSON.stringify(keepRef.current(first.current!.value))) return clearDraft(key);
    try {
      store()?.setItem(full(key), stored);
    } catch {
      // Full storage: the draft is only a convenience.
    }
  }, [key, value]);

  const forget = useCallback(() => {
    if (key !== null) clearDraft(key);
  }, [key]);
  return [value, setValue, forget];
}

type Named = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
/** Text fields of a form with a name; never a password or a file. */
const fieldsOf = (form: HTMLFormElement) =>
  [...form.elements].filter(
    (el): el is Named =>
      (el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLInputElement &&
          !['password', 'file', 'checkbox', 'radio', 'hidden'].includes(el.type))) &&
      !!el.name,
  );
const defaultOf = (el: Named) =>
  el instanceof HTMLSelectElement
    ? ([...el.options].find((o) => o.defaultSelected)?.value ?? el.options[0]?.value ?? '')
    : el.defaultValue;

/**
 * The same for a form whose fields are not controlled (read with FormData on submit): what differs from
 * the fields' defaults is kept on every input and put back when the form is drawn again.
 */
export function useFormDraft(key: string) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const kept = readDraft<Record<string, string>>(key);
    const form = ref.current;
    if (!kept || !form) return;
    for (const el of fieldsOf(form)) if (typeof kept[el.name] === 'string') el.value = kept[el.name]!;
  }, [key]);
  const onInput = useCallback(() => {
    const form = ref.current;
    if (!form) return;
    const changed = Object.fromEntries(
      fieldsOf(form)
        .filter((el) => el.value !== defaultOf(el))
        .map((el) => [el.name, el.value]),
    );
    if (!Object.keys(changed).length) return clearDraft(key);
    try {
      store()?.setItem(full(key), JSON.stringify(changed));
    } catch {
      // Full storage: the draft is only a convenience.
    }
  }, [key]);
  const forget = useCallback(() => clearDraft(key), [key]);
  return { ref, onInput, forget };
}
