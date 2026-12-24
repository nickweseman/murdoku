import { createGrid, type Grid, type Puzzle, type Room } from './puzzle.ts';

export const MAX_GRIDS = 6;

export const gridTitle = (grid: Grid, index: number) => grid.name || `Grid ${index + 1}`;

/** The name of a grid, but only when there is more than one to tell apart. */
export function whichGrid(puzzle: Puzzle, gridId: string): string | undefined {
  const index = puzzle.grids.findIndex((grid) => grid.id === gridId);
  return puzzle.grids.length > 1 && index >= 0 ? gridTitle(puzzle.grids[index]!, index) : undefined;
}

const plain = (name: string) => name.trim().toLowerCase();

/** The grid's name, when the room's own name doesn't say which room is meant. */
export function roomLocation(puzzle: Puzzle, room: Pick<Room, 'id' | 'name'>): string | undefined {
  const home = puzzle.grids.find((grid) => grid.rooms.some(({ id }) => id === room.id));
  if (!home) return undefined;
  const isUnclear =
    !room.name.trim() ||
    puzzle.grids.some(
      (grid) => grid !== home && grid.rooms.some(({ name }) => plain(name) === plain(room.name)),
    );
  return isUnclear ? whichGrid(puzzle, home.id) : undefined;
}

/** A room's name for lists and titles, with its grid where the name alone isn't enough. */
export function roomTitle(puzzle: Puzzle, room: Pick<Room, 'id' | 'name'>): string {
  const where = roomLocation(puzzle, room);
  return `${room.name || 'Unnamed room'}${where ? ` (${where})` : ''}`;
}

/** The grid before or after this one. After the last comes the first. */
export function neighborGrid(grids: Grid[], id: string, by: -1 | 1): Grid {
  const at = grids.findIndex((grid) => grid.id === id);
  return grids[(at + by + grids.length) % grids.length]!;
}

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
