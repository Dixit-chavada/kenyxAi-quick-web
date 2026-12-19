/*
 * When two product names mean the same product. "Bolts", "Nut bolts" and "Nuts and bolts" share one, as
 * do "Dahi" and "Curd"; "Cow milk" and "Milk cake" do not. Used to list every product once: when the
 * website is written (pipeline/offers.ts) and when an older one is drawn (the site's offers.ts).
 */

/** Words that say nothing about which product it is. */
const FILLER = new Set(
  (
    'a an the all assorted basic best common everyday fresh general good household new pure quality ' +
    'regular set standard typical various'
  ).split(' '),
);
/** Other spellings and names of the same thing, after the plural is taken off. */
const SAME: Record<string, string> = {
  dahi: 'curd',
  yogurt: 'curd',
  yoghurt: 'curd',
  chaas: 'buttermilk',
  chhaas: 'buttermilk',
  chhas: 'buttermilk',
  makhan: 'butter',
  measuring: 'measure',
  tyre: 'tire',
  colour: 'color',
  jewellery: 'jewelry',
  atta: 'wheat flour',
  chawal: 'rice',
  daal: 'dal',
  namkin: 'namkeen',
  hosepipe: 'hose pipe',
  pickaxe: 'pick axe',
  spanner: 'wrench',
};

const singular = (w: string): string => {
  if (w.length < 4 || /(?:ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/(?:ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  return w.replace(/s$/, '');
};

/** The products a name speaks of, each as its words in alphabetical order: "Nuts & bolts" is two. */
export function productParts(title: string): string[] {
  const parts = title
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    // "Nut bolts" is how the pair is called in every hardware shop
    .replace(/\bnuts?[\s-]+bolts?\b/g, 'nut and bolt')
    .replace(/\bcheck[\s-]?ups?\b/g, 'check')
    .split(/,|\/|&|\+|\band\b/)
    .map((part) => {
      const words = part
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter(Boolean)
        .flatMap((w) => {
          const one = singular(w);
          return (SAME[w] ?? SAME[one] ?? one).split(' ');
        });
      const named = words.filter((w) => !FILLER.has(w));
      return [...new Set(named.length ? named : words)].sort().join(' ');
    })
    .filter(Boolean);
  return [...new Set(parts)];
}

/** Whether two names share a product. */
export function sameProduct(a: string, b: string): boolean {
  const theirs = new Set(productParts(b));
  return productParts(a).some((p) => theirs.has(p));
}

/** The list with every product once; the first name of a product stays. */
export function uniqueProducts<T extends { title: string }>(items: readonly T[]): T[] {
  const out: T[] = [];
  for (const i of items) if (!out.some((o) => sameProduct(o.title, i.title))) out.push(i);
  return out;
}
