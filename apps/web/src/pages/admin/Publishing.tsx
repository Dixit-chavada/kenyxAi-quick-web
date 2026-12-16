import type { PublishingRow } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { WebsiteBadge } from '../../components/Badge.tsx';
import { NameBlocker } from '../../components/NameBlocker.tsx';
import { ShareButton } from '../../components/ShareButton.tsx';
import { Mark } from '../../components/Mark.tsx';
import { Failure, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';

import { dateTime } from '../../lib/labels.ts';
import { useCanReview } from '../../lib/session.ts';

export function Publishing() {
  const rows = useQuery({ queryKey: ['publishing'], queryFn: api.publishing });
  const online = rows.data?.filter((r) => r.publishedVersion !== null) ?? [];
  const offline = rows.data?.filter((r) => r.publishedVersion === null) ?? [];
  return (
    <>
      <h1>Publishing</h1>
      <Failure error={rows.error} />
      {rows.isPending && <Spinner />}
      {rows.data?.length === 0 && (
        <div className="empty">
          <Mark tone="plain" />
          <p>No approved websites yet. Open a preview and approve it.</p>
        </div>
      )}
      <Group title="Approved, not online" rows={offline} />
      <Group title="Online" rows={online} />
    </>
  );
}

function Group({ title, rows }: { title: string; rows: PublishingRow[] }) {
  if (!rows.length) return null;
  return (
    <section className="group">
      <h2>
        {title} <span>{rows.length}</span>
      </h2>
      <div className="list">
        {rows.map((r) => (
          <Row key={`${r.id}${r.slug}`} row={r} />
        ))}
      </div>
    </section>
  );
}

function Row({ row: r }: { row: PublishingRow }) {
  const canReview = useCanReview();
  const [slug, setSlug] = useState(r.slug);
  const rename = useAction(() => api.setSlug(r.id, slug));
  const publish = useAction(() => api.publish(r.id));
  const unpublish = useAction(() => api.unpublish(r.id));
  const online = r.publishedVersion !== null;
  const changed = slug !== r.slug;
  const pending = rename.isPending || publish.isPending || unpublish.isPending;
  const publishable = r.approvedVersion === r.version && r.publishedVersion !== r.version;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed) rename.mutate();
  };
  return (
    <article className="pubrow">
      <div className="pubrow-main">
        <h3>
          <Link to={`/admin/websites/${r.id}`}>{r.businessName ?? 'Business name missing'}</Link>
        </h3>
        <p className="meta">
          <WebsiteBadge status={r.status} />
          <NameBlocker businessId={r.businessId} />
          {online && r.publishedAt && <span>online since {dateTime(r.publishedAt)}</span>}
        </p>
        {r.publicUrl && (
          <a href={r.publicUrl} target="_blank" rel="noreferrer">
            {r.publicUrl}
          </a>
        )}
      </div>
      {canReview && !online && (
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
      </div>
      <Failure error={rename.error ?? publish.error ?? unpublish.error} />
    </article>
  );
}
