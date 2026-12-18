/// <reference lib="dom" />
/**
 * Layout checks measured in the browser on a rendered website page. `audit` runs inside the page
 * (page.evaluate), so it is self-contained: no imports and no references outside its own body.
 *
 * What counts as broken, for every card and list item a website can show:
 * - page-overflow / off-screen: anything wider than the window (a sideways scroll on a phone);
 * - narrow-text: a text box under 12 times its font size (about 25 characters a line), or lines of
 *   one or two words (fewer than 3 words a line on average for 8 or more words);
 * - empty-card: a tall card whose content fills less than 35% of it;
 * - clipped: text cut off by an ancestor that hides overflow (ellipsis and line clamps excepted);
 * - overlap: a heading drawn over other text;
 * - hyphens: a heading, eyebrow, button or label broken by automatic hyphenation;
 * - marquee: a still marquee that is masked or shows its second copy, or a moving one short enough to
 *   show the same label twice in one frame;
 * - flat-fallback: art drawn where a photo is missing that is a plain box: no gradient of at least two
 *   colours, or no shapes and icon;
 * - scene: hero text over the drawn scene of the trade, or past the plain ground a full-bleed hero keeps
 *   for it (its left half; on phones the words stand below the scene);
 * - contrast: text in a section with such art or scene below 4.5:1 against the colour behind it (3:1 for large
 *   text). The colour behind is the nearest opaque background colour of the text or its ancestors;
 *   gradient layers and overlays above it are not counted.
 */
export interface Issue {
  check: string;
  /** The section, by id and heading */
  section: string;
  where: string;
  detail: string;
}

export function audit(opts: { only?: 'marquee' } = {}): Issue[] {
  const issues: Issue[] = [];
  const vw = document.documentElement.clientWidth;
  const css = (el: Element, pseudo?: string) => getComputedStyle(el, pseudo);
  const hidden = (el: Element) =>
    !!el.closest('[aria-hidden="true"],.fx,.deco,.skip,.top-anchor,.to-top,.fab,.cat-filter>input') ||
    // The answer of a closed question is not drawn
    (!!el.closest('details:not([open])') && !el.closest('summary'));
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && css(el).visibility !== 'hidden';
  };
  const sectionOf = (el: Element) => {
    const s = el.closest('section,header,footer,.page-head');
    if (!s) return 'page';
    const h = s.querySelector('h1,h2');
    return `${s.id ? `#${s.id} ` : `${s.tagName.toLowerCase()} `}${(h?.textContent ?? '').trim().slice(0, 50)}`;
  };
  const name = (el: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = el; e && parts.length < 3 && e.tagName !== 'SECTION'; e = e.parentElement) {
      const cls = [...e.classList].slice(0, 2).join('.');
      const idx = e.parentElement ? [...e.parentElement.children].indexOf(e) + 1 : 1;
      parts.unshift(
        `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${e.tagName === 'LI' ? `:${idx}` : ''}`,
      );
    }
    return parts.join('>');
  };
  const add = (check: string, el: Element, detail: string) => {
    const where = name(el);
    const section = sectionOf(el);
    if (!issues.some((i) => i.check === check && i.where === where && i.section === section))
      issues.push({ check, section, where, detail });
  };
  /** Line boxes of an element's text: distinct tops of its text rectangles. */
  const textRects = (el: Element) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
  };
  const lineCount = (el: Element) => {
    const tops: number[] = [];
    for (const r of textRects(el)) if (!tops.some((t) => Math.abs(t - r.top) < 4)) tops.push(r.top);
    return tops.length;
  };
  const ownText = (el: Element) =>
    [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
  const leaves = [...document.querySelectorAll('body *')].filter(
    (el) => ownText(el) && !hidden(el) && shown(el) && !['SCRIPT', 'STYLE', 'TITLE'].includes(el.tagName),
  );

  // Marquees: a still one shows a plain wrapped row; a moving one is long enough never to repeat a label
  for (const m of document.querySelectorAll('.marquee')) {
    const [list, copy] = [...m.querySelectorAll('ul.labels')] as HTMLElement[];
    const track = (m.querySelector('.mq-track') ?? m) as HTMLElement;
    if (!list) continue;
    const moving = css(list).animationName !== 'none' && css(list).animationPlayState !== 'paused';
    const copyShown = !!copy && css(copy).display !== 'none' && copy.getBoundingClientRect().width > 0;
    const mask = [m, track]
      .map((e) => css(e).maskImage || css(e).getPropertyValue('-webkit-mask-image'))
      .find((x) => x && x !== 'none');
    if (!moving) {
      if (copyShown) add('marquee', m, 'still marquee shows its second copy');
      if (mask && mask !== 'none') add('marquee', m, 'still marquee fades its chips at the edges');
      if (list.getBoundingClientRect().right > m.getBoundingClientRect().right + 1)
        add('marquee', m, 'still marquee cuts its row off');
    } else {
      const chips = [...list.children].map((c) => c.getBoundingClientRect().width);
      const widest = Math.max(...chips);
      const width = list.getBoundingClientRect().width;
      if (width < m.clientWidth + widest)
        add('marquee', m, `moving row ${Math.round(width)}px in ${m.clientWidth}px shows a label twice`);
    }
  }
  if (opts.only === 'marquee') return issues;

  // Sideways scrolling
  if (document.documentElement.scrollWidth > vw + 1)
    issues.push({
      check: 'page-overflow',
      section: 'page',
      where: 'html',
      detail: `${document.documentElement.scrollWidth}px wide in ${vw}px`,
    });
  const clipsX = (el: Element) => ['hidden', 'clip', 'auto', 'scroll'].includes(css(el).overflowX);
  const offscreen = new Set<Element>();
  for (const el of document.querySelectorAll('body *')) {
    if (hidden(el) || !shown(el)) continue;
    if (el.parentElement && [...offscreen].some((o) => o.contains(el))) continue;
    const r = el.getBoundingClientRect();
    if (r.right <= vw + 1 && r.left >= -1) continue;
    let contained = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      if (!clipsX(a)) continue;
      const ar = a.getBoundingClientRect();
      if (ar.right <= vw + 1 && ar.left >= -1) contained = true;
      break;
    }
    if (contained) continue;
    offscreen.add(el);
    add('off-screen', el, `${Math.round(r.left)}..${Math.round(r.right)} in ${vw}px`);
  }

  // Readable text in every card and list item
  const CARDS =
    '.fit>li,.rows>li,.numbered>li,.steps>li,.points>li,.points-grid>li,.lbl-tiles>li,.showcase>li,.faq details,.cta-card,.bento>li,.tiles>li,.cards>li';
  const cards = [...document.querySelectorAll(CARDS)].filter((c) => !hidden(c) && shown(c));
  for (const card of cards) {
    for (const t of card.querySelectorAll('h3,p,.lbl-label')) {
      if (hidden(t) || !shown(t) || t.closest('.attrs,.cat-act')) continue;
      const fs = parseFloat(css(t).fontSize);
      const w = t.getBoundingClientRect().width;
      const words = (t.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
      if (t.tagName === 'P' && words >= 6 && w < 12 * fs)
        add('narrow-text', t, `text box ${Math.round(w)}px at ${fs}px font (${(w / fs).toFixed(1)} em)`);
      const lines = lineCount(t);
      // Body text: at least three words a line; a title: never one word a line
      if (words >= 8 && lines > 1 && words / lines < (t.tagName === 'P' ? 3 : 2))
        add('narrow-text', t, `${words} words on ${lines} lines in ${Math.round(w)}px`);
    }
    // A tall card whose content fills a small part of it
    if (
      card.querySelector(':scope>.cat-pic') &&
      css(card.querySelector(':scope>.cat-pic')!).position === 'absolute'
    )
      continue;
    const cs = css(card);
    const inner = card.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (inner < 160) continue;
    let used = 0;
    const flow = (el: Element, pseudo?: string) => {
      const s = css(el, pseudo);
      return s.display !== 'none' && s.position !== 'absolute' && s.position !== 'fixed';
    };
    for (const pseudo of ['::before', '::after']) {
      const s = css(card, pseudo);
      if (s.content !== 'none' && s.content !== 'normal' && flow(card, pseudo))
        used += (parseFloat(s.height) || 0) + (parseFloat(s.marginBottom) || 0);
    }
    for (const c of card.children) if (flow(c)) used += c.getBoundingClientRect().height;
    if (used / inner < 0.35 && inner - used > 240)
      add(
        'empty-card',
        card,
        `content fills ${Math.round((100 * used) / inner)}% of a ${Math.round(inner)}px card`,
      );
  }

  // Text cut off by an ancestor that hides overflow
  const truncates = (el: Element) => {
    const s = css(el);
    return s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
  };
  for (const el of leaves) {
    if (truncates(el) || (el.parentElement && truncates(el.parentElement))) continue;
    const rects = textRects(el);
    if (!rects.length) continue;
    const box = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = css(a);
      const x = s.overflowX;
      const y = s.overflowY;
      if (['auto', 'scroll'].includes(x) || ['auto', 'scroll'].includes(y)) break;
      const clipX = x === 'hidden' || x === 'clip';
      const clipY = y === 'hidden' || y === 'clip';
      if (!clipX && !clipY) continue;
      const ar = a.getBoundingClientRect();
      const left = ar.left + a.clientLeft;
      const top = ar.top + a.clientTop;
      const cut =
        (clipX && (box.left < left - 2 || box.right > left + a.clientWidth + 2)) ||
        (clipY && (box.top < top - 2 || box.bottom > top + a.clientHeight + 2));
      if (cut) {
        add('clipped', el, `text cut off by ${name(a)}`);
        break;
      }
    }
  }

  // Art where a photo is missing: a designed composition, never a plain single-colour box
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  /** Any CSS colour as [r, g, b, a], drawn by the browser itself */
  const rgba = (colour: string): [number, number, number, number] => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  const arts = [...document.querySelectorAll('.art')].filter(shown);
  for (const art of arts) {
    const image = css(art).backgroundImage;
    const colours = new Set(
      (
        image.match(
          /(?:rgba?|color|oklab|oklch|lab|lch)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b/gi,
        ) ?? []
      ).map((c) => rgba(c).slice(0, 3).join(',')),
    );
    if (!/gradient/.test(image) || colours.size < 2)
      add(
        'flat-fallback',
        art,
        `background "${image.slice(0, 60)}" is not a gradient of two colours or more`,
      );
    if (!art.querySelector('svg.art-shapes') || !art.querySelector('.art-badge'))
      add('flat-fallback', art, 'no shapes or icon');
  }
  const luminance = ([r, g, b]: number[]) => {
    const ch = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * ch(r!) + 0.7152 * ch(g!) + 0.0722 * ch(b!);
  };
  const COLOUR = /(?:rgba?|color|oklab|oklch|lab|lch)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b/gi;
  const behind = (el: Element): number[] => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = css(e);
      const c = rgba(s.backgroundColor);
      if (c[3] >= 0.5) return c;
      // A button or card painted by a linear gradient: the average of its first layer's colours
      const first = /^linear-gradient\((?:[^()]*|\((?:[^()]*|\([^()]*\))*\))*\)/.exec(s.backgroundImage)?.[0];
      const stops = (first?.match(COLOUR) ?? []).map(rgba).filter((x) => x[3] >= 0.5);
      if (stops.length) return [0, 1, 2].map((i) => stops.reduce((sum, x) => sum + x[i]!, 0) / stops.length);
    }
    return [255, 255, 255, 1];
  };
  const scenes = [...document.querySelectorAll('.scn')].filter(shown);
  for (const scene of scenes) {
    const sec = scene.closest('.hero');
    const svg = scene.querySelector('svg')?.getBoundingClientRect();
    if (!svg?.width || !svg.height) {
      add('scene', scene, 'has no size');
      continue;
    }
    if (!sec) continue;
    // The 480 x 340 drawing is shown whole in the middle of its frame
    const scale = Math.min(svg.width / 480, svg.height / 340);
    const left = svg.left + (svg.width - 480 * scale) / 2;
    const top = svg.top + (svg.height - 340 * scale) / 2;
    const beside = sec.classList.contains('hero-full') && vw >= 860;
    for (const el of leaves) {
      if (!sec.contains(el)) continue;
      for (const t of textRects(el)) {
        const over =
          t.right > left + 1 &&
          t.left < left + 480 * scale - 1 &&
          t.bottom > top + 1 &&
          t.top < top + 340 * scale - 1;
        if (over || (beside && t.right > vw / 2))
          add('scene', el, `text reaches ${Math.round(t.right)}px, drawing from ${Math.round(left)}px`);
      }
    }
  }
  const withArt = new Set([...arts, ...scenes].map((a) => a.closest('section,.page-head')).filter(Boolean));
  for (const el of leaves) {
    const sec = el.closest('section,.page-head');
    if (!sec || !withArt.has(sec)) continue;
    const s = css(el);
    const fg = rgba(s.color);
    // Text set in a gradient (the accent word of a heading) is drawn by its background
    if (fg[3] < 0.5) continue;
    const [a, b] = [luminance(fg), luminance(behind(el))].sort((x, y) => y - x) as [number, number];
    const ratio = (a + 0.05) / (b + 0.05);
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && parseInt(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5))
      add('contrast', el, `${ratio.toFixed(2)}:1 for ${Math.round(size)}px text`);
  }

  // Headings broken by automatic hyphenation ("buf-/falo")
  for (const h of document.querySelectorAll('h1,h2,h3,.eyebrow,.btn,.lbl-label'))
    if (!hidden(h) && shown(h) && css(h).hyphens === 'auto') add('hyphens', h, 'automatic hyphenation');

  // Headings drawn over other text. A glyph box reaches past its line box; only the middle half counts.
  const headings = leaves.filter((el) => /^H[1-3]$/.test(el.tagName) || el.closest('h1,h2,h3'));
  const core = (r: DOMRect) => {
    const pad = r.height / 4;
    return { left: r.left, right: r.right, top: r.top + pad, bottom: r.bottom - pad };
  };
  const boxes = new Map(leaves.map((el) => [el, textRects(el).map(core)]));
  for (const h of headings) {
    for (const other of leaves) {
      if (other === h || other.contains(h) || h.contains(other)) continue;
      if (h.closest('h1,h2,h3') && h.closest('h1,h2,h3') === other.closest('h1,h2,h3')) continue;
      const hit = boxes
        .get(h)!
        .some((a) =>
          boxes
            .get(other)!
            .some(
              (b) =>
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2,
            ),
        );
      if (hit) add('overlap', h, `over "${(other.textContent ?? '').trim().slice(0, 40)}"`);
    }
  }
  return issues;
}
