import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Assets } from '../model/assets.ts';
import {
  currentJob,
  keyOfAsk,
  questionsFor,
  type Ask,
  type AskProblem,
  withPlaced,
  type ReadingJob,
} from '../model/pageReading.ts';
import type { Draft } from '../model/draft.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { askAll, applyAnswers, loadJob, saveJob } from './readPage.ts';
import { settings } from './settings.ts';

export interface ReadingState {
  asks: { ask: Ask; answered: boolean; problem?: AskProblem }[];
  busy?: 'asking' | 'drawing';
  resting: boolean;
  /** Answers that aren't on the board yet. */
  unused: number;
  job?: ReadingJob;
  /** Asks everything without an answer. `afresh` forgets the answers there are. */
  start: (afresh: boolean) => void;
  stop: () => void;
  /** Puts the answers on the board. */
  use: () => void;
}

/** Reading the pages of the open board. It goes on while other things are done. */
export function useReading(
  draft: Draft | undefined,
  actions: {
    own: Assets['customObjects'];
    addMissing: (found: Assets) => Promise<void>;
    /** Returns the board after the change. */
    onEdit: (change: (puzzle: Puzzle) => Puzzle) => Draft | undefined;
    onProblem: (text: string) => void;
    /** `complete` is false when something couldn't be read. */
    onDone: (complete: boolean) => void;
  },
): ReadingState {
  const puzzle = draft?.puzzle;
  const [stored, setStored] = useState<ReadingJob>();
  const [work, setWork] = useState<{ puzzleId: string; kind: 'asking' | 'drawing' }>();
  const [resting, setResting] = useState(false);
  const controller = useRef<AbortController>(undefined);
  const latest = useRef({ puzzle, actions });
  useEffect(() => {
    latest.current = { puzzle, actions };
  });

  const puzzleId = puzzle?.id;
  useEffect(() => {
    if (!puzzleId) return;
    let stale = false;
    loadJob(puzzleId).then(
      (job) => !stale && setStored(job),
      () => {},
    );
    return () => {
      stale = true;
      // Answers that arrived are stored. The rest can be asked when this board is open again.
      controller.current?.abort();
      setWork(undefined);
      setStored(undefined);
      setResting(false);
    };
  }, [puzzleId]);

  const draw = useCallback(async (job: ReadingJob) => {
    const { puzzle: before, actions: now } = latest.current;
    if (!before || before.id !== job.puzzleId) return;
    setWork({ puzzleId: before.id, kind: 'drawing' });
    try {
      const result = await applyAnswers(before, job, now.own);
      const isSame = (p: Puzzle | undefined) => p?.id === before.id && p.version === before.version;
      const giveUp = () => {
        // Another board may be open by now, and then it isn't worth a message.
        if (latest.current.puzzle?.id !== before.id) return;
        now.onProblem('You changed the board just now, so nothing was put on it. Try again.');
      };
      if (!isSame(latest.current.puzzle)) return giveUp();
      // Pictures first, so the board never points to one that isn't there.
      await now.addMissing({ customObjects: result.objects, pictures: result.pictures });
      // Saving those takes a moment, so the board can have changed again.
      let isDrawn = false;
      const after = now.onEdit((p) => {
        isDrawn = isSame(p);
        return isDrawn ? result.puzzle : p;
      });
      if (!isDrawn) return giveUp();
      const next = withPlaced(job, result.used, after?.history.current ?? null);
      setStored(next);
      await saveJob(next);
      if (latest.current.puzzle?.id === before.id) now.onDone(true);
    } catch {
      if (latest.current.puzzle?.id === before.id) {
        now.onProblem('The answers couldn’t be put on the board. They are kept, so try again.');
      }
    } finally {
      setWork((w) => (w?.puzzleId === before.id ? undefined : w));
    }
  }, []);

  const history = draft?.history;
  const job = useMemo(
    () => puzzle && currentJob(puzzle, stored, history),
    [puzzle, stored, history],
  );
  const asks = puzzle
    ? questionsFor(puzzle).map((ask) => {
        const key = keyOfAsk(ask);
        return { ask, answered: key in job!.answers, problem: job!.problems[key] };
      })
    : [];

  const start = (afresh: boolean) => {
    if (!puzzle || work) return;
    const from = afresh
      ? { ...job!, answers: {}, problems: {}, used: [], placed: [], applied: [] }
      : job!;
    const missing = questionsFor(puzzle).filter((ask) => !(keyOfAsk(ask) in from.answers));
    const abort = new AbortController();
    controller.current = abort;
    const { version } = puzzle;
    setWork({ puzzleId: puzzle.id, kind: 'asking' });
    setStored({ ...from, problems: {} });
    void askAll(puzzle, { ...from, problems: {} }, missing, settings().model, abort.signal, (p) => {
      if (abort.signal.aborted) return;
      setStored(p.job);
      setResting(p.resting);
    })
      .then(async (done) => {
        if (abort.signal.aborted) return;
        setWork(undefined);
        const complete = Object.keys(done.problems).length === 0;
        // Something drawn in the meantime isn't replaced without asking.
        if (complete && latest.current.puzzle?.version === version) await draw(done);
        else latest.current.actions.onDone(false);
      })
      .catch(() => setWork(undefined));
  };

  return {
    asks,
    job,
    busy: work?.kind,
    resting,
    unused: job ? Object.keys(job.answers).filter((key) => !job.used.includes(key)).length : 0,
    start,
    stop: () => {
      controller.current?.abort();
      setWork(undefined);
      setResting(false);
    },
    use: () => job && void draw(job),
  };
}
