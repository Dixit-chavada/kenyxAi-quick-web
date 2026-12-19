import type { WebsiteDto } from '@kenyx/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, fakeDraft, harness, OWNER_1, type Harness } from './helpers.ts';

let h: Harness;
let admin: Client;
beforeEach(async () => {
  h = await harness();
  admin = await Client.signUp(h, 'A');
});
afterEach(() => h.close());

describe('suggested items in the website details', () => {
  it('lists items the AI added for the reviewer, and none otherwise', async () => {
    const { results } = await admin.meeting(OWNER_1);
    const plain = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    // The fake content adds whole sections to complete the site; each is listed once, by heading.
    const sections = [
      'About us',
      'From your drawing to finished parts',
      'Working from your drawing',
      'Industries we can serve',
      'Questions',
    ].map((t) => ({
      page: 'home',
      section: t,
      title: t,
    }));
    // The list of products is completed to ten: the owner's gears and shafts, and eight typical ones
    const typical = plain.suggested.filter((s) => !sections.some((x) => x.title === s.title));
    expect(typical).toHaveLength(8);
    expect(typical.map((s) => s.title)).not.toContain('Gears');
    expect(typical.map((s) => s.title)).not.toContain('Shafts');
    expect(new Set(typical.map((s) => s.section)).size).toBe(1);
    expect(plain.suggested.filter((s) => !typical.includes(s))).toEqual(sections);
    expect(plain.status).toBe('AWAITING_REVIEW');

    h.text.intercept = (task, user) => {
      if (task !== 'website_content') return undefined;
      const draft = fakeDraft(user);
      const services = draft.pages[0]!.sections[1]!;
      if (services.type === 'services') {
        const anchor = services.items[0]!.fact_ids;
        services.items.push(
          { title: 'Gear repair', description: 'Repairs to worn gears.', fact_ids: anchor, suggested: true },
          // Rejected: a brand and a number the owner never said
          {
            title: 'Bosch gearboxes',
            description: 'Gearboxes with 5 speeds.',
            fact_ids: anchor,
            suggested: true,
          },
        );
      }
      return draft;
    };
    const business = results.cards[0].businessId;
    await admin.ok('POST', `/api/businesses/${business}/website/generate`, {});
    await h.worker().drain();
    const site = (await admin.ok('GET', `/api/websites/${results.cards[0].website.id}`)) as WebsiteDto;
    const products = new Set(typical.map((s) => s.title));
    expect(site.suggested.filter((s) => !products.has(s.title))).toEqual([
      { page: 'home', section: 'What we make', title: 'Gear repair' },
      ...sections,
    ]);
    expect(site.warnings.join()).toMatch(/Removed suggested item “Bosch gearboxes”/);
  }, 30_000);
});
