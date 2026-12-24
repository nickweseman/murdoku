import { createAttempt, type Attempt, type BoardState } from './attempt.ts';
import { diff, goTo, pathTo, record, redoTarget, undoTarget, type History } from './history.ts';
import type { Puzzle } from './puzzle.ts';

/** An attempt moving through its history: steps, labels, branches and named tries. */

const touched = (attempt: Attempt, now: Date): Attempt => ({
  ...attempt,
  updatedAt: now.toISOString(),
});

/** Records one step on the board, with its description. A change of nothing isn't a step. */
export function play(attempt: Attempt, board: BoardState, text: string, now = new Date()): Attempt {
  const changes = diff({ board: attempt.board }, { board });
  if (changes.length === 0) return attempt;
  const history = record(attempt.history, changes, now, text.slice(0, 200));
  return touched({ ...attempt, board, history }, now);
}

/** Changes something that isn't part of the history, such as a note. */
export const annotate = (attempt: Attempt, fields: Partial<Attempt>, now = new Date()): Attempt =>
  touched({ ...attempt, ...fields }, now);

/** Jumps to any point. Notes, ticked clues and codes stay as they are. */
export function jumpTo(attempt: Attempt, target: string | null | undefined, now = new Date()) {
  if (target === undefined || target === attempt.history.current) return attempt;
  const { history, state } = goTo(attempt.history, { board: attempt.board }, target);
  return touched({ ...attempt, history, board: state.board }, now);
}

export const undoPlay = (attempt: Attempt, now = new Date()) =>
  jumpTo(attempt, undoTarget(attempt.history), now);
export const redoPlay = (attempt: Attempt, now = new Date()) =>
  jumpTo(attempt, redoTarget(attempt.history), now);

/** The board as it was at a point, without going there. */
export const boardAt = (attempt: Attempt, target: string | null): BoardState =>
  goTo(attempt.history, { board: attempt.board }, target).state.board;

// --- Labels ---------------------------------------------------------------------------------------

export function labelPoint(
  attempt: Attempt,
  text: string,
  stepId = attempt.history.current,
  now = new Date(),
): Attempt {
  const label = {
    id: crypto.randomUUID(),
    stepId,
    text: text.slice(0, 200),
    at: now.toISOString(),
  };
  const { history } = attempt;
  return touched({ ...attempt, history: { ...history, labels: [...history.labels, label] } }, now);
}

/** Empty text removes the label. */
export function renameLabel(attempt: Attempt, id: string, text: string, now = new Date()): Attempt {
  const { history } = attempt;
  const labels = text
    ? history.labels.map((label) => (label.id === id ? { ...label, text } : label))
    : history.labels.filter((label) => label.id !== id);
  return touched({ ...attempt, history: { ...history, labels } }, now);
}

export interface Branch {
  /** The last step of the path that was left. */
  tip: string;
  /** Its own steps, oldest first, after it leaves the open path. */
  steps: string[];
}

/** Paths that were left behind, newest first. */
export function otherBranches(history: History): Branch[] {
  const open = new Set(pathTo(history, history.tip));
  const parents = new Set(history.steps.map((step) => step.parentId));
  return history.steps
    .filter((step) => !parents.has(step.id) && !open.has(step.id))
    .map((step) => ({
      tip: step.id,
      steps: pathTo(history, step.id).filter((id): id is string => id !== null && !open.has(id)),
    }))
    .reverse();
}

// --- Tries ----------------------------------------------------------------------------------------

/** Remembers where the open try is, before moving away from it. */
function parked(attempt: Attempt): Attempt {
  const { current: at, tip } = attempt.history;
  return {
    ...attempt,
    tries: attempt.tries.map((t) => (t.id === attempt.openTry ? { ...t, at, tip } : t)),
  };
}

function nextNames(attempt: Attempt, count: number): string[] {
  const used = new Set(attempt.tries.map((t) => t.name));
  const names: string[] = [];
  for (let i = 0; names.length < count; i++) {
    const letter = i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
    if (!used.has(`Try ${letter}`)) names.push(`Try ${letter}`);
  }
  return names;
}

function openNewTries(attempt: Attempt, names: string[]): Attempt {
  const { current: at } = attempt.history;
  const added = names.map((name) => ({ id: crypto.randomUUID(), name, at, tip: at }));
  const next = parked(attempt);
  return {
    ...next,
    tries: [...next.tries, ...added],
    openTry: added[0]!.id,
    // The new try starts here, so redo doesn't lead into the path before it.
    history: { ...next.history, tip: at },
  };
}

/** Labels this point and opens two tries from it. */
export function tryBothWays(attempt: Attempt, label: string, now = new Date()): Attempt {
  const labeled = labelPoint(attempt, label, attempt.history.current, now);
  return touched(openNewTries(labeled, nextNames(attempt, 2)), now);
}

/** One more try from this point. */
export const addTry = (attempt: Attempt, now = new Date()): Attempt =>
  touched(openNewTries(attempt, nextNames(attempt, attempt.tries.length ? 1 : 2)), now);

export function switchTry(attempt: Attempt, id: string, now = new Date()): Attempt {
  const target = attempt.tries.find((t) => t.id === id);
  if (!target || id === attempt.openTry) return attempt;
  const moved = jumpTo(parked(attempt), target.at, now);
  return touched({ ...moved, openTry: id, history: { ...moved.history, tip: target.tip } }, now);
}

export const renameTry = (attempt: Attempt, id: string, name: string, now = new Date()): Attempt =>
  touched({ ...attempt, tries: attempt.tries.map((t) => (t.id === id ? { ...t, name } : t)) }, now);

/** Takes a try off the list. Its steps stay in the history as a branch. */
export function removeTry(attempt: Attempt, id: string, now = new Date()): Attempt {
  const tries = attempt.tries.filter((t) => t.id !== id);
  if (id !== attempt.openTry) return touched({ ...attempt, tries }, now);
  const { openTry: _, ...rest } = attempt;
  return touched({ ...rest, tries }, now);
}

export function boardOfTry(attempt: Attempt, id: string): BoardState {
  const target = attempt.tries.find((t) => t.id === id);
  return !target || id === attempt.openTry ? attempt.board : boardAt(attempt, target.at);
}

/** A new try with only the people who are placed, and margin labels that name one of them. */
export function cleanCopy(attempt: Attempt, puzzle: Puzzle, now = new Date()): Attempt {
  const { placements, margins } = attempt.board;
  const initials = new Set(
    puzzle.people.filter((p) => placements[p.id]).map((p) => p.initial.toUpperCase()),
  );
  const keep = (labels: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(labels).flatMap(([line, text]) => {
        const kept = text.split(/[\s,]+/).filter((word) => initials.has(word.toUpperCase()));
        return kept.length ? [[line, kept.join(' ')]] : [];
      }),
    );
  const board: BoardState = {
    marks: {},
    placements,
    rules: [],
    lists: { people: {}, counts: {}, custom: [] },
    margins: Object.fromEntries(
      Object.entries(margins).map(([gridId, { rows, columns }]) => [
        gridId,
        { rows: keep(rows), columns: keep(columns) },
      ]),
    ),
  };
  const [letter] = nextNames(attempt, 1);
  // Without tries yet, the board being left needs a name too, or there is no way back to it.
  const named: Attempt = attempt.tries.length
    ? attempt
    : openNewTries(attempt, ['Before the clean copy']);
  const opened = openNewTries(named, [attempt.tries.length ? `${letter} (clean)` : 'Clean copy']);
  return touched(play(opened, board, 'Started a clean copy', now), now);
}

/** A fresh attempt. The old one is kept and can be opened again. */
export function restart(attempt: Attempt, now = new Date()): { old: Attempt; fresh: Attempt } {
  const status = attempt.status === 'finished' ? 'finished' : 'abandoned';
  return {
    old: touched({ ...attempt, status }, now),
    fresh: createAttempt({ id: attempt.puzzleId }, now, attempt.player),
  };
}
