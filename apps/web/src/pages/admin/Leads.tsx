import { LEAD_LIMITS, phoneLabel, type LeadDto, type LeadStatus } from '@kenyx/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  Copy,
  ExternalLink,
  FileDown,
  Link2,
  Link2Off,
  RefreshCw,
  Inbox,
  Mic,
  MessageCircle,
  Pause,
  Pencil,
  Phone,
  PhoneCall,
  Play,
  Search,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mark } from '../../components/Mark.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Cards, Tabs, useTab, type Card } from '../../components/Tabs.tsx';
import { Confirm, Failure, Spinner, useAction } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { dateTime, duration } from '../../lib/labels.ts';
import { useUser } from '../../lib/session.ts';
import { useQueryText } from '../../lib/urlState.ts';

const TABS: { key: string; label: string; status: LeadStatus | null }[] = [
  { key: 'new', label: 'New', status: 'new' },
  { key: 'contacted', label: 'Contacted', status: 'contacted' },
  { key: 'interviewed', label: 'Interviewed', status: 'interviewed' },
  { key: 'all', label: 'All', status: null },
];

const CARD_LOOK: Record<string, Pick<Card, 'icon' | 'note'>> = {
  new: { icon: <UserPlus />, note: { some: 'To call back', none: 'All called' } },
  contacted: { icon: <PhoneCall />, note: { some: 'Spoken to' } },
  interviewed: { icon: <Mic />, note: { some: 'Interview started' } },
  all: { icon: <Users />, note: { some: 'Saved in total' } },
};

const SOURCE: Record<LeadDto['source'], string> = { typed: 'Typed', voice: 'Voice' };

/** The message ready in WhatsApp; the person sends it there. Nothing is sent from here. */
const hello = (l: LeadDto) =>
  `Hello ${l.name.split(' ')[0] || 'there'}, thank you for visiting us${l.event ? ` at ${l.event}` : ''}. We would like to talk to you about a website for your business. When is a good time to call?`;

export function Leads() {
  const { role } = useUser();
  // In the address, so a reload keeps them (with the tab): ?tab=all&q=patel&event=…
  const [search, setSearch] = useQueryText('q');
  const [event, setEvent] = useQueryText('event');
  const term = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: ['leads', term, event],
    queryFn: () => api.leads({ search: term, event }),
    placeholderData: (prev) => prev,
  });
  const summary = useQuery({
    queryKey: ['leads-summary', list.dataUpdatedAt],
    queryFn: api.leadsSummary,
    placeholderData: (prev) => prev,
  });
  const filtered = !!term || !!event;
  const all = list.data ?? [];
  const countOf = (status: LeadStatus | null) =>
    filtered || !summary.data
      ? all.filter((l) => !status || l.status === status).length
      : summary.data.counts[status ?? 'all'];
  const tabs = TABS.map((t) => ({ ...t, count: countOf(t.status) }));
  const [selected, select] = useTab(tabs, 'new');
  const tab = tabs.find((t) => t.key === selected)!;
  const rows = all.filter((l) => !tab.status || l.status === tab.status);
  const events = summary.data?.events ?? [];

  return (
    <>
      <PageHeader
        title="Leads"
        action={
          <div className="actions leads-actions">
            <a
              className="button"
              href={api.leadsCsvUrl({ search: term, event, status: tab.status ?? undefined })}
              download
            >
              <FileDown size={18} aria-hidden /> Export CSV
            </a>
            <Link className="button primary" to="/leads/new">
              <UserPlus size={18} aria-hidden /> Quick lead
            </Link>
          </div>
        }
      >
        <p className="muted">
          {role === 'OPERATOR' ? 'Owners you saved to call back' : 'Business owners to call back'}
          {summary.data ? ` · ${summary.data.today} saved today` : ''}
        </p>
      </PageHeader>
      {role === 'ADMIN' && <QuickLinkPanel />}
      <Cards cards={tabs.map((t) => ({ ...t, ...CARD_LOOK[t.key] }))} selected={selected} onSelect={select} />
      <div className="leads-tools">
        <div className="search">
          <Search size={18} aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, number or note"
            aria-label="Search leads"
          />
        </div>
        {events.length > 0 && (
          <label className="leads-event">
            <CalendarDays size={18} aria-hidden />
            <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Event">
              <option value="">All events</option>
              {events.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <Failure error={list.error} />
      <Tabs label="Leads by state" tabs={tabs} selected={selected} onSelect={select}>
        {list.isPending && <Spinner />}
        {list.data && !rows.length && (
          <div className="calm-empty">
            {filtered ? <Mark tone="plain" /> : <Inbox aria-hidden />}
            <p>
              {filtered
                ? 'No lead matches this search.'
                : all.length
                  ? 'Nothing here.'
                  : 'No leads yet. When every recorder is busy, save the owner with Quick lead.'}
            </p>
          </div>
        )}
        {rows.length > 0 && (
          <ul className="list lead-list">
            {rows.map((l) => (
              <LeadRow key={l.id} lead={l} />
            ))}
          </ul>
        )}
      </Tabs>
    </>
  );
}

/** The voice note playing now: starting another one pauses it, as in the Meetings list. */
let playing: HTMLAudioElement | null = null;

/** ▶ for the voice note a lead was said in; nothing is downloaded until it is pressed. */
function Listen({ lead: l, who }: { lead: LeadDto; who: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (playing && playing !== el) playing.pause();
    playing = el;
    void el.play()?.catch(() => setOn(false));
  };
  return (
    <span className="list-listen">
      <button
        type="button"
        className="listen"
        onClick={toggle}
        aria-label={`${on ? 'Pause' : 'Play'} voice note of ${who}`}
        aria-pressed={on}
      >
        {on ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
        <span className="listen-time">
          {on || at > 0 ? `${duration(at)} / ` : ''}
          {duration(l.audio?.durationSeconds ?? 0)}
        </span>
      </button>
      <audio
        ref={audio}
        preload="none"
        src={`/api/leads/${l.id}/audio`}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onEnded={() => setAt(0)}
      />
    </span>
  );
}

/** What somebody wrote about the lead; written, changed or cleared (left blank) in the row. */
function LeadNote({ lead: l, who }: { lead: LeadDto; who: string }) {
  const [text, setText] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Closed again: the cursor goes back to the button it was opened with */
  const closed = useRef(false);
  const save = useAction(
    () => api.updateLead(l.id, { note: (text ?? '').trim() }),
    () => close(),
  );
  const close = () => {
    closed.current = true;
    setText(null);
    save.reset();
  };
  useEffect(() => {
    if (text === null && closed.current) button.current?.focus();
    closed.current = false;
  }, [text]);
  if (text === null) {
    return (
      <span className="lead-note">
        {l.note && (
          <span className="lead-note-text">
            <StickyNote size={16} aria-hidden /> <span>{l.note}</span>
          </span>
        )}
        <button
          ref={button}
          type="button"
          className="link"
          onClick={() => setText(l.note ?? '')}
          aria-label={`${l.note ? 'Edit' : 'Add'} note for ${who}`}
        >
          {l.note ? <Pencil size={14} aria-hidden /> : <StickyNote size={14} aria-hidden />}{' '}
          {l.note ? 'Edit note' : 'Add note'}
        </button>
      </span>
    );
  }
  return (
    <form
      className="lead-note-edit"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !save.isPending) close();
      }}
    >
      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={LEAD_LIMITS.noteTotal}
        aria-label={`Note for ${who}`}
        placeholder="Anything to remember?"
        readOnly={save.isPending}
        autoFocus
      />
      <span className="actions">
        <button type="submit" className="primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save note'}
        </button>
        <button type="button" onClick={close} disabled={save.isPending}>
          Cancel
        </button>
      </span>
      <Failure error={save.error} />
    </form>
  );
}

function LeadRow({ lead: l }: { lead: LeadDto }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const contacted = useAction(() =>
    api.updateLead(l.id, { status: l.status === 'new' ? 'contacted' : 'new' }),
  );
  const remove = useAction(() => api.deleteLead(l.id));
  const interview = useAction(() =>
    api.startInterview(l.id).then((r) => navigate(`/meetings/${r.meetingId}`)),
  );
  const number = l.phone ? phoneLabel(l.phone) : l.phoneAsHeard;
  const dial = (l.phone ?? l.phoneAsHeard).replace(/[^\d+]/g, '');
  return (
    <li className="lead-row">
      <span className={`lead-avatar ${l.status}`} aria-hidden>
        {(l.name || '?').charAt(0).toUpperCase()}
      </span>
      <span className="lead-main">
        <strong>{l.name || <span className="list-area">No name</span>}</strong>
        <span className="lead-number">
          {number || <span className="list-area">No number</span>}
          {l.phoneCheck && (
            <span
              className="list-tag list-check"
              title="Check the name and number: play the voice note or read what was heard"
            >
              check
            </span>
          )}
        </span>
        <span className="muted lead-meta">
          {l.event && (
            <span className="lead-chip" title={l.event}>
              <CalendarDays size={14} aria-hidden /> <span>{l.event}</span>
            </span>
          )}
          <span className={`lead-chip src-${l.source}`}>{SOURCE[l.source]}</span>
          <span>
            {dateTime(l.createdAt)}
            {l.createdBy ? ` · ${l.createdBy}` : l.viaLink ? ' · Quick lead link' : ''}
          </span>
        </span>
        {(l.audio || l.heard) && (
          <span className="lead-voice">
            {l.audio && <Listen lead={l} who={l.name || number} />}
            {l.heard && (
              <details className="lead-heard">
                <summary>What was heard</summary>
                <q>{l.heard}</q>
              </details>
            )}
          </span>
        )}
        <LeadNote lead={l} who={l.name || number || 'this lead'} />
        <Failure error={contacted.error ?? interview.error ?? null} />
      </span>
      <span className="lead-actions">
        {dial && (
          <a className="button lead-call" href={`tel:${dial}`} aria-label={`Call ${l.name || number}`}>
            <Phone size={18} aria-hidden /> <span>Call</span>
          </a>
        )}
        {l.phone && (
          <a
            className="button lead-wa"
            href={`https://wa.me/${l.phone.replace(/\D/g, '')}?text=${encodeURIComponent(hello(l))}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${l.name || number}`}
          >
            <MessageCircle size={18} aria-hidden /> <span>WhatsApp</span>
          </a>
        )}
        {l.status !== 'interviewed' && (
          <button type="button" onClick={() => contacted.mutate()} disabled={contacted.isPending}>
            {l.status === 'new' ? 'Mark contacted' : 'Mark new'}
          </button>
        )}
        <button
          type="button"
          className="primary"
          onClick={() => interview.mutate()}
          disabled={interview.isPending}
        >
          <Mic size={18} aria-hidden /> {l.meetingId ? 'Open interview' : 'Start interview'}
        </button>
        <button
          type="button"
          className="quiet bad lead-delete"
          onClick={() => setAsking(true)}
          aria-label={`Delete ${l.name || number}`}
          title="Delete"
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </span>
      <Confirm
        title="Delete this lead?"
        text={`${l.name || 'This lead'}${number ? ` (${number})` : ''} will be removed for everyone${l.audio ? ', with the voice note' : ''}. This cannot be undone.`}
        label="Delete lead"
        action={remove}
        open={asking}
        onClose={() => setAsking(false)}
      />
    </li>
  );
}

/**
 * The organization's Quick lead link: the quick page without signing in, to save leads and nothing
 * else. Administrators make it, copy it, replace it (the old one stops at once) or turn it off.
 */
function QuickLinkPanel() {
  const link = useQuery({ queryKey: ['quick-lead-link'], queryFn: api.quickLeadLink });
  const [asking, setAsking] = useState<'rotate' | 'disable' | null>(null);
  const [copied, setCopied] = useState(false);
  const rotate = useAction(
    () => api.rotateQuickLeadLink(),
    () => setAsking(null),
  );
  const disable = useAction(
    () => api.disableQuickLeadLink(),
    () => setAsking(null),
  );
  const url = link.data?.url;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url!);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Without clipboard access the address stays selectable in the field.
    }
  };
  return (
    <section className="lead-link-panel" aria-label="Quick lead link">
      <div className="lead-link-text">
        <h2>
          <Link2 size={18} aria-hidden /> Quick lead link
        </h2>
        <p className="muted">
          {url
            ? `Opens Quick lead without signing in, to save leads only. Made ${dateTime(link.data!.createdAt)}.`
            : 'A link that opens Quick lead without signing in, to save leads only. Anyone with it can add leads.'}
        </p>
        {url && (
          <p className="muted">
            Devices that open this link once can then use /leads/new without signing in until you rotate or
            disable it.
          </p>
        )}
      </div>
      {link.isPending ? (
        <Spinner />
      ) : url ? (
        <div className="lead-link-row">
          <input
            className="lead-link-url"
            readOnly
            value={url}
            aria-label="Quick lead link address"
            onFocus={(e) => e.target.select()}
          />
          <div className="actions">
            <button onClick={() => void copy()}>
              <Copy size={16} aria-hidden /> {copied ? 'Copied' : 'Copy link'}
            </button>
            <a className="button" href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} aria-hidden /> Open
            </a>
            <button onClick={() => setAsking('rotate')}>
              <RefreshCw size={16} aria-hidden /> Rotate
            </button>
            <button className="quiet bad" onClick={() => setAsking('disable')}>
              <Link2Off size={16} aria-hidden /> Disable
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button className="primary" disabled={rotate.isPending} onClick={() => rotate.mutate()}>
            <Link2 size={16} aria-hidden /> Create link
          </button>
        </div>
      )}
      <Failure error={link.error ?? (asking ? null : rotate.error)} />
      <Confirm
        title="Rotate the Quick lead link?"
        text="A new link is made. The current link stops working at once, wherever it was shared. Leads already saved stay."
        label="Rotate link"
        tone="primary"
        action={rotate}
        open={asking === 'rotate'}
        onClose={() => setAsking(null)}
      />
      <Confirm
        title="Disable the Quick lead link?"
        text="The link stops working at once. Leads already saved stay. You can create a new link later."
        label="Disable link"
        action={disable}
        open={asking === 'disable'}
        onClose={() => setAsking(null)}
      />
    </section>
  );
}
