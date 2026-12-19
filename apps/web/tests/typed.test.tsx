import type { UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { NewMeeting } from '../src/pages/Meeting.tsx';

const ABOUT = 'We repair laptops and desktops in Rajkot.';

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={{ id: 'u', name: 'U', role: 'ADMIN' } as UserDto}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<NewMeeting />} />
            <Route path="/meetings/:id" element={<p>Meeting page</p>} />
          </Routes>
        </MemoryRouter>
      </UserContext>
    </QueryClientProvider>,
  );
const field = () => screen.getByLabelText('Tell us about your business');

beforeEach(() => {
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('offers to create the website once there is enough text', async () => {
  open();
  expect(field().getAttribute('placeholder')).toBe('What’s your business all about? Type or tap the mic.');
  await userEvent.type(field(), 'We fix laptops');
  expect(screen.queryByRole('button', { name: 'Create website' })).toBeNull();
  expect(screen.queryByText(/We could not start/)).toBeNull();
  await userEvent.type(field(), ' in Rajkot.');
  expect(screen.getByRole('button', { name: 'Create website' })).toBeTruthy();
});

it('sends the text once and opens the meeting', async () => {
  const create = vi.spyOn(api, 'createTyped').mockResolvedValue({ id: 'm9' });
  open();
  await userEvent.type(field(), `  ${ABOUT}  `);
  await userEvent.click(screen.getByRole('button', { name: 'Create website' }));
  expect(await screen.findByText('Meeting page')).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0]![0]).toEqual({ text: ABOUT });
  expect(create.mock.calls[0]![1]).toMatch(/^[0-9a-f-]{36}$/);
});

it('sends with Ctrl+Enter, while Enter alone makes a new line', async () => {
  const create = vi.spyOn(api, 'createTyped').mockResolvedValue({ id: 'm9' });
  open();
  await userEvent.type(field(), `${ABOUT}{Enter}More`);
  expect(create).not.toHaveBeenCalled();
  expect((field() as HTMLTextAreaElement).value).toBe(`${ABOUT}\nMore`);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(await screen.findByText('Meeting page')).toBeTruthy();
  expect(create.mock.calls[0]![0]).toEqual({ text: `${ABOUT}\nMore` });
});

it('keeps the text and says so calmly when it cannot start', async () => {
  vi.spyOn(api, 'createTyped').mockRejectedValue(new Error('offline'));
  open();
  await userEvent.type(field(), ABOUT);
  await userEvent.click(screen.getByRole('button', { name: 'Create website' }));
  expect(await screen.findByText('We could not start. Please try again.')).toBeTruthy();
  expect((field() as HTMLTextAreaElement).value).toBe(ABOUT);
});
