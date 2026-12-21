import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, ImageIcon, Layers, MessageCircle, PenLine, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge.tsx';
import { Failure, Field, Part, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, type Tone } from '../../lib/labels.ts';
import { PageHeader } from '../../components/PageHeader.tsx';

export function System() {
  return (
    <>
      <PageHeader title="System">
        <p className="muted">Settings, services, background work, usage and the audit log.</p>
      </PageHeader>
      <Health />
      <Settings />
      <WhatsAppSender />
      <Providers />
      <Queue />
      <Usage />
      <Audit />
    </>
  );
}

/** One service at a glance: an icon, its name, its state and one line about it. */
function HealthCard({
  Icon,
  name,
  tone,
  state,
  note,
}: {
  Icon: LucideIcon;
  name: string;
  tone: Tone;
  state: string;
  note: string;
}) {
  return (
    <li className={`adm-health-card ${tone}`}>
      <span className="adm-health-icon" aria-hidden>
        <Icon size={20} />
      </span>
      <div>
        <h3>{name}</h3>
        <p className="muted small">{note}</p>
      </div>
      <Badge tone={tone} text={state} />
    </li>
  );
}

/** The state of every service and of the background work, read from the same answers as below. */
function Health() {
  const features = useQuery({ queryKey: ['features'], queryFn: api.features });
  const wa = useQuery({ queryKey: ['whatsapp'], queryFn: api.whatsapp });
  const queue = useQuery({ queryKey: ['queue'], queryFn: api.queue, refetchInterval: 10_000 });
  if (!features.data && !wa.data && !queue.data) return null;
  const f = features.data;
  const service = (Icon: LucideIcon, name: string, x: NonNullable<typeof f>['stt'], needed: boolean) => (
    <HealthCard
      key={name}
      Icon={Icon}
      name={name}
      tone={x.configured ? 'ok' : needed ? 'bad' : 'wait'}
      state={x.configured ? 'Working' : 'Not set up'}
      note={x.configured ? (x.provider ?? 'Connected') : needed ? 'Needed to make websites' : 'Optional'}
    />
  );
  const count = (status: string) => queue.data?.counts.find((c) => c.status === status)?.count ?? 0;
  const failed = count('FAILED') + count('PARTIALLY_COMPLETED');
  const waiting = count('QUEUED') + count('RUNNING');
  const slow = (queue.data?.oldestQueuedSeconds ?? 0) > 120;
  return (
    <section className="adm-health" aria-label="System health">
      <ul className="adm-health-grid">
        {f && service(AudioLines, 'Speech to text', f.stt, true)}
        {f && service(PenLine, 'Website text', f.text, true)}
        {f && service(ImageIcon, 'Images', f.image, false)}
        {wa.data && (
          <HealthCard
            Icon={MessageCircle}
            name="WhatsApp sender"
            tone={wa.data.configured ? 'ok' : 'plain'}
            state={wa.data.configured ? 'Set up' : 'Not set up'}
            note={wa.data.configured ? (wa.data.senderDisplay ?? 'Business number') : 'Links open WhatsApp'}
          />
        )}
        {queue.data && (
          <HealthCard
            Icon={Layers}
            name="Background work"
            tone={failed ? 'bad' : slow ? 'wait' : waiting ? 'busy' : 'ok'}
            state={failed ? `${failed} failed` : slow ? 'Slow' : waiting ? `${waiting} working` : 'All done'}
            note={`${count('COMPLETED')} finished${waiting ? ` · ${waiting} waiting or working` : ''}`}
          />
        )}
      </ul>
    </section>
  );
}

/** How a meeting goes on after Stop. */
function Settings() {
  const queries = useQueryClient();
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const change = useAction((reviewBeforeGenerate: boolean) => api.updateSettings({ reviewBeforeGenerate }));
  const on = settings.data?.reviewBeforeGenerate ?? false;
  return (
    <Part
      title="Settings"
      text={
        on
          ? 'After Stop, the text opens in a popup. It can be corrected there, and the website is made from the latest text when “Generate website” is pressed.'
          : 'After Stop, the websites are made right away. A meeting waits for a person only when something needed is missing.'
      }
    >
      <Failure error={settings.error ?? change.error} />
      {settings.data && (
        <label className="check">
          <input
            type="checkbox"
            checked={on}
            disabled={change.isPending}
            onChange={(e) => {
              // Shown at once; the answer of the server replaces it.
              queries.setQueryData(['settings'], { reviewBeforeGenerate: e.target.checked });
              change.mutate(e.target.checked);
            }}
          />
          <span>Show the text in a popup before the website is made</span>
        </label>
      )}
    </Part>
  );
}

/** Sending website links from the organization's own WhatsApp Business number. */
function WhatsAppSender() {
  const wa = useQuery({ queryKey: ['whatsapp'], queryFn: api.whatsapp });
  const [to, setTo] = useState('');
  const test = useAction(() => api.whatsappTest(to));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (to.trim()) test.mutate();
  };
  const on = wa.data?.configured ?? false;
  return (
    <Part
      title="WhatsApp sender"
      text={
        on
          ? 'Website links are sent from your WhatsApp Business number, without opening WhatsApp.'
          : '“Send on WhatsApp” opens WhatsApp with the message written in. To send from your own WhatsApp Business number instead, set it up on the server.'
      }
    >
      <Failure error={wa.error} />
      {wa.data && (
        <ul className="rows">
          <li>
            <strong>Sender</strong>
            <Badge tone={on ? 'ok' : 'plain'} text={on ? 'Set up' : 'Not set up'} />
            {on && <span>{wa.data.senderDisplay ?? 'Number not readable yet'}</span>}
            {on && (
              <span className="muted">
                {wa.data.webhooks ? 'Delivery receipts on' : 'Delivery receipts off'}
              </span>
            )}
          </li>
        </ul>
      )}
      <p className="muted small">
        Setup: the WHATSAPP_ settings in the server&rsquo;s .env, explained in docs/whatsapp.md.{' '}
        <a
          href="https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started"
          target="_blank"
          rel="noreferrer"
        >
          Meta&rsquo;s getting started guide
        </a>
      </p>
      {on && (
        <form className="row" onSubmit={submit}>
          <Field label="Send a test message to">
            <input
              type="tel"
              inputMode="tel"
              placeholder="98250 12345"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </Field>
          <button disabled={test.isPending || !to.trim()}>
            {test.isPending ? 'Sending…' : 'Send test message'}
          </button>
          {test.isSuccess && (
            <span className="share-sent" role="status">
              Sent ✓
            </span>
          )}
        </form>
      )}
      <Failure error={test.error} />
    </Part>
  );
}

function Providers() {
  const { data } = useQuery({ queryKey: ['features'], queryFn: api.features });
  if (!data) return null;
  const rows = [
    ['Speech to text', data.stt],
    ['Website text', data.text],
    ['Images', data.image],
    ['Public research (optional)', data.research],
  ] as const;
  return (
    <Part title="Connected services" text="The keys are kept in the settings of the server.">
      <ul className="rows">
        {rows.map(([name, f]) => (
          <li key={name}>
            <strong>{name}</strong>
            <Badge
              tone={f.configured ? 'ok' : 'plain'}
              text={f.configured ? (f.provider ?? 'Ready') : 'Not set up'}
            />
            {f.message && <p className="muted">{f.message}</p>}
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Queue() {
  const queue = useQuery({ queryKey: ['queue'], queryFn: api.queue, refetchInterval: 10_000 });
  const retry = useAction((id: string) => api.retryJob(id));
  const counts = queue.data?.counts ?? [];
  return (
    <Part title="Background work">
      <Failure error={queue.error ?? retry.error} />
      {queue.data && !counts.length && <p>No jobs yet.</p>}
      {counts.length > 0 && (
        <dl className="figures">
          {counts.map((c) => (
            <div key={c.status}>
              <dt>{c.status.toLowerCase().replaceAll('_', ' ')}</dt>
              <dd>{c.count}</dd>
            </div>
          ))}
          {queue.data?.oldestQueuedSeconds != null && (
            <div>
              <dt>longest wait</dt>
              <dd>{queue.data.oldestQueuedSeconds} s</dd>
            </div>
          )}
        </dl>
      )}
      <ul className="rows">
        {queue.data?.failed.map((f) => (
          <li key={f.id}>
            <p>
              <strong>{f.error ?? 'Some owners failed'}</strong>
              <small className="muted">
                {f.kind.toLowerCase()} · {dateTime(f.at)}
              </small>
            </p>
            <div className="actions">
              {f.sessionId && (
                <Link className="button" to={`/admin/meetings/${f.sessionId}`}>
                  Open meeting
                </Link>
              )}
              {f.kind !== 'TRANSCRIPTION' && (
                <button disabled={retry.isPending} onClick={() => retry.mutate(f.id)}>
                  Retry
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Usage() {
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const n = (v: number) => v.toLocaleString('en-IN');
  return (
    <Part title="Service usage, last 30 days">
      <Failure error={usage.error} />
      {usage.data?.length === 0 && <p>Nothing used yet.</p>}
      {!!usage.data?.length && (
        <div className="scroll" tabIndex={0} role="region" aria-label="Service usage">
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Task</th>
                <th>Calls</th>
                <th>Failed</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {usage.data.map((u) => (
                <tr key={`${u.provider}${u.model}${u.operation}`}>
                  <td>
                    {u.provider} {u.model}
                  </td>
                  <td>{u.operation.replaceAll('_', ' ')}</td>
                  <td>{u.calls}</td>
                  <td>{u.failures}</td>
                  <td>
                    {[
                      u.inputTokens + u.outputTokens > 0 &&
                        `${n(u.inputTokens)} + ${n(u.outputTokens)} tokens`,
                      u.images > 0 && `${u.images} images`,
                      u.audioSeconds > 0 && `${Math.ceil(u.audioSeconds / 60)} min`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Part>
  );
}

function Audit() {
  const audit = useQuery({ queryKey: ['audit'], queryFn: api.audit });
  return (
    <Part title="Activity log">
      <Failure error={audit.error} />
      <ul className="log" tabIndex={0} aria-label="Activity log">
        {audit.data?.map((a) => (
          <li key={a.id}>
            <time dateTime={a.at}>{dateTime(a.at)}</time>
            <strong>{a.actor ?? 'System'}</strong>
            <span>{a.action.replaceAll(/[._]/g, ' ')}</span>
          </li>
        ))}
      </ul>
    </Part>
  );
}
