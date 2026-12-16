import type { BusinessDto, WebsiteDto, WhatsAppMessageDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShareButton } from '../src/components/ShareButton.tsx';
import { api, ApiError } from '../src/lib/api.ts';
import { shareMessage, whatsappUrl } from '../src/lib/whatsapp.ts';

const SHARE = 'https://app.example/s/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';

describe('the WhatsApp message', () => {
  it('goes to the owner number, digits only, with the message encoded', () => {
    const text = shareMessage({
      ownerName: 'Rahul Patel',
      businessName: 'Prime & Sons',
      link: { url: SHARE, kind: 'share' },
    });
    expect(text).toBe(
      `Hello Rahul, we have prepared a website for Prime & Sons. Take a look: ${SHARE}\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you`,
    );
    const url = whatsappUrl('+91 98765-43210', text);
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    expect(url).toContain('Prime%20%26%20Sons');
    expect(url).toContain('%0A%0AIf%20you%20like');
    expect(decodeURIComponent(url.split('?text=')[1]!)).toBe(text);
  });

  it('lets the sender choose the contact when the number is not known', () => {
    const text = shareMessage({
      ownerName: null,
      businessName: 'Prime',
      link: { url: 'https://app.example/sites/prime', kind: 'published' },
    });
    expect(text).toBe(
      'Hello there, we have prepared a website for Prime. Take a look: https://app.example/sites/prime\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you',
    );
    expect(whatsappUrl(null, text)).toMatch(/^https:\/\/wa\.me\/\?text=Hello%20there/);
  });

  it('stays short with very long names', () => {
    const text = shareMessage({
      ownerName: 'A'.repeat(200),
      businessName: 'B'.repeat(500),
      link: { url: SHARE, kind: 'share' },
    });
    // The template's fixed words add about 150 characters; the names stay capped.
    expect(text.length).toBeLessThan(450);
  });
});

const site = {
  id: 'w1',
  businessName: 'Prime Engineering',
  ownerPhone: '+919876543210',
  publishedVersion: null,
  publicUrl: null,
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

function show(props: Partial<Parameters<typeof ShareButton>[0]> = {}) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queries}>
      <ShareButton websiteId="w1" businessId="b1" {...props} />
    </QueryClientProvider>,
  );
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const sendButton = () => screen.getByRole('button', { name: 'Send on WhatsApp', hidden: false });
/** Opens the panel and waits for the owner's details. */
async function openPanel() {
  await userEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
  await screen.findByLabelText('Owner name');
  return screen.getByRole('dialog', { name: 'Send website on WhatsApp' });
}
/** The send button inside the panel. */
const panelSend = () =>
  screen
    .getAllByRole('button', { name: 'Send on WhatsApp' })
    .find((b) => b.getAttribute('type') === 'submit')!;

describe('the Send on WhatsApp panel', () => {
  let tab: { opener: unknown; closed: boolean; close: () => void; location: { href: string } };
  beforeEach(() => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    tab = { opener: window, closed: false, close: vi.fn(), location: { href: 'about:blank' } };
    vi.spyOn(api, 'website').mockResolvedValue(site);
    vi.spyOn(api, 'business').mockResolvedValue(business);
    vi.spyOn(api, 'shareWebsite').mockResolvedValue({ url: SHARE, expiresAt: null, kind: 'share' });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the owner name, number and company, and the message, before anything is sent', async () => {
    const open = vi.spyOn(window, 'open');
    show();
    await openPanel();
    expect(open).not.toHaveBeenCalled();
    expect(field('Owner name').value).toBe('Rahul Patel');
    expect(field('Mobile number').value).toBe('+919876543210');
    expect(field('Company name').value).toBe('Prime Engineering');
    expect(field('Company name').readOnly).toBe(true);
    expect(screen.queryByText('Number not confirmed')).toBeNull();
    const message = screen.getByLabelText('Message');
    expect(message.textContent).toBe(
      'Hello Rahul, we have prepared a website for Prime Engineering. Take a look: [website link]\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you',
    );
    await userEvent.clear(field('Owner name'));
    await userEvent.type(field('Owner name'), 'Amit');
    expect(message.textContent).toMatch(/^Hello Amit, /);
  });

  it('shows the public address in the message once published', async () => {
    vi.spyOn(api, 'website').mockResolvedValue({
      ...site,
      publishedVersion: 1,
      publicUrl: 'https://app.example/sites/prime',
    } as WebsiteDto);
    show();
    await openPanel();
    expect(screen.getByLabelText('Message').textContent).toBe(
      'Hello Rahul, we have prepared a website for Prime Engineering. Take a look: https://app.example/sites/prime\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you',
    );
  });

  it('notes a number that is not confirmed and offers the number heard', async () => {
    vi.spyOn(api, 'website').mockResolvedValue({ ...site, ownerPhone: null });
    vi.spyOn(api, 'business').mockResolvedValue({
      ...business,
      flags: [{ code: 'CHECK_HEARD_NUMBER', field: 'contact_number', message: 'Check.' }],
    } as BusinessDto);
    show();
    await openPanel();
    expect(screen.getByText('Number not confirmed')).toBeTruthy();
    expect(field('Mobile number').value).toBe('+919876543210');
  });

  it('leaves the number empty and focused when none is known', async () => {
    vi.spyOn(api, 'website').mockResolvedValue({ ...site, ownerPhone: null });
    vi.spyOn(api, 'business').mockResolvedValue({
      ...business,
      contactNormalized: null,
      contactOriginal: null,
    } as BusinessDto);
    show();
    await openPanel();
    expect(field('Mobile number').value).toBe('');
    expect(document.activeElement).toBe(field('Mobile number'));
  });

  it('checks the number before sending', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const save = vi.spyOn(api, 'updateOwner').mockResolvedValue({ ok: true });
    show();
    await openPanel();
    for (const wrong of ['', '12345', 'abc']) {
      await userEvent.clear(field('Mobile number'));
      if (wrong) await userEvent.type(field('Mobile number'), wrong);
      await userEvent.click(panelSend());
      expect((await screen.findByRole('alert')).textContent).toBe(
        'Enter a valid mobile number, for example 98250 12345.',
      );
    }
    expect(open).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('sends to the confirmed number at once, without saving anything', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const save = vi.spyOn(api, 'updateOwner');
    show();
    await openPanel();
    await userEvent.click(panelSend());
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBeNull();
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/));
    expect(decodeURIComponent(tab.location.href)).toContain(
      `Hello Rahul, we have prepared a website for Prime Engineering. Take a look: ${SHARE}\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you`,
    );
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['98250 12345', '+919825012345'],
    ['+91 98250-12345', '+919825012345'],
    ['098250 12345', '+919825012345'],
    ['+44 7911 123456', '+447911123456'],
  ])('sends to a number typed as %s and saves it with a changed name', async (typed, e164) => {
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const save = vi.spyOn(api, 'updateOwner').mockResolvedValue({ ok: true });
    show();
    await openPanel();
    await userEvent.clear(field('Mobile number'));
    await userEvent.type(field('Mobile number'), typed);
    await userEvent.clear(field('Owner name'));
    await userEvent.type(field('Owner name'), 'Rahul Bhai Patel');
    await userEvent.click(panelSend());
    await waitFor(() =>
      expect(tab.location.href.startsWith(`https://wa.me/${e164.slice(1)}?text=Hello%20Rahul%2C`)).toBe(true),
    );
    expect(save).toHaveBeenCalledWith('o1', { contactNumber: e164, fullName: 'Rahul Bhai Patel' });
  });

  it('still sends when the details cannot be saved', async () => {
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const save = vi
      .spyOn(api, 'updateOwner')
      .mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'You do not have permission to do this.'));
    show();
    await openPanel();
    await userEvent.clear(field('Mobile number'));
    await userEvent.type(field('Mobile number'), '98250 12345');
    await userEvent.click(panelSend());
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919825012345\?text=/));
    expect(save).toHaveBeenCalledWith('o1', { contactNumber: '+919825012345' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes with Cancel or Escape and sends nothing', async () => {
    const open = vi.spyOn(window, 'open');
    show();
    await openPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await openPanel();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(sendButton());
  });

  it('shows the link to open by hand when the browser blocks the new tab', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    show();
    await openPanel();
    await userEvent.click(panelSend());
    const fallback = await screen.findByRole('link', { name: 'Open WhatsApp' });
    expect(fallback.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(fallback.getAttribute('rel')).toContain('noopener');
  });

  it('says calmly when the link could not be made, closes the blank tab and keeps the panel', async () => {
    vi.spyOn(api, 'shareWebsite').mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'secret detail'));
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel();
    await userEvent.click(panelSend());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not create the link. Please try again.',
    );
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(tab.close).toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((panelSend() as HTMLButtonElement).disabled).toBe(false);
  });

  it('copies the same link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show({ copy: true });
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SHARE));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
  });
});

describe('sending from the WhatsApp Business number', () => {
  let tab: { opener: unknown; closed: boolean; close: () => void; location: { href: string } };
  const configured = { configured: true, senderDisplay: '+91 98250 00000', webhooks: true };
  const message = (status: WhatsAppMessageDto['status'], extra: Partial<WhatsAppMessageDto> = {}) => ({
    id: 'm1',
    websiteId: 'w1',
    businessId: 'b1',
    to: '+919876543210',
    status,
    errorCode: null,
    errorMessage: null,
    createdAt: '',
    updatedAt: '',
    ...extra,
  });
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
    vi.spyOn(api, 'shareWebsite').mockResolvedValue({ url: SHARE, expiresAt: null, kind: 'share' });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('sends without opening WhatsApp, and shows the delivery receipts', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue(configured);
    const open = vi.spyOn(window, 'open');
    const send = vi
      .spyOn(api, 'sendWhatsApp')
      .mockResolvedValue({ ...message('sent'), url: SHARE, kind: 'share' });
    vi.spyOn(api, 'whatsappMessage').mockResolvedValue(message('delivered'));
    show();
    await openPanel();
    expect(screen.getByText(/Sent from \+91 98250 00000/)).toBeTruthy();
    // The approved template has no line about 7 days.
    expect(screen.getByLabelText('Message').textContent).toBe(
      'Hello Rahul, we have prepared a website for Prime Engineering. Take a look: [website link]\n\nIf you like it, we can make it live for your business. Learn more about us: https://www.kenyxai.com/\n\nThank you',
    );
    await userEvent.click(panelSend());
    expect(send).toHaveBeenCalledWith('w1', { to: '+919876543210', ownerName: 'Rahul Patel' });
    expect(open).not.toHaveBeenCalled();
    expect((await screen.findByRole('status')).textContent).toMatch(/Sent ✓|Delivered ✓✓/);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Delivered ✓✓'));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('explains a refusal calmly and offers WhatsApp instead', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue(configured);
    vi.spyOn(api, 'sendWhatsApp').mockRejectedValue(
      new ApiError(422, 'WHATSAPP_INVALID_NUMBER', 'This number cannot receive WhatsApp messages.'),
    );
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel();
    await userEvent.click(panelSend());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'This number cannot receive WhatsApp messages.',
    );
    expect(open).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Open in WhatsApp instead' }));
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/));
    expect(decodeURIComponent(tab.location.href)).toContain('Learn more about us: https://www.kenyxai.com/');
  });

  it('keeps opening WhatsApp when the server has no sender set up', async () => {
    vi.spyOn(api, 'whatsapp').mockResolvedValue({ configured: false, senderDisplay: null, webhooks: false });
    const send = vi.spyOn(api, 'sendWhatsApp');
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    await openPanel();
    expect(screen.queryByText(/Sent from/)).toBeNull();
    await userEvent.click(panelSend());
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/));
    expect(send).not.toHaveBeenCalled();
  });
});
