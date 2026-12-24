import { createGrid, type Puzzle } from './puzzle.ts';

export const MAX_GRIDS = 6;

export const addGrid = (puzzle: Puzzle, rows: number, columns: number): Puzzle => ({
  ...puzzle,
  grids: [...puzzle.grids, createGrid(rows, columns)],
});

export const renameGrid = (puzzle: Puzzle, id: string, name: string): Puzzle => ({
  ...puzzle,
  grids: puzzle.grids.map((grid) => (grid.id === id ? { ...grid, name } : grid)),
});

/** A puzzle always keeps at least one grid. */
export const removeGrid = (puzzle: Puzzle, id: string): Puzzle =>
  puzzle.grids.length < 2
    ? puzzle
    : { ...puzzle, grids: puzzle.grids.filter((grid) => grid.id !== id) };

/** Moves a grid one place earlier or later. */
export function shiftGrid(puzzle: Puzzle, id: string, by: -1 | 1): Puzzle {
  const from = puzzle.grids.findIndex((grid) => grid.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= puzzle.grids.length) return puzzle;
  const grids = [...puzzle.grids];
  [grids[from], grids[to]] = [grids[to]!, grids[from]!];
  return { ...puzzle, grids };
}
