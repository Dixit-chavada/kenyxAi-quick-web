import type { JobDto, ResultsDto, SessionDto, UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { MeetingPage } from '../src/pages/Meeting.tsx';

const session = (status: string) =>
  ({
    id: 'm1',
    title: 'Typed 2026-12-16 09:08',
    status,
    createdAt: new Date().toISOString(),
    createdBy: 'U',
    ownerCount: 1,
    consentConfirmed: true,
    submittedAt: new Date().toISOString(),
    errorMessage: null,
    recordings: [],
    latestJobId: 'j1',
    transcript: null,
  }) as unknown as SessionDto;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'settings').mockResolvedValue({ reviewBeforeGenerate: false });
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = () =>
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

// The meeting screen renders in every state a typed meeting passes through, with old result
// shapes (no missing, heard or generating) and new ones, and with a job that has no items yet.
for (const status of ['SUBMITTED', 'PROCESSING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'PROCESSING_FAILED']) {
  for (const shape of ['old', 'new', 'empty'] as const) {
    it(`renders ${status} with ${shape} results`, async () => {
      vi.spyOn(api, 'meeting').mockResolvedValue(session(status));
      vi.spyOn(api, 'job').mockResolvedValue({
        id: 'j1',
        kind: 'MEETING',
        status: 'RUNNING',
        stage: 'EXTRACTING_OWNER_DATA',
        progress: 30,
        items:
          shape === 'empty'
            ? []
            : [{ id: 'i1', sequence: 1, status: 'COMPLETED_WITH_WARNINGS', businessId: 'b1', warnings: [] }],
      } as unknown as JobDto);
      const card = {
        ownerId: 'o1',
        businessId: 'b1',
        sequence: 1,
        businessName: null,
        flags: [],
        website: null,
        ...(shape === 'new' && {
          missing: [{ field: 'description', question: 'What does the business sell or make?' }],
          heard: 'x',
        }),
      };
      vi.spyOn(api, 'results').mockResolvedValue({
        cards: shape === 'empty' ? [] : [card],
        unassigned: [],
      } as unknown as ResultsDto);
      show();
      expect(
        await screen.findByRole('region', { name: 'Meeting' }).catch(() => screen.findByText(/Let’s Build/)),
      ).toBeTruthy();
      expect(screen.queryByText(/could not be shown/)).toBeNull();
    });
  }
}

it('keeps rendering while one mounted page moves from submitted to waiting for details', async () => {
  let status = 'SUBMITTED';
  vi.spyOn(api, 'meeting').mockImplementation(async () => session(status));
  vi.spyOn(api, 'job').mockImplementation(
    async () =>
      ({
        id: 'j1',
        kind: 'MEETING',
        status: status === 'COMPLETED' ? 'COMPLETED' : 'RUNNING',
        stage: status === 'SUBMITTED' ? null : 'GENERATING_WEBSITE_PROMPTS',
        progress: 50,
        items: [
          {
            id: 'i1',
            sequence: 1,
            status: 'COMPLETED_WITH_WARNINGS',
            businessId: 'b1',
            stage: null,
            warnings: [],
          },
        ],
      }) as unknown as JobDto,
  );
  vi.spyOn(api, 'results').mockImplementation(
    async () =>
      ({
        cards: [
          {
            ownerId: 'o1',
            businessId: 'b1',
            sequence: 1,
            businessName: null,
            flags: [],
            website: null,
            missing: [{ field: 'description', question: 'What does the business sell or make?' }],
          },
        ],
        unassigned: [],
      }) as unknown as ResultsDto,
  );
  const { rerender } = show();
  await new Promise((r) => setTimeout(r, 2500));
  status = 'PROCESSING';
  await new Promise((r) => setTimeout(r, 2500));
  status = 'COMPLETED';
  expect(
    await screen.findByRole('dialog', { name: 'A few details are missing' }, { timeout: 6000 }),
  ).toBeTruthy();
  expect(screen.queryByText(/could not be shown/)).toBeNull();
  void rerender;
}, 20_000);
