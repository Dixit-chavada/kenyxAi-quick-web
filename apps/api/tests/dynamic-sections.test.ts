import type { WebsiteDraft, WebsitePlan } from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import {
  boilerplateProblems,
  buildSpec,
  checkDraft,
  isBoilerplateProcess,
  normalizePlan,
  plannedTypes,
  varietyProblems,
  type CheckContext,
} from '../src/pipeline/checks.ts';
import { CONTENT_SYSTEM, contentUser, planSystem } from '../src/pipeline/prompts.ts';
import { fakePlan } from './helpers.ts';

type Section = WebsiteDraft['pages'][number]['sections'][number];
const fact = (id: string, value: string, field = 'description') => ({ id, field, value });
const ctx = (facts: CheckContext['facts']): CheckContext => ({
  businessName: 'Test',
  facts,
  foreignNames: [],
});
const items = (titles: string[], ids = ['f1']) =>
  titles.map((title) => ({ title, description: `${title} for our customers.`, fact_ids: ids }));
const list = (type: string, heading: string, titles: string[], extra: Record<string, unknown> = {}) =>
  ({
    type,
    heading,
    intro: null,
    image_key: null,
    items: items(titles),
    fact_ids: ['f1'],
    ...extra,
  }) as Section;
const site = (sections: Section[]): WebsiteDraft => ({
  pages: [
    {
      slug: 'home',
      nav_label: 'Home',
      seo_title: 'Test',
      seo_description: 'Test',
      sections: [
        {
          type: 'hero',
          eyebrow: null,
          headline: 'Fresh milk products',
          subheadline: 'Made at home',
          image_key: 'hero_main',
          fact_ids: ['f1'],
        },
        ...sections,
        { type: 'contact', heading: 'Order fresh curd', text: 'Tell us what you need.', fact_ids: [] },
      ],
    },
  ],
});
const plan = (over: Partial<WebsitePlan> = {}): WebsitePlan => ({ ...fakePlan(), ...over });
const types = (spec: { pages: { sections: { type: string }[] }[] }) =>
  spec.pages[0]!.sections.map((s) => s.type);
const GENERIC_ORDER_STEPS = /Order received|Packed|Handed over|Stock on the shelf|Enquiry|Discussion/;

describe('steps and headings that would fit any business', () => {
  // The steps on the dairy site the owner complained about
  const dairySteps = [
    'Made at home',
    'You get in touch',
    'We confirm your order',
    'You receive your products',
  ];

  it('recognises a generic stepper, and keeps a trade’s own steps', () => {
    expect(isBoilerplateProcess(items(dairySteps))).toBe(true);
    expect(isBoilerplateProcess(items(['Order received', 'Packed', 'Ready', 'Handed over']))).toBe(true);
    expect(isBoilerplateProcess(items(['Enquiry', 'Discussion', 'Work', 'Handover']))).toBe(true);
    expect(
      isBoilerplateProcess(items(['Drawing review', 'Turning and milling', 'Inspection', 'Dispatch'])),
    ).toBe(false);
    expect(
      isBoilerplateProcess(items(['Milk set into curd overnight', 'Churned for butter', 'Ghee slow-cooked'])),
    ).toBe(false);
  });

  it('asks the repair round for real steps, and leaves a generic stepper out of the website', () => {
    const c = ctx([fact('f1', 'Makes all its milk products at home')]);
    const draft = site([list('process', 'From our kitchen to your table', dairySteps)]);
    expect(checkDraft(draft, c).join('\n')).toMatch(/home \/ process: the steps .* would fit any business/);
    const { spec, removed } = buildSpec(draft, plan({ template_key: 'agriculture' }), c, { phone: null });
    expect(types(spec)).not.toContain('process');
    expect(removed).toContain('Removed a list of steps that would fit any business.');
  });

  it('rejects headings that would fit any business, except an idea’s "How it works"', () => {
    for (const heading of ['How we work', 'Our Process', 'Why choose us?', 'What we offer', 'Our services']) {
      const type = /choose/i.test(heading)
        ? 'differentiators'
        : /offer|services/i.test(heading)
          ? 'services'
          : 'process';
      const problems = boilerplateProblems(site([list(type, heading, ['Drawing review', 'Turning'])]).pages);
      expect(problems.join(), heading).toMatch(/would fit any business/);
    }
    const own = site([
      list('process', 'From drawing to dispatch', ['Drawing review', 'Turning', 'Inspection']),
    ]);
    expect(boilerplateProblems(own.pages)).toEqual([]);
    const idea = site([list('process', 'How it works', ['Open the website', 'Follow the score'])]);
    expect(boilerplateProblems(idea.pages, true)).toEqual([]);
    expect(boilerplateProblems(idea.pages, false).join()).toMatch(/"How it works"/);
  });
});

describe('variety across the sections of one website', () => {
  it('finds the same heading, the same points and the same sentence in two sections', () => {
    const sameHeading = site([
      list('services', 'Gold and silver jewellery', ['Rings', 'Chains']),
      list('catalog', 'Gold and silver jewellery', ['Bangles', 'Earrings']),
    ]);
    expect(varietyProblems(sameHeading.pages).join()).toMatch(/same heading/);
    const samePoints = site([
      list('services', 'Pieces we make', ['Gold rings', 'Silver chains', 'Bridal sets']),
      list('catalog', 'Collections', ['Gold rings', 'Silver chains', 'Bridal sets']),
    ]);
    expect(varietyProblems(samePoints.pages).join()).toMatch(/repeat the same points/);
    const sentence = 'Every piece is made to order in our Rajkot workshop.';
    const sameSentence = site([
      { type: 'about', heading: 'Our workshop', paragraphs: [sentence], image_key: null, fact_ids: ['f1'] },
      { type: 'cta', heading: 'Order a piece', text: sentence, fact_ids: [] },
    ]);
    expect(varietyProblems(sameSentence.pages).join()).toMatch(/repeat the sentence/);
    const varied = site([
      list('services', 'Pieces we make', ['Gold rings', 'Silver chains']),
      list('differentiators', 'Working with a jeweller', ['Design sketches first', 'Fitting before polish']),
    ]);
    expect(varietyProblems(varied.pages)).toEqual([]);
  });
});

describe('the section plan', () => {
  it('keeps known section types in the planned order', () => {
    const p = normalizePlan(
      plan({
        sections: [
          'hero: rings made to order in Rajkot',
          'catalog: rings, chains and bridal sets',
          'ops: from design to finished piece',
          'testimonials: what customers say',
          'nonsense',
          'contact: visit the studio',
        ],
      }),
      2,
      ctx([fact('f1', 'Makes jewellery to order')]),
    );
    expect(p.sections).toEqual([
      'hero: rings made to order in Rajkot',
      'catalog: rings, chains and bridal sets',
      'ops: from design to finished piece',
      'contact: visit the studio',
    ]);
    expect(plannedTypes(p)).toEqual(['hero', 'catalog', 'ops', 'contact']);
    // A plan made before section plans has none: the trade decides, as before
    expect(plannedTypes(fakePlan())).toEqual([]);
  });

  it('is asked for by the plan prompt and passed to the content prompt', () => {
    expect(planSystem(2)).toMatch(/sections: the sections of this website in order/);
    expect(planSystem(2)).toMatch(/never for a shop that only sells/);
    const user = contentUser({
      businessName: 'Test',
      facts: [],
      preferences: [],
      plan: plan({ sections: ['hero: fresh curd', 'catalog: curd and ghee'] }),
    });
    expect(user).toContain('"catalog: curd and ghee"');
    expect(CONTENT_SYSTEM).toMatch(/Never a heading that would fit any business/);
    expect(CONTENT_SYSTEM).toMatch(/Never generic steps such as "You get in touch"/);
  });
});

describe('the "how work moves" panel only where it fits', () => {
  const offers = list('services', 'Pieces we make', ['Gold rings', 'Silver chains', 'Bridal sets']);
  const about: Section = {
    type: 'about',
    heading: 'A jeweller in Rajkot',
    paragraphs: ['We make and sell jewellery.', 'Pieces are made to order.'],
    image_key: null,
    fact_ids: ['f1'],
  };

  it('is never added to a shop that only sells, and never shows generic order steps', () => {
    const shop = ctx([fact('f1', 'Sells gold and silver jewellery in Rajkot')]);
    for (const template of ['jewelry', 'retail', 'electronics'] as const) {
      const { spec } = buildSpec(site([offers, about]), plan({ template_key: template }), shop, {
        phone: null,
      });
      expect(types(spec), template).not.toContain('ops');
      expect(JSON.stringify(spec)).not.toMatch(GENERIC_ORDER_STEPS);
    }
  });

  it('shows a jeweller who makes pieces the trade’s own stages when the plan asks, tagged as the trade', () => {
    const maker = ctx([fact('f1', 'Makes gold jewellery to order and sells it in Rajkot')]);
    const asked = plan({
      template_key: 'jewelry',
      sections: ['hero: x', 'services: x', 'ops: from design to piece', 'about: x', 'contact: x'],
    });
    const { spec } = buildSpec(site([offers, about]), asked, maker, { phone: null });
    expect(spec.pages[0]!.sections.find((s) => s.type === 'ops')).toEqual({
      type: 'ops',
      kind: 'workflow',
      heading: 'From design to finished piece',
      steps: ['Design', 'Wax model', 'Casting', 'Stone setting', 'Polishing'],
      fact_ids: ['f1'],
      trade: true,
    });
    // Not when the plan leaves it out, and not beside a process section that shows the work
    const notAsked = plan({ template_key: 'jewelry', sections: ['hero: x', 'services: x', 'contact: x'] });
    expect(types(buildSpec(site([offers, about]), notAsked, maker, { phone: null }).spec)).not.toContain(
      'ops',
    );
    const process = list('process', 'From sketch to finished ring', [
      'Sketch',
      'Wax model',
      'Casting',
      'Polish',
    ]);
    expect(
      types(buildSpec(site([offers, about, process]), asked, maker, { phone: null }).spec),
    ).not.toContain('ops');
  });

  it('labels a machine shop’s panel with its own services, and follows the plan', () => {
    const shop = ctx([fact('f1', 'CNC and VMC job work'), fact('f2', 'CNC turning', 'products_services')]);
    const services = list('services', 'Parts we turn and mill', ['CNC turning', 'VMC milling']);
    const withOps = plan({ template_key: 'manufacturing', sections: ['hero: x', 'services: x', 'ops: x'] });
    const { spec } = buildSpec(site([services, about]), withOps, shop, { phone: null });
    expect(spec.pages[0]!.sections.find((s) => s.type === 'ops')).toMatchObject({
      kind: 'machining',
      steps: ['CNC turning', 'VMC milling'],
    });
    const without = plan({
      template_key: 'manufacturing',
      sections: ['hero: x', 'services: x', 'contact: x'],
    });
    expect(types(buildSpec(site([services, about]), without, shop, { phone: null }).spec)).not.toContain(
      'ops',
    );
  });

  it('uses a food producer’s own described steps, and makes none up', () => {
    const dairy = [fact('f1', 'A dairy that makes milk products at home')];
    const tpl = plan({ template_key: 'agriculture' });
    const none = buildSpec(site([offers, about]), tpl, ctx(dairy), { phone: null }).spec;
    expect(types(none)).not.toContain('ops');
    const own = [
      ...dairy,
      fact('f2', 'Milk collected each morning', 'process_details'),
      fact('f3', 'Set into curd overnight', 'process_details'),
      fact('f4', 'Churned into butter and ghee', 'process_details'),
    ];
    const { spec } = buildSpec(site([offers, about]), tpl, ctx(own), { phone: null });
    expect(spec.pages[0]!.sections.find((s) => s.type === 'ops')).toMatchObject({
      kind: 'production',
      steps: ['Milk collected each morning', 'Set into curd overnight', 'Churned into butter and ghee'],
    });
    expect(JSON.stringify(spec)).not.toMatch(/Raw material|Quality check/);
  });
});
