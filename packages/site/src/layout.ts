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

/** Descriptions longer than this, on average, make a bento grid of wide cells only. */
export const LONG_BENTO_TEXT = 160;

/**
 * A bento layout on 4 columns: which items span two columns ("wide") or two columns and two rows
 * ("big"), so that every row is exactly full. Null when no pattern fits n exactly; the caller then
 * uses an even grid. With long descriptions (`lengths`, one per item), the big cell gives way to wide
 * ones: two rows of long text beside it would leave it a tall, mostly empty box.
 */
export function bentoSpans(n: number, lengths: number[] = []): ('big' | 'wide' | null)[] | null {
  const plain = (k: number) => Array<null>(k).fill(null);
  const long = lengths.length > 0 && lengths.reduce((a, b) => a + b, 0) / lengths.length > LONG_BENTO_TEXT;
  if (long && n === 5) return ['wide', null, null, 'wide', 'wide'];
  if (long && n === 9) return ['wide', null, null, null, null, 'wide', 'wide', null, null];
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

/** Container widths (rem) at which a marquee may glide; the stylesheet has one rule for each. */
export const MARQUEE_STEPS = Array.from({ length: 16 }, (_, i) => 20 + i * 4);

/**
 * Whether a row of chips glides as a marquee, as a class: "mq-<n>" lets it glide in a column up to n
 * rem wide, "mq-still" never. Chip widths are estimated low on purpose (0.45rem a character, measured
 * fonts set 0.46 to 0.6), so a row glides only when, even leaving out its widest chip, it is longer
 * than the column: one frame can then never show the same label twice. A shorter row stays a plain
 * wrapped row, which always fits.
 */
export function marqueeClass(labels: string[]): string {
  const chips = labels.map((l) => 3.7 + 0.45 * l.length);
  const row = chips.reduce((a, b) => a + b, 0) + 0.7 * (chips.length - 1) - Math.max(...chips);
  const step = [...MARQUEE_STEPS].reverse().find((w) => w <= row);
  return step ? `mq-${step}` : 'mq-still';
}
