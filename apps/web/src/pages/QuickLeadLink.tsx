import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Confirm, Spinner } from '../components/ui.tsx';
import { api, ApiError } from '../lib/api.ts';
import { deviceKeys } from '../lib/deviceLeads.ts';
import { QuickLead } from './QuickLead.tsx';

/** What a link that does not work says, whatever the reason */
export const LINK_NOT_ACTIVE = 'This link is no longer active.';

/**
 * The organization's Quick lead link (`/q/<token>`): the quick page without signing in. Nothing of the
 * application around it — no navigation, no account, only the organization's name and the leads this device
 * saved itself.
 * Opening it remembers this device (an httpOnly cookie), so `/leads/new` works here too.
 */
export function QuickLeadLink() {
  const token = useParams().token ?? '';
  const info = useQuery({
    queryKey: ['quick-link', token],
    queryFn: () => api.quickLink(token),
    retry: (n, err) => n < 2 && err instanceof ApiError && err.temporary,
    staleTime: Infinity,
  });
  return (
    <main id="main" className="page ql-public" tabIndex={-1}>
      {info.isPending ? (
        <Spinner page />
      ) : info.data ? (
        <QuickLead link={{ token, ...info.data }} />
      ) : (
        <div className="ql-link-gone" role="status">
          <p>
            {info.error instanceof ApiError && info.error.temporary
              ? 'The server cannot be reached right now. Please try again in a moment.'
              : LINK_NOT_ACTIVE}
          </p>
        </div>
      )}
    </main>
  );
}

export const QUICK_DEVICE = ['quick-device'];

/**
 * `/leads/new` without signing in, on a device that opened the Quick lead link before: the same page
 * as the link, through the device's cookie. A device that is not remembered (or whose link was rotated
 * or disabled) gets `otherwise`: signing in, as before.
 */
export function QuickLeadDevice({ otherwise }: { otherwise: ReactNode }) {
  const info = useQuery({
    queryKey: QUICK_DEVICE,
    queryFn: api.quickDevice,
    retry: (n, err) => n < 2 && err instanceof ApiError && err.temporary,
    staleTime: Infinity,
  });
  const queries = useQueryClient();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const forget = useMutation({
    mutationFn: api.forgetQuickDevice,
    onSuccess: () => {
      setAsking(false);
      deviceKeys.clear();
      queries.removeQueries({ queryKey: QUICK_DEVICE });
      void navigate('/', { replace: true });
    },
  });
  if (info.isPending) return <Spinner page />;
  if (!info.data) return otherwise;
  return (
    <main id="main" className="page ql-public" tabIndex={-1}>
      <QuickLead link={{ token: null, ...info.data }} />
      <p className="ql-forget">
        <button type="button" className="link" onClick={() => setAsking(true)}>
          Forget this device
        </button>
      </p>
      <Confirm
        title="Forget this device?"
        text="Quick lead will need signing in on this device, or opening the Quick lead link again."
        label="Forget device"
        tone="primary"
        action={forget}
        open={asking}
        onClose={() => setAsking(false)}
      />
    </main>
  );
}
