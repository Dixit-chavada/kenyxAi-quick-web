import type { ChangeEvent, ClipboardEvent, InputHTMLAttributes, KeyboardEvent as KeyEvent, Ref } from 'react';
import { caretAfter, formatMobile, mobileDigits } from '../lib/mobileMask.ts';

type MobileInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onPaste' | 'onKeyDown' | 'type' | 'inputMode' | 'autoComplete' | 'maxLength'
> & { digits: string; onDigits: (digits: string) => void; ref?: Ref<HTMLInputElement> };

/**
 * The mobile number, masked: "+91" in front (shown, not part of the value), digits only, shown as
 * "98765 43210", at most ten. Letters and symbols do nothing; a pasted or filled-in number loses its
 * spaces, dashes, brackets and +91, 91 or 0 in front. Backspace just after the space removes the
 * digit before it.
 */
export function MobileInput({ digits, onDigits, className, ref, ...rest }: MobileInputProps) {
  /** Shows `next` with the caret after its first `count` digits, then keeps it */
  const put = (el: HTMLInputElement, next: string, count: number) => {
    el.value = formatMobile(next);
    const at = caretAfter(Math.min(count, next.length));
    el.setSelectionRange(at, at);
    if (next !== digits) onDigits(next);
  };
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const at = e.target.selectionStart ?? raw.length;
    put(e.target, mobileDigits(raw), mobileDigits(raw.slice(0, at)).length);
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const shown = el.value;
    const before = shown.slice(0, el.selectionStart ?? shown.length).replace(/\D/g, '');
    const after = shown.slice(el.selectionEnd ?? shown.length).replace(/\D/g, '');
    const pasted = mobileDigits(e.clipboardData.getData('text'));
    put(el, (before + pasted + after).slice(0, 10), before.length + pasted.length);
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
        {...rest}
        ref={ref}
        value={formatMobile(digits)}
        onChange={change}
        onPaste={paste}
        onKeyDown={key}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="98765 43210"
      />
    </span>
  );
}
