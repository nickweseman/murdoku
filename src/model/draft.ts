import {
  createHistory,
  diff,
  goTo,
  historySchema,
  pathTo,
  record,
  redoTarget,
  revertChanges,
  undoTarget,
  type History,
} from './history.ts';
import { settleReview } from './review.ts';
import { createPuzzle, puzzleSchema, type Grid, type Puzzle, type Room } from './puzzle.ts';

/**
 * The board being built, with its undo history. The history is kept beside the puzzle rather than
 * inside it, because the puzzle is what gets played, copied and exported.
 */
export interface Draft {
  puzzle: Puzzle;
  /** Paths start at the puzzle. The version and update time are never part of a step. */
  history: History;
}

export function createDraft(rows?: number, columns?: number): Draft {
  return { puzzle: createPuzzle(rows, columns), history: createHistory() };
}

/** One grid of the puzzle: the first unless another is named. */
export const currentGrid = (draft: Draft, id?: string): Grid =>
  draft.puzzle.grids.find((grid) => grid.id === id) ?? draft.puzzle.grids[0]!;

const touched = (puzzle: Puzzle, now: Date): Puzzle => ({
  ...puzzle,
  version: puzzle.version + 1,
  updatedAt: now.toISOString(),
});

/** Records one step on a grid. A grid with a new id takes the place of the first one. */
export function commit(draft: Draft, grid: Grid, now = new Date()): Draft {
  const { grids } = draft.puzzle;
  if (grids.includes(grid)) return draft;
  const index = Math.max(
    0,
    grids.findIndex(({ id }) => id === grid.id),
  );
  return commitPuzzle(
    draft,
    { ...draft.puzzle, grids: grids.map((g, i) => (i === index ? grid : g)) },
    now,
  );
}

/** Records one step anywhere in the puzzle. An edit that changed nothing isn't a step. */
export function commitPuzzle(draft: Draft, changed: Puzzle, now = new Date()): Draft {
  const puzzle = settleReview(draft.puzzle, changed);
  const { version, updatedAt } = draft.puzzle;
  const changes = diff(draft.puzzle, { ...puzzle, version, updatedAt });
  if (changes.length === 0) return draft;
  return {
    puzzle: touched({ ...puzzle, version }, now),
    history: record(draft.history, changes, now),
  };
}

function moveTo(draft: Draft, target: string | null | undefined, now: Date): Draft {
  if (target === undefined) return draft;
  const { history, state } = goTo(draft.history, draft.puzzle, target);
  return { puzzle: touched(state, now), history };
}

export const undo = (draft: Draft, now = new Date()): Draft =>
  moveTo(draft, undoTarget(draft.history), now);

export const redo = (draft: Draft, now = new Date()): Draft =>
  moveTo(draft, redoTarget(draft.history), now);

/** Rooms from the steps that led here, newest first, as far back as this board goes. */
export function rememberedRooms(draft: Draft, gridId?: string): Room[] {
  const steps = new Map(draft.history.steps.map((step) => [step.id, step]));
  const { id } = currentGrid(draft, gridId);
  const seen = new Set<Room>();
  let puzzle = draft.puzzle;
  for (const stepId of pathTo(draft.history, draft.history.current).reverse()) {
    if (stepId === null) break;
    // Only rooms matter here, so leave out walls and objects.
    const changes = steps
      .get(stepId)!
      .changes.filter(({ path }) => path.length < 3 || path[2] === 'rooms');
    if (changes.length === 0) continue;
    puzzle = revertChanges(puzzle, changes);
    const grid = puzzle.grids.find((g) => g.id === id);
    if (!grid) break;
    for (const room of grid.rooms) seen.add(room);
  }
  return [...seen];
}

/** Checks a saved draft. A damaged history is dropped, but a damaged board is not usable. */
export function readDraft(saved: unknown): Draft | undefined {
  const fields = (saved ?? {}) as Partial<Record<keyof Draft, unknown>>;
  const puzzle = puzzleSchema.safeParse(fields.puzzle);
  if (!puzzle.success) return undefined;
  const history = historySchema.safeParse(fields.history);
  return { puzzle: puzzle.data, history: history.success ? history.data : createHistory() };
}
