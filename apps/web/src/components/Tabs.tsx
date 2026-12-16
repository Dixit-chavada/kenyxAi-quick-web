import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

export interface Tab {
  key: string;
  label: string;
  count: number;
}

/**
 * The selected tab, kept in the address (`?tab=`) so refreshing and going back keep it. Without one
 * in the address, `first` when given, else the first tab with something in it (or else the first tab).
 */
export function useTab(tabs: Tab[], first?: string): [string, (key: string) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const selected =
    tabs.find((t) => t.key === asked)?.key ??
    (first && tabs.some((t) => t.key === first) ? first : undefined) ??
    tabs.find((t) => t.count > 0)?.key ??
    tabs[0]!.key;
  const select = (key: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set('tab', key);
        return next;
      },
      { replace: false },
    );
  return [selected, select];
}

/** A summary card: an icon, the count, the label and a short line under it. */
export interface Card extends Tab {
  /** Tinted red while the count is not zero */
  bad?: boolean;
  icon?: ReactNode;
  /** The line under the label: `some` while there is something, `none` (said calmly, in green) at zero */
  note?: { some: string; none?: string };
}

/**
 * Counts at the top of a page; each opens its tab. A card with failures is tinted when not zero; a
 * card whose zero is good news says so.
 */
export function Cards({
  cards,
  selected,
  onSelect,
}: {
  cards: Card[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <ul className="stat-cards">
      {cards.map((c) => {
        const clear = c.count === 0 && !!c.note?.none;
        const tone = c.bad && c.count > 0 ? ' bad' : clear ? ' clear' : '';
        return (
          <li key={c.key}>
            <button
              type="button"
              className={`stat-card${tone}${c.key === selected ? ' on' : ''}${c.icon ? ' with-icon' : ''}`}
              onClick={() => onSelect(c.key)}
              aria-label={`${c.label}: ${c.count}. Show them`}
            >
              {c.icon && (
                <span className="stat-icon" aria-hidden>
                  {c.icon}
                </span>
              )}
              <strong>{c.count}</strong>
              <span>{c.label}</span>
              {c.note && (
                <small className="stat-note" aria-hidden>
                  {c.count > 0 ? c.note.some : (c.note.none ?? c.note.some)}
                </small>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A tab list with a count on each tab; arrow keys, Home and End move between the tabs. */
export function Tabs({
  label,
  tabs,
  selected,
  onSelect,
  children,
}: {
  label: string;
  tabs: Tab[];
  selected: string;
  onSelect: (key: string) => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.key === selected);
    const to =
      e.key === 'ArrowRight'
        ? (at + 1) % tabs.length
        : e.key === 'ArrowLeft'
          ? (at - 1 + tabs.length) % tabs.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? tabs.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    onSelect(tabs[to]!.key);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  };
  return (
    <>
      <div className="page-tabs" role="tablist" aria-label={label} ref={list} onKeyDown={move}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={t.key === selected}
            aria-controls={`panel-${t.key}`}
            tabIndex={t.key === selected ? 0 : -1}
            onClick={() => onSelect(t.key)}
          >
            {t.label}
            <span className="tab-count">{t.count}</span>
          </button>
        ))}
      </div>
      <div className="tab-panel" role="tabpanel" id={`panel-${selected}`} aria-labelledby={`tab-${selected}`}>
        {children}
      </div>
    </>
  );
}
