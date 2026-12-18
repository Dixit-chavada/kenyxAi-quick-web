import {
  businessDataOf,
  LIST_FIELDS,
  requirementsMarkdown,
  SINGLE_FIELDS,
  softwareInfoOf,
  type BusinessData,
  type BusinessDto,
  type JobDto,
  type SoftwareNeed,
  type WebsiteDto,
} from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Badge, WebsiteBadge } from '../../components/Badge.tsx';
import { JobNow } from '../../components/Pipeline.tsx';
import { ShareButton } from '../../components/ShareButton.tsx';
import { Confirm, Failure, Field, Notice, Spinner, useAction } from '../../components/ui.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { PhotosNotice } from '../../components/PhotosNotice.tsx';
import { api } from '../../lib/api.ts';
import { useBackState } from '../../lib/back.ts';
import { useDraft, useFormDraft } from '../../lib/draft.ts';

import { dateTime, fieldLabel } from '../../lib/labels.ts';
import { useCanReview, useUser } from '../../lib/session.ts';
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
  return <Details key={id} b={readable(business.data)} working={working} job={job.data} onJob={setJobId} />;
}

/**
 * A business made by an earlier version of the app can miss fields added later, or hold stored
 * documents (data, software need) in an older shape. They are read into the current shape so the
 * page always opens.
 */
export function readable(b: BusinessDto): BusinessDto {
  const list = <T,>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);
  return {
    ...b,
    data: businessDataOf(b.data),
    flags: list(b.flags),
    facts: list(b.facts),
    research: list(b.research),
    nameSuggestions: list(b.nameSuggestions),
    software: softwareInfoOf(b.software),
  };
}

/**
 * The name of the business: for a new business the AI's suggestions to choose from, and for any business
 * whose name nobody has confirmed yet a way to confirm it. Approval waits for it.
 */
function BusinessName({ b }: { b: BusinessDto }) {
  const { startup, suggestions } = stageOf(b);
  const unconfirmed = nameUnconfirmed(b.flags);
  const [typed, setTyped, forgetTyped] = useDraft(`business-name:${b.id}`, '');
  const use = useAction(
    (name: string) => api.updateBusiness(b.id, { dataVersion: b.dataVersion, name }),
    () => forgetTyped(),
  );
  // Opened from "Confirm name": straight to the name
  const { hash } = useLocation();
  const field = useRef<HTMLInputElement>(null);
  const shown = startup || unconfirmed;
  useEffect(() => {
    if (hash !== '#name' || !shown) return;
    field.current?.scrollIntoView?.({ block: 'center' });
    field.current?.focus({ preventScroll: true });
  }, [hash, shown]);
  if (!shown) return null;
  const other = (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim()) use.mutate(typed.trim());
      }}
    >
      <Field label="Another name">
        <input
          ref={field}
          id="name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={120}
        />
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
  const back = useBackState('Back to the business');
  const site = useQuery({
    queryKey: ['website', b.website?.id],
    queryFn: () => api.website(b.website!.id),
    enabled: !!b.website,
  });
  return (
    <>
      <PageHeader
        title={b.name ?? 'Business name missing'}
        trail={[{ label: b.meetingTitle?.trim() || 'Meeting', to: `/admin/meetings/${b.sessionId}` }]}
        action={
          <div className="actions business-actions">
            {ready && (
              <Link className="button" to={`/admin/websites/${b.website!.id}`} state={back}>
                Open preview
              </Link>
            )}
            {ready && <ShareButton websiteId={b.website!.id} businessId={b.id} copy />}
            <button
              className="primary"
              disabled={generate.isPending || working}
              onClick={() => generate.mutate()}
            >
              {working ? 'Generating…' : ready ? 'Regenerate website' : 'Generate website'}
            </button>
          </div>
        }
      >
        <p className="meta">
          {stageOf(b).label && <Badge tone="plain" text={stageOf(b).label!} />}
          {b.website && <WebsiteBadge status={b.website.status} />}
          {b.ownerName && <span>{b.ownerName}</span>}
        </p>
      </PageHeader>
      <Failure error={generate.error} />
      {working && <JobNow job={job} exact />}
      {job?.error && <Notice kind="error">{job.error}</Notice>}
      {site.data?.contentStale && !working && (
        <Notice kind="warn">
          The details changed after the website was made. Regenerate it to use them.
        </Notice>
      )}
      {site.data && !working && <PhotosNotice site={site.data} busy={working} onJob={onJob} />}
      <BusinessName key={`${b.dataVersion}|${b.name}`} b={b} />
      {b.reviewRequired && (
        <div className="check-points">
          <Notice
            kind="warn"
            action={
              <button disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                I checked everything
              </button>
            }
          >
            <strong className="adm-check-title">
              <AlertTriangle size={18} aria-hidden /> Check these points
            </strong>
            <ul>
              {b.flags.map((f, i) => (
                <li key={i}>
                  {f.field && `${fieldLabel(f.field)}: `}
                  {f.message}
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      <Failure error={confirm.error} />
      <div className="columns evidence">
        <div>
          <OwnerForm key={`${b.ownerName}|${b.contactNormalized}|${b.contactPublic}`} b={b} />
          <DataForm key={b.dataVersion} b={b} />
        </div>
        <div>
          <Software b={b} working={working} onJob={onJob} />
          <WhatsAppSends businessId={b.id} />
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

const NEEDS: Record<SoftwareNeed, string> = {
  website: 'Website only',
  software: 'Software only',
  both: 'Website and software',
};

/**
 * Whether the owner needs software, with their own words, the demo software and the requirement
 * document. Only the team sees this; the owner sees the demo itself.
 */
function Software({ b, working, onJob }: { b: BusinessDto; working: boolean; onJob: (id: string) => void }) {
  const canReview = useCanReview();
  const info = b.software ?? null;
  const change = useAction(async (need: SoftwareNeed) => {
    const { jobId } = await api.setSoftwareNeed(b.id, need);
    if (jobId) onJob(jobId);
  });
  const again = useAction(async () => onJob((await api.requestDemo(b.id)).jobId));
  const need = info?.need ?? 'website';
  const demo = !!b.website?.demo;
  const download = () => {
    if (!info) return;
    const blob = new Blob([requirementsMarkdown(b.name ?? 'Business', info)], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(b.name ?? 'business').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-requirements.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const r = info?.requirements;
  return (
    <section className="card software" aria-label="Software need">
      <h2>Software need</h2>
      <div className="row">
        <Field label="What the owner needs">
          <select
            value={need}
            disabled={!canReview || change.isPending || working}
            onChange={(e) => change.mutate(e.target.value as SoftwareNeed)}
          >
            {(Object.keys(NEEDS) as SoftwareNeed[]).map((n) => (
              <option key={n} value={n}>
                {NEEDS[n]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="muted">
        {!info
          ? 'Not read from this interview. Choose software to make demo software for the website.'
          : info.source === 'admin'
            ? 'Set by a person.'
            : info.confidence
              ? `Read from the interview, ${info.confidence} confidence.`
              : 'Nothing in the interview pointed to software.'}{' '}
        {need !== 'website' && 'The owner gets demo software with sample data next to the website.'}
      </p>
      {info && info.evidence.length > 0 && (
        <ul className="bullets quotes">
          {info.evidence.map((e) => (
            <li key={e.quote}>
              <q>{e.quote}</q> <small className="muted">{e.value}</small>
            </li>
          ))}
        </ul>
      )}
      {need !== 'website' && b.website && (
        <div className="actions">
          {demo && (
            <a
              className="button"
              href={`/api/websites/${b.website.id}/preview/app/dashboard`}
              target="_blank"
              rel="noreferrer"
            >
              Open demo software
            </a>
          )}
          {canReview && (
            <button disabled={again.isPending || working} onClick={() => again.mutate()}>
              {demo ? 'Make the demo again' : 'Make demo software'}
            </button>
          )}
        </div>
      )}
      <Failure error={change.error ?? again.error} />
      {r && need !== 'website' && (
        <details className="requirements">
          <summary>Requirement document</summary>
          {[
            ['The problem', r.problems],
            ['Proposed modules', r.modules.map((m) => `${m.name}: ${m.summary}`)],
            ['Users and roles', r.roles.map((u) => `${u.role}: ${u.access}`)],
            ['Priorities', r.priorities],
            ['Nice to have', r.niceToHave],
          ].map(([title, items]) => (
            <div key={title as string}>
              <h3>{title as string}</h3>
              <ul className="bullets">
                {(items as string[]).map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
          <button className="quiet" onClick={download}>
            Download as Markdown
          </button>
        </details>
      )}
    </section>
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
  const [name, setName, forgetName] = useDraft(`owner-name:${b.ownerId}`, b.ownerName ?? '');
  const [number, setNumber, forgetNumber] = useDraft(`owner-number:${b.ownerId}`, known);
  const [shown, setShown] = useState(b.contactPublic);
  const typed = number.trim();
  const save = useAction(
    () =>
      api.updateOwner(b.ownerId, {
        fullName: name.trim() || null,
        ...(typed !== known && { contactNumber: typed || null }),
        contactPublic: shown && !!typed,
      }),
    () => {
      forgetName();
      forgetNumber();
    },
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

export function DataForm({ b }: { b: BusinessDto }) {
  const none = 'Not provided';
  // Corrections not saved yet come back after a reload (Chrome discarding the tab).
  const draft = useFormDraft(`business-data:${b.id}`);
  const save = useAction(
    (form: FormData) => {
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
    },
    () => draft.forget(),
  );
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.mutate(new FormData(e.currentTarget));
  };
  return (
    <form className="card" onSubmit={submit} ref={draft.ref} onInput={draft.onInput}>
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

const WA_STATUS: Record<string, string> = {
  queued: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
};

/** The latest website links sent from the WhatsApp Business number, with what WhatsApp reported. */
function WhatsAppSends({ businessId }: { businessId: string }) {
  const sends = useQuery({
    queryKey: ['business-whatsapp', businessId],
    queryFn: () => api.businessWhatsApp(businessId),
  });
  if (!sends.data?.length) return null;
  return (
    <section className="card">
      <h2>Sent on WhatsApp</h2>
      <ul className="rows">
        {sends.data.map((m) => (
          <li key={m.id}>
            <span>{m.to}</span>
            <Badge
              tone={m.status === 'failed' ? 'bad' : m.status === 'queued' ? 'busy' : 'ok'}
              text={WA_STATUS[m.status] ?? m.status}
            />
            <span className="muted small">{dateTime(m.createdAt)}</span>
            {m.errorMessage && <p className="muted small">{m.errorMessage}</p>}
          </li>
        ))}
      </ul>
    </section>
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
