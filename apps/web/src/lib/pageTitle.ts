import { createContext, useContext, useEffect } from 'react';

/** A step of the path in the top bar between the section and the page itself. */
export interface Crumb {
  label: string;
  to: string;
}

/** What the admin top bar shows of the page below it: its title, and the pages above it. */
export interface Heading {
  title: string | null;
  /** Between the section and the title, e.g. the meeting a business was heard in */
  trail?: Crumb[];
}

/** The admin top bar shows the title of the page below it; pages report it through this. */
export const PageTitle = createContext<(heading: Heading | null) => void>(() => {});

/** Tells the top bar this page's title (and the pages above it) while the page is shown. */
export function usePageTitle(title: string | null, trail?: Crumb[]) {
  const set = useContext(PageTitle);
  // Compared by value: a new array with the same steps is the same path.
  const path = JSON.stringify(trail ?? []);
  useEffect(() => {
    set({ title, trail: JSON.parse(path) as Crumb[] });
    return () => set(null);
  }, [set, title, path]);
}
