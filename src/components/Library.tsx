import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { LibraryActions } from '../lib/useDraft.ts';
import type { AttemptState } from '../lib/useAttempt.ts';
import { shareFile } from '../lib/files.ts';
import {
  backupText,
  exportFileName,
  exportText,
  findPuzzles,
  importQuestions,
  planImport,
  puzzleTitle,
  type ImportPlan,
  type LibraryQuery,
  type OnDifferent,
  type Shelf,
  type SortBy,
} from '../model/library.ts';
import { backupAssets, textsIn, usedAssets, type Assets } from '../model/assets.ts';
import { loadAssets, loadEverything, loadPages, type Progress } from '../lib/draftStore.ts';
import type { AssetActions } from '../lib/useAssets.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { isPageId, pagesOf } from '../model/tracing.ts';
import type { BoardState } from '../model/attempt.ts';
import { isNewCase, markOpened } from '../lib/envelopes.ts';
import { useSettings } from '../lib/settings.ts';
import { canAnimate } from '../lib/theme.ts';
import { BoardMarks } from './play/BoardMarks.tsx';
import { Thumbnail } from './BoardArt.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Sheet } from './Sheet.tsx';

const count = (n: number, thing = 'board') => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** As long as the animation in index.css. */
const UNSEAL_MS = 650;

/** Original drawing: a brown envelope with tape and a wax seal. Opening it takes `UNSEAL_MS`. */
function Envelope({ open }: { open: boolean }) {
  const id = useId();
  const ink = { stroke: '#4a3520', strokeWidth: 1.6, strokeLinejoin: 'round' } as const;
  return (
    <svg viewBox="0 0 80 80" className="envelope" data-open={open} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-pocket`} x1="0" y1="0" x2=".3" y2="1">
          <stop offset="0" stopColor="#dcbb88" />
          <stop offset="1" stopColor="#bd925a" />
        </linearGradient>
        <linearGradient id={`${id}-flap`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6b380" />
          <stop offset="1" stopColor="#efd6ac" />
        </linearGradient>
        <radialGradient id={`${id}-wax`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#d9544a" />
          <stop offset="1" stopColor="#8f1d17" />
        </radialGradient>
      </defs>
      <ellipse cx="40" cy="72" rx="33" ry="3.500" fill="#2b2010" opacity=".18" />
      <path className="flap-back" d="M6 26H74L40 50Z" fill="#a97f4a" {...ink} />
      <path d="M6 26H74V70H6Z" fill="#8f6a3c" {...ink} />
      <g className="letter">
        <rect x="13" y="28" width="54" height="38" rx="1.500" fill="#fffdf6" {...ink} />
        <path d="M19 35H47M19 40H61M19 45H55" stroke="#8a7a66" strokeWidth="1.600" opacity=".6" />
        <path d="M55 31.500H62V38H55Z" fill="#c98a4b" opacity=".55" />
      </g>
      <path d="M6 26L40 52L74 26V70H6Z" fill={`url(#${id}-pocket)`} {...ink} />
      <path d="M6 70L33 47M74 70L47 47" stroke="#4a3520" strokeWidth="1.200" opacity=".4" />
      <g className="flap">
        <path d="M6 28H74L40 55Z" fill="#2b2010" opacity=".22" />
        <path d="M6 26H74L40 51.500Z" fill={`url(#${id}-flap)`} {...ink} />
      </g>
      <g className="seal">
        <path
          d="M40 38.500Q44 37 46 40.500Q50 42 48.500 46Q50 50 46 51.500Q43 55 40 53.500Q36.500 55 34.500 51.500Q30.500 50.500 31.500 46Q30.500 42 34 40.500Q36 37 40 38.500Z"
          fill={`url(#${id}-wax)`}
          stroke="#6b140f"
          strokeWidth="1"
        />
        <circle
          cx="39"
          cy="45"
          r="3.200"
          fill="none"
          stroke="#ffd9d2"
          strokeWidth="1.200"
          opacity=".75"
        />
        <path
          d="M41.500 47.500L44 50"
          stroke="#ffd9d2"
          strokeWidth="1.400"
          strokeLinecap="round"
          opacity=".75"
        />
      </g>
      <g transform="rotate(-5 40 62)">
        <path
          d="M14 57H66L64.500 59.500L66 62L64.500 64.500L66 67H14L15.500 64.500L14 62L15.500 59.500Z"
          fill="#fff3cf"
          opacity=".93"
        />
        <text
          x="40"
          y="64.800"
          textAnchor="middle"
          fontSize="7.600"
          fontWeight="800"
          letterSpacing=".6"
          fill="#6b140f"
        >
          NEW CASE
        </text>
      </g>
    </svg>
  );
}

/** The case number and the book. */
export function Origin({ source }: { source: Puzzle['source'] }) {
  // The number first, because a long name of a book is cut off.
  const parts = [source.caseNumber && `Case ${source.caseNumber}`, source.book].filter(Boolean);
  if (parts.length === 0) return null;
  return <span className="block truncate text-sm text-(--text-muted)">{parts.join(' · ')}</span>;
}

/** Short facts about a board. The colors only repeat what the words say. */
export function Badges(props: {
  puzzle: Puzzle;
  isSealed: boolean;
  isOpen: boolean;
  progress: Progress | undefined;
}) {
  const { puzzle, progress } = props;
  const [first] = puzzle.grids;
  const several = puzzle.grids.length > 1;
  return (
    <span className="badges">
      {puzzle.difficulty && (
        <span className="badge" data-level={puzzle.difficulty.trim().toLowerCase()}>
          {puzzle.difficulty}
        </span>
      )}
      <span className="badge">
        {several ? `${puzzle.grids.length} grids` : `${first!.rows} × ${first!.columns}`}
      </span>
      <span className="badge">
        {props.isSealed ? 'New case' : puzzle.status === 'ready' ? 'Ready' : 'Draft'}
      </span>
      {progress === 'in-progress' && (
        <span className="badge" data-level="going">
          In progress
        </span>
      )}
      {progress === 'finished' && (
        <span className="badge" data-level="done">
          ✓ Complete
        </span>
      )}
      {props.isOpen && (
        <span className="badge" data-level="going">
          Open now
        </span>
      )}
    </span>
  );
}

export function Library(props: {
  openId: string | undefined;
  actions: LibraryActions;
  assets: AssetActions;
  /** Whose progress and marks to show. */
  player: string;
  marks: Pick<AttemptState, 'settle' | 'reload'>;
  /** Changes when the boards were changed by a sync or another tab. */
  news: number;
  /** `play` when a new case came out of its envelope. */
  onOpened: (play?: boolean) => void;
  onNew: () => void;
  onFind: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onClose: () => void;
}) {
  const { actions, player } = props;
  const [puzzles, setPuzzles] = useState<Puzzle[]>();
  const [damaged, setDamaged] = useState(0);
  const [progress, setProgress] = useState(new Map<string, Progress>());
  const [played, setPlayed] = useState(new Map<string, string>());
  const [boards, setBoards] = useState(new Map<string, BoardState>());
  const { envelopes, hideFinishedMarks } = useSettings();
  /** The envelope that is opening. */
  const [unsealing, setUnsealing] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [deleting, setDeleting] = useState<Puzzle>();
  const [importing, setImporting] = useState<{
    plan: ImportPlan;
    questions: ReturnType<typeof importQuestions>;
  }>();
  /** A finished file that the browser will only hand over after another tap. */
  const [ready, setReady] = useState<{ name: string; text: string; message: string }>();
  const [query, setQuery] = useState<LibraryQuery>({
    search: '',
    shelf: 'all',
    difficulty: '',
    sortBy: 'changed',
  });
  const picker = useRef<HTMLInputElement>(null);

  const { settle: settleMarks } = props.marks;
  const reload = useCallback(async () => {
    // The pictures show the latest stroke. If it can't be saved, the list still opens.
    await settleMarks().catch(() => {});
    const found = await actions.list(player);
    setPuzzles(found.puzzles);
    setDamaged(found.damaged);
    setProgress(found.progress);
    setPlayed(found.played);
    setBoards(found.marks);
  }, [actions, player, settleMarks]);

  useEffect(() => {
    reload().catch(() => setMessage('The boards on this device couldn’t be opened.'));
  }, [reload, props.news]);

  /** Runs one change, then shows the list as it is now. */
  const run = async (work: () => Promise<void>, success?: string) => {
    try {
      await work();
      setMessage(success);
      await reload();
    } catch {
      setMessage('That didn’t work, and nothing was changed. Try again.');
    }
  };

  const isSealed = (puzzle: Puzzle) =>
    envelopes && puzzle.id !== props.openId && isNewCase(puzzle, progress.has(puzzle.id));
  const list = useRef<HTMLUListElement>(null);
  const open = async (puzzle: Puzzle) => {
    const sealed = isSealed(puzzle);
    if (sealed && canAnimate()) {
      setUnsealing(puzzle.id);
      await new Promise((next) => setTimeout(next, UNSEAL_MS));
      // Closing the boards while the envelope opens leaves it sealed. The box itself knows first,
      // because the browser can take a moment to tell that it was closed.
      if (!list.current?.closest('dialog')?.open) return setUnsealing(undefined);
    }
    try {
      await actions.open(puzzle.id);
      if (sealed) markOpened('envelopes', puzzle.id);
      props.onOpened(sealed);
    } catch {
      setMessage('That board couldn’t be opened.');
    }
    setUnsealing(undefined);
  };

  const difficulties = useMemo(
    () => [...new Set((puzzles ?? []).flatMap((p) => p.difficulty ?? []))].sort(),
    [puzzles],
  );
  const difficulty = difficulties.includes(query.difficulty) ? query.difficulty : '';
  const shown = useMemo(
    () => findPuzzles(puzzles ?? [], { ...query, difficulty }, progress, played),
    [puzzles, query, difficulty, progress, played],
  );
  const kept = (puzzles ?? []).filter((puzzle) => !puzzle.archived);
  const howFar = (state: Progress) => kept.filter(({ id }) => progress.get(id) === state).length;

  const handOver = async (file: { name: string; text: string; message: string }) => {
    const result = await shareFile(file.name, file.text);
    setReady(result === 'needs-tap' ? file : undefined);
    setMessage(result === 'done' ? file.message : undefined);
  };

  const withPages = async (assets: Assets, ids: string[]): Promise<Assets> => ({
    ...assets,
    pictures: { ...assets.pictures, ...(await loadPages(ids)) },
  });

  const exportBoard = async (board: Puzzle) => {
    try {
      const assets = usedAssets([board], await loadAssets());
      await handOver({
        name: exportFileName([board]),
        text: exportText([board], await withPages(assets, pagesOf([board]))),
        message: `Exported “${puzzleTitle(board)}” without marks.`,
      });
    } catch {
      setMessage('The file couldn’t be made.');
    }
  };

  const readEverything = async () => {
    await actions.settle();
    await props.marks.settle();
    return loadEverything();
  };

  const exportEverything = async () => {
    const { drafts, attempts, damaged: left } = await readEverything();
    const texts = textsIn(drafts);
    const assets = backupAssets(texts, await loadAssets());
    await handOver({
      name: exportFileName([]),
      text: backupText(drafts, attempts, await withPages(assets, [...texts].filter(isPageId))),
      message:
        `Exported ${count(drafts.length)} and ${count(attempts.length, 'set')} of marks.` +
        (left > 0 ? ` ${left} couldn’t be read and aren’t in the file.` : ''),
    });
  };

  const finishImport = (plan: ImportPlan, onDifferent: OnDifferent) => {
    setImporting(undefined);
    const { inFile, same } = plan.attempts;
    const marks = inFile.length - same.size;
    const parts = [
      plan.added.length > 0 && `Added ${count(plan.added.length)}.`,
      plan.different.length > 0 &&
        (onDifferent === 'replace'
          ? `Replaced ${count(plan.different.length)}; undo brings the old one back.`
          : `Added ${count(plan.different.length)} as copies.`),
      plan.same.length > 0 && `${count(plan.same.length)} already here.`,
      marks > 0 && `Added ${count(marks, 'set')} of marks.`,
      onDifferent === 'replace' &&
        plan.attempts.changed.size > 0 &&
        'The marks that were here are under earlier attempts.',
      plan.unreadable > 0 && `${count(plan.unreadable, 'item')} couldn’t be read.`,
    ];
    void run(
      async () => {
        await props.assets.addMissing(plan.assets);
        await props.marks.settle();
        await actions.addImported(plan, onDifferent);
        props.marks.reload();
      },
      parts.filter(Boolean).join(' ') || 'The file has no boards in it.',
    );
  };

  const readFile = async (file: File) => {
    // Read everything again, so changes made in the meantime are compared as they are now.
    const here = await readEverything();
    const boards = here.drafts.map(({ puzzle }) => puzzle);
    const plan = planImport(await file.text(), boards, here.attempts);
    if (!plan) return setMessage('That file isn’t a board export.');
    const questions = importQuestions(plan, boards);
    if (questions.length > 0) setImporting({ plan, questions });
    else finishImport(plan, 'keep-both');
  };

  return (
    <Sheet title="Boards" wide onClose={props.onClose}>
      <div className="flex flex-wrap gap-2">
        <button className="button primary px-3" onClick={props.onNew}>
          <Icon name="new" size={18} /> New
        </button>
        <button className="button px-3" onClick={() => picker.current!.click()}>
          Import
        </button>
        <button
          className="button px-3"
          disabled={!puzzles?.length}
          title="Save every board, mark, note and picture in one file"
          onClick={() =>
            void exportEverything().catch(() => setMessage('The file couldn’t be made.'))
          }
        >
          Export everything
        </button>
        <button className="button narrow-only px-3" onClick={props.onSettings}>
          Settings
        </button>
        <button className="button narrow-only px-3" onClick={props.onHelp}>
          Help
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) readFile(file).catch(() => setMessage('That file couldn’t be read.'));
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          className="field library-search"
          placeholder="Search title, book or case"
          aria-label="Search boards"
          value={query.search}
          onChange={(event) => setQuery({ ...query, search: event.target.value })}
        />
        <button className="button px-3" onClick={props.onFind}>
          <Icon name="photo" size={18} /> Find by photo
        </button>
        <select
          className="field"
          aria-label="Show"
          value={query.shelf}
          onChange={(event) => setQuery({ ...query, shelf: event.target.value as Shelf })}
        >
          <option value="all">All boards</option>
          <option value="draft">Drafts</option>
          <option value="ready">Ready</option>
          <option value="in-progress">In progress</option>
          <option value="finished">Complete</option>
          <option value="archived">Archived</option>
        </select>
        {difficulties.length > 0 && (
          <select
            className="field"
            aria-label="Difficulty"
            value={difficulty}
            onChange={(event) => setQuery({ ...query, difficulty: event.target.value })}
          >
            <option value="">Any difficulty</option>
            {difficulties.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
        <select
          className="field"
          aria-label="Sort by"
          value={query.sortBy}
          onChange={(event) => setQuery({ ...query, sortBy: event.target.value as SortBy })}
        >
          <option value="changed">Last changed</option>
          <option value="played">Recently played</option>
          <option value="status">Status</option>
          <option value="added">Date added</option>
          <option value="case">Book and case</option>
          <option value="title">Title</option>
          <option value="difficulty">Difficulty</option>
        </select>
      </div>

      <div role="status">
        {ready && (
          <p className="rounded-lg bg-(--accent-soft) p-2">
            The file is ready.{' '}
            <button
              className="button px-3"
              onClick={() =>
                void handOver(ready).catch(() => setMessage('The file couldn’t be made.'))
              }
            >
              Save the file
            </button>
          </p>
        )}
        {message && <p className="rounded-lg bg-(--accent-soft) p-2">{message}</p>}
        {damaged > 0 && (
          <p className="text-(--problem)">
            {count(damaged)} on this device couldn’t be read. Nothing was deleted.
          </p>
        )}
      </div>

      {kept.length > 0 && (
        <p className="text-sm text-(--text-muted)">
          {count(kept.length)} · {howFar('in-progress')} in progress · {howFar('finished')} complete
        </p>
      )}
      {puzzles && shown.length === 0 && (
        <p className="py-6 text-center text-(--text-muted)">
          {puzzles.length === 0
            ? 'No boards yet. A new board is kept as soon as you draw on it.'
            : 'No boards match.'}
        </p>
      )}
      <ul ref={list} className="library-list">
        {shown.map((puzzle) => (
          <li key={puzzle.id} className="library-card" aria-current={puzzle.id === props.openId}>
            <button
              className="library-open"
              disabled={unsealing !== undefined}
              onClick={() => void open(puzzle)}
            >
              {isSealed(puzzle) ? (
                <Envelope open={unsealing === puzzle.id} />
              ) : (
                <Thumbnail grid={puzzle.grids[0]!} className="library-picture">
                  {boards.has(puzzle.id) &&
                    !(hideFinishedMarks && progress.get(puzzle.id) === 'finished') && (
                      <BoardMarks
                        puzzle={puzzle}
                        grid={puzzle.grids[0]!}
                        board={boards.get(puzzle.id)!}
                      />
                    )}
                </Thumbnail>
              )}
              <span className="min-w-0 flex-1">
                <span className="library-title">{puzzleTitle(puzzle)}</span>
                <Origin source={puzzle.source} />
                <Badges
                  puzzle={puzzle}
                  isSealed={isSealed(puzzle)}
                  isOpen={puzzle.id === props.openId}
                  progress={progress.get(puzzle.id)}
                />
              </span>
            </button>
            <div className="library-actions">
              {(
                [
                  ['duplicate', 'Duplicate', () => run(() => actions.duplicate(puzzle.id))],
                  ['export', 'Export', () => exportBoard(puzzle)],
                  [
                    'archive',
                    puzzle.archived ? 'Take out of the archive' : 'Archive',
                    () => run(() => actions.setArchived(puzzle.id, !puzzle.archived)),
                  ],
                  ['delete', 'Delete', () => setDeleting(puzzle)],
                ] satisfies [IconName, string, () => unknown][]
              ).map(([icon, label, action]) => (
                <button
                  key={icon}
                  className={`button ghost ${icon === 'delete' ? 'risky' : ''}`}
                  aria-label={`${label}: ${puzzleTitle(puzzle)}`}
                  title={label}
                  onClick={() => void action()}
                >
                  <Icon name={icon} size={18} />
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      {deleting && (
        <Sheet title="Delete this board?" onClose={() => setDeleting(undefined)}>
          <p>
            “{puzzleTitle(deleting)}” and everything both players marked on it will be deleted from
            all your devices. This can’t be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button className="button px-4" onClick={() => setDeleting(undefined)}>
              Keep it
            </button>
            <button
              className="button danger px-4"
              onClick={() => {
                setDeleting(undefined);
                void run(() => actions.remove(deleting.id), `Deleted “${puzzleTitle(deleting)}”.`);
              }}
            >
              Delete
            </button>
          </div>
        </Sheet>
      )}
      {importing && (
        <Sheet title="Some boards are already here" onClose={() => setImporting(undefined)}>
          <p>These are different in the file:</p>
          <ul className="list-disc pl-5">
            {importing.questions.map(({ puzzle, board, marks }) => (
              <li key={puzzle.id}>
                {puzzleTitle(puzzle)} (
                {[board && 'board', marks && 'marks'].filter(Boolean).join(' and ')})
              </li>
            ))}
          </ul>
          <p className="text-sm text-(--text-muted)">
            Keep both adds the file’s boards as copies and its marks under earlier attempts. Use the
            file’s puts them in place; undo brings an old board back, and your marks move to earlier
            attempts.
          </p>
          <div className="flex justify-end gap-2">
            <button className="button px-4" onClick={() => finishImport(importing.plan, 'replace')}>
              Use the file’s
            </button>
            <button
              className="button primary px-4"
              onClick={() => finishImport(importing.plan, 'keep-both')}
            >
              Keep both
            </button>
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}
