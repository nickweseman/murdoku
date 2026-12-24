import type { Grid, Puzzle } from './puzzle.ts';

/**
 * Photos of book pages behind the board. A puzzle lists its pages, and a grid says where on a page it
 * is printed. Only the corners are kept; the straightened picture is worked out on each device.
 */

export const MAX_PAGES = 4;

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
