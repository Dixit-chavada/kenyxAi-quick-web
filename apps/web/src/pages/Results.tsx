import type { SessionDto } from '@kenyx/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Mark } from '../components/Mark.tsx';
import { ShareButton } from '../components/ShareButton.tsx';
import { SitePreview } from '../components/SitePreview.tsx';
import { Failure } from '../components/ui.tsx';
import { hasSite, ownerName, tasksOf, useOutcome, type Task } from '../lib/run.ts';

export function Results({ session: s }: { session: SessionDto }) {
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
  const tasks = tasksOf(j?.items ?? [], cards, running).filter((t) => t.card && hasSite(t.card));
  return (
    <>
      <Failure error={results.error ?? job.error} calm />
      {tasks.length > 0 && (
        <section className="tasks" aria-label="Owners and websites">
          {tasks.map((t) => (
            <TaskRow key={t.key} task={t} />
          ))}
        </section>
      )}
    </>
  );
}

/** One website for the business owner's eyes: the name and the website, nothing to check or count. */
function TaskRow({ task }: { task: Task }) {
  const site = task.card!.website!;
  return (
    <article className="task ok">
      <header>
        <Mark tone="ok" />
        <div>
          <h2>{ownerName(task)}</h2>
        </div>
      </header>
      {/* The same link as "Open website" below, so it is left out for the keyboard and screen readers. */}
      <Link className="shot" to={`/websites/${site.id}`} tabIndex={-1} aria-hidden>
        <SitePreview id={site.id} version={site.version} still />
      </Link>
      <div className="actions">
        <Link className="button primary" to={`/websites/${site.id}`}>
          Open website
        </Link>
        {site.demo && (
          <Link className="button" to={`/websites/${site.id}/app`}>
            View demo software
          </Link>
        )}
        <ShareButton websiteId={site.id} businessId={task.card!.businessId} />
      </div>
    </article>
  );
}
