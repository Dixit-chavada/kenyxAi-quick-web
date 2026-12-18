import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api.ts';
import { SignIn } from '../src/pages/SignIn.tsx';

beforeEach(() => {
  // Even a server that still says sign-up is open changes nothing on these pages.
  vi.spyOn(api, 'features').mockResolvedValue({ signupOpen: true } as Awaited<
    ReturnType<typeof api.features>
  >);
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

const noSignupForm = () => {
  expect(screen.queryByRole('button', { name: 'Create a new organization' })).toBeNull();
  expect(screen.queryByText(/Create a new organization/)).toBeNull();
  expect(screen.queryByText(/Create your organization/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Create organization' })).toBeNull();
  expect(screen.queryByLabelText('Organization')).toBeNull();
  expect(screen.queryByLabelText('Your name')).toBeNull();
};

describe('no public sign-up in the browser', () => {
  it('the sign-in page never offers "Create a new organization", whatever the server says', async () => {
    show('/');
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(screen.getByRole('heading', { name: /Sign in/ })).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    noSignupForm();
  });

  it('the app has no way to call the sign-up API', () => {
    expect('signUp' in api).toBe(false);
  });

  it('/signup says new organizations are not created here, with the way back to Sign in', async () => {
    const logIn = vi.spyOn(api, 'logIn');
    show('/signup');
    expect(
      await screen.findByText("New organizations can't be created here. Ask your administrator to add you."),
    ).toBeTruthy();
    await act(() => new Promise((done) => setTimeout(done, 20)));
    noSignupForm();
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByLabelText('Email')).toBeTruthy();
    noSignupForm();
    expect(logIn).not.toHaveBeenCalled();
  });
});
