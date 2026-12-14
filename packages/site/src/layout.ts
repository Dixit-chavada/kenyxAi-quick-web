/**
 * Column counts for a grid of n items. Up to 4 columns; with more items, the count whose last row is
 * the fullest (8 → 4×2, 5 → 3+2, 7 → 4+3). Grids are laid out as centred wrapping rows, so a short
 * last row is centred and no empty cell ever shows.
 */
export function columnsFor(n: number): number {
  if (n <= 4) return Math.max(n, 1);
  const fill = (cols: number) => (n % cols === 0 ? 1 : (n % cols) / cols);
  return fill(4) >= fill(3) ? 4 : 3;
}

/**
 * A bento layout on 4 columns: which items span two columns ("wide") or two columns and two rows
 * ("big"), so that every row is exactly full. Null when no pattern fits n exactly; the caller then
 * uses an even grid.
 */
export function bentoSpans(n: number): ('big' | 'wide' | null)[] | null {
  const plain = (k: number) => Array<null>(k).fill(null);
  switch (n) {
    case 3:
      return ['wide', null, null];
    case 5:
      return ['big', ...plain(4)];
    case 6:
      return ['wide', 'wide', ...plain(4)];
    case 7:
      return ['wide', ...plain(6)];
    case 9:
      return ['big', ...plain(8)];
    case 10:
      return ['wide', 'wide', ...plain(8)];
    case 11:
      return ['wide', ...plain(10)];
    default:
      return null;
  }
}

/** Grid cells a bento pattern fills; used by tests to prove every row is full. */
export const bentoCells = (spans: ('big' | 'wide' | null)[]) =>
  spans.reduce((n, s) => n + (s === 'big' ? 4 : s === 'wide' ? 2 : 1), 0);
