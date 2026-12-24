import { describe, expect, it } from 'vitest';
import { addFound, drawRooms } from '../src/model/assemble.ts';
import { clueSegments } from '../src/model/clueWords.ts';
import { objectType } from '../src/model/objects.ts';
import { createPerson } from '../src/model/people.ts';
import { createGrid, createPuzzle, type Grid } from '../src/model/puzzle.ts';
import { readRooms, readText } from '../src/model/reading.ts';

/** What pages of the second book needed. All boards and words here are invented. */
const PART = { rows: [0, 4], columns: [0, 4] } as {
  rows: [number, number];
  columns: [number, number];
};
const thing = (type: string, ...squares: string[]) => ({
  type,
  name: objectType(type).name,
  squares,
  sure: 'high' as const,
});
const copy = (blocked: string[], hidden: string[] = []) => ({
  blocked: new Set(blocked),
  hidden: new Set(hidden),
});
const add = (found: ReturnType<typeof thing>[], ...more: [object?, ReturnType<typeof copy>?]) =>
  addFound(createGrid(4, 4), PART, found, (more[0] ?? []) as never, {}, [], more[1]);
const placed = (grid: Grid) =>
  grid.objects.map(({ type, squares }) => `${type} ${squares.join(' ')}`);

describe('objects that were read together', () => {
  it('come apart, except things that cover several squares', () => {
    const { grid } = add([
      thing('fishtask', '0,0', '0,1', '3,3'),
      thing('bed', '1,0', '1,1', '3,0', '3,1'),
      thing('rug', '0,3', '1,3', '1,2'),
    ]);
    expect(placed(grid)).toEqual([
      'fishtask 0,0',
      'fishtask 0,1',
      'fishtask 3,3',
      'bed 1,0 1,1',
      'bed 3,0 3,1',
      'rug 0,3 1,3 1,2',
    ]);
  });
});

describe('the small copy and objects', () => {
  const legend = [{ name: 'Barrel', type: 'barrel', canBeOccupied: true }];

  it('decides who can stand where, whatever was read from the legend', () => {
    const { grid } = add(
      [thing('barrel', '1,1'), thing('bed', '2,1', '2,2')],
      legend,
      copy(['1,1']),
    );
    expect(grid.objects.map((object) => object.canBeOccupied)).toEqual([false, true]);
  });

  it('says nothing under a finger', () => {
    const { grid } = add([thing('barrel', '1,1')], legend, copy([], ['1,1']));
    expect(grid.objects[0]!.canBeOccupied).toBe(true);
  });

  it('leaves out water that people can stand in, and asks about gray squares without a thing', () => {
    const { grid, items } = add([thing('deepwater', '0,0', '0,1')], [], copy(['3,3']));
    expect(grid.objects).toEqual([]);
    expect(items.map((item) => item.squares)).toEqual([['3,3']]);
  });
});

describe('rooms of a page', () => {
  const map = ['AAAA', 'WWWW', 'AAAA', 'BBBB'].map((row) => [...row]);
  const rooms = [
    { key: 'A', name: 'CREEK', labelSquares: ['1,2'], type: '', floor: 'water' },
    { key: 'W', name: 'BRIG', labelSquares: ['2,2'], type: 'Ship', floor: 'planks' },
    { key: 'B', name: 'BEACH', labelSquares: ['4,2'], type: '', floor: 'sand' },
  ].map((room) => ({ ...room, confidence: 'high' }));
  const reading = readRooms(
    JSON.stringify({ heading: '', roomMap: map, rooms, otherFloors: [], openings: [] }),
    4,
    4,
  )!;
  const corners = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
  const at = { row: 0, column: 0 };
  const photo = { pictureId: 'page', corners, rows: 4, columns: 4, at };
  const lines = new Map<string, number>();
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (r > 0) lines.set(`h:${r}:${c}`, 1);
      if (c > 0) lines.set(`v:${r}:${c}`, 0);
    }
  }
  const { grid, items } = drawRooms({ ...createGrid(4, 4), photo }, { lines, busy: {} }, reading);

  it('join the pieces of one room and keep what kind it is', () => {
    expect(grid.rooms.map(({ name, squares }) => [name, squares.length]).sort()).toEqual([
      ['Beach', 4],
      ['Brig', 4],
      ['Creek', 8],
    ]);
    expect(grid.rooms.find((room) => room.name === 'Brig')!.type).toBe('Ship');
    expect(items.some((item) => item.why.includes('separate pieces'))).toBe(true);
  });
});

describe('rooms side by side', () => {
  it('stay apart when a model takes both for one', () => {
    const map = ['AAAA', 'AAAA', 'AAAA', 'BBBB'].map((row) => [...row]);
    const rooms = ['A', 'B'].map((key) => ({
      ...{ key, name: `ROOM ${key}`, labelSquares: [key === 'A' ? '1,1' : '4,1'], type: '' },
      ...{ floor: 'plain', confidence: 'high' },
    }));
    const answer = { heading: '', roomMap: map, rooms, otherFloors: [], openings: [] };
    const lines = new Map<string, number>();
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (r > 0) lines.set(`h:${r}:${c}`, r === 2 ? 0 : 1);
        if (c > 0) lines.set(`v:${r}:${c}`, 0);
      }
    }
    const corners = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
    const photo = { pictureId: 'p', corners, rows: 4, columns: 4, at: { row: 0, column: 0 } };
    const reading = readRooms(JSON.stringify(answer), 4, 4)!;
    const { grid } = drawRooms({ ...createGrid(4, 4), photo }, { lines, busy: {} }, reading);
    expect(grid.rooms).toHaveLength(3);
  });
});

describe('words on a page', () => {
  it('keeps kinds of people and leaves out the line to fill in', () => {
    const people = [
      { name: 'Ada', clue: 'She sat.', isVictim: false, group: 'Knight', confidence: 'high' },
    ];
    const text = readText(
      JSON.stringify({
        people,
        specialRules: ['The murderer is...', 'Knights stand.'],
        legend: [],
      }),
    )!;
    expect(text.people[0]!.group).toBe('Knight');
    expect(text.specialRules).toEqual(['Knights stand.']);
  });

  it('points from “every knight” and “a ship” to the people and the rooms', () => {
    const puzzle = createPuzzle(4, 4);
    const ada = { ...createPerson({ name: 'Ada', clue: '' }, []), group: 'Knight' };
    const room = { id: 'brig', name: 'Brig', type: 'Ship', tint: '#ffffff', squares: ['0,0'] };
    const grids = [{ ...puzzle.grids[0]!, rooms: [room] }];
    const segments = clueSegments(
      { ...puzzle, grids, people: [ada] },
      'Every knight was on a ship.',
    );
    expect(segments.find(({ text }) => text === 'knight')!.people).toEqual([ada.id]);
    expect(segments.find(({ text }) => text === 'ship')!.rooms).toEqual(['brig']);
  });
});
