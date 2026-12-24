import { isEdgeInGrid } from './geometry.ts';
import type { Grid, Puzzle, ReviewItem } from './puzzle.ts';

/** Looking over a board that was read from a page. Playing waits until the player accepts it. */

export const needsReview = (puzzle: Puzzle): boolean => puzzle.review !== undefined;

const gridOf = (puzzle: Puzzle, item: ReviewItem) =>
  puzzle.grids.find((grid) => grid.id === item.gridId);

/** What an item is about, to notice that the player changed or removed it. */
function subject(puzzle: Puzzle, item: ReviewItem): unknown {
  if (item.kind === 'person') return puzzle.people.find((person) => person.id === item.targetId);
  if (item.kind === 'case') {
    // There are two of these, told apart by their words: unreadable clues, and no victim.
    return item.why.includes('[?]')
      ? [...puzzle.generalClues, ...puzzle.specialRules].some((line) => line.includes('[?]'))
      : puzzle.people.some((person) => person.isVictim);
  }
  const grid = gridOf(puzzle, item);
  if (!grid) return undefined;
  switch (item.kind) {
    case 'room':
      return grid.rooms.find((room) => room.id === item.targetId);
    case 'object':
      return grid.objects.find((object) => object.id === item.targetId);
    case 'wall':
    case 'opening':
      return item.edges!.map((edge) => grid.edges[edge] ?? '').join();
    case 'square':
      return grid.objects
        .filter((object) => object.squares.some((square) => item.squares!.includes(square)))
        .map((object) => object.id)
        .join();
    case 'cut':
      return item.squares!.filter((square) => grid.missing.includes(square)).join();
    default:
      return true;
  }
}

const shiftOf = (before: Grid, after: Grid) => ({
  dr: (after.origin?.row ?? 0) - (before.origin?.row ?? 0),
  dc: (after.origin?.column ?? 0) - (before.origin?.column ?? 0),
});

/** After rows were added at the top or columns at the left, places on the board have new numbers. */
function shiftItem(item: ReviewItem, before: Grid, after: Grid): ReviewItem | undefined {
  const { dr, dc } = shiftOf(before, after);
  const inside = (row: number, column: number) =>
    row >= 0 && column >= 0 && row < after.rows && column < after.columns;
  const squares = item.squares?.flatMap((square) => {
    const [r, c] = square.split(',').map(Number) as [number, number];
    return inside(r + dr, c + dc) ? [`${r + dr},${c + dc}`] : [];
  });
  const edges = item.edges?.flatMap((edge) => {
    const [axis, r, c] = edge.split(':');
    const [row, column] = [Number(r) + dr, Number(c) + dc];
    const moved = `${axis}:${row}:${column}`;
    return row >= 0 && column >= 0 && isEdgeInGrid(moved, after) ? [moved] : [];
  });
  if (squares?.length === 0 || edges?.length === 0) return undefined;
  return { ...item, ...(squares && { squares }), ...(edges && { edges }) };
}

/** Whoever changes a doubtful thing has looked at it, so that item is done. */
export function settleReview(before: Puzzle, after: Puzzle): Puzzle {
  if (!before.review || before.review !== after.review || before === after) return after;
  const review = before.review.flatMap((item) => {
    const [old, now] = [gridOf(before, item), gridOf(after, item)];
    if (item.gridId && !now) return [];
    if (old && now && old !== now) {
      const { dr, dc } = shiftOf(old, now);
      if (dr || dc || old.rows !== now.rows || old.columns !== now.columns) {
        const shifted = shiftItem(item, old, now);
        const isThere = !item.targetId || subject(after, item) !== undefined;
        return shifted && isThere ? [shifted] : [];
      }
    }
    return subject(before, item) === subject(after, item) ? [item] : [];
  });
  return review.length === before.review.length &&
    review.every((item, i) => item === before.review![i])
    ? after
    : { ...after, review };
}

export const checkItem = (puzzle: Puzzle, id: string): Puzzle =>
  puzzle.review ? { ...puzzle, review: puzzle.review.filter((item) => item.id !== id) } : puzzle;

/** The player says the board is right. Then it can be played. */
export function acceptBoard(puzzle: Puzzle): Puzzle {
  const { review, ...rest } = puzzle;
  return review ? { ...rest, status: 'ready' } : puzzle;
}

/** Items whose thing is still there. Undo and older steps can leave others behind. */
export const openItems = (puzzle: Puzzle): ReviewItem[] =>
  (puzzle.review ?? []).filter((item) => subject(puzzle, item) !== undefined);

/** Squares and lines to outline on one grid. */
export function reviewPlaces(puzzle: Puzzle, grid: Grid) {
  return openItems(puzzle)
    .filter((item) => item.gridId === grid.id)
    .map((item) => {
      const target =
        item.kind === 'room'
          ? grid.rooms.find((room) => room.id === item.targetId)
          : grid.objects.find((object) => object.id === item.targetId);
      return {
        id: item.id,
        edges: item.edges ?? [],
        squares: item.squares ?? target?.squares ?? [],
      };
    });
}

export function describeItem(puzzle: Puzzle, item: ReviewItem, nameOf: (type: string) => string) {
  const grid = gridOf(puzzle, item);
  switch (item.kind) {
    case 'person':
      return puzzle.people.find((person) => person.id === item.targetId)?.name || 'No name yet';
    case 'room':
      return grid?.rooms.find((room) => room.id === item.targetId)?.name || 'Unnamed room';
    case 'object': {
      const object = grid?.objects.find((o) => o.id === item.targetId);
      return object ? nameOf(object.type) : 'Object';
    }
    default:
      return {
        wall: 'Wall',
        opening: 'Door or window',
        cut: 'Cut-away squares',
        square: 'Empty square',
        case: 'Case details',
      }[item.kind];
  }
}
