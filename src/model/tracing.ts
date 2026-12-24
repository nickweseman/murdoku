import type { Grid, GridPhoto, Puzzle } from './puzzle.ts';
import { turnCorners, type Spot } from './straighten.ts';

/**
 * Photos of book pages behind the board. A puzzle lists its pages, and a grid says where on a page it
 * is printed. Only the corners are kept; the straightened picture is worked out on each device.
 */

/** The same as in `puzzleSchema`. */
export const MAX_PAGES = 8;

/** Page photos are large, so storage has to know them by id without reading them. */
const PAGE = 'page-';
export const newPageId = () => `${PAGE}${crypto.randomUUID()}`;
export const isPageId = (id: string) => id.startsWith(PAGE);

/** Every page these boards need. */
export const pagesOf = (puzzles: Partial<Puzzle>[]): string[] => [
  ...new Set(
    puzzles.flatMap(({ photos, grids }) => [
      ...(photos ?? []),
      ...(grids ?? []).flatMap((grid) => grid.photo?.pictureId ?? []),
    ]),
  ),
];

export const addPages = (puzzle: Puzzle, ids: string[]): Puzzle => ({
  ...puzzle,
  photos: [...(puzzle.photos ?? []), ...ids].slice(0, MAX_PAGES),
});

export function removeGridPhoto(grid: Grid): Grid {
  const { photo, ...rest } = grid;
  return photo ? rest : grid;
}

/** Grids that were lined up on the page lose their photo and nothing else. */
export function removePage(puzzle: Puzzle, id: string): Puzzle {
  const { photos, ...rest } = puzzle;
  const left = (photos ?? []).filter((page) => page !== id);
  return {
    ...rest,
    ...(left.length > 0 && { photos: left }),
    grids: puzzle.grids.map((grid) =>
      grid.photo?.pictureId === id ? removeGridPhoto(grid) : grid,
    ),
  };
}

/** The same page, turned a quarter to the right, under its new id. */
export const turnPage = (puzzle: Puzzle, id: string, newId: string): Puzzle => ({
  ...puzzle,
  photos: puzzle.photos?.map((page) => (page === id ? newId : page)),
  grids: puzzle.grids.map((grid) =>
    grid.photo?.pictureId === id
      ? {
          ...grid,
          photo: { ...grid.photo, pictureId: newId, corners: turnCorners(grid.photo.corners) },
        }
      : grid,
  ),
});

/** Nothing has been drawn, so the board can still take its size from the photo. */
export const isUndrawn = ({ edges, rooms, objects, floors, missing }: Grid): boolean =>
  [edges, rooms, objects, floors, missing].every((part) => Object.keys(part).length === 0);

/** Puts the photo behind a grid. An empty grid takes the printed size; any other keeps its own. */
export function placePhoto(grid: Grid, photo: Omit<GridPhoto, 'at'>): Grid {
  const { row, column } = grid.origin ?? { row: 0, column: 0 };
  const { rows, columns } = photo;
  if (isUndrawn(grid)) {
    return {
      ...grid,
      rows,
      columns,
      photo: { ...photo, at: { row: 0 - row, column: 0 - column } },
    };
  }
  const at = grid.photo?.at ?? { row: 0 - row, column: 0 - column };
  return { ...grid, photo: { ...photo, at } };
}

/** The photo's top left corner on the board as it is now, in squares. */
export function photoPlace({ photo, origin }: Grid): Spot {
  return {
    x: (photo?.at.column ?? 0) + (origin?.column ?? 0),
    y: (photo?.at.row ?? 0) + (origin?.row ?? 0),
  };
}
