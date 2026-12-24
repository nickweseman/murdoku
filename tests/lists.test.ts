import { describe, expect, it } from 'vitest';
import { attemptSchema, createAttempt, emptyBoard } from '../src/model/attempt.ts';
import {
  addCustomRow,
  cycleEntry,
  DEFAULT_COUNTS,
  fillEntries,
  highlightEntry,
  removeCustomRow,
  removeEntry,
  roomCodes,
  rowEntries,
  setEntries,
  setHint,
  suggestCode,
  type RowRef,
} from '../src/model/lists.ts';
import { addPeople, parsePeople } from '../src/model/people.ts';
import { marksAt, markSquares } from '../src/model/play.ts';
import { createPuzzle } from '../src/model/puzzle.ts';
import { changeRoom, paintRoom, roomAt } from '../src/model/rooms.ts';

const ROOMS = ['Bedroom', 'Bathroom', 'Pool House', 'Porch', 'Library', 'Hall'];

let ids = 0;
/** Nine suspects, a victim and six rooms, like the paper worksheet. */
function worksheet() {
  const names = ['Al', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ivy'];
  const base = createPuzzle(6, 6);
  let grid = base.grids[0]!;
  ROOMS.forEach((name, row) => {
    const squares = Array.from({ length: 6 }, (_, c) => `${row},${c}`);
    grid = paintRoom(grid, squares, { newId: () => `made${ids++}`, remembered: [] });
    grid = changeRoom(grid, roomAt(grid, `${row},0`)!.id, { name });
  });
  // Ids by row, so the tests can name them.
  grid = {
    ...grid,
    rooms: grid.rooms.map((room) => ({ ...room, id: `room${ROOMS.indexOf(room.name)}` })),
  };
  const text = `${names.map((n) => `${n}: He sat.`).join('\n')}\nVic (victim): She was there.`;
  return addPeople({ ...base, grids: [grid] }, parsePeople(text));
}

describe('solving lists', () => {
  it('hold the whole worksheet', () => {
    const puzzle = worksheet();
    const rooms = puzzle.grids[0]!.rooms.map((room) => room.id);
    expect(rooms).toHaveLength(6);
    let { lists } = emptyBoard();
    for (const { id } of puzzle.people) {
      const ref: RowRef = { list: 'people', id };
      lists = setEntries(lists, ref, fillEntries(rowEntries(lists, ref), rooms));
      lists = setHint(lists, id, 'by chair');
    }
    for (const id of rooms) {
      const ref: RowRef = { list: 'counts', id };
      lists = setEntries(lists, ref, fillEntries({}, DEFAULT_COUNTS));
    }
    lists = addCustomRow(lists, 'Outlaw', 'outlaw');
    lists = setEntries(
      lists,
      { list: 'custom', id: 'outlaw', side: 'people' },
      fillEntries(
        {},
        puzzle.people.map((p) => p.id),
      ),
    );
    const attempt = { ...createAttempt(puzzle), board: { ...emptyBoard(), lists } };
    expect(attemptSchema.safeParse(attempt).error).toBeUndefined();
    expect(Object.keys(lists.people)).toHaveLength(10);
  });

  it('change entries one state at a time', () => {
    let entries = cycleEntry({}, 'a');
    expect(entries.a!.state).toBe('open');
    entries = highlightEntry(cycleEntry(entries, 'a'), 'a');
    expect(entries.a).toEqual({ state: 'crossed', highlighted: true });
    expect(cycleEntry(cycleEntry(entries, 'a'), 'a').a!.state).toBe('open');
    // Filling the row leaves what is there alone.
    expect(fillEntries(entries, ['a', 'b']).a).toEqual(entries.a);
    expect(removeEntry(entries, 'a')).toEqual({});
  });

  it('never change the board, and custom rows mark beside people', () => {
    const puzzle = worksheet();
    const grid = puzzle.grids[0]!;
    const [al] = puzzle.people;
    const mark = (ownerId: string) =>
      ({ tool: 'mark', ownerId, on: true, restore: false }) as const;
    let board = markSquares(emptyBoard(), grid, ['0,0', '0,1'], mark(al!.id)).board;
    const { marks } = board;
    const ref: RowRef = { list: 'people', id: al!.id };
    const entries = cycleEntry(cycleEntry({}, 'room0'), 'room0');
    board = { ...board, lists: setEntries(board.lists, ref, entries) };
    expect(board.marks).toBe(marks);
    board = { ...board, lists: addCustomRow(board.lists, 'Outlaw', 'outlaw') };
    board = markSquares(board, grid, ['0,1', '0,2'], mark('outlaw')).board;
    expect(marksAt(board, grid, '0,1')!.owners).toEqual({
      [al!.id]: 'possible',
      outlaw: 'possible',
    });
    const without = removeCustomRow(board, 'outlaw');
    expect(without.marks).toEqual(marks);
    expect(without.lists.custom).toEqual([]);
  });

  it('give every room a different code and keep the player’s own', () => {
    expect(suggestCode('Pool House', new Set())).toBe('PH');
    expect(suggestCode('Bedroom', new Set())).toBe('B');
    expect(suggestCode('Bathroom', new Set(['B']))).toBe('BA');
    expect(suggestCode('???', new Set(['?1']))).toBe('?2');
    const puzzle = worksheet();
    const codes = roomCodes(puzzle, { room1: 'B' });
    expect(codes.get('room1')).toBe('B');
    expect(codes.get('room0')).toBe('BE');
    expect(new Set(codes.values()).size).toBe(6);
  });
});
