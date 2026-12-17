import type { AiAccountDto, AiAccountStatus, AiLimitDto } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import {
  BrainCircuit,
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  Hourglass,
  ImageIcon,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '../../components/Badge.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Tabs, useTab } from '../../components/Tabs.tsx';
import { Failure, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, type Tone } from '../../lib/labels.ts';

/** Settings of the whole app, for administrators. The AI accounts come first; more can follow. */
export function Settings() {
  const accounts = useQuery({ queryKey: ['ai-accounts'], queryFn: api.aiAccounts });
  const tabs = [{ key: 'ai', label: 'AI accounts', count: accounts.data?.accounts.length ?? 2 }];
  const [tab, select] = useTab(tabs, 'ai');
  return (
    <>
      <PageHeader title="Settings">
        <p className="muted">Whether the AI accounts the app pays for are working, and what they cost.</p>
      </PageHeader>
      <Tabs label="Settings" tabs={tabs} selected={tab} onSelect={select}>
        <Failure error={accounts.error} />
        {accounts.isPending && <Spinner />}
        {accounts.data && (
          <div className="ai-accounts">
            {accounts.data.accounts.map((a) => (
              <AiAccountCard key={a.provider} account={a} />
            ))}
          </div>
        )}
        <p className="muted small ai-footnote">
          Check now sends one very small request to the provider (it costs less than a hundredth of a cent).
          The app also notes what happens every time it uses an account.
        </p>
      </Tabs>
    </>
  );
}

const SITE: Record<string, string> = { openai: 'platform.openai.com', anthropic: 'platform.claude.com' };
const BILLING: Record<string, string> = {
  openai: 'https://platform.openai.com/settings/organization/billing/overview',
  anthropic: 'https://platform.claude.com/settings/billing',
};

interface Headline {
  Icon: LucideIcon;
  tone: Tone;
  /** The pill */
  label: string;
  /** "Working: credit available" */
  text: string;
}

function headline(a: AiAccountDto): Headline {
  const s: AiAccountStatus = a.status;
  if (s === 'working')
    return { Icon: CircleCheck, tone: 'ok', label: 'Working', text: 'Working: credit available' };
  if (s === 'no_credit')
    return {
      Icon: CircleX,
      tone: 'bad',
      label: 'Out of credit',
      text: `Out of credit: add credit at ${SITE[a.provider]}`,
    };
  if (s === 'key_invalid')
    return {
      Icon: CircleX,
      tone: 'bad',
      label: 'Key invalid',
      text: 'Key invalid: check the key in the server settings',
    };
  if (s === 'rate_limited')
    return {
      Icon: Hourglass,
      tone: 'wait',
      label: 'Too many requests',
      text: 'Too many requests: work slows down for a moment',
    };
  if (s === 'not_configured')
    return {
      Icon: CircleDashed,
      tone: 'plain',
      label: 'Not set up',
      text: 'Not set up: no key on the server',
    };
  if (!a.statusAt)
    return {
      Icon: CircleDashed,
      tone: 'plain',
      label: 'Not checked yet',
      text: 'Not checked yet: press Check now',
    };
  return { Icon: CircleDashed, tone: 'plain', label: 'Unknown', text: 'Unknown: check again in a while' };
}

const money = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n: number) => n.toLocaleString('en-IN');

function resetIn(iso: string): string {
  const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000));
  if (s < 1) return 'resets now';
  if (s < 90) return `resets in ${s} s`;
  return `resets in ${Math.round(s / 60)} min`;
}

function AiAccountCard({ account: a }: { account: AiAccountDto }) {
  const check = useAction(() => api.checkAiAccount(a.provider));
  const h = headline(a);
  const Icon = a.provider === 'openai' ? ImageIcon : BrainCircuit;
  const seen = a.statusAt
    ? `${a.statusFrom === 'check' ? 'Checked' : 'Seen while the app worked'} ${dateTime(a.statusAt)}`
    : null;
  return (
    <article className={`ai-card ${h.tone}`} aria-labelledby={`ai-${a.provider}`}>
      <header className="ai-card-head">
        <span className="ai-icon" aria-hidden>
          <Icon size={22} />
        </span>
        <div>
          <h2 id={`ai-${a.provider}`}>{a.name}</h2>
          <p className="muted small">
            {a.keyHint ? (
              <>
                Key <code>{a.keyHint}</code>
              </>
            ) : (
              'No key on the server'
            )}
          </p>
        </div>
        <Badge tone={h.tone} text={h.label} />
      </header>

      <div className={`ai-status ${h.tone}`} role="status">
        <h.Icon size={24} aria-hidden />
        <div>
          <p className="ai-status-line">{h.text}</p>
          {a.statusNote && <p className="small">{a.statusNote}</p>}
          {(a.status === 'no_credit' || a.status === 'key_invalid') && (
            <a href={BILLING[a.provider]} target="_blank" rel="noreferrer" className="small">
              Open {a.name} billing <ExternalLink size={14} aria-hidden />
            </a>
          )}
        </div>
      </div>

      {a.limits && (
        <div className="ai-limits">
          <h3>Limits now</h3>
          <dl>
            {a.limits.requests && <Limit name="Requests" l={a.limits.requests} />}
            {a.limits.tokens && <Limit name="Tokens" l={a.limits.tokens} />}
          </dl>
          <p className="muted small">
            As {a.name} reported them at the last check, {dateTime(a.limits.at)}.
          </p>
        </div>
      )}

      <div className="ai-check">
        <p className="muted small">
          {seen ?? (a.configured ? 'Not checked yet.' : 'Check now works once the key is added.')}
          {a.configured && a.lastCheckedAt && a.statusFrom !== 'check' && (
            <> · Last check {dateTime(a.lastCheckedAt)}</>
          )}
        </p>
        <button
          type="button"
          className={a.configured ? 'primary' : undefined}
          disabled={!a.configured || check.isPending}
          onClick={() => check.mutate()}
          aria-label={`Check ${a.name} now`}
        >
          <RefreshCw size={16} aria-hidden className={check.isPending ? 'spin' : undefined} />
          {check.isPending ? 'Checking…' : 'Check now'}
        </button>
      </div>
      <Failure error={check.error} />

      <div className="ai-uses">
        <h3>Used for</h3>
        <ul>
          {a.uses.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </div>

      {a.configured && a.spend && (
        <div className="ai-spend">
          <h3>Spend</h3>
          <dl className="ai-figures">
            <div>
              <dt>This month</dt>
              <dd>{money(a.spend.monthToDate)}</dd>
            </div>
            <div>
              <dt>Last 30 days</dt>
              <dd>{money(a.spend.last30Days)}</dd>
            </div>
          </dl>
          <p className="muted small">
            {a.spend.source === 'official'
              ? `From ${a.name}’s own report, read ${dateTime(a.spend.asOf)}.`
              : 'Estimated from this app’s usage, at list prices.'}
            {a.spendNote && ` ${a.spendNote}`}
          </p>
        </div>
      )}
    </article>
  );
}

function Limit({ name, l }: { name: string; l: AiLimitDto }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {l.remaining !== null && l.limit !== null
          ? `${count(l.remaining)} of ${count(l.limit)} left`
          : l.remaining !== null
            ? `${count(l.remaining)} left`
            : `Limit ${count(l.limit!)}`}
        {l.resetAt && <small> · {resetIn(l.resetAt)}</small>}
      </dd>
    </div>
  );
}
