import { suggestSections, type SessionDto, type UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
import { joinParts, markParts, partsOf } from '../src/lib/ownerParts.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';
import { recorder } from '../src/recorder/recorder.ts';

const ONE = 'My name is Rahul Patel. My business is Prime Engineering in Rajkot.';
const TWO =
  'My name is Rahul Patel, I make gears in Rajkot city.\nNext Business Owner.\nMy name is Amit Shah, I sell valves in Surat city.';
let server: SessionDto;

const setText = (text: string) => {
  server.transcript = {
    ...server.transcript!,
    originalText: text,
    reviewedText: text,
    sections: suggestSections(text),
  };
};
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'OPERATOR' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
const popup = async () => within(await screen.findByRole('dialog', { name: 'Check your text' }));
const text = async (name = 'Your text') => (await popup()).getByLabelText<HTMLTextAreaElement>(name);
const generate = async () =>
  (await popup()).getByRole<HTMLButtonElement>('button', { name: 'Generate website' });

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  server = {
    id: 'm1',
    title: 'Meeting',
    status: 'REVIEW_READY',
    createdAt: new Date().toISOString(),
    createdBy: 'U',
    ownerCount: 0,
    consentConfirmed: true,
    submittedAt: null,
    errorMessage: null,
    recordings: [],
    latestJobId: null,
    transcript: {
      version: 1,
      revision: 3,
      originalText: ONE,
      reviewedText: ONE,
      liveEdited: false,
      language: 'en',
      provider: 'x',
      submitted: false,
      sections: suggestSections(ONE),
      segments: [],
    },
  } as unknown as SessionDto;
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: true });
  vi.spyOn(api, 'meeting').mockImplementation(async () => structuredClone(server));
  vi.spyOn(api, 'features').mockResolvedValue({
    stt: { configured: true },
    research: { configured: false },
    limits: { maxDurationSeconds: 60, recordingRetentionDays: 30, transcriptRetentionDays: 365 },
  } as never);
  vi.spyOn(api, 'saveTranscript').mockImplementation(async (_id, edit) => {
    if (edit.revision !== server.transcript!.revision) throw new ApiError(409, 'TRANSCRIPT_CHANGED', 'x');
    const revision = edit.revision + 1;
    server.transcript = {
      ...server.transcript!,
      revision,
      reviewedText: edit.text,
      sections: edit.sections.length ? edit.sections : suggestSections(edit.text),
    };
    return { revision, sections: server.transcript.sections };
  });
});
afterEach(() => {
  cleanup();
  recorder.cancel();
  vi.restoreAllMocks();
});

describe('the window with the text', () => {
  it('opens after Stop, once the text is ready', async () => {
    server.status = 'TRANSCRIPTION_FINALIZATION';
    open();
    expect(await screen.findByRole('heading', { name: 'Generating' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    server.status = 'REVIEW_READY';
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeNull(), { timeout: 8000 });
    expect((await text()).value).toBe(ONE);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.textContent).not.toMatch(/transcript text|Boundary|Owner 1/);
  }, 15_000);

  it('sends exactly the corrected text, once for a double click', async () => {
    const submit = vi.spyOn(api, 'submit').mockReturnValue(new Promise(() => undefined));
    open();
    await userEvent.type(await text(), ' Call 98250 12345.');
    await userEvent.dblClick(await generate());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const sent = `${ONE} Call 98250 12345.`;
    expect(server.transcript!.reviewedText).toBe(sent);
    const [id, edit, key] = submit.mock.calls[0]!;
    expect([id, key]).toEqual(['m1', 'submit-m1-v1']);
    expect(edit).toMatchObject({ text: sent, revision: server.transcript!.revision });
    expect(edit.sections).toMatchObject([{ start: 0, end: sent.length, kind: 'owner', confirmed: true }]);
  });

  it('stays open with the text when starting fails, and tries again with the same key', async () => {
    const submit = vi.spyOn(api, 'submit').mockRejectedValue(new ApiError(500, 'X', 'Internal detail'));
    open();
    await userEvent.type(await text(), '!');
    await userEvent.click(await generate());
    await (await popup()).findByText(/We could not start the website/);
    expect(screen.queryByText(/Internal detail/)).toBeNull();
    expect((await text()).value).toBe(`${ONE}!`);
    await userEvent.click(await generate());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1]![2]).toBe(submit.mock.calls[0]![2]);
  });

  it('sends nothing when the text could not be saved, and a reload still has it', async () => {
    vi.mocked(api.saveTranscript).mockRejectedValue(new ApiError(0, 'OFFLINE', 'No connection.'));
    const submit = vi.spyOn(api, 'submit');
    open();
    await userEvent.type(await text(), ' Extra');
    await userEvent.click(await generate());
    await (await popup()).findByText(/Your text is still here/);
    expect(submit).not.toHaveBeenCalled();
    expect((await text()).value).toBe(`${ONE} Extra`);
    cleanup();
    expect(server.transcript!.reviewedText).toBe(ONE);
    open();
    await waitFor(async () => expect((await text()).value).toBe(`${ONE} Extra`));
  });

  it('closes without losing or starting anything, and opens again', async () => {
    const submit = vi.spyOn(api, 'submit');
    open();
    await userEvent.type(await text(), ' Extra');
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const edit = screen.getByRole('button', { name: 'Edit text' });
    expect(document.activeElement).toBe(edit);
    expect(screen.getByText(`${ONE} Extra`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generate website' })).toBeTruthy();
    await waitFor(() => expect(server.transcript!.reviewedText).toBe(`${ONE} Extra`));
    // Closed stays closed after a reload, with the same text.
    cleanup();
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit text' }));
    expect((await text()).value).toBe(`${ONE} Extra`);
    await userEvent.click((await popup()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

  it('is empty, with a hint, when no words were recognised', async () => {
    server.status = 'TRANSCRIPTION_FAILED';
    server.errorMessage =
      'No speech was recognised in the recording. You can type the transcript or record again.';
    setText('');
    const go = vi.spyOn(api, 'continueManually').mockImplementation(async () => {
      server.status = 'REVIEW_READY';
      server.errorMessage = null;
      return undefined as never;
    });
    open();
    expect((await text()).value).toBe('');
    expect(go).toHaveBeenCalledTimes(1);
    expect((await popup()).getByText(/We did not hear any words/)).toBeTruthy();
    expect((await generate()).disabled).toBe(true);
    await userEvent.type(await text(), '  ');
    expect((await generate()).disabled).toBe(true);
    await userEvent.type(await text(), 'We make gears');
    expect((await generate()).disabled).toBe(false);
  });

  it('leaves every other failed recording as it was', async () => {
    server.status = 'TRANSCRIPTION_FAILED';
    server.errorMessage = 'Speech-to-text is not set up on the server.';
    const go = vi.spyOn(api, 'continueManually');
    open();
    await screen.findByText('Your recording is safe').catch(() => screen.findByText(/not ready/));
    expect(go).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('knows the words the server says when nothing was heard', () => {
    const source = readFileSync('apps/api/src/pipeline/transcription.ts', 'utf8');
    expect(source).toContain("'No speech was recognised");
  });
});

describe('recording more', () => {
  it('saves the corrections first and continues the same meeting with them', async () => {
    const start = vi.spyOn(recorder, 'start').mockResolvedValue(undefined);
    open();
    await userEvent.type(await text(), ' Extra');
    const more = (await popup()).getByRole<HTMLButtonElement>('button', { name: 'Record more' });
    await waitFor(() => expect(more.disabled).toBe(false));
    await userEvent.click(more);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(start.mock.calls[0]![0]).toMatchObject({
      sessionId: 'm1',
      text: `${ONE} Extra`,
      revision: server.transcript!.revision,
    });
  });

  it('opens the window again after Stop, with the earlier text and the new words', async () => {
    const view = open();
    await userEvent.type(await text(), ' Extra');
    await waitFor(() => expect(server.transcript!.reviewedText).toBe(`${ONE} Extra`), { timeout: 4000 });
    view.unmount();
    server.status = 'TRANSCRIPTION_FINALIZATION';
    open();
    await screen.findByRole('heading', { name: 'Generating' });
    // As the server joins them (transcription.ts)
    setText(`${ONE} Extra\nWe also repair pumps.`);
    server.transcript!.revision++;
    server.status = 'REVIEW_READY';
    await waitFor(async () => expect((await text()).value).toBe(`${ONE} Extra\nWe also repair pumps.`), {
      timeout: 8000,
    });
  }, 15_000);
});

describe('two owners in one recording', () => {
  beforeEach(() => setText(TWO));

  it('shows each under a heading and sends each in a section of their own', async () => {
    const submit = vi.spyOn(api, 'submit').mockReturnValue(new Promise(() => undefined));
    open();
    expect((await text('Owner 1')).value).toBe('My name is Rahul Patel, I make gears in Rajkot city.');
    expect((await text('Owner 2')).value).toBe('My name is Amit Shah, I sell valves in Surat city.');
    // Clearing a box to write it anew does not make it, or the other owner, disappear.
    await userEvent.clear(await text('Owner 1'));
    await userEvent.type(await text('Owner 1'), 'I am Rahul Patel and I make big gears in Rajkot.');
    await userEvent.click(await generate());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const { text: sent, sections } = submit.mock.calls[0]![1];
    expect(sections).toHaveLength(2);
    expect(sent.slice(sections[0]!.start, sections[0]!.end)).toContain('big gears');
    expect(sent.slice(sections[0]!.start, sections[0]!.end)).not.toContain('Amit');
    expect(sent.slice(sections[1]!.start, sections[1]!.end)).toBe(
      'My name is Amit Shah, I sell valves in Surat city.',
    );
  });

  it('gives the same text back when nothing was changed', () => {
    const draft = { text: TWO, sections: suggestSections(TWO) };
    expect(joinParts(partsOf(draft))).toEqual(draft);
  });

  it('marks a boundary set by hand before more is recorded, so the server finds it again', () => {
    const plain = 'My name is Rahul and I make gears in Rajkot. My name is Amit and I sell valves in Surat.';
    const at = plain.indexOf('My name is Amit');
    const by = { kind: 'owner', confirmed: true, source: 'operator', confidence: 1, warnings: [] } as const;
    const parts = partsOf({
      text: plain,
      sections: [
        { ...by, warnings: [], start: 0, end: at },
        { ...by, warnings: [], start: at, end: plain.length },
      ],
    });
    expect(suggestSections(plain)).toHaveLength(1);
    const again = suggestSections(`${joinParts(markParts(parts)).text}\nWe also repair pumps.`);
    expect(again).toHaveLength(2);
  });

  it('leaves out an owner whose text was cleared, without joining the others', () => {
    const three = `${TWO}\nNext Business Owner.\nMy name is Mina Joshi, I bake cakes in Vapi city.`;
    const parts = partsOf({ text: three, sections: suggestSections(three) });
    expect(parts).toHaveLength(3);
    const without = (n: number) => joinParts(parts.map((p, i) => (i === n ? { ...p, body: '' } : p)));
    for (const n of [0, 1, 2]) {
      const { text: left, sections } = without(n);
      expect(sections).toHaveLength(2);
      expect(suggestSections(left)).toHaveLength(2);
    }
    expect(without(2).text).not.toMatch(/Next Business Owner\.\s*$/);
  });
});

it('changes nothing when the setting is off', async () => {
  vi.mocked(api.settings).mockResolvedValue({ reviewBeforeGenerate: false });
  open();
  expect(await screen.findByRole('heading', { name: 'Generating' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  cleanup();
  server.autoSubmitBlocked = { code: 'X', message: 'Please look at this.' };
  open();
  expect(await screen.findByRole('button', { name: 'Submit & Generate Websites' })).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: 'Check your text' })).toBeNull();
});
