import type { FeaturesDto, LeadDto, LeadsSummaryDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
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
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'leadsSummary').mockResolvedValue(SUMMARY);
  vi.spyOn(api, 'features').mockResolvedValue(features(true));
  vi.spyOn(api, 'quickLeadLink').mockResolvedValue(null);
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
const said = () => over(crowd(4.6, ROOM, 3), [1, talk(1.4, -26)]);
const listening = () => screen.findByText('Listening… tap to stop');
/** Presses the microphone, speaks, then stop: the voice note is sent. */
const speak = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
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
    const mic = await screen.findByRole('button', { name: 'Say the name and number' });
    await waitFor(() => expect(document.activeElement).toBe(mic));
    await speak();
    const card = await screen.findByRole('form', { name: 'Check and save' });
    expect(heard).toHaveBeenCalledWith(expect.any(Blob), 'audio/wav');
    expect(within(card).getByText('Ramesh Patel')).toBeTruthy();
    expect(within(card).getByText('+91 98765 43210')).toBeTruthy();
    // Nothing is saved before the person says so.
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
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Say the name and number' })),
    );
    // Only that it worked: no list of saved leads, never the name or number, gone after a while
    const note = screen.getByText('Saved successfully').closest('.ql-saved')!;
    // Read out once: the card itself is for the eyes, the words are in one live region
    expect(note.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    expect(document.querySelector('.ql-said')?.textContent).toBe(
      'Saved successfully. Name and number saved.',
    );
    expect(note.closest('.ql-main')).toBeTruthy();
    expect(note.textContent).toBe('Saved successfullyName and number saved.');
    expect(screen.queryByRole('region', { name: 'Saved just now' })).toBeNull();
    expect(screen.queryByText('Ramesh Patel', { exact: true })).toBeNull();
    await waitFor(() => expect(screen.queryByText('Saved successfully')).toBeNull(), { timeout: 6000 });
    expect(document.querySelector('.ql-said')?.textContent).toBe('');
    expect(screen.getByText('Tap and say the name and mobile number')).toBeTruthy();
  }, 15_000);

  it('a recording started right after a save clears the confirmation; a failed save shows none', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockResolvedValue({
      noteId: 'n9',
      name: 'Ramesh Patel',
      phone: '+919876543210',
      number: '',
      check: false,
      heard: 'Ramesh Patel 9876543210',
    });
    const save = vi.spyOn(api, 'saveLead').mockRejectedValueOnce(new Error('offline'));
    show(<QuickLead />);
    await speak();
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await screen.findByRole('alert');
    expect(document.querySelector('.ql-saved')).toBeNull();
    expect(document.querySelector('.ql-said')?.textContent).toBe('');
    save.mockResolvedValue({ lead: lead(), duplicate: false });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved successfully');
    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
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
    // The number is opened for typing at once, with the warning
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
    // Heard incompletely again: the number is open for typing again
    await userEvent.clear(within(again).getByRole('textbox', { name: 'Mobile number' }));
    await userEvent.type(within(again).getByRole('textbox', { name: 'Mobile number' }), '9876543210');
    await userEvent.click(within(again).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Already saved')).toBeTruthy();
    expect(screen.getByText('This number is already in your leads.')).toBeTruthy();
  });

  it('says what was wrong: no words, words without a number, nobody close, no sound', async () => {
    microphone();
    const nothing = { noteId: 'n3', name: null, phone: null, number: '', check: true, heard: '' };
    const voice = vi.spyOn(api, 'leadVoice').mockResolvedValue(nothing);
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    show(<QuickLead />);
    await speak();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Nothing clear was heard/);
    // Of no use to anyone: its note is removed at once
    expect(discard).toHaveBeenCalledWith('n3');
    voice.mockResolvedValue({ ...nothing, heard: 'Come this way' });
    await speak();
    await screen.findByText(/No name or number was heard/);
    expect(screen.getByText('Heard: “Come this way”')).toBeTruthy();
    voice.mockClear();
    const tap = async (sound: Float32Array) => {
      await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
      await listening();
      hear(sound);
      await new Promise((r) => setTimeout(r, 200));
      await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    };
    await tap(crowd(4, -40));
    expect(await screen.findByText(/Nobody was heard close to the phone/)).toBeTruthy();
    await tap(new Float32Array(16_000 * 4));
    expect(await screen.findByText(/No sound came from the microphone/)).toBeTruthy();
    // Neither was sent anywhere
    expect(voice).not.toHaveBeenCalled();
  });

  it('says voice is not available when it fails; the typed lead keeps the audio', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockRejectedValue(
      new ApiError(503, 'VOICE_UNAVAILABLE', 'Voice is not available right now, please type.', {
        noteId: 'n4',
      }),
    );
    const save = vi.spyOn(api, 'saveLead').mockResolvedValue({ lead: lead(), duplicate: false });
    show(<QuickLead />);
    await speak();
    expect(await screen.findByText('Voice is not available right now, please type.')).toBeTruthy();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Ramesh');
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile number' }), '9876543210{Enter}');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'typed', name: 'Ramesh', noteId: 'n4' }),
    );
  });

  it('says the same when the microphone cannot be used', async () => {
    microphone(false);
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    expect(await screen.findByText('Voice is not available right now, please type.')).toBeTruthy();
  });

  it('opens with typing when the server has no speech-to-text', async () => {
    vi.spyOn(api, 'features').mockResolvedValue(features(false));
    show(<QuickLead />);
    expect(await screen.findByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Say the name and number' })).toBeNull();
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
      noteId: null,
    });
    expect(await screen.findByText('Saved successfully')).toBeTruthy();
    expect(name.value).toBe('');
    expect(phone.value).toBe('');
    expect(document.activeElement).toBe(name);
    await userEvent.click(screen.getByRole('button', { name: 'Use voice instead' }));
    expect(screen.getByRole('button', { name: 'Say the name and number' })).toBeTruthy();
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
    const number = within(card).getByRole('textbox', { name: 'Mobile number' }) as HTMLInputElement;
    expect(number.value).toBe('98765 43');
    expect(within(card).getByText(/Not a 10-digit mobile number/)).toBeTruthy();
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
    expect(screen.getByRole('button', { name: 'Say the name and number' })).toBeTruthy();
  });

  /** The microphone at rest, on the quick page: nothing left, no × */
  const atMic = async () => {
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
    expect(screen.getByText('Tap and say the name and mobile number')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type instead' })).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Type the name and number' })).toBeNull();
    expect(screen.queryByTestId('where')).toBeNull();
    noClose();
  };

  it('with nothing typed, × goes back to the microphone at once, on the same page', async () => {
    const discard = vi.spyOn(api, 'discardLeadVoice');
    open('/meetings/m1');
    await userEvent.click(await screen.findByRole('button', { name: 'Type instead' }));
    expect(close().getAttribute('title')).toBe('Close');
    expect(screen.queryByRole('link', { name: /All leads/ })).toBeNull();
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

  it('without speech-to-text, × still shows the microphone; tapping it shows the typed form and why', async () => {
    vi.mocked(api.features).mockResolvedValue(features(false));
    open('/');
    await screen.findByText('Voice is not available right now, please type.');
    await userEvent.click(close());
    await atMic();
    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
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
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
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
    await screen.findByRole('button', { name: 'Say the name and number' });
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
    expect(discard).toHaveBeenCalledWith('n7');
    await atMic();
    expect(save).not.toHaveBeenCalled();
  });

  it('a recording kept when voice failed counts as unsaved, and is removed on Discard', async () => {
    microphone();
    vi.spyOn(api, 'leadVoice').mockRejectedValue(
      new ApiError(503, 'VOICE_UNAVAILABLE', 'Voice is not available right now, please type.', {
        noteId: 'n8',
      }),
    );
    const discard = vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    open('/');
    await speak();
    await screen.findByText('Voice is not available right now, please type.');
    await userEvent.click(close());
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this lead?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect(discard).toHaveBeenCalledWith('n8');
    // Voice failed: the microphone again, and tapping it says so and shows the typed form
    await atMic();
    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
    expect(screen.getByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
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
    expect(discard).toHaveBeenCalledWith('n9');
    expect(screen.queryByRole('form', { name: 'Check and save' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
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
    await screen.findByRole('button', { name: 'Say the name and number' });
    expect(stage().dataset.state).toBe('idle');
    expect(bars()).toHaveLength(28);
    expect(made).toHaveLength(0);
  });

  it('follows the voice while listening, recognises after stop, and lets the audio go', async () => {
    loud = 200;
    vi.spyOn(api, 'leadVoice').mockReturnValue(new Promise(() => {}));
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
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
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    await listening();
    await waitFor(() => expect(made).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel recording' }));
    for (const ctx of made) expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(stage().dataset.state).toBe('idle');

    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
    await waitFor(() => expect(made).toHaveLength(4));
    cleanup();
    for (const ctx of made) expect(ctx.close).toHaveBeenCalledTimes(1);
  });

  it('asks to hold the phone closer for a faint voice, and says when there is no sound at all', async () => {
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    await listening();
    expect(screen.getByText('Say the name and mobile number, close to the phone')).toBeTruthy();
    hear(over(crowd(5, -64, 3), [1.5, talk(3.4, -46)]));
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
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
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
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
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
    // While it is checked nothing is listened to, and the microphone is not asked for again
    expect(track.enabled).toBe(false);
    hear(said());
    await new Promise((r) => setTimeout(r, 50));
    expect(voice).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved successfully');
    await listening();
    expect(track.enabled).toBe(true);
    expect(track.stop).not.toHaveBeenCalled();
    hear(said());
    expect(within(await card()).getByText('Kiran Shah')).toBeTruthy();
    expect(screen.queryByText('Saved successfully')).toBeNull();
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
    expect(await screen.findByText('Now say the mobile number')).toBeTruthy();
    expect(screen.getByText('Ramesh Patel')).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    hear(said());
    const c = await card();
    expect(within(c).getByText('Ramesh Patel')).toBeTruthy();
    expect(within(c).getByText('+91 98765 43210')).toBeTruthy();
    expect(within(c).getByText('Heard: “Ramesh Patel … 9876543210”')).toBeTruthy();
    expect(within(c).getByText(/were said separately/)).toBeTruthy();
    expect(discard).toHaveBeenCalledWith('h1');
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
      expect(await screen.findByText('Many voice notes just now. One moment…')).toBeTruthy();
      expect(track.enabled).toBe(false);
      await act(() => vi.advanceTimersByTimeAsync(21_000));
      await card();
      expect(voice).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('only talk nearby, again and again: stops by itself', async () => {
    vi.spyOn(api, 'leadVoice').mockResolvedValue(
      answer({ name: null, phone: null, check: true, heard: 'Come this way' }),
    );
    vi.spyOn(api, 'discardLeadVoice').mockResolvedValue({ ok: true });
    await start();
    for (let i = 0; i < 5; i++) {
      hear(said());
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(await screen.findByText(/Listening stopped: no name or number/)).toBeTruthy();
    expect(track.stop).toHaveBeenCalled();
  });

  it('a hidden tab, a microphone taken away and Type instead each let the microphone go', async () => {
    await start();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByText(/because the page was not in front/)).toBeTruthy();
    expect(track.stop).toHaveBeenCalledTimes(1);
    hidden.mockRestore();

    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
    await listening();
    act(() => track.onended?.());
    expect(await screen.findByText(/taken by another app or call/)).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
    await listening();
    await userEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(track.stop).toHaveBeenCalledTimes(3);
  });

  it('stops after a few minutes in which nobody spoke', async () => {
    await start();
    act(() => {
      const quiet = crowd(10, -62, 3);
      for (let k = 0; k < 18; k++)
        for (let i = 0; i < quiet.length; i += 2048) port.onmessage?.({ data: quiet.slice(i, i + 2048) });
    });
    expect(await screen.findByText(/after a few quiet minutes/)).toBeTruthy();
    expect(track.stop).toHaveBeenCalled();
  }, 20_000);

  it('says why when the microphone is blocked', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    expect(await screen.findByText(/The microphone is blocked/)).toBeTruthy();
  });

  it('a browser that refuses the wishes still gets a plain microphone', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'OverconstrainedError' }));
    await start();
    expect(getUserMedia).toHaveBeenLastCalledWith({ audio: true });
  });
});

describe('cancelling a recording', () => {
  it('× Cancel stops the microphone and keeps nothing', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice');
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    await screen.findByText('Listening… tap to stop');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel recording' }));
    expect(track.stop).toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByText('Listening… tap to stop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel recording' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc while listening cancels the recording, and does not leave the page', async () => {
    microphone();
    const heard = vi.spyOn(api, 'leadVoice');
    show(<QuickLead />);
    await userEvent.click(await screen.findByRole('button', { name: 'Say the name and number' }));
    await screen.findByText('Listening… tap to stop');
    await userEvent.keyboard('{Escape}');
    expect(track.stop).toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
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
      noteId: null,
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
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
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
    await screen.findByRole('button', { name: 'Say the name and number' });
    expect(x()).toBeNull();
    // Listening: × beside Cancel
    await userEvent.click(screen.getByRole('button', { name: 'Say the name and number' }));
    await screen.findByText('Listening… tap to stop');
    expect(x()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel recording' })).toBeTruthy();
    // Voice failed, the note kept: the typed form, with ×
    hear(words());
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await screen.findByText('Voice is not available right now, please type.');
    await userEvent.click(x()!);
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this lead?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect(discard).toHaveBeenCalledWith(LINK.token, 'n21');
    expect(screen.queryByTestId('where')).toBeNull();
    // Back on the microphone, without ×, even though voice failed
    expect(await screen.findByRole('button', { name: 'Say the name and number' })).toBeTruthy();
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
    await screen.findByRole('button', { name: 'Say the name and number' });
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
    expect(discard).toHaveBeenCalledWith(LINK.token, 'n20');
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
    expect(await screen.findByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeTruthy();
    expect(api.quickLink).toHaveBeenCalledWith(LINK.token);
    expect(me).not.toHaveBeenCalled();
    expect(screen.getByText('Patel Expo Team')).toBeTruthy();
    expect(container.querySelector('header.top, nav, .backdrop')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says only that a link is no longer active', async () => {
    vi.spyOn(api, 'quickLink').mockRejectedValue(
      new ApiError(410, 'LINK_NOT_ACTIVE', 'This link is no longer active.'),
    );
    app(`/q/${LINK.token}`);
    expect(await screen.findByText('This link is no longer active.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Get a Call Back' })).toBeNull();
  });

  it('types only, when the server has no voice', () => {
    openLink({ ...LINK, voice: false });
    expect(screen.getByText('Voice is not available right now, please type.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Say the name and number' })).toBeNull();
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
      name: 'Nilesh',
      phone: '+919824098240',
      phoneAsHeard: '9824098240',
      phoneCheck: false,
    });
    const { container } = app();
    expect(await screen.findByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeTruthy();
    expect(screen.getByText('Patel Expo Team')).toBeTruthy();
    expect(container.querySelector('header.top, nav, .backdrop')).toBeNull();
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
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Get a Call Back' })).toBeNull();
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
      expect(screen.queryByRole('heading', { name: 'Get a Call Back' })).toBeNull();
      cleanup();
    }
  });

  it('a session comes first; other pages never look for the device', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(ADMIN as UserDto);
    const device = vi.spyOn(api, 'quickDevice');
    app();
    expect(await screen.findByRole('heading', { level: 1, name: 'Get a Call Back' })).toBeTruthy();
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
