import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Backdrop } from '../src/components/Backdrop.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// A canvas that is not laid out yet has no size. Drawing on it would throw, as a real browser does.
it('waits until the canvas has a size', () => {
  const sized = (v: number) => {
    if (!(v > 0)) throw new DOMException('The source width is zero or not a number.', 'IndexSizeError');
  };
  const ctx = new Proxy(
    { createImageData: (w: number, h: number) => (sized(w), sized(h), { data: [] }) },
    {
      get: (target, key) =>
        key in target ? target[key as 'createImageData'] : () => ({ addColorStop() {} }),
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const observers: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        observers.push(changed);
      }
      observe() {}
      disconnect() {}
    },
  );
  const errors: unknown[] = [];
  const caught = (e: ErrorEvent) => errors.push(e.error);
  window.addEventListener('error', caught);
  render(
    <main>
      <Backdrop mood="calm" />
    </main>,
  );
  for (const changed of observers) changed();
  window.removeEventListener('error', caught);
  expect(errors).toEqual([]);
});
