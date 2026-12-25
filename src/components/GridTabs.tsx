import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { readPref, writePref } from '../lib/prefs.ts';
import { gridTitle } from '../model/grids.ts';
import type { Grid } from '../model/puzzle.ts';

/** On a computer: every grid at once, or only the active one. */
export type GridView = 'all' | 'one';

export function useGridView(): [GridView, (view: GridView) => void] {
  const [view, setView] = useState<GridView>(() =>
    readPref<GridView>('grid view', 'all') === 'one' ? 'one' : 'all',
  );
  const choose = (next: GridView) => {
    setView(next);
    writePref('grid view', next);
  };
  return [view, choose];
}

/** The same width as in index.css, where the panels move beside the board. */
const WIDE = '(width >= 56rem)';
const watchWidth = (onChange: () => void) => {
  const query = matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const useIsWide = () => useSyncExternalStore(watchWidth, () => matchMedia(WIDE).matches);

/**
 * Switches between grids, by tap or by swiping the row. A computer has room for all of them, so there
 * it chooses between all and one.
 */
export function GridTabs(props: {
  grids: Grid[];
  activeId: string;
  view: GridView;
  /** Without it there is no choice of all grids. */
  onView?: (view: GridView) => void;
  /** Grids a clue names. */
  lit?: ReadonlySet<string>;
  onChoose: (id: string) => void;
}) {
  const { grids, activeId, lit } = props;
  const isWide = useIsWide();
  const onView = isWide ? props.onView : undefined;
  const showsAll = onView !== undefined && props.view === 'all';
  /** Where a swipe began, and whether it has become one. */
  const swipe = useRef<{ x: number; moved: boolean }>(undefined);
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // In braces, because newer browsers return a promise and an effect may not.
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [activeId]);
  if (grids.length < 2) return null;
  const choose = (id: string) => {
    onView?.('one');
    props.onChoose(id);
  };
  return (
    <div
      className="grid-tabs no-print"
      role="group"
      aria-label="Grids"
      onPointerDown={(event) => {
        swipe.current = { x: event.clientX, moved: false };
      }}
      onPointerMove={(event) => {
        const from = swipe.current;
        if (isWide || !from || from.moved || Math.abs(event.clientX - from.x) < 10) return;
        from.moved = true;
        // From here on the swipe may leave the row.
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={(event) => {
        const from = swipe.current;
        const by = event.clientX - (from?.x ?? event.clientX);
        if (from?.moved) setTimeout(() => (swipe.current = undefined), 0);
        else swipe.current = undefined;
        if (isWide || Math.abs(by) < 40) return;
        const index = grids.findIndex((grid) => grid.id === activeId);
        const next = grids[index + (by < 0 ? 1 : -1)];
        if (next) props.onChoose(next.id);
      }}
      onPointerCancel={() => {
        swipe.current = undefined;
      }}
      onClickCapture={(event) => {
        // The tab under the end of a swipe wasn't tapped.
        if (swipe.current?.moved && event.detail !== 0) event.stopPropagation();
        swipe.current = undefined;
      }}
    >
      {onView && (
        <button className="chip" aria-pressed={showsAll} onClick={() => onView('all')}>
          All
        </button>
      )}
      {grids.map((grid, i) => (
        <button
          key={grid.id}
          ref={grid.id === activeId ? active : undefined}
          className="chip"
          aria-pressed={!showsAll && grid.id === activeId}
          data-lit={lit?.has(grid.id)}
          onClick={() => choose(grid.id)}
        >
          {gridTitle(grid, i)}
        </button>
      ))}
    </div>
  );
}

/** One grid with its name above it, when there are several. */
export function GridSlot(props: {
  grids: Grid[];
  grid: Grid;
  activeId: string;
  isLit?: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  const { grids, grid } = props;
  const isActive = grid.id === props.activeId;
  const title = gridTitle(grid, grids.indexOf(grid));
  return (
    <section className="board-slot" data-active={isActive} aria-label={title}>
      {grids.length > 1 && (
        <button
          className="grid-name"
          aria-pressed={isActive}
          data-lit={props.isLit}
          title="Make this the active grid ([ and ] switch)"
          onClick={props.onChoose}
        >
          {title}
        </button>
      )}
      <div className="grid-board">{props.children}</div>
    </section>
  );
}
