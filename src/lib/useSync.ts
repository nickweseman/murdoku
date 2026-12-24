import { useCallback, useEffect, useRef, useState } from 'react';
import { onSaved } from './draftStore.ts';
import { createSync, type Choice, type Question } from './sync.ts';
import { createApi, SyncError, type SyncProblem } from './syncApi.ts';

/** Long enough to gather a few strokes, short enough to be done before the phone is put away. */
const AFTER_CHANGE_MS = 3000;
const WHILE_OPEN_MS = 30_000;

export interface SyncState {
  state: 'starting' | 'syncing' | 'synced' | Exclude<SyncProblem, 'refused'>;
  /** Changes that are only on this device. */
  waiting: number;
  /** Boards or marks that can't be sent, or that this version of the app can't read. */
  failed: number;
  questions: Question[];
}

/** One sync at a time, across all tabs. */
const alone = <T>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('murdoku-sync', work) as Promise<T>) : work();

/**
 * Keeps this device and the server the same: shortly after a change, when the app is opened or
 * returned to, and now and then while it stays open.
 */
export function useSync(
  enabled: boolean,
  /** Records that are different in storage now, because of a sync or another tab. */
  onChanged: (keys: string[]) => void,
): SyncState & {
  /** False if the question was already answered in another tab. */
  answer: (question: Question, choice: Choice) => Promise<boolean>;
} {
  const [state, setState] = useState<SyncState>({
    state: 'starting',
    waiting: 0,
    failed: 0,
    questions: [],
  });
  const syncRef = useRef<ReturnType<typeof createSync>>(undefined);
  syncRef.current ??= createSync(createApi(), __BUILD_SHA__);
  const sync = syncRef.current;
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  const tabs = useRef<BroadcastChannel>(undefined);
  const failed = useRef(new Set<string>());
  const running = useRef(false);
  const again = useRef(false);

  const announce = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    changed.current(keys);
    tabs.current?.postMessage(keys);
  }, []);

  const run = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    do {
      again.current = false;
      let next: SyncState['state'] = 'synced';
      try {
        await alone(() => sync.run());
        failed.current.clear();
      } catch (error) {
        const problem = error instanceof SyncError ? error.problem : 'trouble';
        next = problem === 'refused' ? 'trouble' : problem;
        if (!(error instanceof SyncError)) console.error('Sync failed', error);
      }
      const result = sync.takeResult();
      for (const key of result.failed) failed.current.add(key);
      announce(result.changed);
      const waiting = await sync.waiting().catch(() => 0);
      setState({ state: next, waiting, failed: failed.current.size, questions: sync.questions() });
    } while (again.current);
    running.current = false;
  }, [sync, announce]);

  useEffect(() => {
    if (!enabled) return;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const now = () => {
      clearTimeout(soon);
      soon = undefined;
      void run();
    };
    tabs.current =
      typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('murdoku');
    if (tabs.current) {
      tabs.current.onmessage = ({ data }: MessageEvent<string[]>) => {
        changed.current(data);
        const before = sync.questions().length;
        if (before === 0) return;
        const update = () => {
          const questions = sync.questions();
          if (questions.length !== before) setState((old) => ({ ...old, questions }));
        };
        void sync.tidy().then(update, () => {});
      };
    }
    const stop = onSaved((keys) => {
      tabs.current?.postMessage(keys);
      setState((old) => (old.state === 'synced' ? { ...old, state: 'syncing' } : old));
      // A steady stream of changes doesn't put it off.
      soon ??= setTimeout(now, AFTER_CHANGE_MS);
    });
    const onVisible = () => {
      // Leaving: send what is waiting while there is still time. Coming back: look for news.
      if (document.visibilityState === 'visible' || soon !== undefined) now();
    };
    const regularly = setInterval(() => {
      if (document.visibilityState === 'visible') now();
    }, WHILE_OPEN_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', now);
    now();
    return () => {
      clearTimeout(soon);
      clearInterval(regularly);
      stop();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', now);
      tabs.current?.close();
      tabs.current = undefined;
    };
  }, [enabled, run, sync]);

  const answer = useCallback(
    async (question: Question, choice: Choice) => {
      const keys = await alone(() => sync.answer(question, choice));
      setState((old) => ({ ...old, questions: sync.questions() }));
      if (keys) announce(keys);
      void run();
      return keys !== undefined;
    },
    [sync, announce, run],
  );

  return { ...state, answer };
}
