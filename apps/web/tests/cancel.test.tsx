import type { UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecorderPanel } from '../src/components/RecorderPanel.tsx';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { NewMeeting } from '../src/pages/Meeting.tsx';
import { recorder, type RecorderState } from '../src/recorder/recorder.ts';

const recording = {
  ...recorder.getState(),
  status: 'RECORDING',
  sessionId: 'm1',
  startedAt: Date.now(),
} as RecorderState;

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/meetings/m1']}>
          <Routes>
            <Route
              path="/meetings/:id"
              element={
                <RecorderPanel sessionId="m1" begin={async () => ({ id: 'm1', text: '', revision: 0 })} />
              }
            />
            <Route path="/" element={<NewMeeting />} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );

let state: RecorderState;
beforeEach(() => {
  state = recording;
  vi.spyOn(recorder, 'getState').mockImplementation(() => state);
  vi.spyOn(recorder, 'cancel').mockImplementation(() => {
    state = { ...recording, status: 'IDLE', sessionId: null, startedAt: null };
  });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const cancelKey = () => screen.getByRole('button', { name: 'Cancel recording' });

it('asks before throwing a recording away, and keeps it on "Keep recording"', async () => {
  const cancel = vi.spyOn(api, 'cancelMeeting');
  open();
  await userEvent.click(cancelKey());
  expect(screen.getByRole('alertdialog', { name: 'Discard this recording?' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Keep recording' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(recorder.cancel).not.toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
});

it('keeps recording on Escape', async () => {
  open();
  await userEvent.click(cancelKey());
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(recorder.cancel).not.toHaveBeenCalled();
});

it('stops at once on "Discard", tells the server, and opens an empty start page', async () => {
  const cancel = vi.spyOn(api, 'cancelMeeting').mockResolvedValue({ ok: true });
  open();
  await userEvent.click(cancelKey());
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(recorder.cancel).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledWith('m1');
  const field = await screen.findByLabelText('Tell us about your business');
  expect((field as HTMLTextAreaElement).value).toBe('');
  expect(screen.queryByText(/stopped|could not/i)).toBeNull();
});

it('still stops, and says only that, when the server cannot be told', async () => {
  vi.spyOn(api, 'cancelMeeting').mockRejectedValue(new Error('offline'));
  open();
  await userEvent.click(cancelKey());
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(recorder.cancel).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('The recording was stopped.')).toBeTruthy();
});
