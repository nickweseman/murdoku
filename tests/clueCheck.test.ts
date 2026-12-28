import { describe, expect, it } from 'vitest';
import { emptyBoard } from '../src/model/attempt.ts';
import { checkClues } from '../src/model/clueCheck.ts';
import { addObject } from '../src/model/objects.ts';
import { placePerson } from '../src/model/play.ts';
import {
  createGrid,
  createPuzzle,
  type Grid,
  type Person,
  type Puzzle,
} from '../src/model/puzzle.ts';

/** Two rooms of three columns each on a board of six by six, with a wall between them. */
function house(kitchen?: string): Grid {
  const squares = (from: number) =>
    Array.from({ length: 18 }, (_, i) => `${Math.floor(i / 3)},${from + (i % 3)}`);
  const room = (id: string, name: string, from: number) => ({
    id,
    name,
    squares: squares(from),
    color: '#ffffff',
    labelSquare: `0,${from}`,
  });
  let grid = {
    ...createGrid(6, 6),
    rooms: [
      { ...room('k', 'Kitchen', 0), type: kitchen },
      room('g', 'Garden', 3),
    ] as unknown as Grid['rooms'],
    edges: Object.fromEntries(Array.from({ length: 6 }, (_, r) => [`v:${r}:3`, 'wall'])),
  } as Grid;
  grid = addObject(grid, 'table', ['2,2'], 't');
  grid = addObject(grid, 'chair', ['4,4'], 'c');
  return addObject(grid, 'chair', ['0,0'], 'c2');
}

type Place = [name: string, square: string, more?: Partial<Person>];
/** What the check says about Ann's clue with these people on the board. */
function judge(
  clue: string,
  places: Place[],
  more: Partial<Puzzle> = {},
  absent: string[] = [],
  kitchen?: string,
) {
  const grid = house(kitchen);
  const people = [...places.map(([name]) => name), ...absent].map((name, i): Person => ({
    id: name,
    name,
    initial: name[0]!,
    color: '#224488',
    clue: i ? '' : clue,
    gender: ['Ann', 'Eve'].includes(name) ? 'woman' : 'man',
    traits: [],
    isVictim: name === 'Vic',
    ...places[i]?.[2],
  }));
  const puzzle: Puzzle = { ...createPuzzle(6, 6), grids: [grid], people, ...more };
  const board = places.reduce(
    (now, [name, square]) => placePerson(now, grid, name, square).board,
    emptyBoard(),
  );
  const { broken, fits, waiting, unread } = checkClues(puzzle, board);
  if (broken.length) return 'broken';
  if (unread.length) return 'unread';
  if (waiting.length) return 'waiting';
  return fits ? 'fits' : 'nothing';
}

describe('checking clues', () => {
  it.each<[string, Place[], string]>([
    ['She was in the Kitchen.', [['Ann', '1,1']], 'fits'],
    ['She was in the Kitchen.', [['Ann', '1,4']], 'broken'],
    ['She was not in the Kitchen.', [['Ann', '1,4']], 'fits'],
    ['She was in the Kitchen or in the Garden.', [['Ann', '1,4']], 'fits'],
    ['She was beside a table.', [['Ann', '2,1']], 'fits'],
    ['She was beside a table.', [['Ann', '1,1']], 'broken'],
    // The wall is between them.
    ['She was beside a table.', [['Ann', '2,3']], 'broken'],
    ['She was sitting in a chair.', [['Ann', '4,4']], 'fits'],
    ['She was sitting in a chair in the Kitchen.', [['Ann', '4,4']], 'broken'],
    ['She was beside either a table or a chair.', [['Ann', '0,1']], 'fits'],
    ['She was in the Kitchen, beside a table.', [['Ann', '0,1']], 'broken'],
    ['She was not beside a chair or a table.', [['Ann', '2,1']], 'broken'],
    ['She was in the last column.', [['Ann', '3,5']], 'fits'],
    ['She was in either the first or last column.', [['Ann', '3,0']], 'fits'],
    ['She was in either the first or last column.', [['Ann', '3,1']], 'broken'],
    ['She was in a corner of her room.', [['Ann', '5,3']], 'fits'],
    ['She was beside a wall.', [['Ann', '3,2']], 'fits'],
    ['She was beside a wall.', [['Ann', '3,1']], 'broken'],
  ])('%s %j is %s', (clue, places, result) => {
    expect(judge(clue, places)).toBe(result);
  });

  it.each<[string, Place[], string]>([
    [
      'She was north of Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ],
      'fits',
    ],
    [
      'She was exactly two rows north of Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ],
      'broken',
    ],
    [
      'She was one row north and three columns west of Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ],
      'fits',
    ],
    [
      'She was southeast of Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ],
      'broken',
    ],
    [
      'She was with Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ],
      'fits',
    ],
    [
      'She was not with Bob.',
      [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ],
      'broken',
    ],
    [
      'She was alone.',
      [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ],
      'fits',
    ],
    [
      'She was alone with Bob in the Kitchen.',
      [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ],
      'fits',
    ],
    [
      'She was alone in the Kitchen with a man.',
      [
        ['Ann', '1,1'],
        ['Eve', '3,0'],
        ['Bob', '3,4'],
      ],
      'broken',
    ],
    [
      'She was alone with Bob and Cid in the Kitchen.',
      [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Cid', '5,2'],
      ],
      'fits',
    ],
    [
      'She was alone with the murderer.',
      [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Cid', '5,2'],
      ],
      'broken',
    ],
    [
      'She was the only person sitting in a chair.',
      [
        ['Ann', '4,4'],
        ['Bob', '0,0'],
      ],
      'broken',
    ],
    [
      'She was the only woman sitting in a chair.',
      [
        ['Ann', '4,4'],
        ['Bob', '0,0'],
      ],
      'fits',
    ],
  ])('%s %j is %s', (clue, places, result) => {
    expect(judge(clue, places)).toBe(result);
  });

  it('waits for people who aren’t placed, but sees what is already impossible', () => {
    expect(judge('She was alone.', [['Ann', '1,1']], {}, ['Bob'])).toBe('waiting');
    expect(judge('She was north of Bob.', [['Ann', '1,1']], {}, ['Bob'])).toBe('waiting');
    expect(
      judge(
        'She was alone.',
        [
          ['Ann', '1,1'],
          ['Bob', '3,0'],
        ],
        {},
        ['Cid'],
      ),
    ).toBe('broken');
  });

  it.each([
    'She was not beside it.',
    'She was sitting in the Kitchen.',
    'She was beside a table that Bob had painted.',
    'She was in the Kitchen, looking for a chair.',
    'She was not in the Kitchen, beside a table.',
    'Not an outlaw.',
    'Bob was in the Garden.',
  ])('leaves “%s” to the player', (clue) => {
    expect(
      judge(clue, [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('unread');
  });

  it('counts for clues about the whole case', () => {
    const say = (text: string, places: Place[]) => judge('', places, { generalClues: [text] });
    expect(
      say('There was no empty room.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('broken');
    expect(
      say('There was no empty room.', [
        ['Ann', '1,1'],
        ['Bob', '3,4'],
      ]),
    ).toBe('fits');
    expect(
      say('There are four empty rows.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('fits');
    expect(say('There was exactly one person in a chair.', [['Ann', '0,0']])).toBe('fits');
    expect(say('At least one person was on a chair.', [['Ann', '1,1']])).toBe('broken');
  });

  it('keeps nobles in and villagers out of royal areas', () => {
    const say = (group: string, square: string, isVictim = false) =>
      judge('', [['Ann', square, { group, isVictim }]], {}, [], 'Royal');
    expect(say('Noble', '1,1')).toBe('fits');
    expect(say('Noble', '1,4')).toBe('broken');
    expect(say('Villager', '1,1')).toBe('broken');
    expect(say('Villager', '1,4')).toBe('fits');
    expect(say('Knight', '1,1')).toBe('nothing');
    // Not known for the victim, so that is left to the player.
    expect(say('Noble', '1,4', true)).toBe('unread');
    expect(say('Noble', '1,1', true)).toBe('fits');
  });

  it('says nothing is wrong where the player has to find out what is where', () => {
    const more = { specialRules: ['To solve this case, find out which room is which.'] };
    expect(judge('She was in the Kitchen.', [['Ann', '1,4']], more)).toBe('unread');
  });
});
