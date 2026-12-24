import { createContext, useContext, useState } from 'react';
import { usePage } from '../lib/pages.ts';
import { PageView } from './PageView.tsx';

/** Ids of the open board's page photos, for anything that can show or crop one. */
const PagesContext = createContext<string[]>([]);
export const PagesProvider = PagesContext.Provider;
export const usePages = () => useContext(PagesContext);

/** The page itself, to read from while typing people and clues. */
export function PagePanel() {
  const pages = usePages();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const id = chosen && pages.includes(chosen) ? chosen : pages[0];
  const page = usePage(open ? id : undefined);
  if (!id) return null;
  return (
    <div className={open ? 'page-panel' : ''}>
      <div className="chips">
        <button className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide the page' : 'Show the page'}
        </button>
        {open &&
          pages.length > 1 &&
          pages.map((other, i) => (
            <button
              key={other}
              className="chip"
              aria-pressed={other === id}
              onClick={() => setChosen(other)}
            >
              Page {i + 1}
            </button>
          ))}
      </div>
      {open && (
        <div className="page-frame">
          {page && <PageView page={page} />}
          {page === null && <p className="p-4">This photo isn’t on this device yet.</p>}
        </div>
      )}
    </div>
  );
}
