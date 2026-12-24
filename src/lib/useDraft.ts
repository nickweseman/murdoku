import { useCallback, useEffect, useRef, useState } from 'react';
import { commit, createDraft, currentGrid, redo, undo, type Draft } from '../model/draft.ts';
import type { Grid } from '../model/puzzle.ts';
import { createSaver, loadDraft, saveDraft } from './draftStore.ts';

export type SaveState = 'saving' | 'saved' | 'failed';

/** The board being built: loaded from this device, and saved back after every step. */
export function useDraft() {
  const [draft, setDraft] = useState<Draft>();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [damaged, setDamaged] = useState(false);
  // If the saved board couldn't be read, saving a new one would overwrite it.
  const canSave = useRef(false);
  const latest = useRef<Draft>(undefined);
  const save = useRef<(draft: Draft) => Promise<void>>(undefined);
  save.current ??= createSaver(saveDraft, setSaveState);

  useEffect(() => {
    let stale = false;
    const start = (loaded: Draft) => {
      if (stale) return;
      latest.current = loaded;
      setDraft(loaded);
    };
    loadDraft().then(
      (result) => {
        if (!stale) setDamaged(result.damaged);
        canSave.current = true;
        start(result.draft ?? createDraft());
      },
      () => {
        if (!stale) setSaveState('failed');
        start(createDraft());
      },
    );
    return () => {
      stale = true;
    };
  }, []);

  const update = useCallback((change: (draft: Draft) => Draft) => {
    const before = latest.current;
    if (!before) return;
    const after = change(before);
    if (after === before) return;
    latest.current = after;
    setDraft(after);
    if (canSave.current) void save.current!(after);
  }, []);

  return {
    draft,
    saveState,
    damaged,
    edit: useCallback(
      (change: (grid: Grid) => Grid) => update((d) => commit(d, change(currentGrid(d)))),
      [update],
    ),
    undo: useCallback(() => update((d) => undo(d)), [update]),
    redo: useCallback(() => update((d) => redo(d)), [update]),
  };
}
