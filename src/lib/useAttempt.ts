import { useCallback, useEffect, useRef, useState } from 'react';
import { createAttempt, type Attempt } from '../model/attempt.ts';
import { annotate, restart } from '../model/session.ts';
import { createSaver, loadAttempts, saveAttempts, viewOf, type View } from './draftStore.ts';

export interface AttemptState {
  /** Undefined while it loads. */
  attempt?: Attempt;
  /** Goes up when the attempt was replaced by one with another history. */
  replaced: number;
  /** Other attempts at the same puzzle, the latest first. */
  earlier: Attempt[];
  change: (
    change: (attempt: Attempt) => Attempt,
    forAttempt?: { id: string; replaced: number },
  ) => void;
  /** Time played on one attempt, which may have been put aside since. */
  keepTime: (id: string, seconds: number) => void;
  startOver: () => void;
  reopen: (id: string) => void;
  /** Waits until the marks are saved. Throws if they can't be. */
  settle: () => Promise<void>;
  /** Reads the marks again after an import. */
  reload: () => void;
}

interface Shown {
  puzzleId: string;
  player: string;
  attempt: Attempt;
  earlier: Attempt[];
  /** Blank because the player asked for it, so an older finished one mustn't take its place. */
  startedOver?: boolean;
}

/** Nothing was ever done in it, so it isn't saved. */
const untouched = (attempt: Attempt) => attempt.updatedAt === attempt.createdAt;

/** One player's marks on the open puzzle, saved on this device after every change. */
export function useAttempt(
  puzzleId: string | undefined,
  player: string,
  canSave: boolean,
  onProblem: (text: string) => void,
  /** Called before marks are saved, so that their board is saved too. */
  keepBoard: () => void,
): AttemptState {
  const [reloads, setReloads] = useState(0);
  const [state, setState] = useState<Shown>();
  const latest = useRef(state);
  const report = useRef(onProblem);
  useEffect(() => {
    report.current = onProblem;
  });
  const [replaced, setReplaced] = useState(0);
  const replacedRef = useRef(0);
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
    const isSame = (shown: Shown | undefined) =>
      shown?.puzzleId === puzzleId && shown.player === player;
    const begin = (attempts: Attempt[]) => {
      if (stale) return;
      views.current = new Map(attempts.map((attempt) => [attempt.id, viewOf(attempt)]));
      // What was on screen counts only for the same player on the same board.
      const before = isSame(latest.current) ? latest.current : undefined;
      const blank = before && untouched(before.attempt) ? before : undefined;
      const newest = attempts.find((attempt) => attempt.status !== 'abandoned');
      const open =
        blank?.startedOver && newest && newest.updatedAt < blank.attempt.createdAt
          ? undefined
          : newest;
      const steps = new Set(open?.history.steps.map((step) => step.id));
      if (before?.attempt.history.steps.some((step) => !steps.has(step.id))) {
        replacedRef.current += 1;
        setReplaced(replacedRef.current);
        if (open && open.id !== before.attempt.id) {
          report.current(
            'Newer marks for this board came from another device. The ones you had here are under earlier attempts.',
          );
        }
      }
      show({
        puzzleId,
        player,
        // A blank attempt is saved with its first mark.
        attempt:
          open ??
          // Keep the same blank one when there is still nothing to show.
          blank?.attempt ??
          createAttempt({ id: puzzleId }, undefined, player),
        earlier: attempts.filter((attempt) => attempt !== open),
        startedOver: !open && blank?.startedOver,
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
        return loadAttempts(puzzleId, player);
      })
      .then(
        ({ attempts, damaged }) => {
          // Something marked while it loaded must not disappear from the screen.
          if (!stale && isSame(shown) && latest.current !== shown) {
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
  }, [puzzleId, player, canSave, saver, show, reloads]);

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
    (work: (attempt: Attempt) => Attempt, forAttempt?: { id: string; replaced: number }) => {
      const now = latest.current;
      if (!now) return;
      if (
        forAttempt &&
        (now.attempt.id !== forAttempt.id || replacedRef.current !== forAttempt.replaced)
      ) {
        return;
      }
      const attempt = work(now.attempt);
      if (attempt === now.attempt) return;
      show({ ...now, attempt });
      save(attempt);
    },
    [save, show],
  );

  const keepTime = useCallback(
    (id: string, seconds: number) => {
      const now = latest.current;
      const played = now && [now.attempt, ...now.earlier].find((attempt) => attempt.id === id);
      // Another device may have added time.
      if (!played || seconds <= played.elapsedSeconds) return;
      const timed = { ...played, elapsedSeconds: seconds };
      if (played !== now.attempt) {
        // Its date stays, or it would come before the attempt that is open.
        show({ ...now, earlier: now.earlier.map((item) => (item === played ? timed : item)) });
        save(timed);
      } else if (untouched(played)) {
        // Saved with the first mark.
        show({ ...now, attempt: timed });
      } else change((attempt) => annotate(attempt, { elapsedSeconds: seconds }));
    },
    [change, save, show],
  );

  /** Puts the open attempt with the earlier ones, unless nothing was ever done in it. */
  const setAside = useCallback(
    (next: (old: Attempt[]) => Attempt, startedOver: boolean) => {
      const now = latest.current;
      if (!now) return;
      // It keeps its time, so the attempt that opens next is always the latest.
      const old = { ...restart(now.attempt).old, updatedAt: now.attempt.updatedAt };
      const used = !untouched(now.attempt);
      const others = used ? [old, ...now.earlier] : now.earlier;
      const attempt = next(others);
      show({
        ...now,
        attempt,
        earlier: others.filter((item) => item.id !== attempt.id),
        startedOver,
      });
      const changed = [...(used ? [old] : []), ...(untouched(attempt) ? [] : [attempt])];
      if (changed.length) save(...changed);
    },
    [save, show],
  );

  const current = state?.puzzleId === puzzleId && state?.player === player ? state : undefined;
  return {
    attempt: current?.attempt,
    earlier: current?.earlier ?? [],
    replaced,
    change,
    keepTime,
    settle: useCallback(async () => {
      if (!(await saver.settled())) throw new Error('The marks could not be saved');
    }, [saver]),
    reload: useCallback(() => setReloads((n) => n + 1), []),
    startOver: useCallback(
      () =>
        setAside(() => {
          const { puzzleId: id, player: whose } = latest.current!;
          return createAttempt({ id }, undefined, whose);
        }, true),
      [setAside],
    ),
    reopen: useCallback(
      (id: string) =>
        setAside((others) => {
          const found = others.find((attempt) => attempt.id === id)!;
          const status = found.status === 'abandoned' ? 'in-progress' : found.status;
          return { ...found, status, updatedAt: new Date().toISOString() };
        }, false),
      [setAside],
    ),
  };
}
