import { isDateTitle, type MeetingsSummaryDto } from '@kenyx/shared';
import { ChevronRight, CircleCheck, ClipboardList } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useBackState } from '../lib/back.ts';
import { dateTime } from '../lib/labels.ts';
import { Badge, WebsiteBadge } from './Badge.tsx';

type NameRow = MeetingsSummaryDto['names'][number];
type SiteRow = MeetingsSummaryDto['websites'][number];

/** The first letters of a name, for the circle at the start of a row. */
export function initialsOf(name: string | null | undefined) {
  const letters = (name ?? '')
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .map((w) => w[0]!.toUpperCase());
  return letters.slice(0, 2).join('') || '?';
}

/**
 * The meeting a business was heard in, as a small link of its own: its title, or its date when the
 * title is only a date. Long titles are shortened; the whole title shows on hover.
 */
export function MeetingChip({
  sessionId,
  title,
  at,
  back,
}: {
  sessionId: string | null | undefined;
  title: string | null | undefined;
  at: string | null | undefined;
  back: unknown;
}) {
  if (!sessionId) return null;
  const label = !title || isDateTitle(title) ? (at ? `Meeting, ${dateTime(at)}` : 'Meeting') : title;
  const full = [title, at && dateTime(at)].filter(Boolean).join(' · ') || 'Meeting';
  return (
    <Link className="meeting-chip" to={`/admin/meetings/${sessionId}`} state={back} title={full}>
      <ClipboardList size={16} aria-hidden />
      <span>{label}</span>
    </Link>
  );
}

/** Owner · mobile · place: the muted line under a business name. */
function Who({ row }: { row: NameRow | SiteRow }) {
  const who = [row.ownerName, row.mobile, row.area].filter((x): x is string => !!x);
  if (!who.length) return null;
  return (
    <span className="list-who">
      {who.map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          {w}
        </Fragment>
      ))}
    </span>
  );
}

/**
 * A business that needs a person: its initials, its name (the link to the business page, spanning
 * the whole row), owner · mobile · place, the meeting it was heard in, its state and the next step.
 * The meeting and the next step are links of their own beside the row's link, never inside it.
 */
function BusinessRow({
  row,
  sessionId,
  status,
  action,
  back,
}: {
  row: NameRow | SiteRow;
  sessionId: string | undefined;
  status: ReactNode;
  action: ReactNode;
  back: unknown;
}) {
  return (
    <li className="attn-row">
      <span className="row-avatar" aria-hidden>
        {initialsOf(row.businessName ?? row.ownerName)}
      </span>
      <span className="attn-main">
        <Link className="attn-name" to={`/admin/businesses/${row.businessId}`}>
          {row.businessName ?? 'Business name missing'}
        </Link>
        <Who row={row} />
      </span>
      <span className="attn-meeting">
        <MeetingChip sessionId={sessionId} title={row.meetingTitle} at={row.meetingAt} back={back} />
      </span>
      <span className="attn-status">{status}</span>
      <span className="attn-action">{action}</span>
      <ChevronRight className="attn-chevron" size={20} aria-hidden />
    </li>
  );
}

const points = (n: number | undefined) =>
  n ? <span className="attn-points">{n === 1 ? '1 point to check' : `${n} points to check`}</span> : null;

/** Businesses whose name a person still has to confirm before approval. */
export function NameRows({ rows, label }: { rows: NameRow[]; label: string }) {
  const back = useBackState(label);
  return (
    <ul className="attn-list">
      {rows.map((r) => (
        <BusinessRow
          key={r.businessId}
          row={r}
          sessionId={r.sessionId}
          back={back}
          status={
            <>
              <Badge tone="wait" text="Name not confirmed" />
              {points(r.flagCount)}
            </>
          }
          action={
            <Link className="button" to={`/admin/businesses/${r.businessId}#name`}>
              Confirm name
            </Link>
          }
        />
      ))}
    </ul>
  );
}

/** Websites waiting for a decision; the preview leads back here. */
export function WebsiteRows({ rows, label }: { rows: SiteRow[]; label: string }) {
  const back = useBackState(label);
  return (
    <ul className="attn-list">
      {rows.map((r) => (
        <BusinessRow
          key={r.websiteId}
          row={r}
          sessionId={r.sessionId}
          back={back}
          status={
            <>
              <WebsiteBadge status={r.status} />
              {r.nameUnconfirmed && <Badge tone="wait" text="Name not confirmed" />}
              {points(r.flagCount)}
            </>
          }
          action={
            <Link className="button primary" to={`/admin/websites/${r.websiteId}`} state={back}>
              Open preview
            </Link>
          }
        />
      ))}
    </ul>
  );
}

/** A friendly line, with a calm mark, when a tab has nothing in it. */
export function Calm({ text }: { text: string }) {
  return (
    <div className="calm-empty">
      <CircleCheck aria-hidden />
      <p>{text}</p>
    </div>
  );
}
