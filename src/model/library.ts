import { z } from 'zod';
import { readAssets, type Assets } from './assets.ts';
import { attemptSchema, type Attempt } from './attempt.ts';
import type { Draft } from './draft.ts';
import { createHistory, historySchema, type History } from './history.ts';
import { puzzleSchema, type Puzzle } from './puzzle.ts';

/** Finding, copying, exporting and restoring boards. Saving them is in lib/draftStore.ts. */

export const DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Expert'];

export const puzzleTitle = (puzzle: Pick<Puzzle, 'title'>) => puzzle.title || 'Untitled board';

export type Shelf = 'all' | 'draft' | 'ready' | 'in-progress' | 'finished' | 'archived';
export type SortBy = 'changed' | 'played' | 'status' | 'added' | 'case' | 'title' | 'difficulty';

export interface LibraryQuery {
  search: string;
  shelf: Shelf;
  /** Empty for any difficulty. */
  difficulty: string;
  sortBy: SortBy;
}

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Easy to Expert, then the player's own words, then boards without a difficulty. */
function difficultyRank({ difficulty }: Puzzle): number {
  if (!difficulty) return DIFFICULTIES.length + 1;
  const index = DIFFICULTIES.findIndex((name) => compareText(name, difficulty) === 0);
  return index < 0 ? DIFFICULTIES.length : index;
}

/** What the player is busy with comes first, and what is done comes last. */
function statusRank({ status }: Puzzle, progress: string | undefined): number {
  if (progress === 'in-progress') return 0;
  if (progress === 'finished') return 3;
  return status === 'ready' ? 1 : 2;
}

export function findPuzzles(
  puzzles: Puzzle[],
  query: LibraryQuery,
  /** From the player's attempts, by puzzle id. */
  progress: ReadonlyMap<string, string> = new Map(),
  /** When each was last played, by puzzle id. */
  played: ReadonlyMap<string, string> = new Map(),
): Puzzle[] {
  const words = query.search.toLowerCase().split(/\s+/).filter(Boolean);
  const byTitle = (a: Puzzle, b: Puzzle) => compareText(puzzleTitle(a), puzzleTitle(b));
  const byChange = (a: Puzzle, b: Puzzle) => b.updatedAt.localeCompare(a.updatedAt);
  const order: Record<SortBy, (a: Puzzle, b: Puzzle) => number> = {
    changed: byChange,
    // Boards that were never played come last.
    played: (a, b) =>
      (played.get(b.id) ?? '').localeCompare(played.get(a.id) ?? '') || byChange(a, b),
    status: (a, b) =>
      statusRank(a, progress.get(a.id)) - statusRank(b, progress.get(b.id)) || byTitle(a, b),
    added: (a, b) => b.createdAt.localeCompare(a.createdAt),
    // Boards without a book come last.
    case: (a, b) =>
      Number(!a.source.book) - Number(!b.source.book) ||
      compareText(a.source.book ?? '', b.source.book ?? '') ||
      compareText(a.source.caseNumber ?? '', b.source.caseNumber ?? '') ||
      byTitle(a, b),
    title: byTitle,
    difficulty: (a, b) =>
      difficultyRank(a) - difficultyRank(b) ||
      compareText(a.difficulty ?? '', b.difficulty ?? '') ||
      byTitle(a, b),
  };
  return puzzles
    .filter((puzzle) => {
      if (puzzle.archived !== (query.shelf === 'archived')) return false;
      if (query.shelf === 'draft' || query.shelf === 'ready') {
        if (puzzle.status !== query.shelf) return false;
      }
      if (query.shelf === 'in-progress' || query.shelf === 'finished') {
        if (progress.get(puzzle.id) !== query.shelf) return false;
      }
      if (query.difficulty && puzzle.difficulty !== query.difficulty) return false;
      const { book, caseNumber, page } = puzzle.source;
      const text = [
        puzzleTitle(puzzle),
        book,
        caseNumber && `case ${caseNumber}`,
        puzzle.difficulty,
      ]
        .join(' ')
        .toLowerCase();
      // A number is a whole one, so that "case 7" doesn't also find 17 and 70 to 79.
      const numbers = new Set([...text.split(/[^\p{L}\p{N}]+/u), ...(page ?? '').split(/\D+/)]);
      return words.every((word) => (/^\d+$/.test(word) ? numbers.has(word) : text.includes(word)));
    })
    .sort(order[query.sortBy]);
}

/**
 * The same board under a new id. Rooms, people and grids keep their ids, because those only have to
 * be unique within a puzzle.
 */
export function copyPuzzle(puzzle: Puzzle, now = new Date()): Puzzle {
  const timestamp = now.toISOString();
  return {
    ...puzzle,
    id: crypto.randomUUID(),
    title: `Copy of ${puzzleTitle(puzzle)}`.slice(0, 200),
    archived: false,
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

// --- Files ----------------------------------------------------------------------------------------

const exportSchema = z.object({
  format: z.literal('murdoku-boards'),
  // Version 2 added the undo histories and the attempts.
  formatVersion: z.union([z.literal(1), z.literal(2)]),
  puzzles: z.array(z.unknown()),
  // Missing in files made before these existed, and in the file of a single board.
  histories: z.record(z.string(), z.unknown()).optional(),
  attempts: z.array(z.unknown()).optional(),
  customObjects: z.unknown().optional(),
  pictures: z.unknown().optional(),
});

/** Boards on their own: no undo steps and no marks. */
export function exportText(puzzles: Puzzle[], assets: Assets, now = new Date()): string {
  return JSON.stringify({
    format: 'murdoku-boards',
    formatVersion: 2,
    exportedAt: now.toISOString(),
    puzzles,
    ...assets,
  });
}

/** Everything the player has, so it can all be put back. */
export function backupText(
  drafts: Draft[],
  attempts: Attempt[],
  assets: Assets,
  now = new Date(),
): string {
  return JSON.stringify({
    format: 'murdoku-boards',
    formatVersion: 2,
    exportedAt: now.toISOString(),
    puzzles: drafts.map(({ puzzle }) => puzzle),
    histories: Object.fromEntries(drafts.map(({ puzzle, history }) => [puzzle.id, history])),
    attempts,
    ...assets,
  });
}

export function exportFileName(puzzles: Puzzle[], now = new Date()): string {
  const name = puzzles.length === 1 ? puzzleTitle(puzzles[0]!) : 'Murdoku boards';
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Board';
  // The date where the player is. An ISO string would give tomorrow's in the evening.
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `${safe.slice(0, 80)} ${day}.json`;
}

export interface ImportPlan {
  added: Puzzle[];
  /** Already here with the same content. */
  same: Puzzle[];
  /** Already here, but changed on one side. The player chooses what happens. */
  different: Puzzle[];
  /** Undo histories in the file, by puzzle id. */
  histories: Map<string, History>;
  attempts: {
    /** Every readable attempt in the file. */
    inFile: Attempt[];
    /** The ones already here with different marks, as they are here. By attempt id. */
    changed: Map<string, Attempt>;
    /** Ids of the ones already here with the same marks. */
    same: Set<string>;
  };
  /** Boards, histories and attempts that were left out. */
  unreadable: number;
  /** Custom objects and pictures in the file. */
  assets: Assets;
}

/** Whether two values hold the same data. A missing field and an undefined one count as the same. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) =>
    sameData(x[key], y[key]),
  );
}

/** Ignores what changes without the board changing. */
export function sameBoard(a: Puzzle, b: Puzzle): boolean {
  const { version, createdAt, updatedAt, archived } = a;
  return sameData(a, { ...b, version, createdAt, updatedAt, archived });
}

/** Ignores the clock, so a timer that ran on doesn't count as a change. */
export function sameAttempt(a: Attempt, b: Attempt): boolean {
  const { revision, createdAt, updatedAt, elapsedSeconds } = a;
  return sameData(a, { ...b, revision, createdAt, updatedAt, elapsedSeconds });
}

/** Sorts what is in a file by what importing it would do. Undefined if it isn't an export. */
export function planImport(
  text: string,
  existing: Puzzle[],
  existingAttempts: Attempt[] = [],
): ImportPlan | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const file = exportSchema.safeParse(json);
  if (!file.success) return undefined;
  const plan: ImportPlan = {
    added: [],
    same: [],
    different: [],
    histories: new Map(),
    attempts: { inFile: [], changed: new Map(), same: new Set() },
    unreadable: 0,
    assets: readAssets(file.data.customObjects, file.data.pictures),
  };
  const here = new Map(existing.map((puzzle) => [puzzle.id, puzzle]));
  const seen = new Set<string>();
  for (const item of file.data.puzzles) {
    const parsed = puzzleSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) {
      plan.unreadable++;
      continue;
    }
    const puzzle = parsed.data;
    seen.add(puzzle.id);
    const mine = here.get(puzzle.id);
    if (!mine) plan.added.push(puzzle);
    else if (sameBoard(mine, puzzle)) plan.same.push(puzzle);
    else plan.different.push(puzzle);

    const saved = file.data.histories?.[puzzle.id];
    if (saved === undefined) continue;
    const history = historySchema.safeParse(saved);
    if (history.success) plan.histories.set(puzzle.id, history.data);
    else plan.unreadable++;
  }

  const attemptsHere = new Map(existingAttempts.map((attempt) => [attempt.id, attempt]));
  const seenAttempts = new Set<string>();
  for (const item of file.data.attempts ?? []) {
    const parsed = attemptSchema.safeParse(item);
    const board = parsed.data?.puzzleId;
    // Marks are no use without their board.
    if (
      !parsed.success ||
      seenAttempts.has(parsed.data.id) ||
      !(seen.has(board!) || here.has(board!))
    ) {
      plan.unreadable++;
      continue;
    }
    const attempt = parsed.data;
    seenAttempts.add(attempt.id);
    plan.attempts.inFile.push(attempt);
    const mine = attemptsHere.get(attempt.id);
    if (!mine) continue;
    if (sameAttempt(mine, attempt)) plan.attempts.same.add(attempt.id);
    else plan.attempts.changed.set(attempt.id, mine);
  }
  return plan;
}

/** Boards the player has to decide about, and what is different on each. */
export function importQuestions(
  plan: ImportPlan,
  existing: Puzzle[],
): { puzzle: Puzzle; board: boolean; marks: boolean }[] {
  const boards = new Set(plan.different.map((puzzle) => puzzle.id));
  const marks = new Set([...plan.attempts.changed.values()].map((attempt) => attempt.puzzleId));
  const titles = new Map([...existing, ...plan.different].map((puzzle) => [puzzle.id, puzzle]));
  return [...new Set([...boards, ...marks])].flatMap((id) => {
    const puzzle = titles.get(id);
    return puzzle ? [{ puzzle, board: boards.has(id), marks: marks.has(id) }] : [];
  });
}

export type OnDifferent = 'keep-both' | 'replace';

/**
 * Puts one of two versions of an attempt with the earlier ones. The app shows the latest attempt that
 * wasn't abandoned, so this one has to be older than the one that stays in view.
 */
export function asEarlier(attempt: Attempt, shown: Attempt): Attempt {
  const oldest = Math.min(Date.parse(attempt.updatedAt), Date.parse(shown.updatedAt) - 1);
  return {
    ...attempt,
    id: crypto.randomUUID(),
    status: attempt.status === 'finished' ? 'finished' : 'abandoned',
    updatedAt: new Date(oldest).toISOString(),
  };
}

/**
 * What importing saves. Neither choice loses marks: the version of an attempt that isn't picked goes
 * with the earlier attempts.
 */
export function resolveImport(
  plan: ImportPlan,
  onDifferent: OnDifferent,
): {
  /** New boards, with their undo steps. */
  drafts: Draft[];
  /** Boards that take the place of the ones here. */
  replacements: Puzzle[];
  attempts: Attempt[];
} {
  const historyOf = (id: string) => plan.histories.get(id) ?? createHistory();
  const drafts = plan.added.map((puzzle) => ({ puzzle, history: historyOf(puzzle.id) }));
  const copies = new Map<string, string>();
  if (onDifferent === 'keep-both') {
    for (const puzzle of plan.different) {
      const copy = copyPuzzle(puzzle);
      copies.set(puzzle.id, copy.id);
      drafts.push({ puzzle: copy, history: historyOf(puzzle.id) });
    }
  }
  const attempts = plan.attempts.inFile.flatMap((attempt): Attempt[] => {
    // A copied board takes along the marks it had in the file.
    const copyId = copies.get(attempt.puzzleId);
    if (copyId) return [{ ...attempt, id: crypto.randomUUID(), puzzleId: copyId }];
    if (plan.attempts.same.has(attempt.id)) return [];
    const mine = plan.attempts.changed.get(attempt.id);
    if (!mine) return [attempt];
    return onDifferent === 'replace'
      ? [attempt, asEarlier(mine, attempt)]
      : [asEarlier(attempt, mine)];
  });
  return {
    drafts,
    replacements: onDifferent === 'replace' ? plan.different : [],
    attempts,
  };
}
