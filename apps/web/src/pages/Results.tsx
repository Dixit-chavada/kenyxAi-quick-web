import type { ResultCard, SessionDto } from '@kenyx/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EditText } from '../components/EditText.tsx';
import { Mark } from '../components/Mark.tsx';
import { ShareButton } from '../components/ShareButton.tsx';
import { SitePreview } from '../components/SitePreview.tsx';
import { UnclearQuestion } from '../components/UnclearQuestion.tsx';
import { Failure, Notice } from '../components/ui.tsx';
import { useT } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';
import { hasSite, ownerName, tasksOf, useOutcome, type Task } from '../lib/run.ts';

export function Results({ session: s }: { session: SessionDto }) {
  const t = useT();
  const queries = useQueryClient();
  const { job, results, running } = useOutcome(s);
  useEffect(() => {
    void queries.invalidateQueries({ queryKey: ['job'] });
    void queries.invalidateQueries({ queryKey: ['results'] });
  }, [s.status, queries]);

  const { data: j } = job;
  const cards = results.data?.cards ?? [];
  // The business owner sees the websites that were made, nothing about owners that produced none;
  // those, passages that belong to no one, retrying and the causes are in the admin panel.
  const tasks = tasksOf(j?.items ?? [], cards, running).filter((x) => x.card && hasSite(x.card));
  // Demo software being made after the question below was answered, by business.
  const [making, setMaking] = useState<Record<string, string>>({});
  // Answered here, or put aside for now with Escape (asked again next time until it is answered).
  const [closed, setClosed] = useState<string[]>([]);
  // Businesses whose website waits for details nobody said, and those being made after they were added.
  const waiting = running
    ? []
    : cards.filter((c) => !hasSite(c) && (c.missing?.length || c.generating || c.held || c.canMake));
  // The business whose recognised text is being corrected, with the heading of its card
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  // What was not heard clearly is asked first: an answer may also give a missing detail.
  const doubtful = running ? [] : cards.filter((c) => c.unclear?.length && !c.generating);
  const [checkLater, setCheckLater] = useState<string[]>([]);
  const [checking, setChecking] = useState<string | null>(null);
  const unclear = editing
    ? undefined
    : (doubtful.find((c) => c.businessId === checking) ??
      doubtful.find((c) => !checkLater.includes(c.businessId)));
  const check = (id: string) => {
    setCheckLater((l) => l.filter((x) => x !== id));
    setChecking(id);
  };
  // The details are asked once by themselves; closed, they stay asked on the business's row.
  const [later, setLater] = useState<string[]>([]);
  const [reopened, setReopened] = useState<string | null>(null);
  const asking = waiting.filter((c) => c.missing?.length && !c.generating && !c.held);
  const details =
    unclear || editing
      ? undefined
      : (asking.find((c) => c.businessId === reopened) ?? asking.find((c) => !later.includes(c.businessId)));
  // While a website is made after details were added, the results are asked for until it is ready.
  const makingSite = waiting.some((c) => c.generating) || cards.some((c) => c.generating || c.demoMaking);
  useEffect(() => {
    if (!makingSite) return;
    const again = setInterval(() => void queries.invalidateQueries({ queryKey: ['results'] }), 3000);
    return () => clearInterval(again);
  }, [makingSite, queries]);
  const ask =
    running || unclear || details || editing
      ? undefined
      : tasks.find((x) => x.card!.askSoftware && !closed.includes(x.card!.businessId))?.card;
  return (
    <>
      <Failure error={results.error ?? job.error} calm />
      {tasks.length > 0 && (
        <section className="tasks" aria-label={t.results.label}>
          {tasks.map((x) => (
            <TaskRow
              key={x.key}
              task={x}
              making={making[x.card!.businessId]}
              onEdit={running ? undefined : (title) => setEditing({ id: x.card!.businessId, title })}
              onCheck={x.card!.unclear?.length ? () => check(x.card!.businessId) : undefined}
              onMade={() =>
                setMaking(({ [x.card!.businessId]: _done, ...rest }) => {
                  void _done;
                  return rest;
                })
              }
            />
          ))}
        </section>
      )}
      {waiting.length > 0 && (
        <section className="tasks" aria-label={t.results.waitingLabel}>
          {waiting.map((c) => (
            <WaitingRow
              key={c.businessId}
              card={c}
              onEdit={(title) => setEditing({ id: c.businessId, title })}
              onCheck={() => check(c.businessId)}
              onOpen={() => {
                setLater((l) => l.filter((id) => id !== c.businessId));
                setReopened(c.businessId);
              }}
            />
          ))}
        </section>
      )}
      {editing && (
        <EditText
          key={editing.id}
          businessId={editing.id}
          title={editing.title}
          onClose={() => setEditing(null)}
        />
      )}
      {unclear && (
        <UnclearQuestion
          key={unclear.businessId}
          card={unclear}
          onDone={() => {
            setCheckLater((l) => [...l, unclear.businessId]);
            setChecking(null);
          }}
          onLater={() => {
            setCheckLater((l) => [...l, unclear.businessId]);
            setChecking(null);
          }}
        />
      )}
      {details && (
        <DetailsQuestion
          key={details.businessId}
          card={details}
          onDone={() => setLater((l) => [...l, details.businessId])}
          onLater={() => {
            setLater((l) => [...l, details.businessId]);
            setReopened(null);
          }}
        />
      )}
      {ask && (
        <SoftwareQuestion
          key={ask.businessId}
          card={ask}
          onAnswered={(jobId) => {
            setClosed((c) => [...c, ask.businessId]);
            if (jobId) setMaking((m) => ({ ...m, [ask.businessId]: jobId }));
          }}
          onLater={() => setClosed((c) => [...c, ask.businessId])}
        />
      )}
    </>
  );
}

const MAKING = ['QUEUED', 'RUNNING'];

/** Opens the recognised text of this business, at the right end of its heading row. */
function EditButton({
  title,
  busy,
  onEdit,
}: {
  title: string;
  /** A version is being made: the text can be corrected when it is done */
  busy: boolean;
  onEdit?: (title: string) => void;
}) {
  const t = useT();
  if (!onEdit) return null;
  return (
    <button
      type="button"
      className="edit-open"
      aria-label={t.edit.openWho(title)}
      disabled={busy}
      onClick={() => onEdit(title)}
    >
      <Pencil size={18} aria-hidden /> {t.edit.open}
    </button>
  );
}

/** A business whose website waits for details, or is being made now that they were added. */
function WaitingRow({
  card,
  onOpen,
  onCheck,
  onEdit,
}: {
  card: ResultCard;
  onEdit: (title: string) => void;
  onOpen: () => void;
  onCheck: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const make = useMutation({
    mutationFn: () => api.generate(card.businessId),
    onSettled: () => void queries.invalidateQueries({ queryKey: ['results'] }),
  });
  const making = !!card.generating;
  const title = card.businessName ?? t.results.yourBusiness;
  const [text, label, act] = card.held
    ? [t.results.unclear, t.results.checkNow, onCheck]
    : card.missing?.length
      ? [t.results.missing, t.results.add, onOpen]
      : [t.results.notMade, t.results.make, () => make.mutate()];
  return (
    <article className={making ? 'task busy' : 'task wait'}>
      <header>
        <Mark tone={making ? 'busy' : 'wait'} />
        <div>
          <h2>{title}</h2>
        </div>
        <EditButton title={title} busy={making} onEdit={onEdit} />
      </header>
      {making ? (
        <p className="spinner small" role="status">
          <Mark tone="busy" /> {card.withSoftware ? t.results.makingBoth : t.results.making}
        </p>
      ) : (
        <>
          <p className="muted">{text}</p>
          <Failure error={make.error} calm />
          <div className="actions">
            <button className="primary" disabled={make.isPending} onClick={act}>
              {label}
            </button>
          </div>
        </>
      )}
    </article>
  );
}

/**
 * Asks only what the website cannot be made without and nobody said in the meeting, such as what the
 * business sells. The owner may be looking at the screen, so it uses plain words and shows their own.
 * The answers are saved as typed by this person, and the website (and demo software, when the owner
 * needs it) is made right away. Closed, the business keeps waiting and its row asks again.
 */
function DetailsQuestion({
  card,
  onDone,
  onLater,
}: {
  card: ResultCard;
  onDone: () => void;
  onLater: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const missing = card.missing ?? [];
  // Kept until sent: "Not now" and a reload keep what was typed.
  const [values, setValues, forgetValues] = useDraft<Record<string, string>>(
    `details:${card.businessId}`,
    {},
  );
  const complete = missing.every((m) => (values[m.field] ?? '').trim().length >= 2);
  const answer = useMutation({
    mutationFn: () =>
      api.addDetails(
        card.businessId,
        Object.fromEntries(missing.map((m) => [m.field, values[m.field]!.trim()])),
      ),
    onSuccess: () => {
      forgetValues();
      onDone();
    },
    onSettled: () => {
      void queries.invalidateQueries({ queryKey: ['results'] });
      void queries.invalidateQueries({ queryKey: ['business', card.businessId] });
    },
  });
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ask-software ask-details"
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!answer.isPending) onLater();
      }}
    >
      <h2 id={title}>{t.now.details}</h2>
      {card.heard && (
        <blockquote className="heard">
          <p>“{card.heard}”</p>
        </blockquote>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (complete && !answer.isPending) answer.mutate();
        }}
      >
        {missing.map((m, i) => (
          <label key={m.field} className="field">
            <span>{(t.results.questions as Partial<Record<string, string>>)[m.field] ?? m.question}</span>
            <textarea
              rows={2}
              maxLength={1000}
              autoFocus={i === 0}
              value={values[m.field] ?? ''}
              disabled={answer.isPending}
              onChange={(e) => setValues((v) => ({ ...v, [m.field]: e.target.value }))}
            />
          </label>
        ))}
        <Failure error={answer.error} />
        <div className="actions">
          <button type="button" disabled={answer.isPending} onClick={onLater}>
            {t.results.notNow}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={!complete || answer.isPending}
            aria-busy={answer.isPending || undefined}
          >
            {t.common.continue}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * Asked once, after the website is ready, when the interview was not clear about software. The
 * owner may be looking at the screen, so it only asks what to make. The answer is saved for the
 * business; demo software is then made as usual, and an administrator can still change it later.
 */
function SoftwareQuestion({
  card,
  onAnswered,
  onLater,
}: {
  card: ResultCard;
  onAnswered: (jobId: string | null) => void;
  onLater: () => void;
}) {
  const queries = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const t = useT();
  const [need, setNeed] = useState<'website' | 'both' | null>(null);
  const answer = useMutation({
    mutationFn: (n: 'website' | 'both') => api.chooseSoftware(card.businessId, n),
    onSuccess: ({ jobId }) => onAnswered(jobId),
    // Answered, or already answered elsewhere: either way the question is gone once the results say so.
    onSettled: () => {
      void queries.invalidateQueries({ queryKey: ['results'] });
      void queries.invalidateQueries({ queryKey: ['business', card.businessId] });
      if (card.website) void queries.invalidateQueries({ queryKey: ['website', card.website.id] });
    },
  });
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  const options = [
    ['website', t.results.websiteOnly],
    ['both', t.results.both],
  ] as const;
  return (
    <dialog
      ref={ref}
      className="ask-software"
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!answer.isPending) onLater();
      }}
    >
      <h2 id={title}>{t.results.software}</h2>
      {card.businessName && <p className="muted">{card.businessName}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (need) answer.mutate(need);
        }}
      >
        <fieldset className="ask-options" disabled={answer.isPending}>
          <legend className="sr">{t.results.softwareLabel}</legend>
          {options.map(([value, label]) => (
            <label key={value} className={need === value ? 'ask-option on' : 'ask-option'}>
              <input
                type="radio"
                name="need"
                value={value}
                checked={need === value}
                onChange={() => setNeed(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <Failure error={answer.error} />
        <div className="actions">
          <button
            type="submit"
            className="primary"
            disabled={!need || answer.isPending}
            aria-busy={answer.isPending || undefined}
          >
            {t.common.continue}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** One website for the business owner's eyes: the name and the website, nothing to check or count. */
function TaskRow({
  task,
  making,
  onMade,
  onCheck,
  onEdit,
}: {
  onEdit?: (title: string) => void;
  task: Task;
  making?: string;
  onMade: () => void;
  /** Set while something about this business was not heard clearly */
  onCheck?: () => void;
}) {
  const t = useT();
  const site = task.card!.website!;
  const queries = useQueryClient();
  // Demo software being made for this business: asked after until it is done, then the card refreshed.
  const demo = useQuery({
    queryKey: ['job', making],
    queryFn: () => api.job(making!),
    enabled: !!making,
    refetchInterval: (q) => (MAKING.includes(q.state.data?.status ?? 'QUEUED') ? 3000 : false),
  });
  // A new version from a corrected text. The website shown stays until it is ready.
  const renewing = !!task.card!.generating;
  const again = useMutation({
    mutationFn: () => api.generate(task.card!.businessId),
    onSettled: () => void queries.invalidateQueries({ queryKey: ['results'] }),
  });
  // Software was asked for, but this website has none: made alone, without touching the website.
  const software = useMutation({
    mutationFn: () => api.makeDemo(task.card!.businessId),
    onSettled: () => void queries.invalidateQueries({ queryKey: ['results'] }),
  });
  const missing = task.card!.demoMissing;
  const canAdd = !!onEdit && !!missing && !renewing && !making && !task.card!.demoMaking;
  const was = useRef(renewing);
  useEffect(() => {
    if (was.current && !renewing) void queries.invalidateQueries({ queryKey: ['website', site.id] });
    was.current = renewing;
  }, [renewing, queries, site.id]);
  const title = ownerName(task, t);
  const done = !!making && !!demo.data && !MAKING.includes(demo.data.status);
  useEffect(() => {
    if (!done) return;
    void queries.invalidateQueries({ queryKey: ['results'] });
    void queries.invalidateQueries({ queryKey: ['website', site.id] });
    onMade();
  }, [done, queries, site.id, onMade]);
  return (
    <article className="task ok">
      <header>
        <Mark tone="ok" />
        <div>
          <h2>{title}</h2>
        </div>
        <EditButton title={title} busy={renewing} onEdit={onEdit} />
      </header>
      {renewing && (
        <p className="spinner small" role="status">
          <Mark tone="busy" /> {task.card!.withSoftware ? t.edit.makingBoth : t.edit.making}
        </p>
      )}
      {task.card!.updateFailed && !renewing && (
        <Notice
          kind="warn"
          action={
            <button disabled={again.isPending} onClick={() => again.mutate()}>
              {t.common.tryAgain}
            </button>
          }
        >
          {t.edit.failed}
        </Notice>
      )}
      <Failure error={again.error} calm />
      {canAdd && (
        <Notice
          kind={missing === 'failed' ? 'warn' : 'info'}
          action={
            <button disabled={software.isPending} onClick={() => software.mutate()}>
              {t.results.makeDemo}
            </button>
          }
        >
          {missing === 'failed' ? t.results.demoFailed : t.results.demoMissing}
        </Notice>
      )}
      <Failure error={software.error} calm />
      {/* The same link as "Open website" below, so it is left out for the keyboard and screen readers. */}
      <Link className="shot" to={`/websites/${site.id}`} tabIndex={-1} aria-hidden>
        <SitePreview id={site.id} version={site.version} still />
      </Link>
      <div className="actions">
        <Link className="button primary" to={`/websites/${site.id}`}>
          {t.results.open}
        </Link>
        {site.demo && (
          <Link className="button" to={`/websites/${site.id}/app`}>
            {t.results.demo}
          </Link>
        )}
        <ShareButton websiteId={site.id} businessId={task.card!.businessId} />
        {onCheck && <button onClick={onCheck}>{t.results.checkHeard}</button>}
      </div>
      {((making && !done && !demo.isError) || (task.card!.demoMaking && !renewing)) && (
        <p className="spinner small" role="status">
          <Mark tone="busy" /> {t.results.makingDemo}
        </p>
      )}
    </article>
  );
}
