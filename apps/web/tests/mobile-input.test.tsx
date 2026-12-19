import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MobileInput } from '../src/components/MobileInput.tsx';

const tooMany = vi.fn();
function Field({ start = '' }: { start?: string }) {
  const [digits, setDigits] = useState(start);
  return <MobileInput aria-label="Number" digits={digits} onDigits={setDigits} onTooMany={tooMany} />;
}
const show = (start?: string) => {
  render(<Field start={start} />);
  return screen.getByLabelText<HTMLInputElement>('Number');
};
beforeEach(() => void tooMany.mockClear());
afterEach(cleanup);

it('stops at ten digits, takes digits only, and opens the number keyboard', async () => {
  const el = show();
  expect(el.inputMode).toBe('numeric');
  await userEvent.type(el, '96666abc-66666666666666');
  expect(el.value).toBe('96666 66666');
  expect(tooMany).not.toHaveBeenCalled();
});

it('keeps the cursor in place in the middle, also when an extra digit is ignored', async () => {
  const el = show('9876543210');
  el.focus();
  el.setSelectionRange(3, 3);
  await userEvent.keyboard('1');
  expect([el.value, el.selectionStart]).toEqual(['98765 43210', 3]);
  await userEvent.keyboard('{Backspace}');
  expect([el.value, el.selectionStart]).toEqual(['98654 3210', 2]);
  await userEvent.keyboard('1');
  expect([el.value, el.selectionStart]).toEqual(['98165 43210', 3]);
});

it.each(['+91 98765 43210', '919876543210', '098765-43210', '(98765) 43210', '0091 9876543210'])(
  'takes a pasted %s',
  async (text) => {
    const el = show();
    await userEvent.click(el);
    await userEvent.paste(text);
    expect(el.value).toBe('98765 43210');
    expect(tooMany).not.toHaveBeenCalled();
  },
);

it('refuses a paste with too many digits and leaves the field as it was', async () => {
  const el = show('98250');
  await userEvent.click(el);
  for (const text of ['98765 432101', '+91 98765 432101', '+971 50 123 45678', '987654']) {
    await userEvent.paste(text);
    expect(el.value).toBe('98250');
  }
  expect(tooMany).toHaveBeenCalledTimes(4);
  // The same for a number the browser fills in
  fireEvent.change(el, { target: { value: '98765432101' } });
  expect(el.value).toBe('98250');
  expect(tooMany).toHaveBeenCalledTimes(5);
});

it('shows a stored number that is too long whole; it can only get shorter or be replaced', async () => {
  const el = show('98765432101');
  expect(el.value).toBe('98765 432101');
  await userEvent.click(el);
  await userEvent.keyboard('5');
  expect(el.value).toBe('98765 432101');
  await userEvent.keyboard('{Backspace}');
  expect(el.value).toBe('98765 43210');
  cleanup();
  const again = show('98765432101');
  again.focus();
  again.setSelectionRange(0, again.value.length);
  await userEvent.paste('98250 12345');
  expect(again.value).toBe('98250 12345');
});
