import type { PublishingRow, PublishingStage } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WebsiteBadge } from '../../components/Badge.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { ShareButton } from '../../components/ShareButton.tsx';
import { Calm, MeetingChip } from '../../components/BusinessRows.tsx';
import { Cards, Tabs, useTab, type Card } from '../../components/Tabs.tsx';
import { Failure, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useBackState } from '../../lib/back.ts';
import { dateTime } from '../../lib/labels.ts';
import { useCanReview, useUser } from '../../lib/session.ts';
import { BadgeCheck, Eye, Globe } from 'lucide-react';

const TABS: { key: PublishingStage; label: string; empty: string; icon: ReactNode; note: Card['note'] }[] = [
  {
    key: 'review',
    label: 'Awaiting review',
    empty: 'No website is waiting for review.',
    icon: <Eye />,
    note: { some: 'Waiting for you', none: 'All clear' },
  },
  {
    key: 'approved',
    label: 'Approved',
    empty: 'No approved website is waiting to go online.',
    icon: <BadgeCheck />,
    note: { some: 'Ready to publish', none: 'Nothing waiting' },
  },
  {
    key: 'online',
    label: 'Online',
    empty: 'No website is online yet.',
    icon: <Globe />,
    note: { some: 'Live for visitors' },
  },
];

/**
 * Every website that was generated successfully, by where it stands: waiting for review, approved
 * and ready to go online, or online. Publishing stays possible only for an approved version.
 */
export function Publishing() {
  const { role } = useUser();
  const data = useQuery({ queryKey: ['publishing'], queryFn: api.publishing });
  const counts = data.data?.counts;
  const tabs: Card[] = TABS.map((t) => ({
    key: t.key,
    label: t.label,
    count: counts?.[t.key] ?? 0,
    icon: t.icon,
    note: t.note,
  }));
  const [selected, select] = useTab(tabs);
  const tab = TABS.find((t) => t.key === selected)!;
  const rows = data.data?.rows.filter((r) => r.stage === selected) ?? [];
  // Back from a preview to this tab
  const back = useBackState('Back to publishing');
  return (
    <>
      <PageHeader title="Publishing">
        <p className="muted">
          Every website made so far, from review to online ·{' '}
          {role === 'OPERATOR' ? 'your meetings' : 'your organization'}
        </p>
      </PageHeader>
      <Cards cards={tabs} selected={selected} onSelect={select} />
      <Failure error={data.error} />
      <Tabs label="Websites by stage" tabs={tabs} selected={selected} onSelect={select}>
        {data.isPending && <Spinner />}
        {data.data &&
          (rows.length ? (
            <div className="list pub-list">
              {rows.map((r) => (
                <Row key={r.id} row={r} back={back} />
              ))}
            </div>
          ) : (
            <Calm text={tab.empty} />
          ))}
      </Tabs>
    </>
  );
}

type Back = ReturnType<typeof useBackState>;

function Row({ row: r, back }: { row: PublishingRow; back: Back }) {
  const canReview = useCanReview();
  const [slug, setSlug] = useState(r.slug);
  const rename = useAction(() => api.setSlug(r.id, slug));
  const publish = useAction(() => api.publish(r.id));
  const unpublish = useAction(() => api.unpublish(r.id));
  const online = r.publishedVersion !== null;
  const changed = slug !== r.slug;
  const pending = rename.isPending || publish.isPending || unpublish.isPending;
  // Only the approved current version, as the server also insists
  const publishable = r.approvedVersion === r.version && r.publishedVersion !== r.version;
  // An online website whose newer version is still to be reviewed
  const newer = online && r.publishedVersion !== r.version && r.approvedVersion !== r.version;
  const preview = `/admin/websites/${r.id}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed) rename.mutate();
  };
  return (
    <article className="pubrow">
      <div className="pubrow-main">
        <h3>
          <Link to={preview} state={back}>
            {r.businessName ?? 'Business name missing'}
          </Link>
        </h3>
        <p className="meta">
          <WebsiteBadge status={r.status} />
          <MeetingChip sessionId={r.sessionId} title={r.meetingTitle} at={r.meetingAt} back={back} />
          {r.nameUnconfirmed && (
            <Link className="badge wait name-tag" to={`/admin/businesses/${r.businessId}#name`}>
              Name not confirmed
            </Link>
          )}
          {r.stage === 'review' && r.flagCount > 0 && (
            <span className="attn-points">
              {r.flagCount === 1 ? '1 point to check' : `${r.flagCount} points to check`}
            </span>
          )}
        </p>
        <p className="meta pub-facts">
          {(r.ownerName || r.mobile) && <span>{[r.ownerName, r.mobile].filter(Boolean).join(' · ')}</span>}
          {r.generatedAt && <span>made {dateTime(r.generatedAt)}</span>}
          <span>{r.demo ? 'Website + demo software' : 'Website'}</span>
          {online && r.publishedAt && <span>online since {dateTime(r.publishedAt)}</span>}
          {newer && <span className="warn-text">A newer version waits for review</span>}
        </p>
        {r.publicUrl && (
          <a href={r.publicUrl} target="_blank" rel="noreferrer">
            {r.publicUrl}
          </a>
        )}
      </div>
      {r.stage === 'approved' && canReview && (
        <form onSubmit={submit}>
          <label>
            <span className="muted">/sites/</span>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              pattern="[a-z0-9][a-z0-9\-]{1,58}[a-z0-9]"
              aria-label="Web address"
              title="3 to 60 lowercase letters, numbers and hyphens"
            />
          </label>
          {changed && <button disabled={pending}>Save address</button>}
        </form>
      )}
      <div className="actions">
        {r.stage === 'review' ? (
          <>
            <Link className="button" to={preview} state={back}>
              Open preview
            </Link>
            <Link className="button" to={`/admin/businesses/${r.businessId}`}>
              Open details
            </Link>
          </>
        ) : (
          <>
            {r.publicUrl && (
              <a className="button" href={r.publicUrl} target="_blank" rel="noreferrer">
                View live
              </a>
            )}
            <ShareButton websiteId={r.id} businessId={r.businessId} copy />
            {canReview && (
              <>
                {publishable && (
                  <button className="primary" disabled={pending || changed} onClick={() => publish.mutate()}>
                    {publish.error ? 'Try publishing again' : 'Publish'}
                  </button>
                )}
                {online && (
                  <button disabled={pending} onClick={() => unpublish.mutate()}>
                    Unpublish
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
      <Failure error={rename.error ?? publish.error ?? unpublish.error} />
    </article>
  );
}
