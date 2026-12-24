import { useCallback, useEffect, useRef, useState } from 'react';
import { createAttempt, type Attempt } from '../model/attempt.ts';
import { restart } from '../model/session.ts';
import { createSaver, loadAttempts, saveAttempts, viewOf, type View } from './draftStore.ts';

export interface AttemptState {
  /** Undefined while it loads. */
  attempt?: Attempt;
  /** Goes up when the attempt was replaced by one with another history. */
  replaced: number;
  /** Other attempts at the same puzzle, the latest first. */
  earlier: Attempt[];
  change: (change: (attempt: Attempt) => Attempt) => void;
  startOver: () => void;
  reopen: (id: string) => void;
  /** Waits until the marks are saved. Throws if they can't be. */
  settle: () => Promise<void>;
  /** Reads the marks again after an import. */
  reload: () => void;
}

/** The player's marks on the open puzzle, saved on this device after every change. */
export function useAttempt(
  puzzleId: string | undefined,
  canSave: boolean,
  onProblem: (text: string) => void,
  /** Called before marks are saved, so that their board is saved too. */
  keepBoard: () => void,
): AttemptState {
  const [reloads, setReloads] = useState(0);
  const [state, setState] = useState<{ puzzleId: string; attempt: Attempt; earlier: Attempt[] }>();
  const latest = useRef(state);
  const report = useRef(onProblem);
  useEffect(() => {
    report.current = onProblem;
  });
  const [replaced, setReplaced] = useState(0);
  /** The stored version that each attempt here came from. */
  const views = useRef(new Map<string, View>());
  const saverRef =
    useRef<ReturnType<typeof createSaver<{ attempt: Attempt; view: View }>>>(undefined);
  saverRef.current ??= createSaver(
    ({ attempt, view }) => saveAttempts([attempt], view),
    ({ attempt }) => attempt.id,
    (status) => {
      if (status === 'failed') report.current('Your marks aren’t being saved on this device.');
    },
    () => {
      report.current('These marks had just changed somewhere else, so your last one wasn’t kept.');
      setReloads((n) => n + 1);
    },
  );
  const saver = saverRef.current;

  const show = useCallback((next: typeof state) => {
    latest.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!puzzleId) return;
    let stale = false;
    const begin = (attempts: Attempt[]) => {
      if (stale) return;
      views.current = new Map(attempts.map((attempt) => [attempt.id, viewOf(attempt)]));
      const open = attempts.find((attempt) => attempt.status !== 'abandoned');
      const before = latest.current;
      const steps = new Set(open?.history.steps.map((step) => step.id));
      if (
        before?.puzzleId === puzzleId &&
        before.attempt.history.steps.some((step) => !steps.has(step.id))
      ) {
        setReplaced((n) => n + 1);
        if (open && open.id !== before.attempt.id) {
          report.current(
            'Newer marks for this board came from another device. The ones you had here are under earlier attempts.',
          );
        }
      }
      show({
        puzzleId,
        // A blank attempt is saved with its first mark.
        attempt:
          open ??
          // Keep the same blank one when there is still nothing to show.
          (before?.puzzleId === puzzleId && before.attempt.updatedAt === before.attempt.createdAt
            ? before.attempt
            : createAttempt({ id: puzzleId })),
        earlier: attempts.filter((attempt) => attempt !== open),
      });
    };
    if (!canSave) {
      begin([]);
      return;
    }
    let shown: typeof state;
    saver
      .settled()
      .then(() => {
        shown = latest.current;
        return loadAttempts(puzzleId);
      })
      .then(
        ({ attempts, damaged }) => {
          // Something marked while it loaded must not disappear from the screen.
          if (!stale && shown?.puzzleId === puzzleId && latest.current !== shown) {
            setReloads((n) => n + 1);
            return;
          }
          begin(attempts);
          if (damaged && !stale) {
            report.current('Some marks on this board couldn’t be read. They were kept.');
          }
        },
        () => begin([]),
      );
    return () => {
      stale = true;
    };
  }, [puzzleId, canSave, saver, show, reloads]);

  const save = useCallback(
    (...attempts: Attempt[]) => {
      if (!canSave) return;
      keepBoard();
      for (const attempt of attempts) {
        const view = views.current.get(attempt.id) ?? { mark: '' };
        views.current.set(attempt.id, view);
        void saver.save({ attempt, view });
      }
    },
    [canSave, saver, keepBoard],
  );

  const change = useCallback(
    (work: (attempt: Attempt) => Attempt) => {
      const now = latest.current;
      if (!now) return;
      const attempt = work(now.attempt);
      if (attempt === now.attempt) return;
      show({ ...now, attempt });
      save(attempt);
    },
    [save, show],
  );

  /** Puts the open attempt with the earlier ones, unless nothing was ever done in it. */
  const setAside = useCallback(
    (next: (old: Attempt[]) => Attempt) => {
      const now = latest.current;
      if (!now) return;
      // It keeps its time, so the attempt that opens next is always the latest.
      const old = { ...restart(now.attempt).old, updatedAt: now.attempt.updatedAt };
      const used = now.attempt.updatedAt !== now.attempt.createdAt;
      const others = used ? [old, ...now.earlier] : now.earlier;
      const attempt = next(others);
      show({
        ...now,
        attempt,
        earlier: others.filter((item) => item.id !== attempt.id),
      });
      save(...(used ? [old] : []), attempt);
    },
    [save, show],
  );

  const current = state?.puzzleId === puzzleId ? state : undefined;
  return {
    attempt: current?.attempt,
    earlier: current?.earlier ?? [],
    replaced,
    change,
    settle: useCallback(async () => {
      if (!(await saver.settled())) throw new Error('The marks could not be saved');
    }, [saver]),
    reload: useCallback(() => setReloads((n) => n + 1), []),
    startOver: useCallback(
      () => setAside(() => createAttempt({ id: latest.current!.puzzleId })),
      [setAside],
    ),
    reopen: useCallback(
      (id: string) =>
        setAside((others) => {
          const found = others.find((attempt) => attempt.id === id)!;
          const status = found.status === 'abandoned' ? 'in-progress' : found.status;
          return { ...found, status, updatedAt: new Date().toISOString() };
        }),
      [setAside],
    ),
  };
}
