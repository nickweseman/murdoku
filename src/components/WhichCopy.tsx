import { useState } from 'react';
import type { Choice, Question } from '../lib/sync.ts';
import type { LocalRecord } from '../lib/syncStore.ts';
import { puzzleTitle } from '../model/library.ts';
import type { Puzzle } from '../model/puzzle.ts';
import { Thumbnail } from './BoardArt.tsx';
import { Sheet } from './Sheet.tsx';

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function describe(record: LocalRecord): string[] {
  if (record.kind === 'puzzle') {
    const { puzzle, history } = record.value;
    const rooms = puzzle.grids.reduce((n, grid) => n + grid.rooms.length, 0);
    const objects = puzzle.grids.reduce((n, grid) => n + grid.objects.length, 0);
    return [
      `Changed ${when(puzzle.updatedAt)}` + (puzzle.archived ? '. Archived' : ''),
      [count(rooms, 'room'), count(objects, 'object')].join(', '),
      [
        puzzle.people.length === 1 ? '1 person' : `${puzzle.people.length} people`,
        count(history.steps.length, 'step'),
      ].join(', '),
    ];
  }
  if (record.kind === 'attempt') {
    const { board, history, updatedAt } = record.value;
    const marked = Object.values(board.marks).reduce((n, grid) => n + Object.keys(grid).length, 0);
    const last = history.steps.find((step) => step.id === history.current)?.text;
    return [
      `Changed ${when(updatedAt)}`,
      `${count(marked, 'marked square')}, ${Object.keys(board.placements).length} placed`,
      count(history.steps.length, 'step') + (last ? `. Last: ${last}` : ''),
    ];
  }
  return [];
}

/** Asks what to do about something that changed on two devices. */
export function WhichCopy(props: {
  question: Question;
  /** The board as it is here, for marks. */
  board: Puzzle | undefined;
  /** Whose marks they are. */
  player: string | undefined;
  onAnswer: (choice: Choice) => Promise<void>;
  onClose: () => void;
}) {
  const { question } = props;
  const [busy, setBusy] = useState(false);
  const answer = (choice: Choice) => {
    setBusy(true);
    void props.onAnswer(choice).finally(() => setBusy(false));
  };

  if (question.type !== 'changed') {
    const there = question.type === 'deleted-there';
    return (
      <Sheet title="Keep this board?" onClose={props.onClose}>
        <div className="flex items-center gap-3">
          <Thumbnail grid={question.board.grids[0]!} className="h-20 w-20 flex-none" />
          <p>
            {there
              ? `“${puzzleTitle(question.board)}” was deleted on another device, but it has changes here that were never synced.`
              : `You deleted “${puzzleTitle(question.board)}” here, but it was changed on another device after that.`}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            className="button danger px-4"
            disabled={busy}
            onClick={() => answer(there ? 'theirs' : 'mine')}
          >
            Delete it everywhere
          </button>
          <button
            className="button primary px-4"
            disabled={busy}
            onClick={() => answer(there ? 'mine' : 'theirs')}
          >
            Keep it
          </button>
        </div>
      </Sheet>
    );
  }

  const isBoard = question.mine.kind === 'puzzle';
  const copies = [
    { choice: 'mine' as const, name: 'This device', record: question.mine },
    { choice: 'theirs' as const, name: 'Other device', record: question.theirs },
  ];
  const picture = (record: LocalRecord) =>
    record.kind === 'puzzle' ? record.value.puzzle.grids[0] : props.board?.grids[0];
  return (
    <Sheet
      title={isBoard ? 'Which board do you want to use?' : 'Which marks do you want to use?'}
      onClose={props.onClose}
    >
      <p>
        {isBoard
          ? 'This board was'
          : `${props.player ? `${props.player}: the` : 'The'} marks on “${props.board ? puzzleTitle(props.board) : 'a board'}” were`}{' '}
        changed on two devices.{' '}
        {isBoard
          ? 'The one you don’t pick is kept as an archived copy.'
          : 'The ones you don’t pick are kept under earlier attempts.'}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {copies.map(({ choice, name, record }) => {
          const grid = picture(record);
          return (
            <section key={choice} className="flex min-w-0 flex-col gap-2" aria-label={name}>
              <h3 className="font-bold">{name}</h3>
              {isBoard && grid && <Thumbnail grid={grid} className="h-28 w-full" />}
              {record.kind === 'puzzle' && (
                <p className="truncate font-bold">{puzzleTitle(record.value.puzzle)}</p>
              )}
              <div className="flex-1 text-sm text-(--text-muted)">
                {describe(record).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <button
                className="button primary px-3"
                disabled={busy}
                onClick={() => answer(choice)}
              >
                Use this one
              </button>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
