import type { BusinessDto, WebsiteDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShareButton } from '../src/components/ShareButton.tsx';
import { api, ApiError } from '../src/lib/api.ts';
import { shareMessage, whatsappUrl } from '../src/lib/whatsapp.ts';

const SHARE = 'https://app.example/s/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const DEMO = `${SHARE}/app/dashboard`;
/** The second approved template, word for word, with its four values. */
const both = (first: string, name: string, website: string, demo: string) =>
  `Hello ${first}, we have prepared a website and demo software for ${name}.\n\n` +
  `Website: ${website}\nDemo software: ${demo}\n\n` +
  'The software shows sample data only, so you can see how it would work for your business. ' +
  'If you like it, we can make it live for you. Learn more about us: https://www.kenyxai.com/\n\nThank you';

describe('the message for a website with demo software', () => {
  it('has the words of the second template, with both links', () => {
    const text = shareMessage({
      ownerName: 'Rahul Patel',
      businessName: 'Prime & Sons',
      link: { url: SHARE, kind: 'share' },
      demo: DEMO,
    });
    expect(text).toBe(
      `Hello Rahul, we have prepared a website and demo software for Prime & Sons.\n\nWebsite: ${SHARE}\nDemo software: ${DEMO}\n\nThe software shows sample data only, so you can see how it would work for your business. If you like it, we can make it live for you. Learn more about us: https://www.kenyxai.com/\n\nThank you`,
    );
    const url = whatsappUrl('+91 98765-43210', text);
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    expect(url).toContain(`Website%3A%20${encodeURIComponent(SHARE)}%0ADemo%20software%3A%20`);
    expect(decodeURIComponent(url.split('?text=')[1]!)).toBe(text);
  });

  it('makes server paths absolute and keeps the first template without a demo', () => {
    expect(
      shareMessage({
        ownerName: null,
        businessName: null,
        link: { url: '/s/x', kind: 'share' },
        demo: '/s/x/app/dashboard',
      }),
    ).toBe(both('there', 'your business', `${location.origin}/s/x`, `${location.origin}/s/x/app/dashboard`));
    for (const demo of [undefined, null, '']) {
      expect(
        shareMessage({
          ownerName: 'Rahul',
          businessName: 'Prime',
          link: { url: SHARE, kind: 'share' },
          demo,
        }),
      ).toBe(
        `Hello Rahul, we have prepared a website for Prime. Take a look: ${SHARE}\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you`,
      );
    }
  });
});

const site = {
  id: 'w1',
  businessName: 'Prime Engineering',
  ownerPhone: '+919876543210',
  publishedVersion: null,
  publicUrl: null,
  demo: true,
} as unknown as WebsiteDto;
const business = {
  id: 'b1',
  ownerId: 'o1',
  ownerName: 'Rahul Patel',
  name: 'Prime Engineering',
  contactNormalized: '+919876543210',
  contactOriginal: '98765 43210',
  flags: [],
} as unknown as BusinessDto;

function show() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queries}>
      <ShareButton websiteId="w1" businessId="b1" />
    </QueryClientProvider>,
  );
}
const panelSend = () =>
  screen
    .getAllByRole('button', { name: 'Send on WhatsApp' })
    .find((b) => b.getAttribute('type') === 'submit')!;
async function openPanel(title: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
  await screen.findByLabelText('Owner name');
  return screen.getByRole('dialog', { name: title });
}

describe('the panel for a website with demo software', () => {
  let tab: { opener: unknown; closed: boolean; close: () => void; location: { href: string } };
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    tab = { opener: window, closed: false, close: vi.fn(), location: { href: 'about:blank' } };
    vi.spyOn(api, 'website').mockResolvedValue(site);
    vi.spyOn(api, 'business').mockResolvedValue(business);
    vi.spyOn(api, 'shareWebsite').mockResolvedValue({
      url: SHARE,
      expiresAt: null,
      kind: 'share',
      demoUrl: DEMO,
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('says so in the title and shows the second template with placeholders for both links', async () => {
    vi.spyOn(api, 'whatsapp').mockRejectedValue(new Error('offline'));
    show();
    await openPanel('Send website and demo software on WhatsApp');
    expect(screen.getByLabelText('Message').textContent).toBe(
      both('Rahul', 'Prime Engineering', '[website link]', '[demo software link]'),
    );
  });

  it('shows the public address and its demo once published', async () => {
    vi.spyOn(api, 'whatsapp').mockRejectedValue(new Error('offline'));
    vi.spyOn(api, 'website').mockResolvedValue({
      ...site,
      publishedVersion: 1,
      publicUrl: 'https://app.example/sites/prime',
    } as WebsiteDto);
    show();
    await openPanel('Send website and demo software on WhatsApp');
    expect(screen.getByLabelText('Message').textContent).toBe(
      both(
        'Rahul',
        'Prime Engineering',
        'https://app.example/sites/prime',
        'https://app.example/sites/prime/app/dashboard',
      ),
    );
  });

  it('opens WhatsApp with both real links', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue({ configured: false, senderDisplay: null, webhooks: false });
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel('Send website and demo software on WhatsApp');
    await userEvent.click(panelSend());
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/));
    expect(decodeURIComponent(tab.location.href.split('?text=')[1]!)).toBe(
      both('Rahul', 'Prime Engineering', SHARE, DEMO),
    );
  });

  it('offers WhatsApp instead, with both links, when the second template is not approved', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue({
      configured: true,
      senderDisplay: '+91 98250 00000',
      webhooks: false,
    });
    const send = vi
      .spyOn(api, 'sendWhatsApp')
      .mockRejectedValue(
        new ApiError(
          502,
          'WHATSAPP_TEMPLATE',
          'The WhatsApp message template is not approved yet or does not match. Ask an administrator.',
        ),
      );
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel('Send website and demo software on WhatsApp');
    await userEvent.click(panelSend());
    expect(send).toHaveBeenCalledWith('w1', { to: '+919876543210', ownerName: 'Rahul Patel' });
    expect((await screen.findByRole('alert')).textContent).toContain('not approved yet');
    await userEvent.click(screen.getByRole('button', { name: 'Open in WhatsApp instead' }));
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/));
    expect(decodeURIComponent(tab.location.href.split('?text=')[1]!)).toBe(
      both('Rahul', 'Prime Engineering', SHARE, DEMO),
    );
  });

  it('keeps the website-only panel exactly as before when there is no demo', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue({ configured: false, senderDisplay: null, webhooks: false });
    vi.spyOn(api, 'website').mockResolvedValue({ ...site, demo: false } as WebsiteDto);
    vi.spyOn(api, 'shareWebsite').mockResolvedValue({ url: SHARE, expiresAt: null, kind: 'share' });
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel('Send website on WhatsApp');
    expect(screen.queryByText(/demo software/i)).toBeNull();
    await userEvent.click(panelSend());
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\//));
    expect(decodeURIComponent(tab.location.href.split('?text=')[1]!)).toBe(
      `Hello Rahul, we have prepared a website for Prime Engineering. Take a look: ${SHARE}\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you`,
    );
  });
});
