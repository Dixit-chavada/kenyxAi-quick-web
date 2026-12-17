import { useQuery } from '@tanstack/react-query';
import { TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';

const DISMISSED = 'kenyx.aiAccountsBanner';

function dismissedValue(): string | null {
  try {
    return sessionStorage.getItem(DISMISSED);
  } catch {
    return null;
  }
}

/**
 * For administrators, at the top of the admin pages: an AI account is out of credit, its key is not
 * accepted, or its credit is low. Closing it hides the same message until the browser tab is closed.
 */
export function AiAccountsBanner() {
  const accounts = useQuery({
    queryKey: ['ai-accounts'],
    queryFn: api.aiAccounts,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const [dismissed, setDismissed] = useState(dismissedValue);
  const alerts = (accounts.data?.accounts ?? []).flatMap((a) => (a.alert ? [a.alert] : []));
  if (!alerts.length) return null;
  const signature = alerts.map((a) => a.message).join('|');
  if (dismissed === signature) return null;
  const bad = alerts.some((a) => a.level === 'bad');
  const close = () => {
    try {
      sessionStorage.setItem(DISMISSED, signature);
    } catch {
      // Private mode: hidden until the page is loaded again
    }
    setDismissed(signature);
  };
  return (
    <div className={`ai-banner ${bad ? 'bad' : 'warn'}`} role={bad ? 'alert' : 'status'}>
      <TriangleAlert size={20} aria-hidden className="ai-banner-icon" />
      <div className="ai-banner-text">
        {alerts.map((a) => (
          <p key={a.message}>{a.message}</p>
        ))}
        <Link to="/admin/settings">Open AI accounts</Link>
      </div>
      <button type="button" className="ai-banner-close" aria-label="Hide this message" onClick={close}>
        <X size={18} aria-hidden />
      </button>
    </div>
  );
}
