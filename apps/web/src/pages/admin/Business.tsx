import {
  LIST_FIELDS,
  SINGLE_FIELDS,
  type BusinessData,
  type BusinessDto,
  type JobDto,
  type WebsiteDto,
} from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, WebsiteBadge } from '../../components/Badge.tsx';
import { JobNow } from '../../components/Pipeline.tsx';
import { BackLink, Confirm, Failure, Field, Notice, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';

import { fieldLabel } from '../../lib/labels.ts';
import { useUser } from '../../lib/session.ts';
import { nameUnconfirmed, stageOf } from '../../lib/startup.ts';

export function Business() {
  const { id = '' } = useParams();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => api.job(jobId!),
    enabled: !!jobId,
    refetchInterval: (q) => (['QUEUED', 'RUNNING'].includes(q.state.data?.status ?? 'QUEUED') ? 2000 : false),
  });
  const working = !!jobId && ['QUEUED', 'RUNNING'].includes(job.data?.status ?? 'QUEUED');
  const business = useQuery({
    queryKey: ['business', id],
    queryFn: () => api.business(id),
    refetchInterval: working ? 3000 : false,
  });
  // The job's last step also changes the business and its website.
  const queries = useQueryClient();
  useEffect(() => {
    if (jobId && !working) {
      void queries.invalidateQueries({ queryKey: ['business'] });
      void queries.invalidateQueries({ queryKey: ['website'] });
    }
  }, [jobId, working, queries]);
  if (business.isPending) return <Spinner />;
  if (!business.data) return <Failure error={business.error} />;
  return <Details key={id} b={business.data} working={working} job={job.data} onJob={setJobId} />;
}

/**
 * The name of the business: for a new business the AI's suggestions to choose from, and for any business
 * whose name nobody has confirmed yet a way to confirm it. Approval waits for it.
 */
function BusinessName({ b }: { b: BusinessDto }) {
  const { startup, suggestions } = stageOf(b);
  const unconfirmed = nameUnconfirmed(b.flags);
  const [typed, setTyped] = useState('');
  const use = useAction((name: string) => api.updateBusiness(b.id, { dataVersion: b.dataVersion, name }));
  if (!startup && !unconfirmed) return null;
  const other = (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim()) use.mutate(typed.trim());
      }}
    >
      <Field label="Another name">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} />
      </Field>
      <button disabled={use.isPending || !typed.trim()}>Use this name</button>
    </form>
  );
  return (
    <>
      {unconfirmed && (
        <Notice
          kind="warn"
          action={
            b.name && (
              <button className="primary" disabled={use.isPending} onClick={() => use.mutate(b.name!)}>
                Confirm this name
              </button>
            )
          }
        >
          <strong>Name not confirmed</strong>
          <p>
            {b.name
              ? `The website uses “${b.name}”. Confirm it, choose another, or type one; the website cannot be approved before.`
              : 'No business name was heard. Choose or type one; the website cannot be approved before.'}
          </p>
        </Notice>
      )}
      {startup ? (
        <section className="card names" aria-label="Choose a name">
          <h2>Choose a name</h2>
          <p className="muted">
            {b.businessStage === 'idea'
              ? 'This is still an idea. The AI suggests these names for it.'
              : 'This business does not exist yet. The AI suggests these names for it.'}
          </p>
          <ul className="rows">
            {suggestions.map((n) => (
              <li key={n.name}>
                <p>
                  <strong>
                    {n.name}
                    {n.name === b.name && <span className="badge ok"> In use</span>}
                  </strong>
                  <small className="muted">{n.reason}</small>
                  {n.conflict && (
                    <small className="warn-text">
                      Similar name exists
                      {n.conflictUrl && (
                        <>
                          {': '}
                          <a href={n.conflictUrl} target="_blank" rel="noreferrer">
                            {n.conflictUrl}
                          </a>
                        </>
                      )}
                    </small>
                  )}
                </p>
                {n.name !== b.name && (
                  <button disabled={use.isPending} onClick={() => use.mutate(n.name)}>
                    Use this name
                  </button>
                )}
              </li>
            ))}
          </ul>
          {other}
        </section>
      ) : (
        other
      )}
      <Failure error={use.error} />
    </>
  );
}

function Details({
  b,
  working,
  job,
  onJob,
}: {
  b: BusinessDto;
  working: boolean;
  job: JobDto | undefined;
  onJob: (id: string) => void;
}) {
  const user = useUser();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const generate = useAction(async () => onJob((await api.generate(b.id)).jobId));
  const confirm = useAction(() =>
    api.updateBusiness(b.id, { dataVersion: b.dataVersion, confirmReview: true }),
  );
  const remove = useAction(
    () => api.deleteBusiness(b.id),
    () => void navigate(`/meetings/${b.sessionId}`),
  );
  const ready = !!b.website?.version;
  const site = useQuery({
    queryKey: ['website', b.website?.id],
    queryFn: () => api.website(b.website!.id),
    enabled: !!b.website,
  });
  return (
    <>
      <BackLink to={`/meetings/${b.sessionId}`} />
      <div className="head">
        <div>
          <h1>{b.name ?? 'Business name missing'}</h1>
          <p className="meta">
            {stageOf(b).label && <Badge tone="plain" text={stageOf(b).label!} />}
            {b.website && <WebsiteBadge status={b.website.status} />}
            {b.ownerName && <span>{b.ownerName}</span>}
          </p>
        </div>
        <div className="actions">
          {ready && (
            <Link className="button" to={`/admin/websites/${b.website!.id}`}>
              Open preview
            </Link>
          )}
          <button
            className="primary"
            disabled={generate.isPending || working}
            onClick={() => generate.mutate()}
          >
            {working ? 'Generating…' : ready ? 'Regenerate website' : 'Generate website'}
          </button>
        </div>
      </div>
      <Failure error={generate.error} />
      {working && <JobNow job={job} exact />}
      {job?.error && <Notice kind="error">{job.error}</Notice>}
      {site.data?.contentStale && !working && (
        <Notice kind="warn">
          The details changed after the website was made. Regenerate it to use them.
        </Notice>
      )}
      <BusinessName key={`${b.dataVersion}|${b.name}`} b={b} />
      {b.reviewRequired && (
        <Notice
          kind="warn"
          action={
            <button disabled={confirm.isPending} onClick={() => confirm.mutate()}>
              I checked everything
            </button>
          }
        >
          <strong>Check these points</strong>
          <ul>
            {b.flags.map((f, i) => (
              <li key={i}>
                {f.field && `${fieldLabel(f.field)}: `}
                {f.message}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <Failure error={confirm.error} />
      <div className="columns evidence">
        <div>
          <OwnerForm key={`${b.ownerName}|${b.contactNormalized}|${b.contactPublic}`} b={b} />
          <DataForm key={b.dataVersion} b={b} />
        </div>
        <div>
          <Sources b={b} />
          <Research b={b} />
          {site.data && <Checks site={site.data} />}
          {b.sourceText && (
            <section className="card">
              <h2>What was said</h2>
              <p className="original">{b.sourceText}</p>
            </section>
          )}
        </div>
      </div>
      {user.role === 'ADMIN' && (
        <div className="end">
          <button className="quiet bad" onClick={() => setAsking(true)}>
            Delete this business
          </button>
          <Confirm
            title="Delete this business?"
            text="The owner, business, website and images are deleted for good. If this is the last business of the meeting, its audio and transcript are deleted too."
            label="Delete business"
            action={remove}
            open={asking}
            onClose={() => setAsking(false)}
          />
        </div>
      )}
    </>
  );
}

/** What the checks changed or could not do, with the exact cause. */
function Checks({ site }: { site: WebsiteDto }) {
  const notes = [
    ...site.warnings,
    ...site.assets.flatMap((a) => (a.error ? [`${a.purpose}: ${a.error}`] : [])),
  ];
  if (!notes.length) return null;
  return (
    <section className="card">
      <h2>Notes from the checks</h2>
      <ul className="bullets">
        {[...new Set(notes)].map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </section>
  );
}

function OwnerForm({ b }: { b: BusinessDto }) {
  const none = 'Not provided';
  const known = b.contactNormalized ?? b.contactOriginal ?? '';
  const [name, setName] = useState(b.ownerName ?? '');
  const [number, setNumber] = useState(known);
  const [shown, setShown] = useState(b.contactPublic);
  const typed = number.trim();
  const save = useAction(() =>
    api.updateOwner(b.ownerId, {
      fullName: name.trim() || null,
      ...(typed !== known && { contactNumber: typed || null }),
      contactPublic: shown && !!typed,
    }),
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>Owner</h2>
      <Field label="Owner name">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder={none} />
      </Field>
      <Field
        label="Contact number (optional)"
        hint={
          b.contactOriginal && !b.contactNormalized
            ? 'Heard like this, but it is not a complete number.'
            : undefined
        }
      >
        <input
          type="tel"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          maxLength={40}
          placeholder={none}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={shown && !!typed}
          disabled={!typed}
          onChange={(e) => setShown(e.target.checked)}
        />
        <span>
          Show this number on the public website
          <small>Only with the owner’s permission.</small>
        </span>
      </label>
      <Failure error={save.error} />
      <button disabled={save.isPending}>Save owner</button>
    </form>
  );
}

function DataForm({ b }: { b: BusinessDto }) {
  const none = 'Not provided';
  const save = useAction((form: FormData) => {
    const text = (k: string) => String(form.get(k) ?? '').trim();
    const lines = (k: string) =>
      text(k)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
    const data = {
      ...Object.fromEntries(SINGLE_FIELDS.map((f) => [f, text(f) || null])),
      ...Object.fromEntries(LIST_FIELDS.map((f) => [f, lines(f)])),
    } as BusinessData;
    return api.updateBusiness(b.id, { dataVersion: b.dataVersion, name: text('name') || null, data });
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.mutate(new FormData(e.currentTarget));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>Business</h2>
      <p className="muted">Empty fields are left out of the website.</p>
      <Field label={fieldLabel('business_name')}>
        <input name="name" defaultValue={b.name ?? ''} maxLength={160} placeholder={none} />
      </Field>
      {SINGLE_FIELDS.map((f) => (
        <Field key={f} label={fieldLabel(f)}>
          {f === 'industry' ? (
            <input name={f} defaultValue={b.data[f] ?? ''} maxLength={200} placeholder={none} />
          ) : (
            <textarea name={f} rows={2} defaultValue={b.data[f] ?? ''} maxLength={2000} placeholder={none} />
          )}
        </Field>
      ))}
      <div className="grid lists">
        {LIST_FIELDS.map((f) => (
          <Field key={f} label={`${fieldLabel(f)} (${'one per line'})`}>
            <textarea name={f} rows={2} defaultValue={b.data[f].join('\n')} placeholder={none} />
          </Field>
        ))}
      </div>
      <Failure error={save.error} />
      <button className="primary" disabled={save.isPending}>
        Save corrections
      </button>
    </form>
  );
}

function Sources({ b }: { b: BusinessDto }) {
  const origin: Record<string, string> = {
    owner_transcript: 'said by the owner',
    operator_edit: 'entered by the team',
    public_research: 'public source',
  };
  if (!b.facts.length) return null;
  const fields = [...new Set(b.facts.map((f) => f.field))];
  return (
    <section className="card">
      <h2>Where each fact comes from</h2>
      <dl className="proof">
        {fields.map((field) => (
          <div key={field}>
            <dt>{fieldLabel(field)}</dt>
            {b.facts
              .filter((f) => f.field === field)
              .map((f) => (
                <dd key={f.id}>
                  <span>{f.value}</span>
                  {f.quote && f.quote !== f.value && <q>{f.quote}</q>}
                  <small className="muted">
                    {origin[f.sourceType] ?? f.sourceType.replaceAll('_', ' ')}
                    {f.verified && ` · ${'checked'}`}
                  </small>
                  {f.confidence === 'low' && <small className="warn-text">Unclear speech</small>}
                </dd>
              ))}
          </div>
        ))}
      </dl>
    </section>
  );
}

function Research({ b }: { b: BusinessDto }) {
  const decide = useAction((v: { id: string; accepted: boolean }) =>
    api.decideResearch(b.id, v.id, v.accepted),
  );
  if (!b.research.length) return null;
  return (
    <section className="card">
      <h2>Found on the web</h2>
      <p className="muted">Not used until you accept it. Make sure it is really this business.</p>
      <Failure error={decide.error} />
      <ul className="facts">
        {b.research.map((r) => (
          <li key={r.id}>
            <small className="muted">{fieldLabel(r.field)}</small>
            <span>{r.claim}</span>
            {/^https?:\/\//.test(r.url) && (
              <a href={r.url} target="_blank" rel="noreferrer noopener">
                {r.title || r.url}
              </a>
            )}
            {r.conflict !== 'none' && <span className="warn-text">Differs from what the owner said</span>}
            <button
              disabled={decide.isPending}
              onClick={() => decide.mutate({ id: r.id, accepted: !r.accepted })}
            >
              {r.accepted ? 'Stop using' : 'Accept'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
