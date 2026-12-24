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
import { copyPuzzle, type ImportPlan } from '../model/library.ts';
import type { Grid, Puzzle } from '../model/puzzle.ts';
import {
  createSaver,
  deleteBoard,
  listProgress,
  listPuzzles,
  loadBoard,
  loadLastBoard,
  saveBoards,
  setOpenBoard,
  type Progress,
} from './draftStore.ts';

export type SaveState = 'saving' | 'saved' | 'failed';

/** What the library screen can do. Each one throws if the change couldn't be saved. */
export interface LibraryActions {
  list: () => Promise<{
    puzzles: Puzzle[];
    damaged: number;
    progress: Map<string, Progress>;
  }>;
  open: (id: string) => Promise<void>;
  /** A blank board is saved with its first change, so unused ones don't pile up. */
  create: (rows: number, columns: number) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  setArchived: (id: string, archived: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Replacing a board is a step in its history, so undo brings the old one back. */
  addImported: (plan: ImportPlan, onDifferent: 'keep-both' | 'replace') => Promise<void>;
}

/** The board being built: loaded from this device, and saved back after every step. */
export function useDraft() {
  const [draft, setDraft] = useState<Draft>();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [damaged, setDamaged] = useState(false);
  /** False when this device's storage can't be opened. Then there is no library either. */
  const [canSave, setCanSave] = useState(false);
  const canSaveRef = useRef(false);
  const latest = useRef<Draft>(undefined);
  const saverRef = useRef<ReturnType<typeof createSaver<Draft>>>(undefined);
  saverRef.current ??= createSaver(
    (d) => saveBoards([d], d.puzzle.id),
    (d) => d.puzzle.id,
    setSaveState,
  );
  const saver = saverRef.current;

  const show = useCallback((next: Draft) => {
    latest.current = next;
    setDraft(next);
  }, []);

  useEffect(() => {
    let stale = false;
    loadLastBoard().then(
      (result) => {
        if (stale) return;
        setDamaged(result.damaged);
        canSaveRef.current = true;
        setCanSave(true);
        show(result.draft ?? createDraft());
      },
      () => {
        if (stale) return;
        setSaveState('failed');
        show(createDraft());
      },
    );
    return () => {
      stale = true;
    };
  }, [show]);

  const update = useCallback(
    (change: (draft: Draft) => Draft) => {
      const before = latest.current;
      if (!before) return;
      const after = change(before);
      if (after === before) return;
      show(after);
      if (!canSaveRef.current) return;
      void saver.save(after);
      // Asks the browser not to clear the boards when space runs low. Some browsers ignore it.
      void navigator.storage?.persist?.().catch(() => {});
    },
    [saver, show],
  );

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
      async list() {
        await saver.settled();
        return { ...(await listPuzzles()), progress: await listProgress() };
      },
      async open(id) {
        await settle();
        if (latest.current?.puzzle.id === id) return;
        const next = await load(id);
        await setOpenBoard(id);
        show(next);
      },
      async create(rows, columns) {
        await settle();
        show(createDraft(rows, columns));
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
        await saveBoards([next]);
        if (latest.current?.puzzle.id === id) show(next);
      },
      async remove(id) {
        await settle();
        await deleteBoard(id);
        if (latest.current?.puzzle.id === id) show((await loadLastBoard()).draft ?? createDraft());
      },
      async addImported(plan, onDifferent) {
        await settle();
        const drafts = plan.added.map((puzzle) => ({ puzzle, history: createHistory() }));
        for (const puzzle of plan.different) {
          if (onDifferent === 'keep-both') {
            drafts.push({ puzzle: copyPuzzle(puzzle), history: createHistory() });
          } else {
            const mine = await load(puzzle.id);
            const { createdAt, archived } = mine.puzzle;
            drafts.push(commitPuzzle(mine, { ...puzzle, createdAt, archived }));
          }
        }
        await saveBoards(drafts);
        const replaced = drafts.find((d) => d.puzzle.id === latest.current?.puzzle.id);
        if (replaced) show(replaced);
      },
    };
  }, [saver, show]);

  return {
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
