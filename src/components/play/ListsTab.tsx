import { Fragment, useState, type ReactNode } from 'react';
import type { Entries } from '../../model/attempt.ts';
import { gridTitle, roomTitle } from '../../model/grids.ts';
import {
  addCustomRow,
  changeCustomRow,
  cycleEntry,
  DEFAULT_COUNTS,
  fillEntries,
  highlightEntry,
  removeCustomRow,
  removeEntry,
  ROW_COLORS,
  ROW_SYMBOLS,
  rowEntries,
  setEntries,
  setHint,
  type RowRef,
} from '../../model/lists.ts';
import { annotate } from '../../model/session.ts';
import { Icon } from '../Icon.tsx';
import { Initial } from '../Portrait.tsx';
import { TextField } from '../TextField.tsx';
import { byInitial, type PlayContext } from './context.ts';

type TapMode = 'state' | 'highlight' | 'remove';
interface Choice {
  key: string;
  label: string;
  name: string;
  /** Shown when pointing at it, if that says more than the name. */
  title?: string;
  /** Its location, when there are several. */
  grid?: string;
}

/** The lists from the paper worksheet. They stand beside the board and never change it. */
export function ListsTab({ context }: { context: PlayContext }) {
  const { puzzle, attempt, codes, step } = context;
  const { lists } = attempt.board;
  const [mode, setMode] = useState<TapMode>('state');
  const [adding, setAdding] = useState<string>();
  const [more, setMore] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string>();
  const [newRow, setNewRow] = useState('');

  const several = puzzle.grids.length > 1;
  const rooms: Choice[] = puzzle.grids.flatMap((grid, i) =>
    grid.rooms.map((room) => ({
      key: room.id,
      label: codes.get(room.id)!,
      name: roomTitle(puzzle, room),
      ...(several && {
        title: `${room.name || 'Unnamed room'} · ${gridTitle(grid, i)}`,
        grid: gridTitle(grid, i),
      }),
    })),
  );
  const people: Choice[] = byInitial(puzzle).map(({ id, name, initial }) => ({
    key: id,
    label: initial || '?',
    name,
  }));

  const row = (ref: RowRef, owner: string, choices: Choice[], extra?: ReactNode) => {
    const entries = rowEntries(lists, ref);
    const rowKey = `${ref.list} ${ref.id} ${ref.list === 'custom' ? ref.side : ''}`;
    const open = adding === rowKey;
    const missing = choices.filter(({ key }) => !(key in entries));
    const update = (change: (entries: Entries) => Entries, text: string) =>
      step(
        (board) => ({
          ...board,
          lists: setEntries(board.lists, ref, change(rowEntries(board.lists, ref))),
        }),
        `${owner}: ${text}`,
      );
    const tap = ({ key, name }: Choice) => {
      const entry = entries[key];
      if (!entry) return update((now) => cycleEntry(now, key), `added ${name}`);
      if (mode === 'remove') return update((now) => removeEntry(now, key), `removed ${name}`);
      if (mode === 'highlight') {
        return update(
          (now) => highlightEntry(now, key),
          `${entry.highlighted ? 'stopped highlighting' : 'highlighted'} ${name}`,
        );
      }
      const next = { open: 'crossed out', crossed: 'circled', circled: 'reopened' }[entry.state];
      return update((now) => cycleEntry(now, key), `${next} ${name}`);
    };
    const shown = choices.filter(({ key }) => key in entries || open);
    return (
      <div className="entries">
        {shown.map((choice, i) => {
          const entry = entries[choice.key];
          return (
            <Fragment key={choice.key}>
              {choice.grid && choice.grid !== shown[i - 1]?.grid && (
                <span className="entry-location">{choice.grid}</span>
              )}
              <button
                className="entry"
                data-state={entry?.state ?? 'missing'}
                data-highlighted={entry?.highlighted ?? false}
                title={choice.title ?? choice.name}
                aria-label={`${owner}, ${choice.title ?? choice.name}: ${
                  entry
                    ? { open: 'open', crossed: 'crossed out', circled: 'circled' }[entry.state]
                    : 'not added'
                }`}
                onClick={() => tap(choice)}
              >
                {choice.label}
              </button>
            </Fragment>
          );
        })}
        {open && extra}
        {missing.length > 0 && (
          <button
            className="entry-tool"
            onClick={() =>
              update(
                (now) =>
                  fillEntries(
                    now,
                    missing.map(({ key }) => key),
                  ),
                'filled the row',
              )
            }
          >
            Fill all
          </button>
        )}
        {(missing.length > 0 || extra !== undefined) && (
          <button
            className="entry-tool"
            aria-expanded={open}
            onClick={() => setAdding(open ? undefined : rowKey)}
          >
            {open ? 'Done' : 'Add…'}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="chips items-center" role="group" aria-label="What a tap does">
        {(
          [
            ['state', 'Cross out, circle'],
            ['highlight', 'Highlight'],
            ['remove', 'Remove'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            className="chip"
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="list">
        <h3>People</h3>
        {byInitial(puzzle).map((person) => (
          <div key={person.id} className="list-row">
            <button
              className="flex-none"
              aria-label={`Select ${person.name}`}
              onClick={() => context.tapOwner(person.id)}
            >
              <Initial person={person} />
            </button>
            <div className="min-w-0 flex-1">
              <TextField
                label={`Short clue for ${person.name}`}
                hideLabel
                placeholder={`${person.name}: short clue`}
                value={lists.people[person.id]?.hint ?? ''}
                max={200}
                onSave={(hint) =>
                  step(
                    (board) => ({ ...board, lists: setHint(board.lists, person.id, hint) }),
                    `${person.name}: wrote “${hint}”`,
                  )
                }
              />
              {row({ list: 'people', id: person.id }, person.name, rooms)}
            </div>
          </div>
        ))}
        {puzzle.people.length === 0 && <p className="text-(--text-muted)">No people yet.</p>}
      </section>

      <section className="list">
        <h3>How many in each room</h3>
        {puzzle.grids.map((grid, i) => (
          <Fragment key={grid.id}>
            {several && grid.rooms.length > 0 && <h4 className="location">{gridTitle(grid, i)}</h4>}
            {grid.rooms.map((room) => {
              const saved = Object.keys(lists.counts[room.id] ?? {}).map(Number);
              const top = Math.max(6, ...saved, more[room.id] ?? 0);
              const counts = [
                ...DEFAULT_COUNTS,
                ...Array.from({ length: top - 6 }, (_, i) => String(i + 7)),
              ].map((key) => ({ key, label: key, name: key }));
              const name = roomTitle(puzzle, room);
              const others = new Map([...codes].filter(([id]) => id !== room.id));
              return (
                <div key={room.id} className="list-row">
                  <div className="room-code" title="Short code. Change it if you like.">
                    <TextField
                      label={`Code for ${name}`}
                      hideLabel
                      value={codes.get(room.id)!}
                      max={4}
                      problem={(code) =>
                        [...others.values()].some((c) => c.toUpperCase() === code.toUpperCase())
                          ? 'Taken'
                          : undefined
                      }
                      onSave={(code) =>
                        context.change((a) => {
                          const { [room.id]: _, ...rest } = a.roomCodes;
                          return annotate(a, {
                            roomCodes: code ? { ...rest, [room.id]: code } : rest,
                          });
                        })
                      }
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{room.name || 'Unnamed room'}</span>
                    {row(
                      { list: 'counts', id: room.id },
                      name,
                      counts,
                      <button
                        className="entry-tool"
                        onClick={() => setMore({ ...more, [room.id]: top + 1 })}
                      >
                        More
                      </button>,
                    )}
                  </div>
                </div>
              );
            })}
          </Fragment>
        ))}
      </section>

      <section className="list">
        <h3>Your own rows</h3>
        {lists.custom.map((custom) => {
          const name = custom.name || 'Unnamed row';
          const set = (fields: Partial<typeof custom>, text: string) =>
            step(
              (board) => ({ ...board, lists: changeCustomRow(board.lists, custom.id, fields) }),
              `${name}: ${text}`,
            );
          return (
            <div key={custom.id} className="list-row">
              <button
                className="initial"
                style={{ background: custom.color }}
                aria-label={`Select ${name}`}
                aria-pressed={context.ownerId === custom.id}
                onClick={() => context.tapOwner(custom.id)}
              >
                {custom.symbol}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <TextField
                      label="Name of the row"
                      hideLabel
                      value={custom.name}
                      max={80}
                      onSave={(next) => set({ name: next }, `renamed to ${next}`)}
                    />
                  </div>
                  <button
                    className="button"
                    aria-label={`Change ${name}`}
                    aria-expanded={editing === custom.id}
                    onClick={() => setEditing(editing === custom.id ? undefined : custom.id)}
                  >
                    <Icon name="more" size={18} />
                  </button>
                </div>
                {editing === custom.id && (
                  <div className="flex flex-col gap-2 py-2">
                    <div className="chips" role="group" aria-label="Symbol">
                      {ROW_SYMBOLS.map((symbol) => (
                        <button
                          key={symbol}
                          className="chip"
                          aria-pressed={custom.symbol === symbol}
                          onClick={() => set({ symbol }, 'changed its symbol')}
                        >
                          {symbol}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-8 gap-1" role="group" aria-label="Color">
                      {ROW_COLORS.map((color, i) => (
                        <button
                          key={color}
                          className="swatch"
                          style={{ background: color }}
                          aria-label={`Color ${i + 1}`}
                          aria-pressed={custom.color === color}
                          onClick={() => set({ color }, 'changed its color')}
                        />
                      ))}
                    </div>
                    <button
                      className="button px-3"
                      onClick={() =>
                        step(
                          (board) => removeCustomRow(board, custom.id),
                          `Removed the row ${name} and its marks`,
                        )
                      }
                    >
                      Remove this row and its marks
                    </button>
                  </div>
                )}
                <span className="text-sm text-(--text-muted)">Rooms</span>
                {row({ list: 'custom', id: custom.id, side: 'rooms' }, name, rooms)}
                <span className="text-sm text-(--text-muted)">People</span>
                {row({ list: 'custom', id: custom.id, side: 'people' }, name, people)}
              </div>
            </div>
          );
        })}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = newRow.trim();
            if (!name) return;
            const id = crypto.randomUUID();
            step(
              (board) => ({ ...board, lists: addCustomRow(board.lists, name, id) }),
              `Added the row ${name}`,
            );
            setNewRow('');
          }}
        >
          <input
            className="field min-w-0 flex-1"
            placeholder="New row, such as Outlaw"
            aria-label="Name of a new row"
            maxLength={80}
            value={newRow}
            onChange={(event) => setNewRow(event.target.value)}
          />
          <button className="button px-3" disabled={!newRow.trim()}>
            Add
          </button>
        </form>
      </section>
    </>
  );
}
