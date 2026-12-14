import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
