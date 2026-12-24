import { z } from 'zod';
import { readAssets, type Assets } from './assets.ts';
import { diff } from './history.ts';
import { puzzleSchema, type Puzzle } from './puzzle.ts';

/** Finding, copying and exchanging boards. Saving them is in lib/draftStore.ts. */

export const DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Expert'];

export const puzzleTitle = (puzzle: Pick<Puzzle, 'title'>) => puzzle.title || 'Untitled board';

export type Shelf = 'all' | 'draft' | 'ready' | 'in-progress' | 'finished' | 'archived';
export type SortBy = 'changed' | 'added' | 'title' | 'difficulty';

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

export function findPuzzles(
  puzzles: Puzzle[],
  query: LibraryQuery,
  /** From the player's attempts, by puzzle id. */
  progress: ReadonlyMap<string, string> = new Map(),
): Puzzle[] {
  const words = query.search.toLowerCase().split(/\s+/).filter(Boolean);
  const byTitle = (a: Puzzle, b: Puzzle) => compareText(puzzleTitle(a), puzzleTitle(b));
  const order: Record<SortBy, (a: Puzzle, b: Puzzle) => number> = {
    changed: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    added: (a, b) => b.createdAt.localeCompare(a.createdAt),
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
      const text = [puzzleTitle(puzzle), book, caseNumber, page, puzzle.difficulty]
        .join(' ')
        .toLowerCase();
      return words.every((word) => text.includes(word));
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
  formatVersion: z.literal(1),
  puzzles: z.array(z.unknown()),
  // Missing in files made before these existed.
  customObjects: z.unknown().optional(),
  pictures: z.unknown().optional(),
});

export function exportText(puzzles: Puzzle[], assets: Assets, now = new Date()): string {
  return JSON.stringify({
    format: 'murdoku-boards',
    formatVersion: 1,
    exportedAt: now.toISOString(),
    puzzles,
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
  unreadable: number;
  /** Custom objects and pictures in the file. */
  assets: Assets;
}

/** Ignores what changes without the board changing. */
function sameBoard(a: Puzzle, b: Puzzle): boolean {
  const { version, createdAt, updatedAt, archived } = a;
  return diff(a, { ...b, version, createdAt, updatedAt, archived }).length === 0;
}

/** Sorts the boards in a file by what importing them would do. Undefined if it isn't an export. */
export function planImport(text: string, existing: Puzzle[]): ImportPlan | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const file = exportSchema.safeParse(json);
  if (!file.success) return undefined;
  const assets = readAssets(file.data.customObjects, file.data.pictures);
  const plan: ImportPlan = { added: [], same: [], different: [], unreadable: 0, assets };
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
  }
  return plan;
}
