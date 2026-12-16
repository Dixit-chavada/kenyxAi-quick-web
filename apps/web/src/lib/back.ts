import { useLocation, type Location } from 'react-router-dom';

/** Where the website preview leads back to, and what its button says. */
export interface BackTo {
  to: string;
  label: string;
}

/** Opened from a direct link, a bookmark or a new tab: the list of meetings. */
export const DEFAULT_BACK: BackTo = { to: '/admin/meetings', label: 'Back to meetings' };

/**
 * The router state to give a link to the preview, so its back button returns to this page (with its
 * tab) under this name. Kept in the history entry: refreshing the preview keeps it, a link opened
 * anew does not have it.
 */
export function backState(here: Pick<Location, 'pathname' | 'search'>, label: string) {
  return { back: { to: `${here.pathname}${here.search}`, label } satisfies BackTo };
}

/** The same, for the page being shown. */
export function useBackState(label: string) {
  return backState(useLocation(), label);
}

/** Where to go back to from here: the page that opened it, when that was an admin page. */
export function useBack(): BackTo {
  const state: unknown = useLocation().state;
  const back = (state as { back?: Partial<BackTo> } | null)?.back;
  // Only an address inside the admin panel, never one from elsewhere.
  if (
    typeof back?.to === 'string' &&
    typeof back.label === 'string' &&
    back.to.startsWith('/admin') &&
    !back.to.startsWith('//')
  ) {
    return { to: back.to, label: back.label };
  }
  return DEFAULT_BACK;
}
