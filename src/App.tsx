import { useEffect, useRef, useState } from 'react';
import { Builder } from './components/Builder.tsx';
import { CaseDetails } from './components/CaseDetails.tsx';
import { Icon } from './components/Icon.tsx';
import { Library } from './components/Library.tsx';
import { NewBoard } from './components/NewBoard.tsx';
import { Player } from './components/play/Player.tsx';
import { Sheet } from './components/Sheet.tsx';
import { checkHealth } from './lib/health.ts';
import { readPref, writePref } from './lib/prefs.ts';
import { useAssets } from './lib/useAssets.ts';
import { useAttempt } from './lib/useAttempt.ts';
import { useDraft } from './lib/useDraft.ts';
import { redoTarget, undoTarget } from './model/history.ts';
import { puzzleTitle } from './model/library.ts';
import { parseSquare } from './model/geometry.ts';
import { hiddenByEdit } from './model/play.ts';
import { createPuzzle } from './model/puzzle.ts';
import { labelPoint, redoPlay, undoPlay } from './model/session.ts';

/** Asks for a new sign-in when the old one has expired. Checked again whenever the app reopens. */
function useSignedOut(): boolean {
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void checkHealth().then((health) => {
        // Being offline says nothing about the sign-in, so leave the notice as it was.
        if (health.state !== 'unavailable') setSignedOut(health.state === 'signed-out');
      });
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  return signedOut;
}

export function App() {
  const { draft, saveState, damaged, canSave, library, keepBoard, edit, editPuzzle, undo, redo } =
    useDraft();
  const signedOut = useSignedOut();
  const [dialog, setDialog] = useState<'library' | 'new' | 'details' | 'people'>();
  const [problem, setProblem] = useState<string>();
  const assets = useAssets(setProblem);
  const [restarts, setRestarts] = useState(0);
  const [mode, setMode] = useState<'build' | 'play'>(() => readPref('mode', 'build'));
  const marks = useAttempt(draft?.puzzle.id, canSave, setProblem, keepBoard);
  /** The step being labeled. */
  const [labeling, setLabeling] = useState<{ stepId: string | null }>();
  const [covered, setCovered] = useState<string>();
  const playing = mode === 'play' && marks.attempt !== undefined;
  const history = playing ? marks.attempt!.history : draft?.history;
  const undoHere = playing ? () => marks.change((a) => undoPlay(a)) : undo;
  const redoHere = playing ? () => marks.change((a) => redoPlay(a)) : redo;

  // Says which marked squares a board edit has just covered. The marks are kept.
  const lastPuzzle = useRef(draft?.puzzle);
  const puzzle = draft?.puzzle;
  const marked = marks.attempt?.board;
  useEffect(() => {
    const before = lastPuzzle.current;
    lastPuzzle.current = puzzle;
    if (!puzzle || before === puzzle) return;
    const hidden = before?.id === puzzle.id && marked ? hiddenByEdit(before, puzzle, marked) : [];
    const names = hidden.flatMap(({ squares }) =>
      squares.map((square) => {
        const { row, column } = parseSquare(square);
        return `row ${row + 1}, column ${column + 1}`;
      }),
    );
    const more = names.length > 4 ? ` and ${names.length - 4} more` : '';
    setCovered(names.length ? `${names.slice(0, 4).join('; ')}${more}` : undefined);
  }, [puzzle, marked]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (dialog || labeling || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    if ((event.target as HTMLElement).matches('input:not([type=checkbox]), textarea')) return;
    const key = event.key.toLowerCase();
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    if (key === 'z') run(event.shiftKey ? redoHere : undoHere);
    else if (key === 'y') run(redoHere);
  };
  const keyHandler = useRef(onKeyDown);
  useEffect(() => {
    keyHandler.current = onKeyDown;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div className="app">
      <header className="app-header no-print">
        <h1 className="mr-auto min-w-0 text-lg font-bold">
          <button
            className="min-h-11 w-full truncate text-left"
            title="Case details"
            disabled={!draft}
            onClick={() => setDialog('details')}
          >
            {draft ? puzzleTitle(draft.puzzle) : 'Murdoku Board'}
          </button>
        </h1>
        <button
          className="button px-3"
          disabled={!draft}
          title={mode === 'build' ? 'Mark this board' : 'Change this board'}
          onClick={() => {
            const next = mode === 'build' ? 'play' : 'build';
            setMode(next);
            writePref('mode', next);
          }}
        >
          <Icon name={mode === 'build' ? 'place' : 'edit'} size={18} />
          {mode === 'build' ? 'Play' : 'Build'}
        </button>
        <button
          className="button wide-only px-3"
          disabled={!draft}
          onClick={() => setDialog('people')}
        >
          <Icon name="person" size={18} />
          People
        </button>
        <button
          className="button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!history || undoTarget(history) === undefined}
          onClick={undoHere}
        >
          <Icon name="undo" />
        </button>
        <button
          className="button"
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          disabled={!history || redoTarget(history) === undefined}
          onClick={redoHere}
        >
          <Icon name="redo" />
        </button>
        {playing && (
          <button
            className="button"
            aria-label="Label this point"
            title="Label this point"
            onClick={() => setLabeling({ stepId: marks.attempt!.history.current })}
          >
            <Icon name="tag" />
          </button>
        )}
        <button
          className="button"
          aria-label="Boards"
          title="Boards"
          disabled={!canSave}
          onClick={() => setDialog('library')}
        >
          <Icon name="library" />
        </button>
        <button
          className="button wide-only px-3"
          onClick={() => setDialog('new')}
          disabled={!draft}
        >
          <Icon name="new" size={18} />
          New
        </button>
      </header>

      <div className="notices" role="status">
        {signedOut && (
          <p>
            Your sign-in has expired. This board is kept on this device.{' '}
            <button className="underline" onClick={() => window.location.reload()}>
              Sign in again
            </button>
          </p>
        )}
        {saveState === 'failed' && (
          <p>
            Changes aren’t being saved on this device. Close other copies of the app and reload.
          </p>
        )}
        {problem && (
          <p>
            {problem}{' '}
            <button className="underline" onClick={() => setProblem(undefined)}>
              OK
            </button>
          </p>
        )}
        {covered && (
          <p>
            That edit covers squares you marked: {covered}. The marks are kept.{' '}
            <button className="underline" onClick={undo}>
              Undo the edit
            </button>{' '}
            <button className="underline" onClick={() => setCovered(undefined)}>
              OK
            </button>
          </p>
        )}
        {damaged && (
          <p>The board you had open couldn’t be read. It was kept, and another one was opened.</p>
        )}
      </div>

      {draft && playing && (
        <Player
          key={draft.puzzle.id}
          puzzle={draft.puzzle}
          state={marks}
          shortcuts={!dialog && !labeling}
          onLabel={(stepId) => setLabeling({ stepId })}
        />
      )}
      {draft && mode === 'build' && (
        <Builder
          key={`${draft.puzzle.id} ${restarts}`}
          draft={draft}
          shortcuts={!dialog}
          onEdit={edit}
          onProblem={setProblem}
          custom={assets.assets.customObjects}
          onSaveCustom={assets.saveObject}
        />
      )}
      <footer className="no-print build">
        Build {__BUILD_SHA__} ·{' '}
        {saveState === 'failed' ? 'Not saved' : saveState === 'saving' ? 'Saving…' : 'Saved here'}
      </footer>

      {labeling && (
        <Sheet title="Label this point" onClose={() => setLabeling(undefined)}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const text = String(new FormData(event.currentTarget).get('label')).trim();
              if (text) marks.change((a) => labelPoint(a, text, labeling.stepId));
              setLabeling(undefined);
            }}
          >
            <input
              className="field"
              name="label"
              autoFocus
              autoComplete="off"
              maxLength={200}
              aria-label="Label"
              placeholder="Such as: Guessed Irene in the Bedroom"
            />
            <button className="button primary px-3">Save label</button>
          </form>
        </Sheet>
      )}
      {dialog === 'new' && (
        <NewBoard
          title="New board"
          note={
            canSave
              ? 'The board you’re working on stays in Boards.'
              : 'This replaces the board you’re working on. Undo brings it back.'
          }
          onClose={() => setDialog(undefined)}
          onCreate={(rows, columns) => {
            setDialog(undefined);
            if (canSave) {
              library
                .create(rows, columns)
                .catch(() =>
                  setProblem('This board isn’t saved yet, so a new one wasn’t started.'),
                );
            } else {
              edit(() => createPuzzle(rows, columns).grids[0]!);
              setRestarts(restarts + 1);
            }
          }}
        />
      )}
      {dialog === 'library' && (
        <Library
          openId={draft?.puzzle.id}
          actions={library}
          assets={assets}
          marks={marks}
          onNew={() => setDialog('new')}
          onOpened={() => setDialog(undefined)}
          onClose={() => setDialog((now) => (now === 'library' ? undefined : now))}
        />
      )}
      {(dialog === 'details' || dialog === 'people') && draft && (
        <CaseDetails
          puzzle={draft.puzzle}
          tab={dialog === 'people' ? 'people' : 'case'}
          onEdit={editPuzzle}
          addPicture={assets.addPicture}
          onClose={() => setDialog(undefined)}
        />
      )}
    </div>
  );
}
