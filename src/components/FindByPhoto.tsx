import { useCallback, useEffect, useRef, useState } from 'react';
import type { Progress } from '../lib/draftStore.ts';
import { isNewCase, markOpened } from '../lib/envelopes.ts';
import { askAboutPhotos } from '../lib/readPage.ts';
import { settings, useSettings } from '../lib/settings.ts';
import type { AttemptState } from '../lib/useAttempt.ts';
import type { LibraryActions } from '../lib/useDraft.ts';
import { findCase, type CaseMatch } from '../model/findCase.ts';
import { puzzleTitle } from '../model/library.ts';
import type { AskProblem } from '../model/pageReading.ts';
import { readText } from '../model/reading.ts';
import { MAX_PAGES } from '../model/tracing.ts';
import { Thumbnail } from './BoardArt.tsx';
import { Badges, Origin } from './Library.tsx';
import { AddPages } from './Photos.tsx';
import { ModelChoice, PROBLEMS } from './ReadPage.tsx';
import { Sheet } from './Sheet.tsx';

/** Page photos by id. They are stored nowhere until a new board is made from them. */
export type Photos = Record<string, string>;

type Step =
  | { at: 'start' | 'looking' }
  | { at: 'found'; matches: CaseMatch[]; progress: Map<string, Progress> }
  /** `noNames`: nothing on the photos could be compared. */
  | { at: 'missing'; noNames: boolean }
  | { at: 'failed'; problem: AskProblem | 'boards' };

const problemText = (problem: AskProblem | 'boards') =>
  problem === 'boards'
    ? 'The boards on this device couldn’t be opened.'
    : problem === 'no-page'
      ? 'The photos couldn’t be prepared.'
      : PROBLEMS[problem];

/** Finds the board that a photographed page belongs to. Making a new one is the last resort. */
export function FindByPhoto(props: {
  openId: string | undefined;
  actions: LibraryActions;
  /** Whose progress to show. */
  player: string;
  marks: Pick<AttemptState, 'settle'>;
  /** `play` when it is a new case. */
  onOpened: (play: boolean) => void;
  /** Shows the list of boards. */
  onBoards: () => void;
  /** Starts a new board from the photos. `answer` is what was read from them, if anything. */
  onImport: (photos: Photos, answer: string | undefined) => Promise<void>;
  onClose: () => void;
}) {
  const { actions, player, openId } = props;
  const { envelopes } = useSettings();
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [photos, setPhotos] = useState<Photos>({});
  const [answer, setAnswer] = useState<string>();
  /** Photos that were left out. */
  const [leftOut, setLeftOut] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const closing = useRef<AbortController>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    closing.current = controller;
    return () => controller.abort();
  }, []);
  const sheet = {
    onClose: props.onClose,
    onShut: useCallback(() => closing.current?.abort(), []),
  };

  /** Asks once, unless the answer is there already. */
  const look = async (pages: Photos, known?: string) => {
    const stop = closing.current?.signal;
    // The box can be closed while the photos are still being prepared.
    if (!stop || stop.aborted) return;
    setStep({ at: 'looking' });
    let text = known;
    if (text === undefined) {
      const result = await askAboutPhotos(pages, settings().model, stop);
      if (stop.aborted) return;
      if ('problem' in result) return setStep({ at: 'failed', problem: result.problem });
      text = result.text;
      setAnswer(text);
    }
    const page = readText(text)!;
    try {
      await props.marks.settle().catch(() => {});
      const { puzzles, progress } = await actions.list(player);
      if (stop.aborted) return;
      const matches = findCase(page, puzzles);
      const noNames = !page.people.some(({ name }) => name);
      setStep(matches.length ? { at: 'found', matches, progress } : { at: 'missing', noNames });
    } catch {
      if (!stop.aborted) setStep({ at: 'failed', problem: 'boards' });
    }
  };

  const run = async (work: () => Promise<void>, failure: string) => {
    setBusy(true);
    setMessage(undefined);
    try {
      await work();
    } catch {
      setMessage(failure);
      setBusy(false);
    }
  };

  const lastResort = (
    <>
      <button className="button primary px-4" disabled={busy} onClick={props.onBoards}>
        Look in Boards
      </button>
      <button
        className="button px-4"
        disabled={busy}
        onClick={() =>
          void run(
            () => props.onImport(photos, answer),
            'A new board couldn’t be started. The photos are still here, so try again.',
          )
        }
      >
        Use a photo anyway
      </button>
    </>
  );
  const notes = (
    <>
      {leftOut && <p className="text-(--problem)">{leftOut}</p>}
      {message && (
        <p role="status" className="text-(--problem)">
          {message}
        </p>
      )}
    </>
  );

  if (step.at === 'found') {
    const { matches, progress } = step;
    const isUnsure = matches.every(({ sure }) => !sure);
    return (
      <Sheet title={isUnsure ? 'This may be it' : 'Found it'} {...sheet}>
        {matches.length > 1 && <p>Several boards fit. The best is first.</p>}
        {isUnsure && (
          <p>The title and the case number are the same, but the people on the page differ.</p>
        )}
        <ul className="flex flex-col gap-3">
          {matches.map(({ puzzle, sure }, i) => {
            const isNew =
              envelopes && puzzle.id !== openId && isNewCase(puzzle, progress.has(puzzle.id));
            const open = async () => {
              await actions.open(puzzle.id);
              if (isNew) markOpened('envelopes', puzzle.id);
              props.onOpened(isNew);
            };
            return (
              <li key={puzzle.id} className="library-card">
                <div className="library-open">
                  <Thumbnail grid={puzzle.grids[0]!} className="library-picture" />
                  <span className="min-w-0 flex-1">
                    {!sure && !isUnsure && (
                      <span className="block text-sm text-(--text-muted)">This may be it</span>
                    )}
                    <span className="library-title">{puzzleTitle(puzzle)}</span>
                    <Origin source={puzzle.source} />
                    <Badges
                      puzzle={puzzle}
                      isSealed={isNew}
                      isOpen={puzzle.id === openId}
                      progress={progress.get(puzzle.id)}
                    />
                    {puzzle.archived && (
                      <span className="block pt-1 text-sm text-(--text-muted)">In the archive</span>
                    )}
                  </span>
                </div>
                <button
                  className={`button m-3 mt-0 px-4 ${i === 0 ? 'primary' : ''}`}
                  aria-label={`Open it: ${puzzleTitle(puzzle)}`}
                  disabled={busy}
                  onClick={() => void run(open, 'That board couldn’t be opened.')}
                >
                  Open it
                </button>
              </li>
            );
          })}
        </ul>
        {matches.some(({ puzzle }) => puzzle.source.book) && (
          <p className="text-sm text-(--text-muted)">
            The page doesn’t say which book it is from, so check the book.
          </p>
        )}
        {notes}
        <button
          className="button px-4"
          disabled={busy}
          onClick={() => {
            setMessage(undefined);
            setStep({ at: 'missing', noNames: false });
          }}
        >
          None of these
        </button>
      </Sheet>
    );
  }

  if (step.at === 'missing') {
    return (
      <Sheet title="Are you sure?" {...sheet}>
        {step.noNames && (
          <p>No names were found on the photo. The cards with the people have to be on it.</p>
        )}
        <p>
          <b>This case is probably in Boards all the same,</b> checked and ready to play. Search
          there for its title or case number first.
        </p>
        <p className="text-sm text-(--text-muted)">
          A photo always starts a separate new board, and what is read from it needs looking over.
        </p>
        {notes}
        {lastResort}
      </Sheet>
    );
  }

  if (step.at === 'failed') {
    const { problem } = step;
    return (
      <Sheet title="Couldn’t look" {...sheet}>
        <p role="status" className="text-(--problem)">
          {problemText(problem)}
        </p>
        {(problem === 'daily-limit' || problem === 'model' || problem === 'busy') && (
          <ModelChoice disabled={busy} />
        )}
        <button className="button px-4" disabled={busy} onClick={() => void look(photos, answer)}>
          Try again{answer === undefined && ' (1 request)'}
        </button>
        <p>
          <b>This case is probably in Boards already.</b> Searching there for its title or case
          number always works. A photo starts a separate new board that needs looking over.
        </p>
        {notes}
        {lastResort}
      </Sheet>
    );
  }

  return (
    <Sheet title="Find by photo" {...sheet}>
      {step.at === 'looking' ? (
        <>
          <p role="status">Looking for this case in your boards…</p>
          <p className="text-sm text-(--text-muted)">
            This often takes up to a minute. Closing this box stops it.
          </p>
          {notes}
        </>
      ) : (
        <>
          <p>
            Take a photo of the page, and the app looks for the same case in Boards. The cards with
            the people have to be on it. If they are on another page, choose both photos together.
          </p>
          <p className="text-sm text-(--text-muted)">
            The photos go to Google Gemini, which reads the names. On the free plan, Google may use
            them to improve its products. Looking takes one of the free daily requests.
          </p>
          <AddPages
            label="Take or choose photos"
            primary
            room={MAX_PAGES}
            onAdd={(pages, left) => {
              setPhotos(pages);
              setLeftOut(left);
              // Not waited for, because the button only prepares the photos.
              void look(pages);
            }}
          />
        </>
      )}
    </Sheet>
  );
}
