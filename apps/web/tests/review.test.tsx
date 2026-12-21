import { suggestSections, type SessionDto, type UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

const TEXT = 'મારું નામ રાહુલ છે.\nNext Business Owner.\nMy name is Amit.';
let server: SessionDto;

const open = async () => {
  const me = { id: 'u', name: 'U', role: 'ADMIN' } as UserDto;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={me}>
        <MemoryRouter initialEntries={['/meetings/m1?review=full']}>
          <Routes>
            <Route path="/meetings/:id" element={<MeetingPage />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Let’s Grow Your Business, Hand in Hand.' });
};
const box = (n: number) => screen.getByLabelText<HTMLTextAreaElement>(new RegExp(`^Owner ${n}: transcript`));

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
      originalText: TEXT,
      reviewedText: TEXT,
      liveEdited: false,
      language: 'gu',
      provider: 'x',
      submitted: false,
      sections: suggestSections(TEXT),
      segments: [],
    },
  };
  vi.spyOn(api, 'meeting').mockImplementation(async () => structuredClone(server));
  vi.spyOn(api, 'features').mockResolvedValue({
    stt: { configured: true, provider: 'x', message: null },
    text: { configured: true, provider: 'x', message: null },
    image: { configured: true, provider: 'x', message: null },
    research: { configured: false, provider: null, message: null },
    signupOpen: true,
    limits: {
      maxDurationSeconds: 60,
      maxSizeMb: 10,
      recordingRetentionDays: 30,
      transcriptRetentionDays: 365,
    },
  });
  vi.spyOn(api, 'saveTranscript').mockImplementation(async (_id, edit) => {
    const { transcript } = server;
    server.transcript = {
      ...transcript!,
      revision: edit.revision + 1,
      reviewedText: edit.text,
      sections: edit.sections,
    };
    return { revision: edit.revision + 1 } as Awaited<ReturnType<typeof api.saveTranscript>>;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const openSubmit = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Submit & Generate Websites' }));
  const dialog = within(screen.getByRole('dialog'));
  return { dialog, send: dialog.getByRole('button', { name: 'Submit & Generate Websites' }) };
};

describe('submitting', () => {
  it.each(['RECORDING', 'FINALIZING_AUDIO', 'TRANSCRIPTION_FINALIZATION', 'SUBMITTED'] as const)(
    'offers no submit button while the meeting is %s',
    async (status) => {
      server.status = status;
      vi.spyOn(api, 'results').mockResolvedValue({ cards: [], unassigned: [] } as never);
      await open();
      expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    },
  );

  it('needs the review confirmation and sends one request for a double click', async () => {
    const submit = vi.spyOn(api, 'submit').mockReturnValue(new Promise(() => undefined));
    await open();
    const { dialog, send } = await openSubmit();
    expect(send).toHaveProperty('disabled', true);
    await userEvent.click(dialog.getByLabelText(/I have reviewed/));
    await userEvent.dblClick(send);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0]![1]).toMatchObject({ text: TEXT, revision: 3 });
    expect(submit.mock.calls[0]![2]).toBe('submit-m1-v1');
  });

  it('keeps the corrected transcript when submitting fails, and retries with the same key', async () => {
    const submit = vi
      .spyOn(api, 'submit')
      .mockRejectedValue(new ApiError(503, 'TEXT_AI_NOT_CONFIGURED', 'The provider is not set up.'));
    await open();
    await userEvent.type(box(2), ' Surat');
    const { dialog, send } = await openSubmit();
    await userEvent.click(dialog.getByLabelText(/I have reviewed/));
    await userEvent.click(send);
    await dialog.findByText('Nothing was submitted.');
    // What is missing on the server is shown in the admin panel, not in front of a guest.
    expect(screen.queryByText(/not set up/)).toBeNull();
    expect(box(2).value).toBe('My name is Amit. Surat');
    expect(server.transcript!.reviewedText).toBe(`${TEXT} Surat`);
    await userEvent.click(send);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1]![2]).toBe(submit.mock.calls[0]![2]);
  });
});

describe('editing owner boundaries', () => {
  it('splits at the cursor, joins again and excludes a section', async () => {
    await open();
    const second = box(2);
    second.focus();
    second.setSelectionRange(3, 3);
    await userEvent.keyboard('{ArrowRight}{ArrowLeft}');
    const at = second.selectionStart;
    const before = second.value;
    const split = screen.getAllByRole('button', { name: 'Start a new owner at the cursor' })[1]!;
    await waitFor(() => expect(split).toHaveProperty('disabled', false));
    await userEvent.click(split);
    expect(box(2).value).toBe(before.slice(0, at));
    expect(box(3).value).toBe(before.slice(at));
    await userEvent.click(screen.getAllByRole('button', { name: 'Join with the one above' })[1]!);
    expect(box(2).value).toBe(before);
    await userEvent.click(screen.getAllByRole('button', { name: 'Not an owner' })[0]!);
    expect(screen.getByText('1 owner')).toBeTruthy();
    expect(box(1).value).toBe(before);
  });

  it('asks which text to keep when another window saved first', async () => {
    vi.spyOn(api, 'saveTranscript').mockRejectedValue(new ApiError(409, 'TRANSCRIPT_CHANGED', 'x'));
    await open();
    await userEvent.type(box(2), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText(/also changed in another window/);
    server.transcript = { ...server.transcript!, revision: 9, reviewedText: 'Theirs', sections: [] };
    await userEvent.click(screen.getByRole('button', { name: 'Load the other text' }));
    await waitFor(() => expect(box(1).value).toBe('Theirs'));
  });

  it('lists what people nearby said under the original text, and the rest without speakers', async () => {
    const part = { startMs: 0, endMs: 1, isInterim: false };
    server.transcript!.segments = [
      { ...part, seq: 1, text: 'My name is Amit.', speaker: null },
      { ...part, seq: 2, text: 'Lucky draw at the Apex stall.', speaker: 'nearby' },
      { ...part, seq: 3, text: 'Tea?', speaker: 'maybe_nearby' },
    ];
    await open();
    const original = screen.getByText('Original text, unchanged').closest('details')!;
    expect(original.textContent).toContain('Left out, because it seems to be from people nearby');
    expect(within(original).getAllByRole('listitem', { hidden: true })).toHaveLength(1);
    expect(original.textContent).toContain('Lucky draw at the Apex stall.');
    expect(original.textContent).not.toContain('Speaker numbers');
    expect(original.textContent).toContain('My name is Amit.');
  });
});
