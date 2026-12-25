import type { ReadingState } from '../lib/useReading.ts';
import { changeSettings, useSettings } from '../lib/settings.ts';
import { gridTitle } from '../model/grids.ts';
import type { Ask, AskProblem } from '../model/pageReading.ts';
import { readableGrids, wouldReplace } from '../model/pageReading.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { READING_MODELS } from '../model/reading.ts';
import { Sheet } from './Sheet.tsx';

export const PROBLEMS: Record<AskProblem, string> = {
  'daily-limit':
    'Today’s free requests for this model are used up. They start again at midnight Pacific time. You can also choose another model.',
  busy: 'Google’s model is busy, or it was asked too much in one minute. Try again in a few minutes.',
  key: 'Google didn’t accept the app’s key. Check GEMINI_API_KEY in Cloudflare.',
  model: 'Google doesn’t offer this model any more. Choose another one.',
  unreadable: 'The answer made no sense. Trying again often helps.',
  offline: 'There was no connection, or the answer took too long. Try again.',
  'signed-out': 'Your sign-in has expired. Sign in again, then try again.',
  'no-page': 'The page photo isn’t on this device yet. Connect once so it can sync.',
};

export const MODEL_NAMES: Record<(typeof READING_MODELS)[number], string> = {
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
};

export function ModelChoice({ disabled }: { disabled?: boolean }) {
  const { model } = useSettings();
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-(--text-muted)">Model that reads the pages</span>
      <select
        className="field"
        value={model}
        disabled={disabled}
        onChange={(event) => changeSettings({ model: event.target.value as typeof model })}
      >
        {[...READING_MODELS].reverse().map((id) => (
          <option key={id} value={id}>
            {MODEL_NAMES[id]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sends the page photos to Gemini and shows how far it is. */
export function ReadPage(props: {
  puzzle: Puzzle;
  reading: ReadingState;
  onPhotos: () => void;
  onClose: () => void;
}) {
  const { puzzle, reading } = props;
  const { asks, job, busy } = reading;
  const grids = readableGrids(puzzle);
  const missing = asks.filter((ask) => !ask.answered);
  const problems = [...new Set(asks.flatMap(({ problem }) => problem ?? []))];
  const started = asks.length > missing.length || problems.length > 0;
  const replaces = job !== undefined && wouldReplace(puzzle, job);
  const requests = (count: number) => (count === 1 ? '1 request' : `${count} requests`);

  const nameOf = (ask: Ask) => {
    if (ask.about === 'text') return 'People and clues';
    const index = puzzle.grids.findIndex((grid) => grid.id === ask.gridId);
    const where = puzzle.grids.length > 1 ? `${gridTitle(puzzle.grids[index]!, index)}: ` : '';
    if (ask.about === 'rooms') return `${where}rooms`;
    const parts = asks.filter((a) => a.ask.about === 'objects' && a.ask.gridId === ask.gridId);
    return `${where}objects${parts.length > 1 ? `, part ${ask.part + 1} of ${parts.length}` : ''}`;
  };

  if (grids.length === 0) {
    return (
      <Sheet title="Read the page" onClose={props.onClose}>
        <p>First add a photo of the page and set the corners of the printed board.</p>
        <button className="button primary px-4" onClick={props.onPhotos}>
          Open photos
        </button>
      </Sheet>
    );
  }
  return (
    <Sheet title="Read the page" onClose={props.onClose}>
      <p>
        Google Gemini reads the photos, and the app draws the board from that. You look it over
        before you play.
      </p>
      <p className="text-sm text-(--text-muted)">
        Only the page photos are sent. On the free plan, Google may use them to improve its
        products.
      </p>
      {started || busy ? (
        <ul className="flex flex-col gap-1" aria-label="What is read">
          {asks.map(({ ask, answered, problem }) => (
            <li key={JSON.stringify(ask)} className="flex items-center justify-between gap-3">
              <span className="first-letter:uppercase">{nameOf(ask)}</span>
              <span className={problem ? 'text-(--problem)' : 'text-(--text-muted)'}>
                {answered ? '✓ Read' : problem ? 'Not read' : busy === 'asking' ? 'Reading…' : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {busy === 'asking' && (
        <p role="status" className="text-sm text-(--text-muted)">
          {reading.resting
            ? 'Waiting a minute, because Google allows only a few requests at a time.'
            : 'This often takes up to a minute. You can close this box.'}
        </p>
      )}
      {busy === 'drawing' && <p role="status">Drawing the board…</p>}
      {!busy &&
        problems.map((problem) => (
          <p key={problem} role="status" className="text-(--problem)">
            {PROBLEMS[problem]}
          </p>
        ))}
      {!busy && replaces && (
        <p>
          <b>This replaces the board you have drawn.</b> Undo brings it back.
        </p>
      )}
      <ModelChoice disabled={busy !== undefined} />
      {busy === 'asking' ? (
        <button className="button px-4" onClick={reading.stop}>
          Stop
        </button>
      ) : (
        !busy && (
          <div className="flex flex-col gap-2">
            {missing.length > 0 && (
              <button className="button primary px-4" onClick={() => reading.start(false)}>
                {started ? 'Read the missing parts' : 'Read the page'} ({requests(missing.length)})
              </button>
            )}
            {reading.unused > 0 && (
              <button
                className={`button px-4 ${missing.length === 0 ? 'primary' : ''}`}
                onClick={reading.use}
              >
                {missing.length === 0 ? 'Put it on the board' : 'Use what was read'}
              </button>
            )}
            {started && missing.length === 0 && (
              <button className="button px-4" onClick={() => reading.start(true)}>
                Read it all again ({requests(asks.length)})
              </button>
            )}
          </div>
        )
      )}
    </Sheet>
  );
}
