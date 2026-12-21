import type { FeaturesDto, LeadDto, LeadsSummaryDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
import { en } from '../src/i18n/en.ts';
import { allowSteps } from '../src/lib/micPermission.ts';
import { UserContext } from '../src/lib/session.ts';
import { App } from '../src/App.tsx';
import { Leads } from '../src/pages/admin/Leads.tsx';
import { EVENT_KEY, QuickLead } from '../src/pages/QuickLead.tsx';
import { crowd, over, talk } from './voice.ts';

// Quick lead capture: the voice-first quick page (with typing as the fallback) and the Leads page.

const ADMIN = { id: 'u1', name: 'Asha Mehta', email: 'a@example.com', role: 'ADMIN', organization: 'Org' };
const OPERATOR = { ...ADMIN, id: 'u2', role: 'OPERATOR' };

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

const show = (ui: ReactNode, user = ADMIN) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={user as UserDto}>
        <MemoryRouter>
          <Routes>
            <Route path="*" element={ui} />
            <Route path="/meetings/:id" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

const lead = (over: Partial<LeadDto> = {}): LeadDto => ({
  id: 'l1',
  name: 'Ramesh Patel',
  phone: '+919876543210',
  phoneAsHeard: '98765 43210',
  phoneCheck: false,
  event: 'Rajkot Expo 2026',
  note: null,
  source: 'voice',
  status: 'new',
  createdBy: 'Chirag',
  meetingId: null,
  audio: null,
  heard: null,
  viaLink: false,
  createdAt: '2026-12-17T10:00:00.000Z',
  ...over,
});
const SUMMARY: LeadsSummaryDto = {
  counts: { new: 2, contacted: 1, interviewed: 0, all: 3 },
  today: 3,
  events: ['Rajkot Expo 2026'],
};
const features = (stt: boolean) =>
  ({ stt: { configured: stt, provider: stt ? 'openai' : null, message: null } }) as unknown as FeaturesDto;

/** The microphone's track: stopped when the page lets the microphone go */
const track = { stop: vi.fn(), enabled: true, onended: null as (() => void) | null };
/** Where the samples of the microphone come in (public/clip-worklet.js) */
let port: { onmessage: ((e: { data: Float32Array }) => void) | null } = { onmessage: null };
/** How loud the level meter reads the microphone, 0–255; and every audio context made */
let loud = 0;
const made: FakeAudioContext[] = [];
class FakeAudioContext {
  state = 'running';
  sampleRate = 16_000;
  destination = {};
  audioWorklet = { addModule: async () => undefined };
  resume = async () => undefined;
  close = vi.fn(() => Promise.resolve());
  source = { connect: vi.fn(), disconnect: vi.fn() };
  constructor() {
    made.push(this);
  }
  createMediaStreamSource() {
    return this.source;
  }
  createAnalyser() {
    return {
      fftSize: 0,
      smoothingTimeConstant: 0,
      frequencyBinCount: 128,
      disconnect: vi.fn(),
      getByteFrequencyData: (a: Uint8Array) => a.fill(loud),
    };
  }
}
class FakeWorkletNode {
  port: typeof port = { onmessage: null };
  constructor() {
    port = this.port;
  }
  connect() {}
}
const getUserMedia = vi.fn();
const microphone = (works = true) => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  made.length = 0;
  loud = 0;
  track.stop.mockClear();
  track.enabled = true;
  getUserMedia.mockReset().mockImplementation(async () => {
    if (!works) throw new Error('denied');
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'leadsSummary').mockResolvedValue(SUMMARY);
  vi.spyOn(api, 'features').mockResolvedValue(features(true));
  vi.spyOn(api, 'quickLeadLink').mockResolvedValue(null);
  vi.spyOn(api, 'latestLeads').mockResolvedValue([]);
  vi.spyOn(api, 'deviceLeads').mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Sound into the open microphone, all at once */
const hear = (sound: Float32Array) =>
  act(() => {
    for (let i = 0; i < sound.length; i += 2048) port.onmessage?.({ data: sound.slice(i, i + 2048) });
  });
const ROOM = -60;
/** Someone close says something for a moment, not finished yet */
const words = () => over(crowd(2.2, ROOM, 3), [1, talk(1.2, -26)]);
/** … and is silent long enough after it for the page to notice by itself */
const said = () => over(crowd(5.4, ROOM, 3), [1, talk(1.4, -26)]);
const listening = () => screen.findByText('Listening… tap to stop');
/** Presses the microphone, speaks, then stop: the voice note is sent. */
const speak = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
  await listening();
  hear(words());
  await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
};

describe('the quick page, voice first', () => {
  it('shows what was heard large, saves with one tap, and is ready for the next person', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n1',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Maru naam Ramesh Patel chhe, number 9876543210',
    });
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    show(<QuickLead />);
    const mic = await screen.findByRole('button', { name: 'Tell us your name and number' });
    await waitFor(() => expect(document.activeElement).toBe(mic));
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    expect(heard).toHaveBeenCalledWith(expect.any(Blob), 'audio/wav');
    expect(within(card).getByText('Ramesh Patel')).toBeTruthy();
    expect(within(card).getByText('+91 98765 43210')).toBeTruthy();
    // Counted down first; Save does not wait for that
    expect(within(card).getByText('Saving in 5…')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledWith({
      name: 'Ramesh Patel',
      phone: '98765 43210',
      source: 'voice',
      noteId: 'n1',
    });
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Check and save' })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Tell us your name and number' }),
      ),
    );
    // Only that it worked, without the name or number (those are in the list), gone after a while
    const note = screen.getByText('Saved successfully').closest('.ql-saved')!;
    // Read out once: the card itself is for the eyes, the words are in one live region
    expect(note.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    expect(document.querySelector('.ql-said')?.textContent).toBe(
      'Saved successfully. Name and number saved.',
    );
    expect(note.closest('.ql-main')).toBeTruthy();
    expect(note.textContent).toBe('Saved successfullyName and number saved.');
    expect(screen.queryByText('Ramesh Patel', { exact: true })).toBeNull();
    await waitFor(() => expect(screen.queryByText('Saved successfully')).toBeNull(), { timeout: 6000 });
    expect(document.querySelector('.ql-said')?.textContent).toBe('');
    expect(screen.getByText('Tap the mic and tell us your name and number')).toBeTruthy();
  }, 15_000);

  it('a save that fails is kept and sent again; a recording started right after clears the confirmation', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n9',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Ramesh Patel 9876543210',
    });
    const save = vi.spyOn(api, 'saveLead').mockRejectedValueOnce(new Error('broken'));
    show(<QuickLead />);
    await speak();
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/1 lead is kept here and saved by itself/)).toBeTruthy();
    expect(document.querySelector('.ql-saved')).toBeNull();
    expect(document.querySelector('.ql-said')?.textContent).toBe('');
    save.mockResolvedValue({ lead: lead(), duplicate: false });
    await screen.findByText('Saved successfully', undefined, { timeout: 4000 });
    expect(save).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/kept here/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Listening… tap to stop');
    expect(document.querySelector('.ql-saved')).toBeNull();
    expect(document.querySelector('.ql-said')?.textContent).toBe('');
  });

  it('marks an incomplete number, lets the person fix it by typing, and records again', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n2',
      name: 'Suresh',
      phone: null,
      number: '98765 43',
      check: true,
      heard: 'Naam Suresh, number nine eight seven six five four three',
    });
    const save = vi
      .spyOn(api, 'saveLead')
      .mockResolvedValue({ lead: lead({ name: 'Suresh Shah' }), duplicate: true });
    show(<QuickLead />);
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    // Shown as heard, with the warning, and longer before it is saved; Edit opens it for typing
    expect(within(card).getByText('98765 43')).toBeTruthy();
    expect(within(card).getByText('Saving in 10…')).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Edit mobile number' }));
    expect(within(card).queryByText(/Saving in/)).toBeNull();
    const number = within(card).getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement;
    expect(number.value).toBe('98765 43');
    expect(within(card).getByText(/Not a 10-digit mobile number/)).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Edit name' }));
    const name = within(card).getByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Suresh Shah');
    await userEvent.clear(number);
    await userEvent.type(number, '9876543210');
    expect(within(card).getByText('+91 98765 43210')).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Record again' }));
    expect(heard).toHaveBeenCalledTimes(1);
    await listening();
    hear(words());
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    const again = await screen.findByRole('form', { name: 'Check and save' });
    expect(heard).toHaveBeenCalledTimes(2);
    await userEvent.click(within(again).getByRole('button', { name: 'Edit mobile number' }));
    await userEvent.clear(within(again).getByRole('textbox', { name: 'Mobile number' }));
    await userEvent.type(within(again).getByRole('textbox', { name: 'Mobile number' }), '9876543210');
    await userEvent.click(within(again).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Already saved')).toBeTruthy();
    expect(screen.getByText('We already have this number.')).toBeTruthy();
  });

  it('says what was wrong: no words, words without a number, nobody close, no sound', async () => {
    microphone();
    const nothing = { noteId: 'n3', name: null, phone: null, number: '', check: true, heard: '' };
    const voice = vi.spyOn(api, 'leadVoice').mockResolvedValue(nothing);
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    show(<QuickLead />);
    await speak();
    expect(await screen.findByText('We couldn’t make out the words.')).toBeTruthy();
    // Only said; no warning, nobody is asked for anything
    expect(screen.queryByRole('alert')).toBeNull();
    // Of no use to anyone: its note is removed at once
    expect(discard).toHaveBeenCalledWith('n3', 'unclear');
    voice.mockResolvedValue({ ...nothing, heard: 'Come this way' });
    await speak();
    await screen.findByText(/No name or number in that/);
    expect(screen.getByText('Heard: “Come this way”')).toBeTruthy();
    voice.mockClear();
    const tap = async (sound: Float32Array) => {
      await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
      await listening();
      hear(sound);
      await new Promise((r) => setTimeout(r, 200));
      await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    };
    await tap(crowd(4, -40));
    expect(await screen.findByText(/We couldn’t hear anyone close to the phone/)).toBeTruthy();
    await tap(new Float32Array(16_000 * 4));
    expect(await screen.findByText(/No sound came from the microphone/)).toBeTruthy();
    // Neither was sent anywhere
    expect(voice).not.toHaveBeenCalled();
  });

  it('stays on the microphone while voice fails, and goes on as soon as it works', async () => {
    microphone();
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockRejectedValueOnce(new ApiError(503, 'VOICE_UNAVAILABLE', 'No voice.', { noteId: 'n4' }))
      .mockResolvedValue({
        noteId: 'n5',
        name: 'Ramesh Patel',
        phone: '+919876543210',
        number: '',
        check: false,
        heard: 'Ramesh Patel 9876543210',
      });
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    show(<QuickLead />);
    await speak();
    expect(await screen.findByText(/Voice is not answering right now/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeTruthy();
    const card = await screen.findByRole('form', { name: 'Check and save' }, { timeout: 4000 });
    expect(within(card).getByText('Ramesh Patel')).toBeTruthy();
    expect(voice).toHaveBeenCalledTimes(2);
    expect(discard).toHaveBeenCalledWith('n4', 'failed');
  });

  it('opens the typed form when this browser can never use the microphone', async () => {
    vi.stubGlobal('AudioWorkletNode', undefined);
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    expect(await screen.findByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.getByText('This browser cannot use the microphone here.')).toBeTruthy();
  });

  it('stays on the microphone when the server has no speech-to-text, and says so', async () => {
    vi.spyOn(api, 'features').mockResolvedValue(features(false));
    show(<QuickLead />);
    expect(await screen.findByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });
});

describe('typing instead', () => {
  it('saves, clears at once and keeps the cursor in Name', async () => {
    const save = vi
      .spyOn(api, 'saveLead')
      .mockResolvedValue({ lead: lead({ source: 'typed' }), duplicate: false });
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    const phone = screen.getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement;
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, 'ramesh patel');
    await userEvent.type(phone, '098765-43210');
    expect(screen.getByText('+91 98765 43210')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect(save).toHaveBeenCalledWith({
      name: 'ramesh patel',
      phone: '98765 43210',
      source: 'typed',
    });
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
    expect(name.value).toBe('');
    expect(phone.value).toBe('');
    expect(document.activeElement).toBe(name);
    await userEvent.click(screen.getByRole('button', { name: 'Use voice instead' }));
    expect(screen.getByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
  });

  it('asks for the number, and marks one that is not a mobile number', async () => {
    const save = vi.spyOn(api, 'saveLead');
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Amit{Enter}');
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a 10-digit mobile number');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '98765 4321');
    expect(screen.getByText(/Not a 10-digit mobile number/)).toBeTruthy();
  });

  it('asks for no event, and an event remembered on this device before is not saved with a lead', async () => {
    localStorage.setItem(EVENT_KEY, 'Rajkot Expo 2026');
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    show(<QuickLead />);
    expect(screen.queryByRole('textbox', { name: 'Event' })).toBeNull();
    expect(screen.queryByPlaceholderText(/Event/)).toBeNull();
    expect(localStorage.getItem(EVENT_KEY)).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Amit');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9876543210{Enter}');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).not.toHaveProperty('event');
  });
});

describe('the note', () => {
  const HEARD = {
    noteId: 'n1',
    name: 'Ramesh Patel',
    phone: '+919876543210',
    number: '',
    check: false,
    heard: 'Ramesh Patel 9876543210',
  };
  const note = () => screen.getByRole('textbox', { name: 'Note' }) as HTMLTextAreaElement;

  it('typed: Enter begins a new line, it is saved with the lead and then empty', async () => {
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    show(<QuickLead />);
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(note().placeholder).toBe('Anything to remember? (optional)');
    expect(note().maxLength).toBe(500);
    // Under the mobile number, above Save lead
    const order = [screen.getByRole('textbox', { name: 'Mobile number' }), note()];
    order.push(screen.getByRole('button', { name: 'Save lead' }) as never);
    for (const [a, b] of [order.slice(0, 2), order.slice(1)]) {
      expect(a!.compareDocumentPosition(b!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Ramesh');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9876543210');
    await userEvent.type(note(), 'Wants a catalogue{Enter}Call after 6');
    expect(save).not.toHaveBeenCalled();
    expect(note().value).toBe('Wants a catalogue\nCall after 6');
    await userEvent.click(screen.getByRole('button', { name: 'Save lead' }));
    expect(save).toHaveBeenCalledWith({
      name: 'Ramesh',
      phone: '98765 43210',
      note: 'Wants a catalogue\nCall after 6',
      source: 'typed',
    });
    await waitFor(() => expect(note().value).toBe(''));
  });

  it('comes back after the tab is loaded again, and × asks before throwing it away', async () => {
    show(<QuickLead />);
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    await userEvent.type(note(), 'Only a note');
    cleanup();
    show(<QuickLead />);
    expect(note().value).toBe('Only a note');
    await userEvent.click(screen.getByRole('button', { name: 'Close quick lead' }));
    const ask = screen.getByRole('dialog', { name: 'Discard this lead?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(note().value).toBe('Only a note');
    await userEvent.click(screen.getByRole('button', { name: 'Close quick lead' }));
    await userEvent.click(within(ask).getByRole('button', { name: 'Discard' }));
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(note().value).toBe('');
  });

  it('on what was heard: empty, stops the countdown, comes back after a reload, saved with Save', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue(HEARD);
    const save = vi
      .spyOn(api, 'saveLead')
      .mockRejectedValueOnce(new Error('broken'))
      .mockResolvedValue({ lead: lead(), duplicate: false });
    show(<QuickLead />);
    await speak();
    await screen.findByText('Saving in 5…');
    expect(note().value).toBe('');
    await userEvent.type(note(), 'Two shops{Enter}in Rajkot');
    expect(screen.queryByText(/Saving in/)).toBeNull();
    expect(save).not.toHaveBeenCalled();
    cleanup();
    show(<QuickLead />);
    await screen.findByRole('form', { name: 'Check and save' });
    expect(note().value).toBe('Two shops\nin Rajkot');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    // Kept with the lead while it could not be saved
    await screen.findByText('Saved successfully', undefined, { timeout: 4000 });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({
      name: 'Ramesh Patel',
      phone: '98765 43210',
      source: 'voice',
      noteId: 'n1',
      note: 'Two shops\nin Rajkot',
    });
    expect(sessionStorage.getItem('kenyx.draft:ql:confirm')).toBeNull();
  });

  it.each([
    ['the link', 't'.repeat(43)],
    ['a remembered device', null],
  ])('goes with leads typed and heard through %s', async (_, token) => {
    microphone();
    vi.spyOn(api, 'quickLinkVoice').mockResolvedValue(HEARD);
    const row = { id: 'r1', key: 'k1', name: 'N', phone: null, phoneAsHeard: '', phoneCheck: false };
    const save = vi.spyOn(api, 'quickLinkSave').mockResolvedValue(row);
    show(<QuickLead link={{ token, organization: 'Expo Team', voice: true }} />);
    await speak();
    await screen.findByText('Saving in 5…');
    await userEvent.type(note(), 'Heard one');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(token, expect.objectContaining({ note: 'Heard one' })),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9876543210');
    await userEvent.type(note(), 'Typed one');
    await userEvent.click(screen.getByRole('button', { name: 'Save lead' }));
    expect(save).toHaveBeenLastCalledWith(token, expect.objectContaining({ note: 'Typed one' }));
    await waitFor(() => expect(note().value).toBe(''));
  });
});

describe('the mobile number mask', () => {
  /** The typed form, with its Mobile number field */
  const typedForm = async () => {
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    return screen.getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement;
  };

  it('shows +91 in front, takes digits only and shows them as 98765 43210', async () => {
    const number = await typedForm();
    expect(number.placeholder).toBe('98765 43210');
    expect(number.inputMode).toBe('numeric');
    expect(number.getAttribute('autocomplete')).toBe('tel-national');
    expect(number.parentElement!.querySelector('.ql-tel-prefix')!.textContent).toBe('+91');
    await userEvent.type(number, '98a7b6-5(4)3 2.1x0');
    expect(number.value).toBe('98765 43210');
    expect(screen.getByText('+91 98765 43210')).toBeTruthy();
  });

  it('keeps ten digits at most', async () => {
    const number = await typedForm();
    await userEvent.type(number, '987654321099');
    expect(number.value).toBe('98765 43210');
  });

  it.each([['+91 98765-43210'], ['09876543210'], ['919876543210'], ['0091 98765 43210'], ['(98765) 43210']])(
    'fills the mask from a pasted %s',
    async (pasted) => {
      const number = await typedForm();
      await userEvent.click(number);
      await userEvent.paste(pasted);
      expect(number.value).toBe('98765 43210');
    },
  );

  it('a pasted number with too many digits changes nothing, and is answered until the digits change', async () => {
    const number = await typedForm();
    await userEvent.type(number, '98765');
    await userEvent.paste('+91 98250-123456');
    expect(number.value).toBe('98765');
    expect(screen.getByRole('alert').textContent).toBe('A mobile number has 10 digits.');
    await userEvent.type(number, '4');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Backspace just after the space removes the digit before it', async () => {
    const number = await typedForm();
    await userEvent.type(number, '9876543210');
    await userEvent.type(number, '{Backspace}', { initialSelectionStart: 6, initialSelectionEnd: 6 });
    expect(number.value).toBe('98764 3210');
    expect(number.selectionStart).toBe(4);
  });

  it('saves only a 10-digit number starting 6 to 9', async () => {
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    const number = await typedForm();
    await userEvent.type(number, '5876543210{Enter}');
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a 10-digit mobile number');
    expect(screen.getByText(/Not a 10-digit mobile number/)).toBeTruthy();
    expect(number.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(number);
    await userEvent.clear(number);
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.type(number, '98765 432{Enter}');
    expect(save).not.toHaveBeenCalled();
    await userEvent.type(number, '10{Enter}');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ phone: '98765 43210' }));
  });

  it('puts a number heard in part into the mask, marked to check', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n5',
      name: 'Suresh',
      phone: null,
      number: '0 98765-43',
      check: true,
      heard: 'Naam Suresh, number zero nine eight seven six five four three',
    });
    const save = vi.spyOn(api, 'saveLead');
    show(<QuickLead />);
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    await userEvent.click(within(card).getByRole('button', { name: 'Edit mobile number' }));
    const number = within(card).getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement;
    expect(number.value).toBe('98765 43');
    expect(within(card).getByText(/Not a 10-digit mobile number/)).toBeTruthy();
    await userEvent.click(number);
    await userEvent.paste('98250123456');
    expect(number.value).toBe('98765 43');
    expect(within(card).getByRole('alert').textContent).toBe('A mobile number has 10 digits.');
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    expect(within(card).getByRole('alert').textContent).toBe('Enter a 10-digit mobile number');
  });
});

describe('closing the quick page', () => {
  /** Opened from `from` (or directly), with where the person lands shown after */
  const open = (from?: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UserContext value={ADMIN as UserDto}>
          <MemoryRouter
            initialEntries={from ? [from, '/leads/new'] : ['/leads/new']}
            initialIndex={from ? 1 : 0}
          >
            <Routes>
              <Route path="/leads/new" element={<QuickLead />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </MemoryRouter>
        </UserContext>
      </QueryClientProvider>,
    );
  const close = () => screen.getByRole('button', { name: 'Close quick lead' });
  const noClose = () => expect(screen.queryByRole('button', { name: 'Close quick lead' })).toBeNull();

  it('shows no × on the microphone at rest, and Esc does nothing there', async () => {
    open('/meetings/m1');
    await screen.findByRole('button', { name: 'Type instead' });
    noClose();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('where')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
  });

  /** The microphone at rest, on the quick page: nothing left, no × */
  const atMic = async () => {
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.getByText('Tap the mic and tell us your name and number')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Type your name and number' })).toBeNull();
    expect(screen.queryByTestId('where')).toBeNull();
    noClose();
  };

  it('with nothing typed, × goes back to the microphone at once, on the same page', async () => {
    const discard = vi.spyOn(api, 'discardLeadVoice');
    open('/meetings/m1');
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    expect(close().getAttribute('title')).toBe('Close');
    await userEvent.click(close());
    await atMic();
    expect(discard).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opened directly, × stays on the page too; Esc is the same as ×', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    expect(close()).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await atMic();
  });

  it('in a browser without a microphone, × still shows it; tapping it shows the typed form and why', async () => {
    vi.stubGlobal('AudioWorkletNode', undefined);
    open('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Voice is not available right now, please type.');
    await userEvent.click(close());
    await atMic();
    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    expect(screen.getByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
  });

  it('shows × while listening, beside Cancel, and on what was heard; not again once saved', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n6',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Maru naam Ramesh Patel chhe',
    });
    vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    open('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Listening… tap to stop');
    expect(close()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel recording' })).toBeTruthy();
    hear(words());
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const card = await screen.findByRole('form', { name: 'Check and save' });
    expect(close()).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved successfully');
    // Saved, nothing left: the microphone at rest again, without ×
    await screen.findByRole('button', { name: 'Tell us your name and number' });
    noClose();
  });

  it('asks before throwing away what is typed; Keep editing keeps it', async () => {
    open('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Ramesh');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '98765');
    await userEvent.click(close());
    const ask = screen.getByRole('dialog', { name: 'Discard this lead?' });
    expect(within(ask).getByText('The name, number and recording will not be saved.')).toBeTruthy();
    await userEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Ramesh');
    expect((screen.getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement).value).toBe('98765');
    expect(screen.queryByTestId('where')).toBeNull();
    // Esc asks the same
    await userEvent.click(screen.getByRole('textbox', { name: 'Name' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Discard this lead?' })).toBeTruthy();
  });

  it('Discard removes the recording heard at once, then shows the microphone', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n7',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Maru naam Ramesh Patel chhe',
    });
    const save = vi.spyOn(api, 'saveLead');
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    open('/meetings/m2');
    await speak();
    await screen.findByRole('form', { name: 'Check and save' });
    await userEvent.click(close());
    const ask = screen.getByRole('dialog', { name: 'Discard this lead?' });
    expect(discard).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole('button', { name: 'Discard' }));
    expect(discard).toHaveBeenCalledWith('n7', 'cancelled');
    await atMic();
    expect(save).not.toHaveBeenCalled();
  });

  it('what waits while voice fails counts as unsaved; Discard ends it', async () => {
    microphone();
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockRejectedValue(new ApiError(503, 'VOICE_UNAVAILABLE', 'No voice.', { noteId: 'n8' }));
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    open('/');
    await speak();
    await screen.findByText(/Voice is not answering right now/);
    await userEvent.click(close());
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this lead?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect(discard).toHaveBeenCalledWith('n8', 'failed');
    await atMic();
    const sent = voice.mock.calls.length;
    await new Promise((r) => setTimeout(r, 1800));
    expect(voice).toHaveBeenCalledTimes(sent);
  });

  it('Discard under what was heard throws it away and returns to the microphone', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n9',
      name: 'Suresh',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Naam Suresh',
    });
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    open('/');
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    await userEvent.click(within(card).getByRole('button', { name: 'Discard' }));
    expect(discard).toHaveBeenCalledWith('n9', 'discarded');
    expect(screen.queryByRole('form', { name: 'Check and save' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
    // Nothing left unsaved: the microphone at rest, without ×
    noClose();
  });
});

describe('the voice visualiser', () => {
  const bars = () => Array.from(screen.getByTestId('voice-bars').children) as HTMLElement[];
  const stage = () => screen.getByTestId('voice-bars').parentElement!;
  let reduced = false;

  beforeEach(() => {
    reduced = false;
    microphone();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }));
  });

  it('at rest: the bars are calm, no level meter', async () => {
    show(<QuickLead />);
    await screen.findByRole('button', { name: 'Tell us your name and number' });
    expect(stage().dataset.state).toBe('idle');
    expect(bars()).toHaveLength(28);
    expect(made).toHaveLength(0);
  });

  it('follows the voice while listening, recognises after stop, and lets the audio go', async () => {
    loud = 200;
    vi.spyOn(api, 'leadVoice').mockReturnValue(new Promise(() => {}));
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    await waitFor(() => expect(bars()[14]!.style.transform).toMatch(/^scaleY\(0\.[2-9]|^scaleY\(1/));
    // One that listens, one for the bars
    expect(made).toHaveLength(2);
    expect(Number(stage().style.getPropertyValue('--level'))).toBeGreaterThan(0.5);
    hear(words());
    expect(await screen.findByText('Hearing you…')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    // Recognising: a wave across the bars and animated dots, no level meter
    expect(await screen.findByText('Recognising')).toBeTruthy();
    expect(stage().dataset.state).toBe('reading');
    for (const ctx of made) expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalled();
    expect(bars()[14]!.style.transform).toBe('');
    expect(stage().style.getPropertyValue('--level')).toBe('');
  });

  it('lets the audio go on Cancel and when the page closes', async () => {
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    await waitFor(() => expect(made).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel recording' }));
    for (const ctx of made) expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(stage().dataset.state).toBe('idle');

    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    await waitFor(() => expect(made).toHaveLength(4));
    cleanup();
    for (const ctx of made) expect(ctx.close).toHaveBeenCalledTimes(1);
  });

  it('asks to hold the phone closer for a faint voice, and says when there is no sound at all', async () => {
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    expect(screen.getByText('Tell us your name and number, close to the phone')).toBeTruthy();
    hear(over(crowd(5, -64, 3), [1.5, talk(3.4, -57)]));
    expect(await screen.findByText('Hold the phone closer and speak into it')).toBeTruthy();
    hear(new Float32Array(16_000 * 3));
    expect(await screen.findByText('No sound from the microphone. Is it muted?')).toBeTruthy();
    hear(words());
    expect(await screen.findByText('Hearing you…')).toBeTruthy();
  });

  it('with reduced motion the bars stay still', async () => {
    reduced = true;
    loud = 200;
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    await new Promise((r) => setTimeout(r, 60));
    expect(bars().every((b) => b.style.transform === '')).toBe(true);
    expect(stage().style.getPropertyValue('--level')).toBe('');
  });
});

describe('hands-free: people one after another', () => {
  const answer = (over: object) => ({
    noteId: 'h1',
    name: 'Ramesh Patel',
    phone: '+919876543210',
    number: '',
    check: false,
    heard: 'Maru naam Ramesh Patel chhe',
    ...over,
  });
  const start = async () => {
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await listening();
  };
  const card = () => screen.findByRole('form', { name: 'Check and save' });

  beforeEach(() => microphone());

  it('one tap: each person is shown for saving, and after Save the next one is heard', async () => {
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockResolvedValueOnce(answer({}))
      .mockResolvedValueOnce(answer({ noteId: 'h2', name: 'Kiran Shah', phone: '+919825012345' }));
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    await start();
    // Gain is off: it would lift distant voices. Every wish can be ignored by a browser.
    expect(getUserMedia.mock.calls[0]![0].audio).toMatchObject({
      autoGainControl: { ideal: false },
      noiseSuppression: { ideal: true },
      echoCancellation: { ideal: true },
    });
    hear(said());
    await card();
    // Listening goes on meanwhile, with the same microphone
    expect(track.enabled).toBe(true);
    expect(screen.getByText(/The next person can speak now/)).toBeTruthy();
    expect(voice).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved successfully');
    await listening();
    expect(track.enabled).toBe(true);
    expect(track.stop).not.toHaveBeenCalled();
    hear(said());
    expect(within(await card()).getByText('Kiran Shah')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Record again' }));
    await listening();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('a number heard with eleven digits is not cut to ten: it is asked for again', async () => {
    vi.spyOn(api, 'leadVoice').mockResolvedValue(
      answer({ phone: null, number: '98765 432101', check: true }),
    );
    await start();
    hear(said());
    await card();
    expect(screen.getByText(/“98765 432101” was heard, which is not a ten-digit mobile number/)).toBeTruthy();
    expect(screen.queryByDisplayValue('98765 43210')).toBeNull();
  });

  it('a crowd is never sent', async () => {
    const voice = vi.spyOn(api, 'leadVoice');
    await start();
    hear(crowd(20, -38));
    await new Promise((r) => setTimeout(r, 200));
    expect(voice).not.toHaveBeenCalled();
    expect(screen.getByText('Listening… tap to stop')).toBeTruthy();
  });

  it('a name, then the number: kept, put together and marked to check', async () => {
    vi.spyOn(api, 'leadVoice')
      .mockResolvedValueOnce(answer({ phone: null, check: true, heard: 'Ramesh Patel' }))
      .mockResolvedValueOnce(answer({ noteId: 'h2', name: null, heard: '9876543210' }));
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    await start();
    hear(said());
    expect(await screen.findByText('Now tell us your mobile number')).toBeTruthy();
    expect(screen.getByText('Ramesh Patel')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    hear(said());
    const c = await card();
    expect(within(c).getByText('Ramesh Patel')).toBeTruthy();
    expect(within(c).getByText('+91 98765 43210')).toBeTruthy();
    expect(within(c).getByText('Heard: “Ramesh Patel … 9876543210”')).toBeTruthy();
    expect(within(c).getByText(/were said separately/)).toBeTruthy();
    expect(discard).toHaveBeenCalledWith('h1', 'joined');
  });

  it('two different numbers are shown with a warning', async () => {
    vi.spyOn(api, 'leadVoice').mockResolvedValue(answer({ check: true, several: ['number'] }));
    await start();
    hear(said());
    expect(within(await card()).getByText(/Two different numbers were heard/)).toBeTruthy();
  });

  it('too many voice notes: waits and goes on, without losing what was said', async () => {
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockRejectedValueOnce(new ApiError(429, 'RATE_LIMITED', 'Too many requests.'))
      .mockResolvedValueOnce(answer({}));
    await start();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      hear(said());
      await waitFor(() => expect(voice).toHaveBeenCalledTimes(1));
      // Listening goes on meanwhile
      expect(track.enabled).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(21_000));
      await card();
      expect(voice).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('only talk nearby, again and again: the microphone stays on, and nobody is asked for anything', async () => {
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockResolvedValue(answer({ name: null, phone: null, check: true, heard: 'Come this way' }));
    vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    await start();
    for (let i = 0; i < 8; i++) {
      hear(said());
      await waitFor(() => expect(voice).toHaveBeenCalledTimes(i + 1));
      expect(track.enabled).toBe(true);
    }
    expect(await screen.findByText(/No name or number in that/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('a number in groups with long pauses: kept, recognised again as one sound, and shown', async () => {
    const part = (noteId: string, number: string) =>
      answer({ noteId, name: null, phone: null, number, check: true, heard: number });
    const voice = vi
      .spyOn(api, 'leadVoice')
      .mockResolvedValueOnce(answer({ phone: null, number: '9879', check: true, heard: 'Ramesh, 9879' }))
      .mockResolvedValueOnce(part('h2', '012'))
      .mockResolvedValueOnce(part('h3', ''))
      .mockResolvedValueOnce(part('h4', '554'))
      .mockResolvedValueOnce(
        answer({ noteId: 'all', phone: '+919879012554', heard: 'Ramesh, 9879 012 554' }),
      );
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    await start();
    hear(said());
    expect(await screen.findByText('Now tell us the rest of your number')).toBeTruthy();
    expect(screen.getByText('Ramesh Patel · 9879')).toBeTruthy();
    // 9879 012 is enough to be heard again as one; that gave no more than the parts
    hear(said());
    expect(await screen.findByText('Ramesh Patel · 98790 12')).toBeTruthy();
    hear(said());
    const c = await card();
    expect(within(c).getByText('+91 98790 12554')).toBeTruthy();
    expect(within(c).getByText('Saving in 5…')).toBeTruthy();
    const sizes = voice.mock.calls.map(([b]) => b.size);
    expect(sizes[4]!).toBeGreaterThan(sizes[0]! * 2.5);
    for (const n of ['h1', 'h2', 'h3', 'h4']) expect(discard).toHaveBeenCalledWith(n, 'joined');
    expect(discard).not.toHaveBeenCalledWith('all', expect.anything());
  });

  const hide = (state: 'hidden' | 'visible') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };

  it('hidden: the microphone is let go and what is shown is saved; back: it listens again by itself', async () => {
    vi.spyOn(api, 'leadVoice').mockResolvedValue(answer({}));
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    await start();
    hear(said());
    await card();
    hide('hidden');
    expect(track.stop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    hide('visible');
    await listening();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    hear(said());
    await card();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('taken by a call: opened again by itself; where that is refused, a tap goes on', async () => {
    await start();
    act(() => track.onended?.());
    await listening();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    getUserMedia.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    act(() => track.onended?.());
    expect(await screen.findByText('Tap to continue')).toBeTruthy();
    expect(screen.getByText(/taken by another app or a call/)).toBeTruthy();
    getUserMedia.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    // Ended by hand: nothing opens it again
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    const opened = getUserMedia.mock.calls.length;
    hide('visible');
    await new Promise((r) => setTimeout(r, 50));
    expect(getUserMedia).toHaveBeenCalledTimes(opened);
  });

  it('audio the browser does not let run without a tap is not called listening', async () => {
    await start();
    hide('hidden');
    vi.stubGlobal(
      'AudioContext',
      class extends FakeAudioContext {
        override state = 'suspended';
      },
    );
    hide('visible');
    expect(await screen.findByText('Tap to continue', undefined, { timeout: 4000 })).toBeTruthy();
  });

  it('goes on listening through a long quiet time', async () => {
    await start();
    act(() => {
      const quiet = crowd(10, -62, 3);
      for (let k = 0; k < 30; k++)
        for (let i = 0; i < quiet.length; i += 2048) port.onmessage?.({ data: quiet.slice(i, i + 2048) });
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(track.stop).not.toHaveBeenCalled();
    vi.spyOn(api, 'leadVoice').mockResolvedValue(answer({}));
    hear(said());
    expect(await card()).toBeTruthy();
  }, 30_000);

  describe('saved by itself', () => {
    const PEOPLE = [
      ['Ramesh Patel', '+919876543210'],
      ['Kiran Shah', '+919825012345'],
      ['Amit Joshi', '+919712345678'],
      ['Hetal Mehta', '+919898012345'],
      ['Nilesh Vora', '+919824098240'],
    ] as const;
    const saves = () => vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    const person = (name: string | null, phone: string | null, over: object = {}) =>
      answer({
        noteId: `${name}-${phone}`,
        name,
        phone,
        check: !phone,
        heard: `${name ?? ''} ${phone ?? ''}`,
        ...over,
      });
    const QUIET = crowd(0.5, ROOM, 3);
    /** Time goes by, in a quiet room */
    const pass = async (seconds: number) => {
      for (let i = 0; i < seconds * 2; i++) {
        hear(QUIET);
        await act(() => vi.advanceTimersByTimeAsync(500));
      }
    };
    const names = (save: { mock: { calls: unknown[][] } }) =>
      save.mock.calls.map(([b]) => (b as { name: string }).name);
    const kept = () => JSON.stringify({ ...sessionStorage });
    const tester = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });

    beforeEach(async () => {
      vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await start();
    });
    afterEach(() => void vi.useRealTimers());

    it('five people in a row with one tap, each saved once', async () => {
      const save = saves();
      const voice = vi.spyOn(api, 'leadVoice');
      for (const [name, phone] of PEOPLE) {
        voice.mockResolvedValueOnce(person(name, phone));
        hear(said());
        expect(within(await card()).getByText(name)).toBeTruthy();
        await pass(6);
        expect(await screen.findByText('Saved successfully')).toBeTruthy();
        // Nothing of the person stays on the screen
        expect(document.body.textContent).not.toContain(name);
        expect(kept()).not.toContain(name);
      }
      expect(names(save)).toEqual(PEOPLE.map(([n]) => n));
      expect(save.mock.calls[0]![0]).not.toHaveProperty('check');
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(track.stop).not.toHaveBeenCalled();
    }, 30_000);

    it('counts down, and says it once to a screen reader', async () => {
      saves();
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person(...PEOPLE[0]));
      hear(said());
      const c = await card();
      const read = document.querySelector('.ql-said')!.textContent;
      expect(read).toBe('Heard: Ramesh Patel, +91 98765 43210. Saved by itself in 5 seconds.');
      await pass(2);
      expect(within(c).getByText(/Saving in [23]…/)).toBeTruthy();
      expect(document.querySelector('.ql-said')!.textContent).toBe(read);
    });

    it('somebody speaks during the countdown: the one shown is saved, the next is heard whole', async () => {
      const save = saves();
      const voice = vi
        .spyOn(api, 'leadVoice')
        .mockResolvedValueOnce(person(...PEOPLE[0]))
        .mockResolvedValueOnce(person(...PEOPLE[1]));
      hear(said());
      await card();
      await pass(1);
      hear(words());
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(screen.queryByRole('form')).toBeNull();
      expect(await screen.findByText('Hearing you…')).toBeTruthy();
      await pass(2.5);
      expect(within(await card()).getByText('Kiran Shah')).toBeTruthy();
      expect(names(save)).toEqual(['Ramesh Patel']);
      // All of the 1.2 seconds said, and a little before and after
      expect(voice.mock.calls[1]![0].size / 32_000).toBeGreaterThan(1.4);
      await pass(6);
      expect(names(save)).toEqual(['Ramesh Patel', 'Kiran Shah']);
    });

    it('"no, wrong" with another number corrects the lead before it is sent', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice')
        .mockResolvedValueOnce(person(...PEOPLE[0]))
        .mockResolvedValueOnce(person(null, '+919876543211', { heard: 'Na na, khotu, 9876543211' }));
      hear(said());
      await card();
      hear(words());
      await pass(2.5);
      const c = await card();
      expect(within(c).getByText('Ramesh Patel')).toBeTruthy();
      expect(within(c).getByText('+91 98765 43211')).toBeTruthy();
      await pass(11);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ramesh Patel', phone: '98765 43211', check: true }),
      );
    });

    it('only "wrong": the lead is saved marked, and the details are asked for again', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice')
        .mockResolvedValueOnce(person(...PEOPLE[0]))
        .mockResolvedValueOnce(person(null, null, { heard: 'No, wrong' }));
      hear(said());
      await card();
      hear(words());
      await pass(2.5);
      expect(screen.getByText(/Please tell us your name and mobile number again/)).toBeTruthy();
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ramesh Patel', check: true }));
    });

    it('Edit stops the countdown; what was changed is saved with Save, and listening goes on', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person(...PEOPLE[0]));
      hear(said());
      const user = tester();
      const c = await card();
      await user.click(within(c).getByRole('button', { name: 'Edit name' }));
      expect(track.enabled).toBe(false);
      await pass(20);
      expect(save).not.toHaveBeenCalled();
      const name = within(c).getByRole('textbox', { name: 'Name' });
      await user.clear(name);
      await user.type(name, 'Ramesh Pathak');
      await user.click(within(c).getByRole('button', { name: 'Save' }));
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]![0]).toEqual({
        name: 'Ramesh Pathak',
        phone: '98765 43210',
        source: 'voice',
        noteId: 'Ramesh Patel-+919876543210',
      });
      expect(track.enabled).toBe(true);
      expect(await listening()).toBeTruthy();
    });

    it('Discard drops it, with its recording', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person(...PEOPLE[0]));
      hear(said());
      await tester().click(within(await card()).getByRole('button', { name: 'Discard' }));
      await pass(12);
      expect(save).not.toHaveBeenCalled();
      expect(api.discardLeadVoice).toHaveBeenCalledWith('Ramesh Patel-+919876543210', 'discarded');
      expect(await listening()).toBeTruthy();
    });

    it('what is doubtful is shown longer and saved marked, as it was heard', async () => {
      const save = saves();
      const voice = vi.spyOn(api, 'leadVoice');
      for (const heard of [
        person('Suresh', null, { number: '98765 432101' }),
        person('Kiran Shah', '+919825012345', { check: true, several: ['number'] }),
        person('Amit', null, { number: '98765 43' }),
      ]) {
        voice.mockResolvedValueOnce(heard);
        hear(said());
        const c = await card();
        expect(within(c).getByText('Saving in 10…')).toBeTruthy();
        expect(within(c).getByText(/Saved for our team to check/)).toBeTruthy();
        await pass(6);
        expect(await card()).toBeTruthy();
        await pass(5);
        await screen.findByText('Our team will check the details.');
      }
      // Nobody's name: shown after a while, in case the name follows
      voice.mockResolvedValueOnce(person(null, '+919712345678'));
      hear(said());
      await screen.findByText('Now tell us your name');
      await pass(9);
      expect(within(await card()).getByText('Name not heard')).toBeTruthy();
      await pass(11);
      expect(save.mock.calls.map(([b]) => [b.name, b.phone, b.check])).toEqual([
        ['Suresh', '98765 432101', true],
        ['Kiran Shah', '98250 12345', true],
        ['Amit', '98765 43', true],
        ['', '97123 45678', true],
      ]);
      expect(save.mock.calls.every(([b]) => b.noteId)).toBe(true);
    }, 30_000);

    it('a name without any digits is never saved', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person('Ramesh', null));
      hear(said());
      await screen.findByText('Now tell us your mobile number');
      await pass(30);
      expect(save).not.toHaveBeenCalled();
      expect(screen.queryByText('Ramesh')).toBeNull();
      expect(await listening()).toBeTruthy();
    });

    it('a number said again because it was not complete makes one lead', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice')
        .mockResolvedValueOnce(person('Suresh', null, { number: '98765 4321' }))
        .mockResolvedValueOnce(person('Suresh', '+919876543210'));
      hear(said());
      await card();
      hear(words());
      await pass(2.5);
      expect(within(await card()).getByText('+91 98765 43210')).toBeTruthy();
      await pass(6);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]![0]).not.toHaveProperty('check');
    });

    it('the same person saying it twice is saved once', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice')
        .mockResolvedValueOnce(person(...PEOPLE[0]))
        .mockResolvedValueOnce(person('Ramesh', '+919876543210', { noteId: 'again' }));
      hear(said());
      await card();
      hear(words());
      await pass(9);
      expect(save).toHaveBeenCalledTimes(1);
      expect(api.discardLeadVoice).toHaveBeenCalledWith('again', 'joined');
    });

    it('a number saved before says so', async () => {
      vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: true });
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person(...PEOPLE[0]));
      hear(said());
      await card();
      await pass(5.5);
      expect(await screen.findByText('Already saved')).toBeTruthy();
    });

    it('offline: leads and voice wait, listening goes on, and all is sent once when it is back', async () => {
      const gone = new ApiError(0, 'OFFLINE', 'The server cannot be reached.');
      const save = vi.spyOn(api, 'saveLead').mockRejectedValue(gone);
      const voice = vi.spyOn(api, 'leadVoice').mockResolvedValueOnce(person(...PEOPLE[0]));
      hear(said());
      await card();
      await pass(6);
      expect(await screen.findByText(/No connection. 1 lead is kept here/)).toBeTruthy();
      // Kept for a reload too
      expect(kept()).toContain('Ramesh Patel');
      voice.mockRejectedValue(gone);
      hear(said());
      expect(await screen.findByText(/What you say is kept and saved later/)).toBeTruthy();
      hear(said());
      expect(track.enabled).toBe(true);
      await pass(20);
      save.mockClear().mockResolvedValue({ lead: lead(), duplicate: false });
      voice
        .mockReset()
        .mockResolvedValueOnce(person(...PEOPLE[1]))
        .mockResolvedValueOnce(person(...PEOPLE[2]));
      act(() => void window.dispatchEvent(new Event('online')));
      await pass(45);
      expect(names(save)).toEqual(['Ramesh Patel', 'Kiran Shah', 'Amit Joshi']);
      expect(screen.queryByText(/kept here/)).toBeNull();
      expect(kept()).not.toContain('Ramesh');
    }, 40_000);

    it('voice fails for a while: listening goes on, and everybody who spoke is read and saved', async () => {
      const save = saves();
      const down = new ApiError(503, 'VOICE_UNAVAILABLE', 'No voice.', { noteId: 'lost' });
      const voice = vi.spyOn(api, 'leadVoice').mockRejectedValue(down);
      hear(said());
      expect(await screen.findByText(/Voice is not answering right now/)).toBeTruthy();
      hear(said());
      expect(track.enabled).toBe(true);
      expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
      await pass(20);
      voice
        .mockReset()
        .mockResolvedValueOnce(person(...PEOPLE[0]))
        .mockResolvedValueOnce(person(...PEOPLE[1]));
      await pass(60);
      expect(names(save)).toEqual(['Ramesh Patel', 'Kiran Shah']);
      expect(api.discardLeadVoice).toHaveBeenCalledWith('lost', 'failed');
      expect(screen.queryByText(/Voice is not answering/)).toBeNull();
    }, 40_000);

    it('leaving the page saves what is shown', async () => {
      const save = saves();
      vi.spyOn(api, 'leadVoice').mockResolvedValue(person(...PEOPLE[0]));
      hear(said());
      await card();
      cleanup();
      expect(names(save)).toEqual(['Ramesh Patel']);
      await act(() => vi.advanceTimersByTimeAsync(20));
      expect(kept()).not.toContain('Ramesh');
      expect(track.stop).toHaveBeenCalled();
    });

    it('keeps the screen on, and asks again when the browser let it go', async () => {
      const released: (() => void)[] = [];
      const request = vi.fn(async () => ({
        release: async () => undefined,
        addEventListener: (_: string, l: () => void) => released.push(l),
      }));
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
      try {
        await pass(11);
        expect(request).toHaveBeenCalledTimes(1);
        await pass(15);
        expect(request).toHaveBeenCalledTimes(1);
        released[0]!();
        await pass(11);
        expect(request).toHaveBeenCalledTimes(2);
      } finally {
        delete (navigator as { wakeLock?: unknown }).wakeLock;
      }
    });
  });

  describe('the microphone cannot be opened', () => {
    const no = (message = 'Permission denied') =>
      Object.assign(new Error(message), { name: 'NotAllowedError' });
    const works = () =>
      getUserMedia.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
    /** What the browser remembers, where it says so */
    const remembers = (state: PermissionState) => {
      const status = Object.assign(new EventTarget(), { state });
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => status },
      });
      return (next: PermissionState) =>
        act(async () => {
          status.state = next;
          status.dispatchEvent(new Event('change'));
        });
    };
    afterEach(() => void Reflect.deleteProperty(navigator, 'permissions'));
    const tap = async () => {
      show(<QuickLead />);
      await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
      return screen.findByRole('alert');
    };
    const form = () => screen.queryByRole('textbox', { name: 'Mobile number' });

    it('blocked: stays on the microphone with one message, the steps, and two ways on', async () => {
      getUserMedia.mockRejectedValue(no());
      const alert = await tap();
      expect(alert.textContent).toContain('The microphone is blocked');
      expect(within(alert).getAllByRole('listitem').at(-1)!.textContent).toBe('Set Microphone to Allow');
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(screen.queryByText(/Voice is not available/)).toBeNull();
      expect(form()).toBeNull();
      expect(screen.getByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
      // Still blocked: the same again
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(getUserMedia).toHaveBeenCalledTimes(2);
      expect((await screen.findByRole('alert')).textContent).toContain('The microphone is blocked');
      works();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await listening();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('allowed meanwhile: the message goes by itself, and only a tap listens', async () => {
      const change = remembers('denied');
      getUserMedia.mockRejectedValue(no());
      await tap();
      works();
      await change('granted');
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(screen.getByText('Tap the mic and tell us your name and number')).toBeTruthy();
      await new Promise((r) => setTimeout(r, 50));
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
      await listening();
    });

    it('the question only closed: asks to tap again and choose Allow', async () => {
      remembers('prompt');
      getUserMedia.mockRejectedValue(no('Permission dismissed'));
      const alert = await tap();
      expect(alert.textContent).toContain('Tap again and choose Allow.');
      expect(within(alert).queryByRole('list')).toBeNull();
      expect(form()).toBeNull();
    });

    it('no microphone has its own message in the same place', async () => {
      getUserMedia.mockRejectedValue(Object.assign(new Error('none'), { name: 'NotFoundError' }));
      const alert = await tap();
      expect(alert.textContent).toContain('No microphone was found');
      expect(form()).toBeNull();
    });

    it('turned off by the system says so', async () => {
      remembers('granted');
      getUserMedia.mockRejectedValue(no('Permission denied by system'));
      expect((await tap()).textContent).toContain('turned off for this browser');
    });

    it('Type instead opens the form; × goes back to the microphone at rest', async () => {
      getUserMedia.mockRejectedValue(no());
      await tap();
      await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
      expect(form()).toBeTruthy();
      expect(screen.queryByText(/Voice is not available|blocked/)).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Close quick lead' }));
      expect(await screen.findByText('Tap the mic and tell us your name and number')).toBeTruthy();
    });

    it('the steps fit the browser', () => {
      const first = (ua: string, touches = 0) => allowSteps(en, ua, touches)[0];
      expect(first('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0')).toBe(
        'Click the icon left of the address',
      );
      expect(allowSteps(en, 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36')[1]).toBe(
        'Tap Permissions',
      );
      expect(first('Mozilla/5.0 (iPhone) Version/18.0 Mobile Safari/604.1')).toContain('aA');
      expect(first('Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1', 5)).toContain('aA');
      expect(first('Mozilla/5.0 (iPhone) CriOS/140.0 Mobile Safari/604.1')).toContain('choose Chrome');
      expect(first('Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1')).toContain('Safari menu');
      expect(first('Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/140.0')).toContain('microphone icon');
    });
  });

  it('a browser that refuses the wishes still gets a plain microphone', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'OverconstrainedError' }));
    await start();
    expect(getUserMedia).toHaveBeenLastCalledWith({ audio: true });
  });
});

describe('the list of saved leads', () => {
  const list = () => screen.getByRole('region', { name: 'Saved leads' });
  const rows = () => within(list()).queryAllByRole('listitem');
  const texts = () => rows().map((r) => r.querySelector('strong')!.textContent);
  const KIRAN = lead({ id: 'l2', name: 'Kiran Shah', phone: '+919825012345' });
  const DOUBT = lead({ id: 'l3', name: '', phone: null, phoneAsHeard: '98765 4321', phoneCheck: true });
  /** What the server has */
  let stored: LeadDto[];
  beforeEach(() => {
    microphone();
    stored = [KIRAN, lead()];
    vi.mocked(api.latestLeads).mockImplementation(async () => [...stored]);
  });

  it('shows name and number, newest first; a lead saved while listening comes in at the top', async () => {
    stored = [DOUBT, ...stored];
    vi.spyOn(api, 'saveLead').mockImplementation(async () => {
      stored = [lead({ id: 'l4', name: 'Amit Joshi', phone: '+919712345678' }), ...stored];
      return { lead: stored[0]!, duplicate: false };
    });
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n4',
      name: 'Amit Joshi',
      phone: '+919712345678',
      number: '',
      check: false,
      heard: '',
    });
    show(<QuickLead />);
    await waitFor(() => expect(texts()).toEqual(['No name', 'Kiran Shah', 'Ramesh Patel']));
    expect(within(rows()[0]!).getByText('Check')).toBeTruthy();
    expect(within(rows()[1]!).getByText('+91 98250 12345')).toBeTruthy();
    expect(within(rows()[1]!).queryByText('Check')).toBeNull();
    expect(within(list()).getByRole('link', { name: 'All leads' }).getAttribute('href')).toBe('/admin/leads');
    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    await listening();
    hear(said());
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(texts()[0]).toBe('Amit Joshi'));
    expect(rows()[0]!.className).toContain('fresh');
    expect(rows()[1]!.className).not.toContain('fresh');
    expect(await listening()).toBeTruthy();
  });

  it('changes a lead in its row: validation, the tick, and Enter', async () => {
    stored = [DOUBT];
    const update = vi.spyOn(api, 'updateLead').mockImplementation(async (_id, b) => {
      stored = [lead({ ...DOUBT, name: b.name ?? '', phone: '+919876543211', phoneCheck: false })];
      return stored[0]!;
    });
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit 98765 4321' }));
    const form = within(list()).getByRole('form', { name: 'Edit 98765 4321' });
    const name = within(form).getByRole('textbox', { name: 'Name' });
    const number = within(form).getByRole<HTMLInputElement>('textbox', { name: 'Mobile number' });
    expect(document.activeElement).toBe(name);
    expect(number.value).toBe('98765 4321');
    await userEvent.type(name, 'Hetal');
    await userEvent.click(number);
    await userEvent.paste('98250 123456');
    expect(number.value).toBe('98765 4321');
    expect(within(list()).getByRole('alert').textContent?.trim()).toBe('A mobile number has 10 digits.');
    await userEvent.type(number, '{Backspace}');
    expect(within(list()).queryByRole('alert')).toBeNull();
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(within(list()).getByRole('alert').textContent?.trim()).toBe('Enter a 10-digit mobile number');
    expect(update).not.toHaveBeenCalled();
    await userEvent.type(number, '11{Enter}');
    expect(update).toHaveBeenCalledWith('l3', { name: 'Hetal', phone: '98765 43211' });
    expect(await within(list()).findByText('+91 98765 43211')).toBeTruthy();
    expect(within(list()).queryByText('Check')).toBeNull();
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Edit Hetal'));
    expect(within(list()).getByRole('status').textContent).toBe('Lead updated.');
  });

  it('Esc and × change nothing; a number another lead has is said in the row', async () => {
    const update = vi
      .spyOn(api, 'updateLead')
      .mockRejectedValue(new ApiError(409, 'PHONE_TAKEN', 'This number is already saved with another lead.'));
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Kiran Shah' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' X{Escape}');
    expect(texts()).toEqual(['Kiran Shah', 'Ramesh Patel']);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Kiran Shah' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    expect(update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Kiran Shah' }));
    const number = screen.getByRole<HTMLInputElement>('textbox', { name: 'Mobile number' });
    await userEvent.clear(number);
    await userEvent.type(number, '9876543210{Enter}');
    expect((await within(list()).findByRole('alert')).textContent?.trim()).toBe(
      'This number is already saved for another lead.',
    );
    expect(number.value).toBe('98765 43210');
    // What an older server says about the request is not for people; what was typed stays
    const raw = new ApiError(400, 'VALIDATION', 'status: Invalid option: expected one of "new"');
    update.mockRejectedValue(raw);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(within(list()).getByRole('alert').textContent?.trim()).toBe(
        'Could not update. Please try again.',
      ),
    );
    expect(number.value).toBe('98765 43210');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel changes' }));
    vi.spyOn(api, 'deleteLead').mockRejectedValue(raw);
    await userEvent.click(screen.getByRole('button', { name: 'Delete Kiran Shah' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect((await within(list()).findByRole('alert')).textContent?.trim()).toBe(
      'Could not delete. Please try again.',
    );
    expect(texts()).toEqual(['Kiran Shah', 'Ramesh Patel']);
  });

  it('typing in a row disturbs neither listening nor saving, and an arriving lead does not disturb it', async () => {
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n4',
      name: 'Amit Joshi',
      phone: '+919712345678',
      number: '',
      check: false,
      heard: '',
    });
    const save = vi.spyOn(api, 'saveLead').mockImplementation(async () => {
      stored = [lead({ id: 'l4', name: 'Amit Joshi', phone: '+919712345678' }), ...stored];
      return { lead: stored[0]!, duplicate: false };
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });
      show(<QuickLead />);
      await user.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
      await listening();
      await user.click(await screen.findByRole('button', { name: 'Edit Kiran Shah' }));
      const name = within(list()).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
      await user.type(name, ' Bhai');
      hear(said());
      await screen.findByRole('form', { name: 'Check and save' });
      expect(document.activeElement).toBe(name);
      for (let i = 0; i < 14; i++) {
        hear(crowd(0.5, ROOM, 3));
        await act(() => vi.advanceTimersByTimeAsync(500));
      }
      await waitFor(() => expect(rows()).toHaveLength(3));
      expect(save).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(name);
      expect(name.isConnected).toBe(true);
      expect(name.value).toBe('Kiran Shah Bhai');
      // Esc closes the row, not the microphone
      await user.keyboard('{Escape}');
      expect(await listening()).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  }, 20_000);

  it('asks inside the row before deleting', async () => {
    const remove = vi.spyOn(api, 'deleteLead').mockImplementation(async () => {
      stored = stored.filter((l) => l.id !== 'l2');
      return { ok: true };
    });
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Kiran Shah' }));
    expect(within(list()).getByText('Delete this lead?')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Keep');
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Kiran Shah' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledWith('l2');
    await waitFor(() => expect(texts()).toEqual(['Ramesh Patel']));
  });

  it('can be hidden, which this device remembers; empty it says so', async () => {
    stored = [];
    const { unmount } = show(<QuickLead />);
    expect(await within(list()).findByText('No leads yet. Each one saved appears here.')).toBeTruthy();
    stored = [lead()];
    unmount();
    const again = show(<QuickLead />);
    await screen.findByText('Ramesh Patel');
    await userEvent.click(screen.getByRole('button', { name: 'Hide saved leads' }));
    expect(screen.queryByText('Ramesh Patel')).toBeNull();
    again.unmount();
    vi.mocked(api.latestLeads).mockClear();
    show(<QuickLead />);
    expect(screen.queryByText('Ramesh Patel')).toBeNull();
    expect(api.latestLeads).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Show saved leads' }));
    expect(await screen.findByText('Ramesh Patel')).toBeTruthy();
  });

  it('shows 50 at most', async () => {
    stored = Array.from({ length: 70 }, (_, i) => lead({ id: `m${i}`, name: `Person ${i}` }));
    show(<QuickLead />);
    await waitFor(() => expect(rows()).toHaveLength(50));
    expect(api.latestLeads).toHaveBeenCalledWith(50);
  });

  it('through the link: only what this device saved, by the keys it was given', async () => {
    const STORE = 'kenyx.device-leads';
    const row = (n: number, over = {}) => ({
      id: `r${n}`,
      key: `k${n}`,
      name: `Visitor ${n}`,
      phone: `+91981110000${n}`,
      phoneAsHeard: `981110000${n}`,
      phoneCheck: false,
      ...over,
    });
    const asked = vi
      .mocked(api.deviceLeads)
      .mockImplementation(async (_t, keys) => keys.map((k) => row(Number(k[1]))));
    vi.spyOn(api, 'quickLinkSave').mockResolvedValueOnce(row(1)).mockResolvedValueOnce(row(2));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <QuickLead link={{ token: 'tok', organization: 'Org', voice: false }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await within(list()).findByText(/No leads yet/)).toBeTruthy();
    expect(asked).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    for (const n of [1, 2]) {
      await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), `Visitor ${n}`);
      await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), `981110000${n}{Enter}`);
      await waitFor(() => expect(rows()).toHaveLength(n));
    }
    expect(texts()).toEqual(['Visitor 2', 'Visitor 1']);
    expect(asked).toHaveBeenLastCalledWith('tok', ['k2', 'k1']);
    // Only the keys are kept on the device
    expect(localStorage.getItem(STORE)).toBe('["k2","k1"]');
    expect(api.latestLeads).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
    const edit = vi.spyOn(api, 'editDeviceLead').mockResolvedValue(row(1, { key: 'k1', name: 'Changed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Visitor 1' }));
    await userEvent.type(within(list()).getByRole('textbox', { name: 'Name' }), ' B{Enter}');
    expect(edit).toHaveBeenCalledWith('tok', { key: 'k1', name: 'Visitor 1 B' });
    const remove = vi.spyOn(api, 'deleteDeviceLead').mockResolvedValue({ ok: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Visitor 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledWith('tok', 'k2');
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(localStorage.getItem(STORE)).toBe('["k1"]');
  });
});

describe('cancelling a recording', () => {
  it('× Cancel stops the microphone and keeps nothing', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice');
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Listening… tap to stop');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel recording' }));
    expect(track.stop).toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByText('Listening… tap to stop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel recording' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc while listening cancels the recording, and does not leave the page', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice');
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Listening… tap to stop');
    await userEvent.keyboard('{Escape}');
    expect(track.stop).toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the page of the Quick lead link', () => {
  const LINK = { token: 't'.repeat(43), organization: 'Patel Expo Team', voice: true };
  const openLink = (link = LINK) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/elsewhere', `/q/${link.token}`]} initialIndex={1}>
          <Routes>
            <Route path="/q/:token" element={<QuickLead link={link} />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('saves through the link, shows only the organization, and × only clears', async () => {
    const features = vi.spyOn(api, 'features');
    const signedIn = vi.spyOn(api, 'saveLead');
    const save = vi.spyOn(api, 'quickLinkSave').mockResolvedValue({
      id: 'r1',
      key: 'k1',
      name: 'Nilesh',
      phone: '+919824098240',
      phoneAsHeard: '9824098240',
      phoneCheck: false,
    });
    openLink();
    expect(screen.getByText('Patel Expo Team')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(features).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: 'Event' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Nilesh');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9824098240{Enter}');
    expect(save).toHaveBeenCalledWith(LINK.token, {
      name: 'Nilesh',
      phone: '98240 98240',
      source: 'typed',
      website: undefined,
    });
    expect(signedIn).not.toHaveBeenCalled();
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
    // × with something typed asks; Discard clears and stays on the page
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Half typed');
    await userEvent.click(screen.getByRole('button', { name: 'Close quick lead' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this lead?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect(screen.queryByTestId('where')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    // Nothing left: the microphone at rest, without ×; Esc stays too
    expect(screen.queryByRole('button', { name: 'Close quick lead' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('where')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows × on the link page everywhere but the microphone at rest', async () => {
    microphone();
    vi.spyOn(api, 'quickLinkVoice').mockRejectedValueOnce(
      new ApiError(503, 'VOICE_UNAVAILABLE', 'Voice is not available right now, please type.', {
        noteId: 'n21',
      }),
    );
    const discard = vi.spyOn(api, 'quickLinkDiscard').mockResolvedValue({ ok: true });
    const x = () => screen.queryByRole('button', { name: 'Close quick lead' });
    openLink();
    await screen.findByRole('button', { name: 'Tell us your name and number' });
    expect(x()).toBeNull();
    // Listening: × beside Cancel
    await userEvent.click(screen.getByRole('button', { name: 'Tell us your name and number' }));
    await screen.findByText('Listening… tap to stop');
    expect(x()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel recording' })).toBeTruthy();
    // Voice fails: still the microphone, with ×
    hear(words());
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await screen.findByText(/Voice is not answering right now/);
    await userEvent.click(x()!);
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this lead?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect(discard).toHaveBeenCalledWith(LINK.token, 'n21', 'failed');
    expect(screen.queryByTestId('where')).toBeNull();
    // Back on the microphone, without ×, even though voice failed
    expect(await screen.findByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(x()).toBeNull();
  });

  it('shows × on the link page over what was heard and the typed form', async () => {
    microphone();
    vi.spyOn(api, 'quickLinkVoice').mockResolvedValue({
      noteId: 'n22',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Maru naam Ramesh Patel chhe',
    });
    vi.spyOn(api, 'quickLinkDiscard').mockResolvedValue({ ok: true });
    const x = () => screen.queryByRole('button', { name: 'Close quick lead' });
    openLink();
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    expect(x()).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Discard' }));
    await screen.findByRole('button', { name: 'Tell us your name and number' });
    expect(x()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(x()).toBeTruthy();
  });

  it('records through the link and discards its own note there', async () => {
    microphone();
    vi.spyOn(api, 'quickLinkVoice').mockResolvedValue({
      noteId: 'n20',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Maru naam Ramesh Patel chhe',
    });
    const signedIn = vi.spyOn(api, 'leadVoice');
    const discard = vi.spyOn(api, 'quickLinkDiscard').mockResolvedValue({ ok: true });
    openLink();
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    expect(signedIn).not.toHaveBeenCalled();
    await userEvent.click(within(card).getByRole('button', { name: 'Discard' }));
    expect(discard).toHaveBeenCalledWith(LINK.token, 'n20', 'discarded');
  });

  const app = (path: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('opens without signing in and without the application around it', async () => {
    const me = vi.spyOn(api, 'me');
    vi.spyOn(api, 'quickLink').mockResolvedValue({ organization: 'Patel Expo Team', voice: true });
    const { container } = app(`/q/${LINK.token}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeTruthy();
    expect(api.quickLink).toHaveBeenCalledWith(LINK.token);
    expect(me).not.toHaveBeenCalled();
    expect(screen.getByText('Patel Expo Team')).toBeTruthy();
    expect(container.querySelector('header.top :is(a, img), nav, .backdrop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says only that a link is no longer active', async () => {
    vi.spyOn(api, 'quickLink').mockRejectedValue(
      new ApiError(410, 'LINK_NOT_ACTIVE', 'This link is no longer active.'),
    );
    app(`/q/${LINK.token}`);
    expect(await screen.findByText('This link is no longer active.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'We’re Just a Call Away' })).toBeNull();
  });

  it('keeps the microphone when the server has no voice, and says so', () => {
    openLink({ ...LINK, voice: false });
    expect(screen.getByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tell us your name and number' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeTruthy();
  });
});

describe('/leads/new on a device that opened the Quick lead link', () => {
  const app = (path = '/leads/new') =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  const signedOut = () =>
    vi.spyOn(api, 'me').mockRejectedValue(new ApiError(401, 'NOT_SIGNED_IN', 'Please sign in.'));

  it('opens the link’s page without signing in, with nothing of the application around it', async () => {
    signedOut();
    vi.spyOn(api, 'quickDevice').mockResolvedValue({ organization: 'Patel Expo Team', voice: true });
    const signedIn = vi.spyOn(api, 'saveLead');
    const save = vi.spyOn(api, 'quickLinkSave').mockResolvedValue({
      id: 'r1',
      key: 'k1',
      name: 'Nilesh',
      phone: '+919824098240',
      phoneAsHeard: '9824098240',
      phoneCheck: false,
    });
    const { container } = app();
    expect(await screen.findByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeTruthy();
    expect(screen.getByText('Patel Expo Team')).toBeTruthy();
    expect(container.querySelector('header.top :is(a, img), nav, .backdrop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('heading', { name: /Sign in/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Nilesh');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9824098240{Enter}');
    // No token in the page: the device's cookie stands for it
    expect(save).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ name: 'Nilesh', phone: '98240 98240' }),
    );
    expect(signedIn).not.toHaveBeenCalled();
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
  });

  it('forgets this device after asking, then asks to sign in', async () => {
    signedOut();
    vi.spyOn(api, 'quickDevice').mockResolvedValue({ organization: 'Patel Expo Team', voice: true });
    localStorage.setItem('kenyx.device-leads', '["k1"]');
    const forget = vi.spyOn(api, 'forgetQuickDevice').mockResolvedValue({ ok: true });
    app();
    await userEvent.click(await screen.findByRole('button', { name: 'Forget this device' }));
    const ask = screen.getByRole('dialog', { name: 'Forget this device?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(forget).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Forget this device' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Forget this device?' })).getByRole('button', {
        name: 'Forget device',
      }),
    );
    expect(forget).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(localStorage.getItem('kenyx.device-leads')).toBeNull());
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'We’re Just a Call Away' })).toBeNull();
  });

  it('asks to sign in, as before, when the device is not remembered or its link stopped', async () => {
    signedOut();
    for (const err of [
      new ApiError(401, 'DEVICE_NOT_REMEMBERED', 'Please sign in.'),
      new ApiError(410, 'LINK_NOT_ACTIVE', 'This link is no longer active.'),
    ]) {
      vi.spyOn(api, 'quickDevice').mockRejectedValue(err);
      app();
      expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'We’re Just a Call Away' })).toBeNull();
      cleanup();
    }
  });

  it('a session comes first; other pages never look for the device', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(ADMIN as UserDto);
    const device = vi.spyOn(api, 'quickDevice');
    app();
    expect(await screen.findByRole('heading', { level: 1, name: 'We’re Just a Call Away' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Forget this device' })).toBeNull();
    expect(device).not.toHaveBeenCalled();
    cleanup();
    signedOut();
    app('/');
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy();
    expect(device).not.toHaveBeenCalled();
  });
});

describe('the Leads page', () => {
  const LIST = [
    lead({ audio: { durationSeconds: 6.4 }, heard: 'Maru naam Ramesh Patel chhe' }),
    lead({ id: 'l2', name: '', phone: null, phoneAsHeard: '98765 4321', phoneCheck: true, source: 'typed' }),
    lead({ id: 'l3', name: 'Kiran Shah', phone: '+919825012345', status: 'contacted', event: null }),
  ];

  it('shows tabs with counts, rows with call, WhatsApp and the voice note, and searches', async () => {
    const leads = vi.spyOn(api, 'leads').mockResolvedValue(LIST);
    show(<Leads />);
    const row = (await screen.findByText('Ramesh Patel')).closest('li')!;
    expect(screen.getByRole('tab', { name: /New/ }).textContent).toBe('New2');
    expect(screen.getByRole('tab', { name: /All/ }).textContent).toBe('All3');
    expect(screen.queryByText('Kiran Shah')).toBeNull();
    expect(within(row).getByRole('link', { name: 'Call Ramesh Patel' }).getAttribute('href')).toBe(
      'tel:+919876543210',
    );
    const wa = within(row).getByRole('link', { name: 'WhatsApp Ramesh Patel' }).getAttribute('href')!;
    expect(wa).toMatch(/^https:\/\/wa\.me\/919876543210\?text=Hello%20Ramesh%2C/);
    expect(within(row).getByText('Rajkot Expo 2026')).toBeTruthy();
    expect(within(row).getByText('Voice')).toBeTruthy();
    // The voice note: played on demand from the server, never downloaded before
    const play = within(row).getByRole('button', { name: 'Play voice note of Ramesh Patel' });
    expect(play.textContent).toBe('00:06');
    const audio = row.querySelector('audio')!;
    expect(audio.getAttribute('src')).toBe('/api/leads/l1/audio');
    expect(audio.getAttribute('preload')).toBe('none');
    expect(within(row).getByText('Maru naam Ramesh Patel chhe')).toBeTruthy();
    const unsure = screen.getByText('98765 4321').closest('li')!;
    expect(within(unsure).getByText('check')).toBeTruthy();
    expect(within(unsure).queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    expect(within(unsure).queryByRole('button', { name: /Play/ })).toBeNull();
    // Nothing about QR codes or public forms
    expect(screen.queryByText(/QR/)).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: /Contacted/ }));
    expect(await screen.findByText('Kiran Shah')).toBeTruthy();

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search leads' }), '98250');
    await waitFor(() => expect(leads).toHaveBeenLastCalledWith({ search: '98250', event: '' }));
    expect(screen.getByRole('link', { name: 'Export CSV' }).getAttribute('href')).toBe(
      '/api/leads/export.csv?search=98250&status=contacted',
    );
  });

  it('shows the note with its lines; it is added, changed, cleared, and left as it was', async () => {
    vi.spyOn(api, 'leads').mockResolvedValue([
      lead({ note: 'Wants a catalogue\nCall after 6' }),
      lead({ id: 'l4', name: 'Kiran Shah' }),
    ]);
    const update = vi.spyOn(api, 'updateLead').mockResolvedValue(lead());
    show(<Leads />, OPERATOR);
    const text = await screen.findByText(/Wants a catalogue/);
    expect(text.textContent).toBe('Wants a catalogue\nCall after 6');
    await userEvent.click(screen.getByRole('button', { name: 'Edit note for Ramesh Patel' }));
    const field = () => screen.getByRole('textbox', { name: /^Note for/ }) as HTMLTextAreaElement;
    expect(field().value).toBe('Wants a catalogue\nCall after 6');
    await userEvent.type(field(), ' pm');
    await userEvent.keyboard('{Escape}');
    expect(update).not.toHaveBeenCalled();
    const edit = screen.getByRole('button', { name: 'Edit note for Ramesh Patel' });
    expect(document.activeElement).toBe(edit);
    await userEvent.click(edit);
    await userEvent.clear(field());
    // Not saved: what was written stays
    update.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Something went wrong.'));
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Something went wrong.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(update).toHaveBeenLastCalledWith('l1', { note: '' });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /^Note for/ })).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Add note for Kiran Shah' }));
    await userEvent.type(field(), 'New one{Enter}two');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(update).toHaveBeenLastCalledWith('l4', { note: 'New one\ntwo' });
  });

  it('administrators make, copy, rotate and disable the Quick lead link', async () => {
    vi.spyOn(api, 'leads').mockResolvedValue([lead({ createdBy: null, viaLink: true })]);
    const link = { url: `http://localhost/q/${'a'.repeat(43)}`, createdAt: '2026-12-17T09:00:00.000Z' };
    const get = vi.spyOn(api, 'quickLeadLink').mockResolvedValueOnce(null).mockResolvedValue(link);
    const rotate = vi.spyOn(api, 'rotateQuickLeadLink').mockResolvedValue(link);
    const disable = vi.spyOn(api, 'disableQuickLeadLink').mockResolvedValue({ ok: true });
    show(<Leads />);
    const panel = await screen.findByRole('region', { name: 'Quick lead link' });
    expect(await screen.findByText(/· Quick lead link/)).toBeTruthy();
    await userEvent.click(await within(panel).findByRole('button', { name: 'Create link' }));
    expect(rotate).toHaveBeenCalledTimes(1);
    const address = (await within(panel).findByRole('textbox', {
      name: 'Quick lead link address',
    })) as HTMLInputElement;
    expect(address.value).toBe(link.url);
    expect(
      within(panel).getByText(
        'Devices that open this link once can then use /leads/new without signing in until you rotate or disable it.',
      ),
    ).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(link.url);
    await userEvent.click(within(panel).getByRole('button', { name: 'Rotate' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Rotate the Quick lead link?' })).getByRole('button', {
        name: 'Rotate link',
      }),
    );
    expect(rotate).toHaveBeenCalledTimes(2);
    await userEvent.click(within(panel).getByRole('button', { name: 'Disable' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Disable the Quick lead link?' })).getByRole('button', {
        name: 'Disable link',
      }),
    );
    expect(disable).toHaveBeenCalled();
    expect(get).toHaveBeenCalled();
  });

  it('shows the link panel to administrators only', async () => {
    vi.spyOn(api, 'leads').mockResolvedValue([]);
    const get = vi.spyOn(api, 'quickLeadLink');
    show(<Leads />, OPERATOR);
    await screen.findByText(/Owners you saved to call back/);
    expect(screen.queryByRole('region', { name: 'Quick lead link' })).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('marks contacted, starts an interview and deletes after asking', async () => {
    vi.spyOn(api, 'leads').mockResolvedValue([lead()]);
    const update = vi.spyOn(api, 'updateLead').mockResolvedValue(lead({ status: 'contacted' }));
    const remove = vi.spyOn(api, 'deleteLead').mockResolvedValue({ ok: true });
    const start = vi.spyOn(api, 'startInterview').mockResolvedValue({ meetingId: 'm9' });
    show(<Leads />, OPERATOR);
    expect(await screen.findByText('Owners you saved to call back · 3 saved today')).toBeTruthy();

    await userEvent.click(await screen.findByRole('button', { name: 'Mark contacted' }));
    expect(update).toHaveBeenCalledWith('l1', { status: 'contacted' });

    await userEvent.click(screen.getByRole('button', { name: 'Delete Ramesh Patel' }));
    const ask = screen.getByRole('dialog', { name: 'Delete this lead?' });
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole('button', { name: 'Delete lead' }));
    expect(remove).toHaveBeenCalledWith('l1');

    await userEvent.click(screen.getByRole('button', { name: 'Start interview' }));
    expect(start).toHaveBeenCalledWith('l1');
    expect((await screen.findByTestId('where')).textContent).toBe('/meetings/m9');
  });
});
