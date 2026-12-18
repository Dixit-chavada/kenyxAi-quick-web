import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api.ts';
import { MAX_AGE } from './persist.ts';

/**
 * The application's query client. Coming back to the tab asks the server again only for what is older
 * than `staleTime`, and quietly: what is on the screen stays until the new answer replaces it (pages
 * show a spinner only while they have nothing at all). Pages that follow work in progress (a job, a
 * recording) set their own faster `refetchInterval`.
 */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Kept in memory as long as the tab keeps its copy (src/lib/persist.ts).
        gcTime: MAX_AGE,
        refetchOnWindowFocus: true,
        retry: (n, err) => n < 2 && err instanceof ApiError && err.temporary,
      },
    },
  });
}
