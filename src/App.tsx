import { useEffect, useRef, useState } from 'react';
import { Builder } from './components/Builder.tsx';
import { CaseDetails } from './components/CaseDetails.tsx';
import { FindByPhoto, type Photos } from './components/FindByPhoto.tsx';
import { Icon } from './components/Icon.tsx';
import { Library } from './components/Library.tsx';
import { ReadPage } from './components/ReadPage.tsx';
import { HelpSheet } from './components/HelpSheet.tsx';
import { PrintAnyway, PrintSheet } from './components/PrintSheet.tsx';
import { SettingsSheet } from './components/SettingsSheet.tsx';
import { NewBoard } from './components/NewBoard.tsx';
import { PagesProvider } from './components/PagePanel.tsx';
import { Player } from './components/play/Player.tsx';
import { PlayerPicker } from './components/PlayerPicker.tsx';
import { Sheet, sheetOpen } from './components/Sheet.tsx';
import { WhichCopy } from './components/WhichCopy.tsx';
import { loadBoard, savePages } from './lib/draftStore.ts';
import { checkHealth } from './lib/health.ts';
import { pagesArrived } from './lib/pages.ts';
import { usePlayers } from './lib/players.ts';
import { readPref, writePref } from './lib/prefs.ts';
import { saveJob } from './lib/readPage.ts';
import { useAssets } from './lib/useAssets.ts';
import { useAttempt } from './lib/useAttempt.ts';
import { useDraft } from './lib/useDraft.ts';
import type { Question } from './lib/sync.ts';
import { useSync, type SyncState } from './lib/useSync.ts';
import { useReading } from './lib/useReading.ts';
import { useUpdate } from './lib/useUpdate.ts';
import { redoTarget, undoTarget } from './model/history.ts';
import { puzzleTitle } from './model/library.ts';
import { parseSquare } from './model/geometry.ts';
import { jobWithText, readableGrids } from './model/pageReading.ts';
import { hiddenByEdit } from './model/play.ts';
import { playerOf } from './model/players.ts';
import { createPuzzle, type Puzzle } from './model/puzzle.ts';
import { needsReview } from './model/review.ts';
import { addPages } from './model/tracing.ts';
import { labelPoint, redoPlay, undoPlay } from './model/session.ts';

/** Asks for a new sign-in when the old one has expired. Checked again whenever the app reopens. */
function useSignedOut(): [boolean, (signedOut: boolean) => void] {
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
  return [signedOut, setSignedOut];
}

/** The color of the dot in the footer. The words beside it say the same. */
function syncLight(
  saveState: 'saving' | 'saved' | 'failed',
  { state, waiting, questions, failed }: SyncState,
): 'synced' | 'waiting' | 'problem' {
  if (saveState === 'failed' || state === 'trouble' || failed > 0) return 'problem';
  const isDone = saveState === 'saved' && state === 'synced' && !waiting && !questions.length;
  return isDone ? 'synced' : 'waiting';
}

/** Where the changes are, for the footer. */
function whereSaved(
  saveState: 'saving' | 'saved' | 'failed',
  { state, waiting, questions }: SyncState,
): string {
  if (saveState === 'failed') return 'Not saved';
  if (state === 'signed-out') return 'Saved here · Sign in to sync';
  if (state === 'offline') {
    return waiting ? `Offline · ${waiting} waiting to sync` : 'Offline · Saved here';
  }
  if (state === 'trouble') return 'Saved here · Can’t sync right now';
  if (saveState === 'saving' || state !== 'synced') return 'Syncing…';
  if (questions.length) return 'Saved here · Choose a copy';
  return waiting ? `${waiting} not synced` : 'Synced';
}

/** A floor plan under a magnifier. */
const Emblem = () => (
  <svg viewBox="0 0 32 32" width="30" height="30" className="emblem" aria-hidden="true">
    <rect x="2" y="2" width="22" height="22" rx="4" fill="currentColor" fillOpacity=".16" />
    <path
      d="M6 2H20A4 4 0 0 1 24 6V9M9 24H6A4 4 0 0 1 2 20V6A4 4 0 0 1 6 2M10 2V10H2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.200"
      strokeLinecap="round"
    />
    <circle cx="18" cy="18" r="7" fill="var(--surface)" stroke="currentColor" strokeWidth="2.400" />
    <path
      d="M23.200 23.200L29 29"
      stroke="currentColor"
      strokeWidth="3.600"
      strokeLinecap="round"
    />
    <path
      d="M18 14.500V21.500M14.500 18H21.500"
      stroke="currentColor"
      strokeWidth="1.300"
      opacity=".6"
    />
  </svg>
);

const NO_PAGES: string[] = [];

export function App() {
  const [problem, setProblem] = useState<string>();
  const {
    draft,
    saveState,
    damaged,
    canSave,
    library,
    keepBoard,
    refresh,
    edit,
    editPuzzle,
    undo,
    redo,
  } = useDraft(setProblem);
  const [loginExpired, setLoginExpired] = useSignedOut();
  const update = useUpdate();
  const [dialog, setDialog] = useState<
    'library' | 'new' | 'details' | 'people' | 'photos' | 'read'
  >();
  /** Boxes that open over the others. */
  const [extra, setExtra] = useState<'settings' | 'help' | 'print' | 'find'>();
  /** The person to open in the people list. */
  const [personId, setPersonId] = useState<string>();
  const assets = useAssets(setProblem);
  const [restarts, setRestarts] = useState(0);
  const [mode, setMode] = useState<'build' | 'play'>(() => readPref('mode', 'build'));
  const [online, setOnline] = useState(false);
  const { players, player, choose } = usePlayers(online);
  const marks = useAttempt(draft?.puzzle.id, player, canSave, setProblem, keepBoard);
  /** Goes up when a sync or another tab changed something, so the library reads it again. */
  const [news, setNews] = useState(0);
  const sync = useSync(canSave, (keys) => {
    const ids = (kind: string) =>
      keys.filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1));
    void refresh(ids('puzzle')).catch(() => {});
    // Deleting or choosing a board can change its marks too.
    if (ids('attempt').length || ids('puzzle').length) marks.reload();
    if (ids('object').length || ids('picture').length) assets.reload();
    if (ids('picture').length) pagesArrived();
    setNews((n) => n + 1);
  });
  // A sync that worked proves that the sign-in is good again.
  useEffect(() => {
    if (sync.state === 'synced') setLoginExpired(false);
    setOnline(sync.state === 'synced');
  }, [sync.state, setLoginExpired]);
  const choosePlayer = async (id: string) => {
    try {
      // Strokes still being saved belong to the player who made them.
      await library.settle();
      await marks.settle();
      choose(id);
    } catch {
      setProblem('Your last change isn’t saved yet, so the player wasn’t switched.');
    }
  };
  const signedOut = loginExpired || sync.state === 'signed-out';
  /** Something that was read but isn't used, after the player closed the notice. */
  const [ignored, setIgnored] = useState<string>();
  const [asking, setAsking] = useState<{ question: Question; board?: Puzzle }>();
  const ask = async (question: Question) => {
    const { mine } = question.type === 'changed' ? question : {};
    const boardId = mine?.kind === 'attempt' ? mine.value.puzzleId : undefined;
    const found = boardId ? (await loadBoard(boardId)).draft?.puzzle : undefined;
    setAsking({ question, board: found });
  };
  const askedMarks =
    asking?.question.type === 'changed' && asking.question.mine.kind === 'attempt'
      ? asking.question.mine.value
      : undefined;
  const askingAbout = askedMarks && players.find(({ id }) => id === playerOf(askedMarks))?.name;
  /** The step being labeled. */
  const [labeling, setLabeling] = useState<{ stepId: string | null }>();
  const [covered, setCovered] = useState<string>();
  // A board that was read from a page has to be looked over first.
  const locked = draft !== undefined && needsReview(draft.puzzle);
  const building = mode === 'build' || locked;
  const playing = !building && marks.attempt !== undefined;
  const choosePlay = (play: boolean) => {
    if (play && locked) {
      setMode('build');
      setProblem('Look the board over first. Tap Accept board when it is right.');
      return;
    }
    const next = play ? 'play' : 'build';
    setMode(next);
    writePref('mode', next);
  };
  const latestDialog = useRef(dialog);
  useEffect(() => {
    latestDialog.current = dialog;
  });
  const reading = useReading(draft, {
    own: assets.assets.customObjects,
    addMissing: assets.addMissing,
    onEdit: editPuzzle,
    onProblem: setProblem,
    onDone: (complete) => {
      const open = latestDialog.current;
      if (open === undefined || open === 'read') setDialog(complete ? undefined : 'read');
    },
  });
  /** After a board was opened from Boards or found by a photo. */
  const showOpened = (play?: boolean) => {
    setExtra(undefined);
    setDialog(undefined);
    if (!play) return;
    setMode('play');
    writePref('mode', 'play');
  };
  /** A new board from photos that aren't stored yet, with what was already read from them. */
  const importPhotos = async (photos: Photos, answer: string | undefined) => {
    const ids = Object.keys(photos);
    await library.create(6, 6, async (puzzle) => {
      await savePages(photos);
      // Without it the page is only asked about once more. It has to be there before the board opens.
      if (answer !== undefined) await saveJob(jobWithText(puzzle, ids, answer)).catch(() => {});
    });
    editPuzzle((p) => addPages(p, ids));
    setExtra(undefined);
    setDialog('photos');
  };
  // Before the corners are set there is nothing to do with it yet.
  const canUse =
    reading.unused > 0 && draft !== undefined && readableGrids(draft.puzzle).length > 0;
  const puzzleKey = `${draft?.puzzle.id} ${reading.unused}`;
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
    if (dialog || labeling || asking || sheetOpen()) return;
    if (event.altKey || !(event.ctrlKey || event.metaKey)) return;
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
    <PagesProvider value={draft?.puzzle.photos ?? NO_PAGES}>
      <div className="app">
        <header className="app-header no-print">
          <Emblem />
          <h1 className="mr-auto min-w-0">
            <button
              className="case-title"
              title="Case details"
              data-untitled={draft !== undefined && !draft.puzzle.title}
              disabled={!draft}
              onClick={() => setDialog('details')}
            >
              <span className="truncate">
                {draft ? puzzleTitle(draft.puzzle) : 'Murdoku Board'}
              </span>
              <Icon name="edit" size={15} />
            </button>
          </h1>
          <PlayerPicker
            players={players}
            player={player}
            disabled={!canSave}
            onChoose={(id) => void choosePlayer(id)}
          />
          <div className="segments" role="group" aria-label="Build or play">
            <button
              aria-pressed={building}
              disabled={!draft}
              title="Change this board"
              onClick={() => choosePlay(false)}
            >
              <Icon name="edit" size={16} />
              Build
            </button>
            <button
              aria-pressed={!building}
              disabled={!draft}
              title="Mark this board"
              onClick={() => choosePlay(true)}
            >
              <Icon name="place" size={16} />
              Play
            </button>
          </div>
          <button
            className="button ghost wide-only px-3"
            aria-label="People"
            title="People"
            disabled={!draft}
            onClick={() => setDialog('people')}
          >
            <Icon name="person" size={18} />
            <span className="roomy-only">People</span>
          </button>
          <span className="header-sep wide-only" aria-hidden="true" />
          <div className="joined" role="group" aria-label="Steps">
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
          </div>
          {playing && (
            <button
              className="button ghost"
              aria-label="Label this point"
              title="Label this point"
              onClick={() => setLabeling({ stepId: marks.attempt!.history.current })}
            >
              <Icon name="tag" />
            </button>
          )}
          <span className="header-sep wide-only" aria-hidden="true" />
          <button
            className="button ghost px-2 min-[56rem]:px-3"
            aria-label="Boards"
            title="Boards"
            disabled={!canSave}
            onClick={() => setDialog('library')}
          >
            <Icon name="library" size={18} />
            <span className="roomy-only">Boards</span>
          </button>
          <button
            className="button ghost wide-only px-3"
            aria-label="New"
            title="New board"
            onClick={() => setDialog('new')}
            disabled={!draft}
          >
            <Icon name="new" size={18} />
            <span className="roomy-only">New</span>
          </button>
          <span className="header-sep wide-only" aria-hidden="true" />
          <button
            className="button ghost wide-only px-3"
            aria-label="Print"
            title="Print this board"
            onClick={() => setExtra('print')}
            disabled={!draft}
          >
            <Icon name="print" size={18} />
            <span className="roomy-only">Print</span>
          </button>
          <button
            className="button ghost wide-only"
            aria-label="Settings"
            title="Settings"
            onClick={() => setExtra('settings')}
          >
            <Icon name="settings" />
          </button>
          <button
            className="button ghost wide-only"
            aria-label="Help"
            title="Help"
            onClick={() => setExtra('help')}
          >
            <Icon name="help" />
          </button>
        </header>

        <div className="notices" role="status">
          {signedOut && (
            <p>
              Your sign-in has expired. Everything is kept on this device until you sign in.{' '}
              <button className="underline" onClick={() => window.location.assign('/api/sign-in')}>
                Sign in again
              </button>
            </p>
          )}
          {update.updating && <p>Updating… This can take a moment.</p>}
          {update.ready && !update.updating && (
            <p>
              A new version of the app is ready.{' '}
              <button
                className="underline"
                onClick={() =>
                  void Promise.all([library.settle(), marks.settle()]).then(update.use, () =>
                    setProblem('Your last change isn’t saved yet, so the app wasn’t updated.'),
                  )
                }
              >
                Update now
              </button>
            </p>
          )}
          {reading.busy && dialog !== 'read' && (
            <p>
              Reading the page: {reading.asks.filter((a) => a.answered).length} of{' '}
              {reading.asks.length} parts done.{' '}
              <button className="underline" onClick={() => setDialog('read')}>
                Show
              </button>
            </p>
          )}
          {!reading.busy && canUse && dialog !== 'read' && ignored !== puzzleKey && (
            <p>
              Something was read from the page and isn’t on the board yet.{' '}
              <button className="underline" onClick={() => setDialog('read')}>
                Show
              </button>{' '}
              <button className="underline" onClick={() => setIgnored(puzzleKey)}>
                Close
              </button>
            </p>
          )}
          {sync.questions.length > 0 && (
            <p>
              {sync.questions.length === 1
                ? 'Something was changed on two devices.'
                : `${sync.questions.length} things were changed on two devices.`}{' '}
              <button
                className="underline"
                onClick={() => void ask(sync.questions[0]!).catch(() => {})}
              >
                Choose which to use
              </button>
            </p>
          )}
          {sync.failed > 0 && sync.state === 'synced' && (
            <p>
              {sync.failed === 1 ? 'One item' : `${sync.failed} items`} couldn’t be synced. Nothing
              was lost. Reload the app to get the newest version.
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
            key={`${draft.puzzle.id} ${player} ${marks.replaced}`}
            puzzle={draft.puzzle}
            assets={assets.assets}
            state={marks}
            shortcuts={!dialog && !labeling && !asking}
            onLabel={(stepId) => setLabeling({ stepId })}
          />
        )}
        {draft && building && (
          <Builder
            key={`${draft.puzzle.id} ${restarts}`}
            draft={draft}
            shortcuts={!dialog && !asking}
            onEdit={edit}
            onEditPuzzle={editPuzzle}
            onProblem={setProblem}
            custom={assets.assets.customObjects}
            onSaveCustom={assets.saveObject}
            onPhotos={() => setDialog('photos')}
            onRead={() => setDialog('read')}
            onDetails={(id) => {
              setPersonId(id);
              setDialog(id ? 'people' : 'details');
            }}
          />
        )}
        <footer className="no-print build" data-state={syncLight(saveState, sync)}>
          <span>
            Build {__BUILD_SHA__} · {whereSaved(saveState, sync)}
          </span>
        </footer>

        {asking && (
          <WhichCopy
            key={asking.question.key}
            question={asking.question}
            board={asking.board}
            player={askingAbout}
            onClose={() => setAsking(undefined)}
            onAnswer={async (choice) => {
              try {
                // Strokes still being saved belong to the copy that is being chosen or set aside.
                await library.settle();
                await marks.settle();
                if (!(await sync.answer(asking.question, choice))) {
                  setProblem('That was already decided in another tab, so nothing was changed.');
                }
              } catch {
                setProblem('That choice couldn’t be saved. Both copies are still there.');
              }
              setAsking(undefined);
            }}
          />
        )}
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
            onFind={canSave ? () => setExtra('find') : undefined}
            onCreate={(rows, columns) => {
              setDialog(undefined);
              if (canSave) {
                library
                  .create(rows, columns)
                  .catch(() =>
                    setProblem('This board isn’t saved yet, so a new one wasn’t started.'),
                  );
              } else {
                editPuzzle(() => createPuzzle(rows, columns));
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
            player={player}
            marks={marks}
            news={news}
            onNew={() => setDialog('new')}
            onFind={() => setExtra('find')}
            onSettings={() => setExtra('settings')}
            onHelp={() => setExtra('help')}
            onOpened={showOpened}
            onClose={() => setDialog((now) => (now === 'library' ? undefined : now))}
          />
        )}
        {extra === 'find' && (
          <FindByPhoto
            openId={draft?.puzzle.id}
            actions={library}
            player={player}
            marks={marks}
            onOpened={showOpened}
            onBoards={() => {
              setExtra(undefined);
              setDialog('library');
            }}
            onImport={importPhotos}
            onClose={() => setExtra(undefined)}
          />
        )}
        {extra === 'settings' && <SettingsSheet onClose={() => setExtra(undefined)} />}
        {extra === 'help' && <HelpSheet onClose={() => setExtra(undefined)} />}
        {extra !== 'print' && draft && (
          <PrintAnyway
            puzzle={draft.puzzle}
            board={playing ? marks.attempt?.board : undefined}
            notes={playing ? marks.attempt?.notes : undefined}
          />
        )}
        {extra === 'print' && draft && (
          <PrintSheet
            puzzle={draft.puzzle}
            board={marks.attempt?.board}
            notes={marks.attempt?.notes}
            onClose={() => setExtra(undefined)}
          />
        )}
        {dialog === 'read' && draft && (
          <ReadPage
            puzzle={draft.puzzle}
            reading={reading}
            onPhotos={() => setDialog('photos')}
            onClose={() => setDialog((now) => (now === 'read' ? undefined : now))}
          />
        )}
        {(dialog === 'details' || dialog === 'people' || dialog === 'photos') && draft && (
          <CaseDetails
            puzzle={draft.puzzle}
            tab={dialog === 'details' ? 'case' : dialog}
            canSave={canSave}
            onEdit={editPuzzle}
            addPicture={assets.addPicture}
            personId={personId}
            onRead={() => {
              setPersonId(undefined);
              setDialog('read');
            }}
            onPrint={() => setExtra('print')}
            onClose={() => {
              setPersonId(undefined);
              // Reading opens its own box in place of this one.
              setDialog((now) => (now === 'read' ? now : undefined));
            }}
          />
        )}
      </div>
    </PagesProvider>
  );
}
