import type { WebsiteDto } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronUp, Info, Monitor, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { WebsiteBadge } from '../components/Badge.tsx';
import { Mark } from '../components/Mark.tsx';
import { NameBlocker } from '../components/NameBlocker.tsx';
import { PhotosNotice } from '../components/PhotosNotice.tsx';
import { ShareButton } from '../components/ShareButton.tsx';
import { Dialog, Failure, Field, Notice, Spinner, useAction } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useBack } from '../lib/back.ts';
import { useDraft } from '../lib/draft.ts';
import { dateTime } from '../lib/labels.ts';
import { askAgain } from '../lib/run.ts';
import { useCanReview } from '../lib/session.ts';
import { DataForm, readable } from './admin/Business.tsx';

function useSite() {
  const { id = '' } = useParams();
  const site = useQuery({
    queryKey: ['website', id],
    queryFn: () => api.website(id),
    refetchInterval: (q) => askAgain(q, !!q.state.data?.activeJobId),
  });
  if (site.isPending) return { view: <Spinner page /> };
  if (!site.data) {
    return {
      view: (
        <main id="main" className="page">
          <Failure error={site.error} calm />
        </main>
      ),
    };
  }
  return { site: site.data, lost: !!site.error };
}

/** Escape leads back, unless a dialog takes it first. */
function useEscapeTo(to: string) {
  const navigate = useNavigate();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      void navigate(to);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [navigate, to]);
}

/** The website filling the window. Scripts stay disabled; same-origin lets it load its own styles and images. */
function Frame({ site, page }: { site: WebsiteDto; page?: string }) {
  const t = useT();
  return (
    <div className="full-frame">
      <iframe
        key={`${site.version}-${page}`}
        title={t.website.preview}
        sandbox="allow-same-origin"
        src={`/api/websites/${site.id}/preview/${page ?? 'home'}`}
      />
    </div>
  );
}

/** Where the demo software of the version shown opens: its dashboard. */
export const demoUrl = (id: string) => `/api/websites/${id}/preview/app/dashboard`;

/**
 * For the business owner: only the finished website, as its visitors will see it.
 * Its state, checks and decisions are in the admin panel.
 */
export function Website() {
  const t = useT();
  const loaded = useSite();
  // No visible control: Escape, or the browser's Back, returns to the meeting.
  useEscapeTo(loaded.site ? `/meetings/${loaded.site.sessionId}` : '/');
  if (!loaded.site) return loaded.view;
  const { site } = loaded;
  return (
    <main id="main" className="full" tabIndex={-1}>
      <h1 className="sr">{site.businessName ?? t.website.title}</h1>
      {/* Its own navigation moves between its pages inside the frame. */}
      <Frame site={site} />
      {site.demo && (
        <Link className="demo-switch" to={`/websites/${site.id}/app`}>
          {t.results.demo}
        </Link>
      )}
    </main>
  );
}

/** For the business owner: the demo software made with the website, with sample data only. */
export function WebsiteApp() {
  const t = useT();
  const loaded = useSite();
  useEscapeTo(loaded.site ? `/websites/${loaded.site.id}` : '/');
  if (!loaded.site) return loaded.view;
  const { site } = loaded;
  if (!site.demo) return <Navigate to={`/websites/${site.id}`} replace />;
  return (
    <main id="main" className="full" tabIndex={-1}>
      <h1 className="sr">{t.website.demoOf(site.businessName ?? t.website.title)}</h1>
      <div className="full-frame">
        <iframe
          key={site.version}
          title={t.website.demo}
          sandbox="allow-same-origin"
          src={demoUrl(site.id)}
        />
      </div>
      <Link className="demo-switch" to={`/websites/${site.id}`}>
        {t.website.back}
      </Link>
    </main>
  );
}

/** For the team: the website filling the window, with its state, checks and decisions in a slim bar. */
export function WebsiteReview() {
  const loaded = useSite();
  if (!loaded.site) return loaded.view;
  return <Preview site={loaded.site} lost={loaded.lost} />;
}

/** `lost`: the last request failed, so this is the last known state. */
function Preview({ site, lost }: { site: WebsiteDto; lost: boolean }) {
  const [page, setPage] = useState('home');
  const [phone, setPhone] = useState(() => window.innerWidth < 720);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState<'details' | 'changes' | null>(null);
  const current = site.pages.find((p) => p.slug === page) ?? site.pages[0];
  // Back to where the team came from: the meeting, the business, a tab of a list; else the meetings
  const { to: back, label: backLabel } = useBack();
  useEscapeTo(back);

  return (
    <main id="main" className={phone ? 'full phone' : 'full'} tabIndex={-1}>
      <Frame site={site} page={current?.slug} />
      {hidden ? (
        <button className="float-pill" onClick={() => setHidden(false)} aria-label="Show the bar">
          <img src="/icon-192.png" alt="" width={24} height={24} />
        </button>
      ) : (
        <div className="float-bar">
          <Link className="button quiet icon" to={back} aria-label={backLabel} title={backLabel}>
            <ArrowLeft size={18} aria-hidden />
          </Link>
          <h1 title={site.businessName ?? undefined}>{site.businessName ?? 'Website'}</h1>
          <WebsiteBadge status={site.status} />
          {site.pages.length > 1 && (
            <select
              aria-label="Page"
              value={current?.slug}
              onChange={(e) => setPage(e.target.value)}
              className="float-select"
            >
              {site.pages.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.navLabel}
                </option>
              ))}
            </select>
          )}
          <div className="tabs" role="group" aria-label="Screen size">
            <button aria-pressed={!phone} onClick={() => setPhone(false)} title="Desktop">
              <Monitor size={18} aria-hidden />
              <span className="sr">Desktop</span>
            </button>
            <button aria-pressed={phone} onClick={() => setPhone(true)} title="Mobile">
              <Smartphone size={18} aria-hidden />
              <span className="sr">Mobile</span>
            </button>
          </div>
          <Decide site={site} onChanges={() => setOpen('changes')} onDetails={() => setOpen('details')} />
          <button
            className="quiet icon"
            onClick={() => setHidden(true)}
            aria-label="Hide the bar"
            title="Hide the bar"
          >
            <ChevronUp size={18} aria-hidden />
          </button>
        </div>
      )}
      {lost && <p className="float-note">Connection lost. Trying again…</p>}
      <ChangeRequest site={site} open={open === 'changes'} onClose={() => setOpen(null)} />
      <Details site={site} page={current?.slug} open={open === 'details'} onClose={() => setOpen(null)} />
    </main>
  );
}

/** Approve, publish and request changes, for those who may; and why approval waits, if it does. */
function Decide({
  site,
  onChanges,
  onDetails,
}: {
  site: WebsiteDto;
  onChanges: () => void;
  onDetails: () => void;
}) {
  const canReview = useCanReview();
  const approve = useAction(() => api.approve(site.id, site.version));
  const publish = useAction(() => api.publish(site.id));
  const unpublish = useAction(() => api.unpublish(site.id));
  const approved = site.approvedVersion === site.version;
  const live = site.publishedVersion === site.version;
  const pending = approve.isPending || publish.isPending || unpublish.isPending;
  const blocked = pending || site.blockers.length > 0;
  const error = approve.error ?? publish.error ?? unpublish.error;
  const added = suggestedOf(site).length;
  return (
    <div className="float-actions">
      {site.activeJobId ? (
        <p className="float-busy" role="status">
          <Mark tone="busy" /> A new version is being made…
        </p>
      ) : (
        site.blockers.length > 0 && (
          <button className="quiet warn-text" onClick={onDetails}>
            {site.blockers.length === 1 ? '1 thing to check' : `${site.blockers.length} things to check`}
          </button>
        )
      )}
      {!site.activeJobId && site.photos && (
        <button
          className="quiet warn-text"
          onClick={onDetails}
          title={[site.photos.reason, site.photos.action].filter(Boolean).join(' ')}
        >
          {site.photos.failed
            ? `${site.photos.failed} photo${site.photos.failed === 1 ? '' : 's'} failed`
            : `${site.photos.missing ?? 0} without a photo`}
        </button>
      )}
      <NameBlocker businessId={site.businessId} />
      {error !== null && <Failure error={error} calm />}
      {site.publicUrl && live && (
        <a className="button quiet" href={site.publicUrl} target="_blank" rel="noreferrer">
          Open the live website
        </a>
      )}
      {site.demo && (
        <a className="button quiet" href={demoUrl(site.id)} target="_blank" rel="noreferrer">
          Demo software
        </a>
      )}
      {site.version > 0 && <ShareButton websiteId={site.id} businessId={site.businessId} compact copy />}
      <button
        className="quiet icon details"
        onClick={onDetails}
        aria-label={added ? `Details, ${added} added by AI` : 'Details'}
        title="Details"
      >
        <Info size={18} aria-hidden />
        {added > 0 && (
          <span className="count" aria-hidden>
            {added}
          </span>
        )}
      </button>
      <button onClick={onChanges} disabled={!!site.activeJobId}>
        Request changes
      </button>
      {canReview && site.publishedVersion !== null && (
        <button disabled={pending} onClick={() => unpublish.mutate()}>
          Unpublish
        </button>
      )}
      {canReview && !approved && (
        <button className="primary" disabled={blocked || !!site.activeJobId} onClick={() => approve.mutate()}>
          Approve this version
        </button>
      )}
      {canReview && approved && !live && (
        <button className="primary" disabled={blocked || !!site.activeJobId} onClick={() => publish.mutate()}>
          Publish
        </button>
      )}
    </div>
  );
}

/** An offering the AI added as typical for the business; the owner did not mention it. */
interface SuggestedItem {
  page: string;
  section: string;
  title: string;
}
/** Sent with the website once the server lists them (suggestedItems of its spec); none until then. */
const suggestedOf = (site: WebsiteDto): SuggestedItem[] =>
  (site as WebsiteDto & { suggested?: SuggestedItem[] }).suggested ?? [];

function Suggested({ site }: { site: WebsiteDto }) {
  const items = suggestedOf(site);
  if (!items.length) return null;
  const pageName = (slug: string) => site.pages.find((p) => p.slug === slug)?.navLabel ?? slug;
  return (
    <Notice kind="warn">
      <strong>Added by AI, please confirm before approving</strong>
      <ul>
        {items.map((i) => (
          <li key={`${i.page}/${i.section}/${i.title}`}>
            {i.title} <small className="muted">{`${pageName(i.page)} · ${i.section}`}</small>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** What does not fit in the bar: what approval waits for, notes, search result and images. */
function Details({
  site,
  page,
  open,
  onClose,
}: {
  site: WebsiteDto;
  page?: string;
  open: boolean;
  onClose: () => void;
}) {
  const canReview = useCanReview();
  const [editing, setEditing] = useState(false);
  const current = site.pages.find((p) => p.slug === page) ?? site.pages[0];
  const path = `/sites/${site.slug}${!current || current.slug === 'home' ? '' : `/${current.slug}`}`;
  const live = site.publishedVersion === site.version;
  const approved = site.approvedVersion === site.version;
  const state = live
    ? 'This version is online.'
    : approved
      ? 'Approved. It can go online now.'
      : canReview
        ? 'Your decision: is this website right?'
        : 'A reviewer or administrator has to approve this website.';
  return (
    <Dialog title={site.businessName ?? 'Website'} open={open} onClose={onClose}>
      <p>
        <WebsiteBadge status={site.status} />{' '}
        <span className="muted">
          Version {site.version}
          {site.publishedVersion !== null && !live && ` · version ${site.publishedVersion} is online`}
        </span>
      </p>
      <p>{state}</p>
      {site.blockers.length > 0 && (
        <Notice kind="warn">
          <strong>Before approval</strong>
          <ul>
            {site.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Notice>
      )}
      {site.reviewNote && (
        <Notice kind="warn">
          <strong>Requested changes</strong>
          <p>{site.reviewNote}</p>
        </Notice>
      )}
      {site.publicUrl && (
        <p className="online">
          Online at{' '}
          <a href={site.publicUrl} target="_blank" rel="noreferrer">
            {site.publicUrl}
          </a>
        </p>
      )}
      {current && (
        <>
          <h3>In search results</h3>
          <div className="serp">
            <small>{location.origin + path}</small>
            <strong>{current.seoTitle}</strong>
            <p>{current.seoDescription}</p>
          </div>
          <h3>On this page</h3>
          <p>{current.sections.join(' · ')}</p>
        </>
      )}
      <Suggested site={site} />
      {site.warnings.length > 0 && (
        <p>
          {site.warnings.length === 1
            ? '1 note from the checks.'
            : `${site.warnings.length} notes from the checks.`}
        </p>
      )}
      {site.approvedAt && <p className="muted">Approved {dateTime(site.approvedAt)}</p>}
      <Images site={site} />
      <div className="actions">
        <button onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          {editing ? 'Hide details' : 'Edit details'}
        </button>
        <button onClick={onClose}>Close</button>
      </div>
      {editing && (
        <EditDetails
          site={site}
          onDone={() => {
            setEditing(false);
            onClose();
          }}
        />
      )}
    </Dialog>
  );
}

/**
 * The business details, corrected here beside the website instead of on the admin page: save the
 * corrections, then make the website again from them.
 */
function EditDetails({ site, onDone }: { site: WebsiteDto; onDone: () => void }) {
  const business = useQuery({
    queryKey: ['business', site.businessId],
    queryFn: () => api.business(site.businessId),
  });
  const again = useAction(() => api.generate(site.businessId), onDone);
  // The form opens below the dialog's buttons: bring it into view once it is there
  const ref = useRef<HTMLElement>(null);
  const loaded = !!business.data;
  useEffect(() => {
    if (loaded) ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [loaded]);
  if (business.isPending) return <Spinner />;
  if (!business.data) return <Failure error={business.error} />;
  return (
    <section ref={ref} className="edit-details" aria-label="Edit details">
      <DataForm key={business.data.dataVersion} b={readable(business.data)} />
      {site.contentStale && !site.activeJobId ? (
        <Notice kind="warn">Corrections saved. Make the website again to use them.</Notice>
      ) : (
        <p className="muted">Saved corrections are used the next time the website is made.</p>
      )}
      <Failure error={again.error} calm />
      <div className="actions">
        <button
          className="primary"
          disabled={again.isPending || !!site.activeJobId}
          onClick={() => again.mutate()}
        >
          Make the website again
        </button>
      </div>
    </section>
  );
}

function ChangeRequest({ site, open, onClose }: { site: WebsiteDto; open: boolean; onClose: () => void }) {
  const [note, setNote, forgetNote] = useDraft(`change-note:${site.id}`, '');
  const send = useAction(
    () => api.requestChanges(site.id, note.trim()),
    () => {
      forgetNote();
      onClose();
    },
  );
  return (
    <Dialog title="Request changes" open={open} onClose={onClose}>
      <Field
        label="What should change?"
        hint="The note is kept with the website. Correct the business details, then regenerate."
      >
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </Field>
      <Failure error={send.error} calm />
      <div className="actions">
        <button className="primary" disabled={!note.trim() || send.isPending} onClick={() => send.mutate()}>
          Send back
        </button>
        <button
          onClick={() => {
            forgetNote();
            onClose();
          }}
        >
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function Images({ site }: { site: WebsiteDto }) {
  const again = useAction((key: string) => api.generate(site.businessId, key));
  if (!site.assets.length) return null;
  return (
    <>
      <h3>Images</h3>
      <p className="muted">
        AI-generated illustrations. They do not show the real business, staff or products.
      </p>
      <Failure error={again.error} calm />
      <PhotosNotice site={site} />
      <ul className="images">
        {site.assets.map((a) => (
          <li key={a.id}>
            {a.url ? (
              <img src={a.url} alt={a.alt} loading="lazy" />
            ) : (
              <div className="noimage">No image yet</div>
            )}
            {/* Older product photos were labelled only "product card"; their alt text names the product. */}
            <small>
              {a.purpose === 'product card'
                ? a.alt.replace(/^Illustrative photo of /, 'Product: ')
                : a.purpose}
            </small>
            <button disabled={again.isPending || !!site.activeJobId} onClick={() => again.mutate(a.key)}>
              {a.url ? 'New image' : 'Try again'}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
