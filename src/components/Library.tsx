import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { usedAssets, type Assets } from '../model/assets.ts';
import { loadAssets, loadEverything, loadPages, type Progress } from '../lib/draftStore.ts';
import type { AssetActions } from '../lib/useAssets.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { pagesOf } from '../model/tracing.ts';
import { Thumbnail } from './BoardArt.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Sheet } from './Sheet.tsx';

const count = (n: number, thing = 'board') => `${n} ${thing}${n === 1 ? '' : 's'}`;

export function Library(props: {
  openId: string | undefined;
  actions: LibraryActions;
  assets: AssetActions;
  marks: Pick<AttemptState, 'settle' | 'reload'>;
  /** Changes when the boards were changed by a sync or another tab. */
  news: number;
  onOpened: () => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { actions } = props;
  const [puzzles, setPuzzles] = useState<Puzzle[]>();
  const [damaged, setDamaged] = useState(0);
  const [progress, setProgress] = useState(new Map<string, Progress>());
  const [played, setPlayed] = useState(new Map<string, string>());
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

  const reload = useCallback(async () => {
    const found = await actions.list();
    setPuzzles(found.puzzles);
    setDamaged(found.damaged);
    setProgress(found.progress);
    setPlayed(found.played);
  }, [actions]);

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

  const shown = useMemo(
    () => findPuzzles(puzzles ?? [], query, progress, played),
    [puzzles, query, progress, played],
  );
  const kept = (puzzles ?? []).filter((puzzle) => !puzzle.archived);
  const howFar = (state: Progress) => kept.filter(({ id }) => progress.get(id) === state).length;
  const difficulties = useMemo(
    () => [...new Set((puzzles ?? []).flatMap((p) => p.difficulty ?? []))].sort(),
    [puzzles],
  );

  const handOver = async (file: { name: string; text: string; message: string }) => {
    const result = await shareFile(file.name, file.text);
    setReady(result === 'needs-tap' ? file : undefined);
    setMessage(result === 'done' ? file.message : undefined);
  };

  const withPages = async (assets: Assets, ids?: string[]): Promise<Assets> => ({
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
    await handOver({
      name: exportFileName([]),
      text: backupText(drafts, attempts, await withPages(await loadAssets())),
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
          className="field min-w-40 flex-1"
          placeholder="Search title, book or case"
          aria-label="Search boards"
          value={query.search}
          onChange={(event) => setQuery({ ...query, search: event.target.value })}
        />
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
          <option value="finished">Finished</option>
          <option value="archived">Archived</option>
        </select>
        {difficulties.length > 0 && (
          <select
            className="field"
            aria-label="Difficulty"
            value={query.difficulty}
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
          {count(kept.length)} · {howFar('in-progress')} in progress · {howFar('finished')} finished
        </p>
      )}
      {puzzles && shown.length === 0 && (
        <p className="py-6 text-center text-(--text-muted)">
          {puzzles.length === 0
            ? 'No boards yet. A new board is kept as soon as you draw on it.'
            : 'No boards match.'}
        </p>
      )}
      <ul className="library-list">
        {shown.map((puzzle) => (
          <li key={puzzle.id} className="library-card" aria-current={puzzle.id === props.openId}>
            <button
              className="flex min-w-0 items-center gap-3 text-left"
              onClick={() =>
                void actions
                  .open(puzzle.id)
                  .then(props.onOpened, () => setMessage('That board couldn’t be opened.'))
              }
            >
              <Thumbnail grid={puzzle.grids[0]!} className="h-20 w-20 flex-none" />
              <span className="min-w-0">
                <span className="block truncate font-bold">{puzzleTitle(puzzle)}</span>
                <span className="block truncate text-sm text-(--text-muted)">
                  {[
                    puzzle.source.book,
                    puzzle.source.caseNumber && `Case ${puzzle.source.caseNumber}`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || `${puzzle.grids[0]!.rows} × ${puzzle.grids[0]!.columns}`}
                </span>
                <span className="block truncate text-sm text-(--text-muted)">
                  {[
                    puzzle.status === 'ready' ? 'Ready' : 'Draft',
                    { 'in-progress': 'In progress', finished: 'Finished', none: '' }[
                      progress.get(puzzle.id) ?? 'none'
                    ],
                    puzzle.difficulty,
                    puzzle.id === props.openId && 'Open now',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
            <div className="flex justify-end">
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
                  className="button border-0"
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
            “{puzzleTitle(deleting)}” and everything marked on it will be deleted from all your
            devices. This can’t be undone.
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
