import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  commit,
  commitPuzzle,
  createDraft,
  currentGrid,
  redo,
  undo,
  type Draft,
} from '../model/draft.ts';
import { createHistory } from '../model/history.ts';
import { copyPuzzle, resolveImport, type ImportPlan, type OnDifferent } from '../model/library.ts';
import type { Grid, Puzzle } from '../model/puzzle.ts';
import {
  createSaver,
  deleteBoard,
  listPlayed,
  listProgress,
  listPuzzles,
  loadBoard,
  loadLastBoard,
  saveBoards,
  saveImported,
  setOpenBoard,
  viewOf,
  listMarks,
  type Progress,
  type View,
} from './draftStore.ts';
import type { BoardState } from '../model/attempt.ts';

export type SaveState = 'saving' | 'saved' | 'failed';

/** What the library screen can do. Each one throws if the change couldn't be saved. */
export interface LibraryActions {
  /** Progress, dates and marks are the ones of this player. */
  list: (player: string) => Promise<{
    puzzles: Puzzle[];
    damaged: number;
    progress: Map<string, Progress>;
    /** When each board was last played, by puzzle id. */
    played: Map<string, string>;
    /** The marks to show on the pictures, by puzzle id. */
    marks: Map<string, BoardState>;
  }>;
  open: (id: string) => Promise<void>;
  /** A blank board is saved with its first change, so unused ones don't pile up. */
  create: (
    rows: number,
    columns: number,
    /** Stores what belongs to the new board before it is shown. If this fails, there is no new board. */
    prepare?: (puzzle: Puzzle) => Promise<void>,
  ) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  setArchived: (id: string, archived: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Replacing a board is a step in its history, so undo brings the old one back. */
  addImported: (plan: ImportPlan, onDifferent: OnDifferent) => Promise<void>;
  /** Waits until the open board is saved. */
  settle: () => Promise<void>;
}

/** The board being built: loaded from this device, and saved back after every step. */
export function useDraft(onProblem: (text: string) => void) {
  const [draft, setDraft] = useState<Draft>();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [damaged, setDamaged] = useState(false);
  /** False when this device's storage can't be opened. Then there is no library either. */
  const [canSave, setCanSave] = useState(false);
  const canSaveRef = useRef(false);
  const latest = useRef<Draft>(undefined);
  /** A new board that nothing has been drawn on, so it isn't saved yet. */
  const blankId = useRef<string>(undefined);
  /** The stored version that the board on screen came from. */
  const view = useRef<View>({ mark: '' });
  const report = useRef(onProblem);
  const refreshRef = useRef<(id: string) => void>(() => {});
  const saverRef = useRef<ReturnType<typeof createSaver<{ draft: Draft; view: View }>>>(undefined);
  saverRef.current ??= createSaver(
    (item) => saveBoards([item.draft], item.draft.puzzle.id, item.view),
    (item) => item.draft.puzzle.id,
    setSaveState,
    (item) => {
      report.current(
        'This board had just changed somewhere else, so your last change wasn’t kept.',
      );
      refreshRef.current(item.draft.puzzle.id);
    },
  );
  const saver = saverRef.current;

  const show = useCallback((next: Draft) => {
    latest.current = next;
    view.current = viewOf(next);
    setDraft(next);
  }, []);
  const showBlank = useCallback(
    (blank: Draft = createDraft()) => {
      blankId.current = blank.puzzle.id;
      show(blank);
    },
    [show],
  );

  useEffect(() => {
    let stale = false;
    loadLastBoard().then(
      (result) => {
        if (stale) return;
        setDamaged(result.damaged);
        canSaveRef.current = true;
        setCanSave(true);
        if (result.draft) show(result.draft);
        else showBlank();
      },
      () => {
        if (stale) return;
        setSaveState('failed');
        showBlank();
      },
    );
    return () => {
      stale = true;
    };
  }, [show, showBlank]);

  /** Returns the board as it is after the change. */
  const update = useCallback(
    (change: (draft: Draft) => Draft) => {
      const before = latest.current;
      if (!before) return undefined;
      const after = change(before);
      if (after === before) return after;
      latest.current = after;
      setDraft(after);
      if (!canSaveRef.current) return after;
      blankId.current = undefined;
      void saver.save({ draft: after, view: view.current });
      // Asks the browser not to clear the boards when space runs low. Some browsers ignore it.
      void navigator.storage?.persist?.().catch(() => {});
      return after;
    },
    [saver],
  );

  /** Shows the open board as it is stored now, if it's one of these. */
  const refresh = useCallback(
    async (ids: string[]) => {
      const id = latest.current?.puzzle.id;
      if (!id || !ids.includes(id) || id === blankId.current) return;
      // Something drawn while it loads must not disappear from the screen, so then it loads again.
      let found: Draft | undefined;
      let unreadable: number | boolean;
      let before: Draft | undefined;
      do {
        await saver.settled();
        before = latest.current;
        ({ draft: found, damaged: unreadable } = await loadBoard(id));
        if (latest.current?.puzzle.id !== id) return;
      } while (latest.current !== before);
      if (found) return show(found);
      if (unreadable) return;
      const { draft: next } = await loadLastBoard();
      if (latest.current?.puzzle.id !== id) return;
      report.current('The open board was deleted on another device or in another tab.');
      if (next) show(next);
      else showBlank();
    },
    [saver, show, showBlank],
  );
  useEffect(() => {
    report.current = onProblem;
    refreshRef.current = (id) => void refresh([id]).catch(() => {});
  });

  const library = useMemo((): LibraryActions => {
    // Leaving a board that isn't saved would lose it.
    const settle = async () => {
      if (!(await saver.settled())) throw new Error('The open board could not be saved');
    };
    const load = async (id: string) => {
      const { draft: found } = await loadBoard(id);
      if (!found) throw new Error('The board could not be read');
      return found;
    };
    return {
      settle,
      async list(player) {
        await saver.settled();
        return {
          ...(await listPuzzles()),
          progress: await listProgress(player),
          played: await listPlayed(player),
          marks: await listMarks(player),
        };
      },
      async open(id) {
        await settle();
        if (latest.current?.puzzle.id === id) return;
        const next = await load(id);
        await setOpenBoard(id);
        show(next);
      },
      async create(rows, columns, prepare) {
        await settle();
        const blank = createDraft(rows, columns);
        await prepare?.(blank.puzzle);
        showBlank(blank);
      },
      async duplicate(id) {
        await settle();
        const { puzzle } = await load(id);
        await saveBoards([{ puzzle: copyPuzzle(puzzle), history: createHistory() }]);
      },
      async setArchived(id, archived) {
        await settle();
        const found = await load(id);
        const next = {
          ...found,
          puzzle: { ...found.puzzle, archived, version: found.puzzle.version + 1 },
        };
        await saveBoards([next], undefined, viewOf(found));
        await refresh([id]);
      },
      async remove(id) {
        await settle();
        await deleteBoard(id);
        if (latest.current?.puzzle.id !== id) return;
        const { draft: next } = await loadLastBoard();
        if (next) show(next);
        else showBlank();
      },
      async addImported(plan, onDifferent) {
        await settle();
        const { drafts, replacements, attempts } = resolveImport(plan, onDifferent);
        for (const puzzle of replacements) {
          const mine = await load(puzzle.id);
          const { createdAt, archived } = mine.puzzle;
          drafts.push(commitPuzzle(mine, { ...puzzle, createdAt, archived }));
        }
        await saveImported(drafts, attempts);
        await refresh(drafts.map((d) => d.puzzle.id));
      },
    };
  }, [saver, show, showBlank, refresh]);

  /** Saves a blank board once it has marks, which would be lost without it. */
  const keepBoard = useCallback(() => {
    const now = latest.current;
    if (!canSaveRef.current || !now || now.puzzle.id !== blankId.current) return;
    blankId.current = undefined;
    void saver.save({ draft: now, view: view.current });
  }, [saver]);

  return {
    keepBoard,
    refresh,
    draft,
    saveState,
    damaged,
    canSave,
    library,
    edit: useCallback(
      (change: (grid: Grid) => Grid, gridId?: string) =>
        update((d) => commit(d, change(currentGrid(d, gridId)))),
      [update],
    ),
    editPuzzle: useCallback(
      (change: (puzzle: Puzzle) => Puzzle) => update((d) => commitPuzzle(d, change(d.puzzle))),
      [update],
    ),
    undo: useCallback(() => update((d) => undo(d)), [update]),
    redo: useCallback(() => update((d) => redo(d)), [update]),
  };
}
