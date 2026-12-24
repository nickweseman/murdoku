import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LibraryActions } from '../lib/useDraft.ts';
import { shareFile } from '../lib/files.ts';
import {
  exportFileName,
  exportText,
  findPuzzles,
  planImport,
  puzzleTitle,
  type ImportPlan,
  type LibraryQuery,
  type Shelf,
  type SortBy,
} from '../model/library.ts';
import { usedAssets } from '../model/assets.ts';
import type { Progress } from '../lib/draftStore.ts';
import type { AssetActions } from '../lib/useAssets.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { Thumbnail } from './BoardArt.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Sheet } from './Sheet.tsx';

const count = (n: number) => `${n} board${n === 1 ? '' : 's'}`;

export function Library(props: {
  openId: string | undefined;
  actions: LibraryActions;
  assets: AssetActions;
  onOpened: () => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { actions } = props;
  const [puzzles, setPuzzles] = useState<Puzzle[]>();
  const [damaged, setDamaged] = useState(0);
  const [progress, setProgress] = useState(new Map<string, Progress>());
  const [message, setMessage] = useState<string>();
  const [deleting, setDeleting] = useState<Puzzle>();
  const [importing, setImporting] = useState<ImportPlan>();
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
  }, [actions]);

  useEffect(() => {
    reload().catch(() => setMessage('The boards on this device couldn’t be opened.'));
  }, [reload]);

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
    () => findPuzzles(puzzles ?? [], query, progress),
    [puzzles, query, progress],
  );
  const difficulties = useMemo(
    () => [...new Set((puzzles ?? []).flatMap((p) => p.difficulty ?? []))].sort(),
    [puzzles],
  );

  const exportBoards = (boards: Puzzle[], assets = usedAssets(boards, props.assets.assets)) =>
    shareFile(exportFileName(boards), exportText(boards, assets)).catch(() =>
      setMessage('The file couldn’t be made.'),
    );

  const finishImport = (plan: ImportPlan, onDifferent: 'keep-both' | 'replace') => {
    setImporting(undefined);
    const parts = [
      plan.added.length > 0 && `Added ${count(plan.added.length)}.`,
      plan.different.length > 0 &&
        (onDifferent === 'replace'
          ? `Replaced ${count(plan.different.length)}; undo brings the old one back.`
          : `Added ${count(plan.different.length)} as copies.`),
      plan.same.length > 0 && `${count(plan.same.length)} already here.`,
      plan.unreadable > 0 && `${count(plan.unreadable)} couldn’t be read.`,
    ];
    void run(
      async () => {
        await props.assets.addMissing(plan.assets);
        await actions.addImported(plan, onDifferent);
      },
      parts.filter(Boolean).join(' ') || 'The file has no boards in it.',
    );
  };

  const readFile = async (file: File) => {
    // Read the list again, so boards changed in the meantime are compared as they are now.
    const plan = planImport(await file.text(), (await actions.list()).puzzles);
    if (!plan) return setMessage('That file isn’t a board export.');
    if (plan.different.length > 0) setImporting(plan);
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
          onClick={() => void exportBoards(puzzles!, props.assets.assets)}
        >
          Export all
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
          <option value="added">Date added</option>
          <option value="title">Title</option>
          <option value="difficulty">Difficulty</option>
        </select>
      </div>

      <div role="status">
        {message && <p className="rounded-lg bg-(--accent-soft) p-2">{message}</p>}
        {damaged > 0 && (
          <p className="text-(--problem)">
            {count(damaged)} on this device couldn’t be read. Nothing was deleted.
          </p>
        )}
      </div>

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
                  ['export', 'Export', () => exportBoards([puzzle])],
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
            “{puzzleTitle(deleting)}” and everything marked on it will be deleted from this device.
            This can’t be undone.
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
            {importing.different.map((puzzle) => (
              <li key={puzzle.id}>{puzzleTitle(puzzle)}</li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button className="button px-4" onClick={() => finishImport(importing, 'replace')}>
              Use the file’s
            </button>
            <button
              className="button primary px-4"
              onClick={() => finishImport(importing, 'keep-both')}
            >
              Keep both
            </button>
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}
