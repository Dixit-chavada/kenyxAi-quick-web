import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * A text kept in the address's query (`?q=patel`), so a reload (Chrome discarding the tab) or the back
 * button brings it back. The field shows its own copy, so typing is never slowed by the address; the
 * address is replaced, not added to the history, and the parameter is left out while empty.
 */
export function useQueryText(name: string): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  const [value, setValue] = useState(() => params.get(name) ?? '');
  const set = (next: string) => {
    setValue(next);
    setParams(
      (p) => {
        const q = new URLSearchParams(p);
        if (next) q.set(name, next);
        else q.delete(name);
        return q;
      },
      { replace: true, preventScrollReset: true },
    );
  };
  return [value, set];
}
