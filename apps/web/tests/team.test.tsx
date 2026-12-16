import type { UserDto } from '@kenyx/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError, type AdminUser } from '../src/lib/api.ts';
import { UserContext } from '../src/lib/session.ts';
import { Team } from '../src/pages/admin/Team.tsx';

// The Team page: members with their role and status, and the dialog to add a person.

const ME = { id: 'u1', name: 'Asha Mehta', email: 'asha@example.com', role: 'ADMIN', organization: 'Org' };
const USERS: AdminUser[] = [
  { id: 'u1', name: 'Asha Mehta', email: 'asha@example.com', role: 'ADMIN', active: true },
  { id: 'u2', name: 'Bhavesh Patel', email: 'bhavesh@example.com', role: 'REVIEWER', active: true },
  { id: 'u3', name: 'Chirag Desai', email: 'chirag@example.com', role: 'OPERATOR', active: true },
  { id: 'u4', name: 'Falguni Trivedi', email: 'falguni@example.com', role: 'OPERATOR', active: false },
];

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UserContext value={ME as UserDto}>
        <Team />
      </UserContext>
    </QueryClientProvider>,
  );

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(api, 'users').mockResolvedValue(USERS);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const dialog = () => screen.getByRole('dialog', { name: 'New team member' });
const openForm = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Add a person' }));
  return dialog();
};
/** The text tied to a field: its hint and its error */
const described = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' | ');

it('lists the members with counts by role, status, and their own account locked', async () => {
  const update = vi.spyOn(api, 'updateUser').mockResolvedValue({ ok: true } as never);
  show();
  expect(screen.getByRole('status', { name: 'Loading the team' })).toBeTruthy();
  await screen.findByText('bhavesh@example.com');

  const counts = screen.getByRole('list', { name: 'People by role' });
  expect(
    within(counts)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  ).toEqual(['Administrators1', 'Reviewers1', 'Operators1', 'Disabled1']);
  expect(screen.getByText('4 people')).toBeTruthy();

  // Own account: role and access cannot be changed, and it says why.
  const own = screen.getByRole('combobox', { name: 'Asha Mehta: role' }) as HTMLSelectElement;
  expect(own.disabled).toBe(true);
  expect(own.parentElement!.title).toBe('You cannot change your own role');
  expect(screen.getByText('You')).toBeTruthy();

  const falguni = screen.getByText('Falguni Trivedi').closest('li')!;
  expect(falguni.className).toContain('off');
  expect(within(falguni).getByText('Disabled')).toBeTruthy();
  await userEvent.click(within(falguni).getByRole('button', { name: 'Enable' }));
  expect(update).toHaveBeenCalledWith('u4', { active: true });

  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Chirag Desai: role' }), 'REVIEWER');
  expect(update).toHaveBeenCalledWith('u3', { role: 'REVIEWER' });
});

it('checks the form as it is filled, and sends nothing until it is right', async () => {
  const create = vi.spyOn(api, 'createUser').mockResolvedValue({ id: 'u5' } as never);
  show();
  const form = await openForm();
  const add = within(form).getByRole('button', { name: /^Add$/ });

  await userEvent.click(add);
  expect(create).not.toHaveBeenCalled();
  const name = within(form).getByLabelText('Name');
  const email = within(form).getByLabelText('Email');
  const password = within(form).getByLabelText('First password');
  expect(name.getAttribute('aria-invalid')).toBe('true');
  expect(described(name)).toContain('Enter the person’s name.');
  expect(described(email)).toContain('Enter their email address.');
  expect(described(password)).toContain('At least 10 characters');
  expect(document.activeElement).toBe(name);

  await userEvent.type(name, 'Gita Joshi');
  expect(name.getAttribute('aria-invalid')).toBeNull();
  await userEvent.type(email, 'gita@');
  expect(described(email)).toContain('Enter an email address like name@example.com.');
  await userEvent.type(email, 'example.com');
  expect(email.getAttribute('aria-invalid')).toBeNull();
  await userEvent.type(password, 'short');
  expect(described(password)).toContain('Too short: 5 more characters needed.');

  // Show and hide the password.
  const peek = within(form).getByRole('button', { name: 'Show password' });
  await userEvent.click(peek);
  expect(password.getAttribute('type')).toBe('text');
  expect(peek.getAttribute('aria-pressed')).toBe('true');
  await userEvent.click(within(form).getByRole('button', { name: 'Hide password' }));
  expect(password.getAttribute('type')).toBe('password');

  await userEvent.type(password, ' password');
  expect(described(password)).toContain('Long enough');

  // Each role says what it may do.
  const role = within(form).getByRole('combobox', { name: /^Role/ });
  expect(described(role)).toBe('Records meetings and sees only their own.');
  await userEvent.selectOptions(role, 'REVIEWER');
  expect(described(role)).toBe('Sees all meetings, approves and publishes websites.');

  await userEvent.click(add);
  expect(create).toHaveBeenCalledWith({
    name: 'Gita Joshi',
    email: 'gita@example.com',
    password: 'short password',
    role: 'REVIEWER',
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByText('Gita Joshi was added as a reviewer. They can sign in with the first password you set.'),
  ).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a person' }));
});

it('shows a refusal from the server under the field it is about', async () => {
  vi.spyOn(api, 'createUser').mockRejectedValue(
    new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.'),
  );
  show();
  const form = await openForm();
  await userEvent.type(within(form).getByLabelText('Name'), 'Bhavesh');
  const email = within(form).getByLabelText('Email');
  await userEvent.type(email, 'bhavesh@example.com');
  await userEvent.type(within(form).getByLabelText('First password'), 'long enough password');
  await userEvent.click(within(form).getByRole('button', { name: /^Add$/ }));

  const alert = await within(form).findByRole('alert');
  expect(alert.textContent).toBe('An account with this email already exists.');
  expect(email.getAttribute('aria-invalid')).toBe('true');
  expect(described(email)).toContain('An account with this email already exists.');
  expect(dialog()).toBeTruthy();

  // Changing the email clears it.
  await userEvent.type(email, 'x');
  expect(within(form).queryByRole('alert')).toBeNull();
});

it('other refusals are shown in the dialog, and Cancel closes it', async () => {
  vi.spyOn(api, 'createUser').mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong.'));
  show();
  const form = await openForm();
  await userEvent.type(within(form).getByLabelText('Name'), 'Gita');
  await userEvent.type(within(form).getByLabelText('Email'), 'gita@example.com');
  await userEvent.type(within(form).getByLabelText('First password'), 'long enough password');
  await userEvent.click(within(form).getByRole('button', { name: /^Add$/ }));
  expect((await within(form).findByRole('alert')).textContent).toBe('Something went wrong.');

  await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a person' }));
});
