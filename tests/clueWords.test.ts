import { describe, expect, it } from 'vitest';
import { factor, readSettings } from '../src/lib/settings.ts';
import {
  clueSegments,
  plainDirections,
  pointedPeople,
  termSquares,
  TERMS,
} from '../src/model/clueWords.ts';
import { createAttempt } from '../src/model/attempt.ts';
import { addObject } from '../src/model/objects.ts';
import { createPerson } from '../src/model/people.ts';
import { markSquares, startAction } from '../src/model/play.ts';
import { createPuzzle, type Puzzle } from '../src/model/puzzle.ts';
import { cutSquares, paintRoom, renameRoom } from '../src/model/rooms.ts';

function setup(): Puzzle {
  const puzzle = createPuzzle(6, 6);
  const ids = ['west', 'judge'];
  const context = { newId: () => ids.shift() ?? crypto.randomUUID(), remembered: [] };
  let grid = puzzle.grids[0]!;
  const square = (rows: number[], columns: number[]) =>
    rows.flatMap((r) => columns.map((c) => `${r},${c}`));
  grid = paintRoom(grid, square([0, 1], [0, 1, 2]), context);
  grid = paintRoom(grid, square([3, 4, 5], [3, 4, 5]), context);
  grid = renameRoom(renameRoom(grid, 'west', 'West Wing'), 'judge', 'Judge’s Table');
  grid = addObject(addObject(grid, 'table', ['0,0'], 't'), 'armchair', ['1,1'], 'a');
  const people = [
    { ...createPerson({ name: 'Will', clue: '' }, []), gender: 'man' as const },
    { ...createPerson({ name: 'Rose', clue: '' }, []), gender: 'woman' as const, isVictim: true },
  ];
  return { ...puzzle, grids: [{ ...grid, edges: { ...grid.edges, 'v:0:3': 'door' } }], people };
}
const found = (puzzle: Puzzle, clue: string) =>
  clueSegments(puzzle, clue)
    .filter((s) => s.term || s.rooms.length || s.objects.length || s.people.length)
    .map((s) => s.text);

describe('words in clues', () => {
  it('finds the things of Volume 3 by the words of its clues', () => {
    const puzzle = createPuzzle(6, 6);
    let grid = addObject(puzzle.grids[0]!, 'jeep', ['0,0', '0,1'], 'truck');
    grid = addObject(grid, 'babygorilla', ['1,0'], 'ape');
    grid = addObject(grid, 'oilslick', ['1,1'], 'oil');
    grid = addObject(grid, 'float', ['2,0', '2,1', '3,0', '3,1'], 'rear');
    grid = addObject(grid, 'floatfront', ['2,2', '2,3', '3,2', '3,3'], 'front');
    const both = { ...puzzle, grids: [grid] };
    expect(found(both, 'He was inside the truck.')).toContain('truck');
    expect(found(both, 'There was a baby gorilla in her row.')).toContain('baby gorilla');
    expect(found(both, 'He was on an oil puddle.')).toContain('oil puddle');
    const float = clueSegments(both, 'She was on a float.').find((s) => s.text === 'float');
    expect(float?.objects).toHaveLength(2);
  });

  it('loses no letter of the clue', () => {
    const puzzle = setup();
    for (const clue of ['', '…', 'He was “beside” a table, (alone)!', 'Row 3. 2nd column?']) {
      expect(
        clueSegments(puzzle, clue)
          .map((s) => s.text)
          .join(''),
      ).toBe(clue);
    }
  });

  it('takes the longest name', () => {
    const puzzle = setup();
    const clue = 'She was at the Judge’s Table, alone with Will.';
    expect(found(puzzle, clue)).toEqual(['Judge’s Table', 'alone with', 'Will']);
    const [room] = clueSegments(puzzle, clue).filter((s) => s.rooms.length);
    expect(room).toMatchObject({ rooms: ['judge'], objects: [] });
  });

  it('tells containers apart by color, and knows them without one', () => {
    const puzzle = setup();
    let grid = addObject(puzzle.grids[0]!, 'redcontainer', ['3,0', '3,1'], 'red');
    grid = addObject(grid, 'bluecontainer', ['5,0', '5,1'], 'blue');
    const pointed = (clue: string) =>
      clueSegments({ ...puzzle, grids: [grid] }, clue).flatMap((s) => s.objects);
    expect(pointed('He was near a red container.')).toEqual(['red']);
    expect(pointed('He was near a container.').sort()).toEqual(['blue', 'red']);
  });

  it('knows names only with a capital letter', () => {
    expect(found(setup(), 'He rose and will sit in a chair')).toEqual(['chair']);
  });

  it('finds numbered rows and columns', () => {
    const lines = (clue: string) => clueSegments(setup(), clue).flatMap((s) => s.line ?? []);
    expect(lines('in the third row or column 5')).toEqual([
      { kind: 'row', number: 3 },
      { kind: 'column', number: 5 },
    ]);
    expect(lines('in the 2nd column, two rows down')).toEqual([{ kind: 'column', number: 2 }]);
  });

  it('points out corners, doors and kinds of people', () => {
    const puzzle = setup();
    const id = puzzle.grids[0]!.id;
    expect([...termSquares(puzzle, 'corner').get(id)!].slice(0, 4).sort()).toEqual([
      '0,0',
      '0,2',
      '1,0',
      '1,2',
    ]);
    expect([...termSquares(puzzle, 'door').get(id)!].sort()).toEqual(['0,2', '0,3']);
    const [will, rose] = puzzle.people;
    const who = (clue: string) =>
      clueSegments(puzzle, clue).flatMap((s) => pointedPeople(puzzle.people, s));
    expect(who('a man')).toEqual([will!.id]);
    expect(who('the victim')).toEqual([rose!.id]);
  });

  it('says directions in plain words, but not in names', () => {
    const plain = (clue: string) => plainDirections(setup(), clue);
    expect(plain('One row north of Rose, east of a table')).toBe(
      'One row above Rose, to the right of a table',
    );
    expect(plain('She was to the southwest of him')).toBe('She was below and to the left of him');
    expect(plain('He was in the West Wing')).toBe('He was in the West Wing');
  });

  it('explains every term once', () => {
    const words = TERMS.flatMap((term) => term.words);
    expect(new Set(words).size).toBe(words.length);
  });
});

describe('an X on an object', () => {
  it('is possible, unlike other marks, and never on a cut-away square', () => {
    const puzzle = setup();
    const grid = cutSquares(puzzle.grids[0]!, ['5,0'], true, {
      newId: () => crypto.randomUUID(),
      remembered: [],
    });
    const { board } = createAttempt(puzzle);
    const x = { tool: 'x', on: true } as const;
    expect(startAction(board, grid, '0,0', 'x', {})).toEqual(x);
    expect(startAction(board, grid, '0,0', 'mark', { ownerId: 'p' })).toBeUndefined();
    expect(markSquares(board, grid, ['0,0', '0,1', '5,0'], x).count).toBe(2);
  });
});

it('reads the choice about X marks, and starts with none', () => {
  expect(readSettings({ crossLines: 'ask' }).crossLines).toBe('ask');
  expect(readSettings({ crossLines: 'sometimes', xOnObjects: false })).toEqual(readSettings({}));
  expect(readSettings({}).crossLines).toBe('off');
});

it('turns a strength into a factor', () => {
  expect([0, 25, 50, 100].map((value) => factor(value, 0.5, 2))).toEqual([0.5, 0.75, 1, 2]);
});
