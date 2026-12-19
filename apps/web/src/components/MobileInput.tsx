import type { ChangeEvent, ClipboardEvent, InputHTMLAttributes, KeyboardEvent as KeyEvent, Ref } from 'react';
import { allDigits, caretAfter, formatMobile, MOBILE_DIGITS } from '../lib/mobileMask.ts';

type MobileInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onPaste' | 'onKeyDown' | 'type' | 'inputMode' | 'autoComplete' | 'maxLength'
> & {
  digits: string;
  onDigits: (digits: string) => void;
  /** A number with too many digits was pasted or filled in; the field was left as it was */
  onTooMany?: () => void;
  ref?: Ref<HTMLInputElement>;
};

/**
 * The mobile number, masked: "+91" in front (shown, not part of the value), digits only, shown as
 * "98765 43210", at most ten. Letters, symbols and an eleventh digit do nothing; a pasted or filled-in
 * number loses its spaces, dashes, brackets and +91, 91 or 0 in front, and one that is still too long is
 * refused, never cut. A value that was stored too long is shown whole and can only become shorter.
 * Backspace just after the space removes the digit before it.
 */
export function MobileInput({ digits, onDigits, onTooMany, className, ref, ...rest }: MobileInputProps) {
  /** Shows `next` with the caret after its first `count` digits, then keeps it */
  const put = (el: HTMLInputElement, next: string, count: number) => {
    el.value = formatMobile(next);
    const at = caretAfter(Math.max(0, Math.min(count, next.length)));
    el.setSelectionRange(at, at);
    if (next !== digits) onDigits(next);
  };
  const tooLong = (next: string) => next.length > MOBILE_DIGITS && next.length >= digits.length;
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const next = allDigits(raw);
    const count = allDigits(raw.slice(0, e.target.selectionStart ?? raw.length)).length;
    if (!tooLong(next)) return put(e.target, next, count);
    const extra = next.length - digits.length;
    put(e.target, digits, count - extra);
    // One more key is only ignored; a whole number filled in by the browser is answered.
    if (extra > 1) onTooMany?.();
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const shown = el.value;
    const before = shown.slice(0, el.selectionStart ?? shown.length).replace(/\D/g, '');
    const after = shown.slice(el.selectionEnd ?? shown.length).replace(/\D/g, '');
    const pasted = allDigits(e.clipboardData.getData('text'));
    if (!pasted) return;
    const next = before + pasted + after;
    if (next.length > MOBILE_DIGITS) return onTooMany?.();
    put(el, next, before.length + pasted.length);
  };
  const key = (e: KeyEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const at = el.selectionStart;
    if (at === null || at !== el.selectionEnd) return;
    // Over the space: the digit on its other side goes
    if (e.key === 'Backspace' && el.value[at - 1] === ' ') {
      e.preventDefault();
      put(el, digits.slice(0, 4) + digits.slice(5), 4);
    } else if (e.key === 'Delete' && el.value[at] === ' ') {
      e.preventDefault();
      put(el, digits.slice(0, 5) + digits.slice(6), 5);
    }
  };
  return (
    <span className={`ql-tel-field${className ? ` ${className}` : ''}`}>
      <span className="ql-tel-prefix" aria-hidden>
        +91
      </span>
      <input
        placeholder="98765 43210"
        {...rest}
        ref={ref}
        value={formatMobile(digits)}
        onChange={change}
        onPaste={paste}
        onKeyDown={key}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
      />
    </span>
  );
}
