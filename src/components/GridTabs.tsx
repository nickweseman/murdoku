import { useRef } from 'react';
import type { Grid } from '../model/puzzle.ts';

export const gridTitle = (grid: Grid, index: number) => grid.name || `Grid ${index + 1}`;

/** Switches between grids on a phone, by tap or by swiping the row. On a computer all grids show. */
export function GridTabs(props: {
  grids: Grid[];
  activeId: string;
  onChoose: (id: string) => void;
}) {
  const { grids, activeId, onChoose } = props;
  const startX = useRef(0);
  if (grids.length < 2) return null;
  return (
    <div
      className="grid-tabs no-print"
      role="group"
      aria-label="Grids"
      onPointerDown={(event) => {
        startX.current = event.clientX;
      }}
      onPointerUp={(event) => {
        const moved = event.clientX - startX.current;
        if (Math.abs(moved) < 40) return;
        const index = grids.findIndex((grid) => grid.id === activeId);
        const next = grids[index + (moved < 0 ? 1 : -1)];
        if (next) onChoose(next.id);
      }}
    >
      {grids.map((grid, i) => (
        <button
          key={grid.id}
          className="chip"
          aria-pressed={grid.id === activeId}
          onClick={() => onChoose(grid.id)}
        >
          {gridTitle(grid, i)}
        </button>
      ))}
    </div>
  );
}
