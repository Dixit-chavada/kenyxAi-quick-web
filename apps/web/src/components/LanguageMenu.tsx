import { Check, ChevronDown, Globe } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { LANGUAGES, setLanguage, useLanguage, useT } from '../i18n/index.ts';

/** The language of the client pages, remembered on this device. Beside the account menu in the top bar. */
export function LanguageMenu() {
  const t = useT();
  const language = useLanguage();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { code, name } = LANGUAGES.find((l) => l.code === language)!;
  const items = () => [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitemradio]')];

  /** Under the button, with its right edge */
  const place = () => {
    const at = button.current!.getBoundingClientRect();
    menu.current!.style.top = `${at.bottom + 6}px`;
    menu.current!.style.right = `${document.documentElement.clientWidth - at.right}px`;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (e.key === 'Tab') menu.current?.hidePopover?.();
    if (to === undefined) return;
    e.preventDefault();
    all.at(to % all.length)?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="language"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.header.language}: ${name}`}
        title={t.header.language}
      >
        <Globe size={18} aria-hidden />
        <span className="language-name" aria-hidden>
          {name}
        </span>
        <span className="language-code" aria-hidden>
          {code}
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={t.header.language}
        className="language-menu"
        onBeforeToggle={(e) => e.newState === 'open' && place()}
        onToggle={(e) => {
          setOpen(e.newState === 'open');
          if (e.newState === 'open') items()[LANGUAGES.findIndex((l) => l.code === language)]?.focus();
        }}
        onKeyDown={onKeyDown}
      >
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            role="menuitemradio"
            aria-checked={l.code === language}
            tabIndex={-1}
            lang={l.code}
            onClick={() => {
              setLanguage(l.code);
              menu.current?.hidePopover?.();
            }}
          >
            {l.name}
            {l.code === language && <Check size={18} aria-hidden />}
          </button>
        ))}
      </div>
    </>
  );
}
