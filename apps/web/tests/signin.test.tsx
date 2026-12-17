import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { SignIn } from '../src/pages/SignIn.tsx';

beforeEach(() => {
  vi.spyOn(api, 'features').mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('signs in on a plain page, with no drawing or coloured light behind the form', () => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <SignIn />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: /Sign in/ })).toBeTruthy();
  expect(screen.getByLabelText('Email')).toBeTruthy();
  expect(container.querySelector('canvas')).toBeNull();
  expect(container.querySelector('.backdrop, .aurora')).toBeNull();
});

const features = (signupOpen: boolean) =>
  vi.spyOn(api, 'features').mockResolvedValue({ signupOpen } as Awaited<ReturnType<typeof api.features>>);

function show(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/signup" element={<SignIn signup />} />
          <Route path="*" element={<SignIn />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('public sign-up', () => {
  it('hides "Create a new organization" when sign-up is off', async () => {
    features(false);
    show('/');
    await waitFor(() => expect(api.features).toHaveBeenCalled());
    // The answer has arrived
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(screen.getByRole('heading', { name: /Sign in/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create a new organization' })).toBeNull();
  });

  it('shows it when sign-up is on, and the form works as before', async () => {
    features(true);
    show('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Create a new organization' }));
    expect(screen.getByRole('heading', { name: /Create your organization/ })).toBeTruthy();
    expect(screen.getByLabelText('Organization')).toBeTruthy();
  });

  it('/signup says new organizations are not created here, with the way back to Sign in', async () => {
    features(false);
    const signUp = vi.spyOn(api, 'signUp');
    show('/signup');
    expect(
      await screen.findByText("New organizations can't be created here. Ask your administrator to add you."),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Organization')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create a new organization' })).toBeNull();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('/signup opens the new-organization form when sign-up is on', async () => {
    features(true);
    show('/signup');
    expect(await screen.findByLabelText('Organization')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I already have an account' })).toBeTruthy();
  });
});
