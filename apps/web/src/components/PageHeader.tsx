import type { ReactNode } from 'react';
import { usePageTitle, type Crumb } from '../lib/pageTitle.ts';

/**
 * The header of every admin page: the title with a line or two below it, and the page's main
 * action on the right (below the title on phones). Counts and tabs follow it on the pages that
 * have them, so spacing and type are the same everywhere.
 */
export function PageHeader({
  title,
  action,
  trail,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  /** The pages between the section and this one, shown as links in the top bar */
  trail?: Crumb[];
  /** What sits under the title: a muted line, badges, the date */
  children?: ReactNode;
}) {
  usePageTitle(typeof title === 'string' ? title : null, trail);
  return (
    <div className="page-head">
      <div className="page-title">
        <h1>{title}</h1>
        {children}
      </div>
      {action && <div className="page-action">{action}</div>}
    </div>
  );
}
