import { describe, expect, it } from 'vitest';
import { emptyBoard } from '../src/model/attempt.ts';
import { checkClues, checkVerdict } from '../src/model/clueCheck.ts';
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
    // Per Volume 2 p. 12, the crown rule applies to every character, including the victim.
    expect(say('Noble', '1,4', true)).toBe('broken');
    expect(say('Noble', '1,1', true)).toBe('fits');
  });

  it('says nothing is wrong where the player has to find out what is where', () => {
    const more = { specialRules: ['To solve this case, find out which room is which.'] };
    expect(judge('She was in the Kitchen.', [['Ann', '1,4']], more)).toBe('unread');
  });

  it('reads relative clauses, other-person clues, and does not misread alone-with-object', () => {
    // “Alone with someone on a chair” means the other person is on a chair, not Ann.
    expect(
      judge('She was alone with someone on a chair.', [
        ['Ann', '1,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was alone with someone on a chair.', [
        ['Ann', '0,0'],
        ['Bob', '1,1'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was with a man who was beside a table.', [
        ['Ann', '1,1'],
        ['Bob', '2,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was with a man who was beside a table.', [
        ['Ann', '1,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was alone with Bob and a woman.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Eve', '5,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was alone with Bob and a woman.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Cid', '5,2'],
        ['Eve', '1,4'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was north of every man.', [
        ['Ann', '0,1'],
        ['Bob', '2,4'],
        ['Cid', '4,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was north of every man.', [
        ['Ann', '3,1'],
        ['Bob', '2,4'],
        ['Cid', '4,2'],
      ]),
    ).toBe('broken');
    expect(
      judge('There was a man one row north of her.', [
        ['Ann', '2,1'],
        ['Bob', '1,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('There was a man one row north of her.', [
        ['Ann', '2,1'],
        ['Bob', '0,4'],
      ]),
    ).toBe('broken');
    expect(
      judge('There was a man one row north of her and one row south of her.', [
        ['Ann', '2,1'],
        ['Bob', '1,4'],
        ['Cid', '3,5'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was alone in a room with a man who was on a chair.', [
        ['Ann', '1,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('fits');
    // Gender inferred from “his”/“her” in a suspect’s clue even when `gender` is omitted.
    expect(
      judge('She was alone with a man.', [
        ['Ann', '1,1'],
        ['Bob', '3,0', { gender: undefined, clue: 'There was a table in his room.' }],
      ]),
    ).toBe('fits');
    expect(
      judge('One row above her, there was a man in a chair.', [
        ['Ann', '1,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('Someone else in her room was beside a table.', [
        ['Ann', '0,0'],
        ['Bob', '2,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('Everyone in her room was sitting in a chair.', [
        ['Ann', '0,0'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('Everyone in her room was sitting in a chair.', [
        ['Ann', '0,0'],
        ['Bob', '1,1'],
      ]),
    ).toBe('broken');
    expect(
      judge('No one in her room was beside a table.', [
        ['Ann', '0,0'],
        ['Bob', '1,1'],
      ]),
    ).toBe('fits');
    // Close wordings that must stay unread.
    expect(
      judge('She was with a man who liked coffee.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('unread');
    expect(
      judge('She was alone with a man and another man.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Cid', '5,2'],
      ]),
    ).toBe('unread');
  });

  it('reads spatial, line, count, and object-in-line clues', () => {
    expect(judge('She was on the border of the grid.', [['Ann', '0,1']])).toBe('fits');
    expect(judge('She was on the border of the grid.', [['Ann', '1,1']])).toBe('broken');
    expect(judge('She was in the top row of her room.', [['Ann', '0,1']])).toBe('fits');
    expect(judge('She was in the top row of her room.', [['Ann', '1,1']])).toBe('broken');
    expect(judge('She was in the top left corner of the Kitchen.', [['Ann', '0,0']])).toBe('fits');
    expect(judge('She was in the top left corner of the Kitchen.', [['Ann', '0,2']])).toBe(
      'broken',
    );
    expect(judge('There was a table in her room, in the same row.', [['Ann', '2,0']])).toBe('fits');
    expect(judge('There was a table in her room, in the same row.', [['Ann', '1,0']])).toBe(
      'broken',
    );
    expect(
      judge('She was in the same column as a table, in the same room.', [['Ann', '4,2']]),
    ).toBe('fits');
    expect(judge('She was beside a table, directly north of it.', [['Ann', '1,2']])).toBe('fits');
    expect(judge('She was beside a table, directly north of it.', [['Ann', '2,1']])).toBe('broken');
    expect(judge('She was east of the table.', [['Ann', '1,4']])).toBe('fits');
    expect(judge('She was east of the table.', [['Ann', '1,1']])).toBe('broken');
    expect(
      judge('She was north of Bob, in a different room.', [
        ['Ann', '1,1'],
        ['Bob', '2,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was north of Bob, in a different room.', [
        ['Ann', '1,1'],
        ['Bob', '2,0'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was alone with two men.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Cid', '5,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was alone with two men.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
        ['Eve', '5,2'],
      ]),
    ).toBe('broken');
    expect(
      judge('The row directly above her was empty.', [
        ['Ann', '2,1'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('The row directly above her was empty.', [
        ['Ann', '2,1'],
        ['Bob', '1,4'],
      ]),
    ).toBe('broken');
    expect(
      judge(
        '',
        [
          ['Ann', '1,1'],
          ['Bob', '2,1'],
        ],
        { generalClues: ['Every man was beside a table.'] },
      ),
    ).toBe('fits');
    expect(
      judge(
        '',
        [
          ['Ann', '1,1'],
          ['Bob', '4,4'],
        ],
        { generalClues: ['No man was in the Garden.'] },
      ),
    ).toBe('broken');
  });

  it('reads Anubis and Ra glyph rules and directly-in-water', () => {
    let grid = house();
    grid = addObject(grid, 'anubissymbol', ['1,1'], 'a1');
    grid = addObject(grid, 'rasymbol', ['1,4'], 'r1');
    grid = addObject(grid, 'boat', ['5,4'], 'b1');
    grid = { ...grid, floors: { '5,4': 'water', '5,5': 'water' } };
    const people: Person[] = [
      {
        id: 'Ann',
        name: 'Ann',
        initial: 'A',
        color: '#224488',
        clue: '',
        gender: 'woman',
        traits: [],
        isVictim: false,
      },
      {
        id: 'Bob',
        name: 'Bob',
        initial: 'B',
        color: '#224488',
        clue: '',
        gender: 'man',
        traits: [],
        isVictim: false,
      },
    ];
    const run = (specialRules: string[], places: [string, string][]) => {
      const puzzle: Puzzle = { ...createPuzzle(6, 6), grids: [grid], people, specialRules };
      const board = places.reduce(
        (now, [name, sq]) => placePerson(now, grid, name, sq).board,
        emptyBoard(),
      );
      const res = checkClues(puzzle, board);
      return res.broken.length ? 'broken' : res.unread.length ? 'unread' : 'fits';
    };
    const anubis = 'glyph of Anubis: Anyone on this square must be alone.';
    const ra = 'glyph of Ra: Anyone on this square cannot be alone.';
    expect(
      run(
        [anubis],
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
      ),
    ).toBe('fits');
    expect(
      run(
        [anubis],
        [
          ['Ann', '1,1'],
          ['Bob', '3,0'],
        ],
      ),
    ).toBe('broken');
    expect(
      run(
        [ra],
        [
          ['Ann', '1,4'],
          ['Bob', '3,5'],
        ],
      ),
    ).toBe('fits');
    expect(
      run(
        [ra],
        [
          ['Ann', '1,4'],
          ['Bob', '3,0'],
        ],
      ),
    ).toBe('broken');
    // Standing on a boat over water is not “directly in the water”.
    expect(
      run(
        ['No one was directly in the water.'],
        [
          ['Ann', '5,4'],
          ['Bob', '1,1'],
        ],
      ),
    ).toBe('fits');
    expect(
      run(
        ['No one was directly in the water.'],
        [
          ['Ann', '5,5'],
          ['Bob', '1,1'],
        ],
      ),
    ).toBe('broken');
  });

  it('handles room adjacency, sitting/standing, compounds, and cross-sentence references', () => {
    // Room adjacency across a wall (Kitchen is cols 0..2, Garden is cols 3..5)
    expect(judge('Her square was beside the Garden, in another area.', [['Ann', '1,2']])).toBe(
      'fits',
    );
    expect(judge('Her square was beside the Garden, in another area.', [['Ann', '1,1']])).toBe(
      'broken',
    );
    expect(judge('She was beside an empty area.', [['Ann', '1,2']])).toBe('fits');
    expect(
      judge('She was beside an empty area.', [
        ['Ann', '1,2'],
        ['Bob', '4,4'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was beside Bob’s area.', [
        ['Ann', '1,2'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was beside Bob’s area.', [
        ['Ann', '1,1'],
        ['Bob', '4,4'],
      ]),
    ).toBe('broken');

    // Sitting / standing (chairs at 0,0 and 4,4)
    expect(judge('She was standing.', [['Ann', '1,1']])).toBe('fits');
    expect(judge('She was standing.', [['Ann', '4,4']])).toBe('broken');
    expect(judge('She was not sitting.', [['Ann', '1,1']])).toBe('fits');
    expect(judge('She was not sitting.', [['Ann', '0,0']])).toBe('broken');

    // Compound and comparative wordings
    expect(
      judge('Either she or Bob was in the Kitchen.', [
        ['Ann', '1,4'],
        ['Bob', '1,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('Either she or Bob was in the Kitchen.', [
        ['Ann', '1,4'],
        ['Bob', '2,5'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was not beside a table, but someone else in her area was.', [
        ['Ann', '0,0'],
        ['Bob', '2,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was not beside a table, but someone else in her area was.', [
        ['Ann', '0,0'],
        ['Bob', '4,4'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was in a chair and so was a man in another room.', [
        ['Ann', '0,0'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(judge('She was not beside a table, nor was she in the Garden.', [['Ann', '0,0']])).toBe(
      'fits',
    );
    expect(judge('She was not beside a table, nor was she in the Garden.', [['Ann', '4,4']])).toBe(
      'broken',
    );

    // Cross-sentence references
    expect(
      judge('She was with Bob. She was north of him.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was with Bob. She was north of him.', [
        ['Ann', '3,0'],
        ['Bob', '1,1'],
      ]),
    ).toBe('broken');
    expect(judge('There was a table in her row. She was not beside it.', [['Ann', '2,0']])).toBe(
      'fits',
    );
    expect(judge('There was a table in her row. She was not beside it.', [['Ann', '2,1']])).toBe(
      'broken',
    );
    expect(
      judge('She was in either the first or last column. The other column was empty.', [
        ['Ann', '1,0'],
        ['Bob', '3,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was in either the first or last column. The other column was empty.', [
        ['Ann', '1,0'],
        ['Bob', '2,5'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was alone with a man. Both were sitting in a chair.', [
        ['Ann', '0,0'],
        ['Bob', '1,1'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was beside a table. Someone else was beside the same table.', [
        ['Ann', '2,1'],
        ['Bob', '1,2'],
      ]),
    ).toBe('fits');
    // Pronoun mismatch without a matching referent stays unread.
    expect(judge('He was in the Kitchen.', [['Ann', '1,1']])).toBe('unread');
    expect(judge('The other column was empty.', [['Ann', '1,0']])).toBe('unread');
  });

  it('handles multi-grid names, floors, and same-position clues', () => {
    const g1: Grid = { ...house(), id: 'f1', name: '1st Floor' };
    const g2: Grid = { ...house(), id: 'f2', name: '2nd Floor' };
    const people: Person[] = [
      {
        id: 'Ann',
        name: 'Ann',
        initial: 'A',
        color: '#224488',
        clue: '',
        gender: 'woman',
        traits: [],
        isVictim: false,
      },
      {
        id: 'Bob',
        name: 'Bob',
        initial: 'B',
        color: '#224488',
        clue: '',
        gender: 'man',
        traits: [],
        isVictim: false,
      },
    ];
    const run = (clue: string, places: [string, Grid, string][]) => {
      const p: Puzzle = {
        ...createPuzzle(6, 6),
        grids: [g1, g2],
        people: people.map((x, i) => (i === 0 ? { ...x, clue } : x)),
      };
      const board = places.reduce(
        (now, [name, grid, sq]) => placePerson(now, grid, name, sq).board,
        emptyBoard(),
      );
      const res = checkClues(p, board);
      return res.broken.length
        ? 'broken'
        : res.unread.length
          ? 'unread'
          : res.waiting.length
            ? 'waiting'
            : 'fits';
    };
    expect(
      run('She was on the 2nd Floor.', [
        ['Ann', g2, '1,1'],
        ['Bob', g1, '3,2'],
      ]),
    ).toBe('fits');
    expect(
      run('She was in the same position as Bob, on another floor.', [
        ['Ann', g2, '1,1'],
        ['Bob', g1, '1,1'],
      ]),
    ).toBe('fits');
    expect(
      run('She was in the same position as Bob, on another floor.', [
        ['Ann', g2, '1,1'],
        ['Bob', g1, '3,2'],
      ]),
    ).toBe('broken');
    expect(
      run('Her floor number was higher than Bob’s.', [
        ['Ann', g2, '1,1'],
        ['Bob', g1, '3,2'],
      ]),
    ).toBe('fits');
    expect(
      run('Her floor number was higher than Bob’s.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '3,2'],
      ]),
    ).toBe('broken');
    expect(
      run('No one was in the same position in the other floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '3,2'],
      ]),
    ).toBe('fits');
    expect(
      run('No one was in the same position in the other floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '1,1'],
      ]),
    ).toBe('broken');
  });

  it('checks portrait parts, vehicle seat orientation, tasks, dynamic groups, and existential outlaw/role clues', () => {
    // Portrait parts (glasses, beard)
    expect(
      judge('Everyone in her room wore glasses.', [
        ['Ann', '1,1', { portrait: { kind: 'parts', parts: { glasses: 'round' } } }],
        ['Bob', '3,0', { portrait: { kind: 'parts', parts: { glasses: 'square' } } }],
      ]),
    ).toBe('fits');
    expect(
      judge('Everyone in her room wore glasses.', [
        ['Ann', '1,1', { portrait: { kind: 'parts', parts: { glasses: 'round' } } }],
        ['Bob', '3,0', { portrait: { kind: 'parts', parts: { glasses: 'none' } } }],
      ]),
    ).toBe('broken');

    // Vehicle seat orientation (default faces right; flipped faces left)
    let g = house();
    g = addObject(g, 'car', ['1,0', '1,1'], 'car1');
    const makeCarBoard = (clue: string, sq: string, flipped = false) => {
      const grid: Grid = {
        ...g,
        objects: g.objects.map((o) => (o.id === 'car1' ? { ...o, flipped } : o)),
      };
      const people: Person[] = [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue,
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ];
      const p: Puzzle = { ...createPuzzle(6, 6), grids: [grid], people };
      const b = placePerson(emptyBoard(), grid, 'Ann', sq).board;
      const r = checkClues(p, b);
      return r.broken.length ? 'broken' : r.unread.length ? 'unread' : 'fits';
    };
    expect(makeCarBoard('She was in the front seat of a car.', '1,1', false)).toBe('fits');
    expect(makeCarBoard('She was in the back of a car.', '1,0', false)).toBe('fits');
    expect(makeCarBoard('She was in the front seat of a car.', '1,0', false)).toBe('broken');
    expect(makeCarBoard('She was in the front seat of a car.', '1,0', true)).toBe('fits');

    // Task squares
    let tg = house();
    tg = addObject(tg, 'hunttask', ['1,1'], 'ht1');
    const peopleTask: Person[] = [
      {
        id: 'Ann',
        name: 'Ann',
        initial: 'A',
        color: '#224488',
        clue: 'The Hunter. She had a task.',
        gender: 'woman',
        traits: [],
        isVictim: false,
      },
      {
        id: 'Bob',
        name: 'Bob',
        initial: 'B',
        color: '#224488',
        clue: 'He had no task.',
        gender: 'man',
        traits: [],
        isVictim: false,
      },
    ];
    const tp: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [tg],
      people: peopleTask,
      generalClues: ['One person is a Hunter.'],
    };
    let tb = placePerson(emptyBoard(), tg, 'Ann', '1,1').board;
    tb = placePerson(tb, tg, 'Bob', '3,4').board;
    expect(checkClues(tp, tb).broken).toHaveLength(0);
    expect(checkClues(tp, tb).unread).toHaveLength(0);

    // Existential outlaw validation: valid outlaw subset exists vs impossible
    const runOutlaws = (places: [string, string][]) => {
      const grid = house();
      const ppl: Person[] = [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was with the outlaw.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: 'Not an outlaw.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Cid',
          name: 'Cid',
          initial: 'C',
          color: '#224488',
          clue: 'He was in the Kitchen.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ];
      const p: Puzzle = {
        ...createPuzzle(6, 6),
        grids: [grid],
        people: ppl,
        generalClues: ['There is 1 outlaw.', 'The outlaw was in the Kitchen.'],
      };
      const b = places.reduce(
        (now, [name, sq]) => placePerson(now, grid, name, sq).board,
        emptyBoard(),
      );
      const r = checkClues(p, b);
      return r.broken.length ? 'broken' : r.unread.length ? 'unread' : 'fits';
    };
    // Cid can be the outlaw (in Kitchen with Ann)
    expect(
      runOutlaws([
        ['Ann', '1,1'],
        ['Bob', '3,4'],
        ['Cid', '3,0'],
      ]),
    ).toBe('fits');
    // Ann is in Garden alone; Bob is not an outlaw; Cid is in Kitchen -> Ann cannot be with the outlaw
    expect(
      runOutlaws([
        ['Ann', '1,4'],
        ['Bob', '3,4'],
        ['Cid', '3,0'],
      ]),
    ).toBe('broken');
  });

  it('checks new general rules, mascot teams, closed-in beside, cross-grid directions, and early pruning', () => {
    // 1. “Either the top row or the bottom row was empty.”
    const runGen = (generalClues: string[], places: [string, string][], grid = house()) => {
      const ppl: Person[] = [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ];
      const p: Puzzle = { ...createPuzzle(6, 6), grids: [grid], people: ppl, generalClues };
      const b = places.reduce(
        (now, [name, sq]) => placePerson(now, grid, name, sq).board,
        emptyBoard(),
      );
      const r = checkClues(p, b);
      return r.broken.length
        ? 'broken'
        : r.unread.length
          ? 'unread'
          : r.waiting.length
            ? 'waiting'
            : 'fits';
    };
    expect(
      runGen(
        ['Either the top row or the bottom row was empty.'],
        [
          ['Ann', '0,0'],
          ['Bob', '2,1'],
        ],
      ),
    ).toBe('fits');
    expect(
      runGen(
        ['Either the top row or the bottom row was empty.'],
        [
          ['Ann', '0,0'],
          ['Bob', '5,1'],
        ],
      ),
    ).toBe('broken');

    // 2. “A <obj> can only be occupied by <person>.”
    const pg = addObject(house(), 'chair', ['1,1'], 'c1');
    expect(
      runGen(
        ['A chair can only be occupied by Ann.'],
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
        pg,
      ),
    ).toBe('fits');
    expect(
      runGen(
        ['A chair can only be occupied by Ann.'],
        [
          ['Ann', '3,4'],
          ['Bob', '1,1'],
        ],
        pg,
      ),
    ).toBe('broken');

    // 3. “Ann and Bob were in their respective apartments.”
    const aptGrid: Grid = {
      ...house(),
      rooms: house().rooms.map((r, i) =>
        i === 0 ? { ...r, name: "Ann's Apartment" } : { ...r, name: "Bob's Apartment" },
      ),
    };
    expect(
      runGen(
        ['Ann and Bob were in their respective apartments.'],
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
        aptGrid,
      ),
    ).toBe('fits');
    expect(
      runGen(
        ['Ann and Bob were in their respective apartments.'],
        [
          ['Ann', '3,4'],
          ['Bob', '1,1'],
        ],
        aptGrid,
      ),
    ).toBe('broken');

    // 4. “Chefs: Ann and Bob were chefs, alone together in the Kitchen.”
    expect(
      runGen(
        ['Chefs: Ann and Bob were chefs, alone together in the Kitchen.'],
        [
          ['Ann', '1,1'],
          ['Bob', '2,0'],
        ],
      ),
    ).toBe('fits');
    expect(
      runGen(
        ['Chefs: Ann and Bob were chefs, alone together in the Kitchen.'],
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
      ),
    ).toBe('broken');

    // 5. Mascot team column ranges
    const mascotGrid = house();
    const runMascot = (sq: string) => {
      const p: Puzzle = {
        ...createPuzzle(6, 6),
        grids: [mascotGrid],
        people: [
          {
            id: 'Ann',
            name: 'Ann',
            initial: 'A',
            color: '#224488',
            clue: 'The Yetis’ Mascot.',
            gender: 'woman',
            traits: [],
            isVictim: false,
          },
        ],
        generalClues: [
          'Every suspect in columns 1 to 3 was on Team Yetis (as a fan, mascot, or player).',
          'Every suspect in columns 4 to 6 was on Team Wolves.',
        ],
      };
      const b = placePerson(emptyBoard(), mascotGrid, 'Ann', sq).board;
      const r = checkClues(p, b);
      return r.broken.length ? 'broken' : r.fits === 1 ? 'fits' : 'unread';
    };
    expect(runMascot('1,2')).toBe('fits');
    expect(runMascot('1,4')).toBe('broken');

    // 6. Cross-grid direction returns false (broken) on separate grids
    const g1: Grid = { ...house(), id: 'g1', name: 'East Wing' };
    const g2: Grid = { ...house(), id: 'g2', name: 'West Wing' };
    const sepPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [g1, g2],
      multiGridShading: 'separate',
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was north of Bob.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    let sepBoard = placePerson(emptyBoard(), g1, 'Ann', '1,1').board;
    sepBoard = placePerson(sepBoard, g2, 'Bob', '3,2').board;
    expect(checkClues(sepPuzzle, sepBoard).broken).toHaveLength(1);

    // 7. Early pruning on unique room counts catches impossible partial placements
    const gRooms: Grid = {
      ...house(),
      rooms: house().rooms.map((r, i) => ({ ...r, name: `Bedroom ${i + 1}` })),
    };
    const uniqPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gRooms],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
      generalClues: ['There was a different number of people in each bedroom.'],
    };
    let uniqBoard = placePerson(emptyBoard(), gRooms, 'Ann', '1,1').board;
    uniqBoard = placePerson(uniqBoard, gRooms, 'Bob', '3,4').board;
    expect(checkClues(uniqPuzzle, uniqBoard).broken).toHaveLength(1);
  });

  it('handles 4-square vertex cats, monotonic glyphs, room-mate/direction early pruning, and Area 51 prototypes', () => {
    // 1. 4-square Egyptian vertex cat: standing on one of the 4 cat squares counts as beside the cat; outside squares do not
    let gCat = house();
    gCat = addObject(gCat, 'cat', ['0,0', '0,1', '1,0', '1,1'], 'cat1');
    const catPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gCat],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was beside the cat.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    expect(checkClues(catPuzzle, placePerson(emptyBoard(), gCat, 'Ann', '0,0').board).fits).toBe(1);
    expect(
      checkClues(catPuzzle, placePerson(emptyBoard(), gCat, 'Ann', '0,2').board).broken,
    ).toHaveLength(1);

    // 2. Glyph of Anubis returns waiting (not fits) while people remain unplaced
    let gGlyph = house();
    gGlyph = addObject(gGlyph, 'anubissymbol', ['0,0'], 'anubis1');
    const glyphPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gGlyph],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
      specialRules: ['glyph of Anubis: Anyone on this square must be alone.'],
    };
    const partialGlyph = checkClues(
      glyphPuzzle,
      placePerson(emptyBoard(), gGlyph, 'Ann', '3,4').board,
    );
    expect(partialGlyph.waiting).toHaveLength(1);
    expect(partialGlyph.fits).toBe(0);

    // 3. Early pruning for room-mate predicate (no TV in Ann's room -> broken immediately) and direction bounds (south of Bob in row 0 -> broken)
    let gTv = house();
    gTv = addObject(gTv, 'television', ['0,4'], 'tv1');
    const earlyPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gTv],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was in a room with someone who was beside a TV.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: 'He was south of Ann.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Ann in Kitchen (no TV) -> broken immediately even before Bob is placed
    expect(
      checkClues(earlyPuzzle, placePerson(emptyBoard(), gTv, 'Ann', '1,1').board).broken,
    ).toHaveLength(1);
    // Bob in row 0 (top row, cannot be south of anyone) -> broken immediately
    expect(
      checkClues(earlyPuzzle, placePerson(emptyBoard(), gTv, 'Bob', '0,3').board).broken,
    ).toHaveLength(1);

    // 4. Area 51 Classified Prototypes: Prototype 1 puts a chair at (0,1) in Secret Hangar (offset 0,3 -> 0,4); Prototype 2 blocks (0,4)
    const mainGrid: Grid = {
      ...house(),
      id: 'main',
      name: 'Area 51',
      rooms: house().rooms.map((r, i) => (i === 1 ? { ...r, name: 'Secret Hangar' } : r)),
    };
    const mkProto = (id: string, objs: Grid['objects']): Grid => ({
      ...createPuzzle(3, 3).grids[0]!,
      id,
      name: id,
      objects: objs,
    });
    const p1 = mkProto('Prototype 1', [
      { id: 'c1', type: 'chair', squares: ['0,1'], rotation: 0, flipped: false, layer: 1 },
    ]);
    const p2 = mkProto('Prototype 2', [
      {
        id: 't1',
        type: 'table',
        squares: ['0,1'],
        rotation: 0,
        flipped: false,
        layer: 1,
        canBeOccupied: false,
      },
    ]);
    const p3 = mkProto('Prototype 3', [
      {
        id: 't2',
        type: 'table',
        squares: ['0,1'],
        rotation: 0,
        flipped: false,
        layer: 1,
        canBeOccupied: false,
      },
    ]);
    const p4 = mkProto('Prototype 4', [
      {
        id: 't3',
        type: 'table',
        squares: ['0,1'],
        rotation: 0,
        flipped: false,
        layer: 1,
        canBeOccupied: false,
      },
    ]);
    const a51: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [mainGrid, p1, p2, p3, p4],
      people: [
        {
          id: 'Greg',
          name: 'Greg',
          initial: 'G',
          color: '#224488',
          clue: 'He was in the Secret Hangar. He was sitting in a chair.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
      specialRules: [
        'Classified Prototypes: According to the suspects’ clues, only one of these four Prototypes can fit in the Secret Hangar. Find out which Prototype is really there, then place the objects in the Secret Hangar accordingly.',
      ],
    };
    // Secret Hangar starts at (0,3), so Prototype 1's chair at (0,1) maps to (0,4)
    expect(
      checkClues(a51, placePerson(emptyBoard(), mainGrid, 'Greg', '0,4').board).broken,
    ).toHaveLength(0);
    expect(
      checkClues(a51, placePerson(emptyBoard(), mainGrid, 'Greg', '0,3').board).broken.length,
    ).toBeGreaterThan(0);

    // 5. Cross-sentence “He was with a man and a woman. The woman was the Wolf Tamer.” checks the woman, not the man
    let gWolf = house();
    gWolf = addObject(gWolf, 'wolftask', ['0,0'], 'wt1');
    const wolfPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gWolf],
      people: [
        {
          id: 'Hawak',
          name: 'Hawak',
          initial: 'H',
          color: '#224488',
          clue: 'He was with a man and a woman. The woman was the Wolf Tamer.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    let wb = placePerson(emptyBoard(), gWolf, 'Hawak', '1,1').board;
    wb = placePerson(wb, gWolf, 'Bob', '2,2').board;
    wb = placePerson(wb, gWolf, 'Ann', '0,0').board; // Ann (woman) on wolftask -> fits
    expect(checkClues(wolfPuzzle, wb).broken).toHaveLength(0);
    let wbWrong = placePerson(emptyBoard(), gWolf, 'Hawak', '1,1').board;
    wbWrong = placePerson(wbWrong, gWolf, 'Bob', '0,0').board; // Bob (man) on wolftask -> broken
    wbWrong = placePerson(wbWrong, gWolf, 'Ann', '2,2').board;
    expect(checkClues(wolfPuzzle, wbWrong).broken).toHaveLength(1);

    // 6. Top-level “only person on a bed” and “alone in the Kitchen” fail early before owner is placed
    let gBed = house();
    gBed = addObject(gBed, 'bed', ['0,0', '0,1'], 'bed1');
    const earlyOnlyPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gBed],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was the only person on a bed.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: 'He was alone in the Garden.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Carl',
          name: 'Carl',
          initial: 'C',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Carl on bed before Ann is placed -> Ann's clue is already broken
    expect(
      checkClues(earlyOnlyPuzzle, placePerson(emptyBoard(), gBed, 'Carl', '0,0').board).broken,
    ).toHaveLength(1);
    // Carl in Study before Bob is placed -> Bob's clue is already broken
    expect(
      checkClues(earlyOnlyPuzzle, placePerson(emptyBoard(), gBed, 'Carl', '0,4').board).broken,
    ).toHaveLength(1);
  });

  it('handles beside-same-object, victim last-remaining, outlaw-area exclusion, corner-of-room, and otherCheck feasibility', () => {
    // 1. Standing on one half of a 2-square bed is not “beside a bed”
    let gBed = house();
    gBed = addObject(gBed, 'bed', ['0,0', '0,1'], 'bed1');
    const bedPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gBed],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was beside a bed.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    expect(
      checkClues(bedPuzzle, placePerson(emptyBoard(), gBed, 'Ann', '0,0').board).broken,
    ).toHaveLength(1);
    expect(
      checkClues(bedPuzzle, placePerson(emptyBoard(), gBed, 'Ann', '1,0').board).broken,
    ).toHaveLength(0);

    // 2. Victim with “in the last remaining position” must be alone with one other person
    const vicPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [house()],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Vic',
          name: 'Vic',
          initial: 'V',
          color: '#224488',
          clue: 'The Victim. He is in the last remaining position.',
          gender: 'man',
          traits: [],
          isVictim: true,
        },
      ],
    };
    let vbAlone = placePerson(emptyBoard(), vicPuzzle.grids[0]!, 'Vic', '0,0').board;
    vbAlone = placePerson(vbAlone, vicPuzzle.grids[0]!, 'Ann', '0,4').board;
    vbAlone = placePerson(vbAlone, vicPuzzle.grids[0]!, 'Bob', '1,5').board;
    expect(checkClues(vicPuzzle, vbAlone).broken).toHaveLength(1);
    let vbOk = placePerson(emptyBoard(), vicPuzzle.grids[0]!, 'Vic', '0,0').board;
    vbOk = placePerson(vbOk, vicPuzzle.grids[0]!, 'Ann', '1,1').board;
    vbOk = placePerson(vbOk, vicPuzzle.grids[0]!, 'Bob', '0,4').board;
    expect(checkClues(vicPuzzle, vbOk).broken).toHaveLength(0);

    // 3. “The outlaw was not in his area” excludes the speaker from being the outlaw
    const outlawPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [house()],
      generalClues: ['There is 1 outlaw.'],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'The outlaw was not in her area.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: 'Not an outlaw.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    let ob = placePerson(emptyBoard(), outlawPuzzle.grids[0]!, 'Ann', '0,0').board;
    ob = placePerson(ob, outlawPuzzle.grids[0]!, 'Bob', '0,4').board;
    // Neither Ann nor Bob can be the outlaw -> broken
    expect(checkClues(outlawPuzzle, ob).broken.length).toBeGreaterThan(0);

    // 4. “There was someone with glasses in the corner of his room” requires the glasses person in the speaker's room
    const glassPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [house()],
      people: [
        {
          id: 'Grey',
          name: 'Grey',
          initial: 'G',
          color: '#224488',
          clue: 'There was someone with glasses in the corner of his room.',
          gender: 'man',
          portrait: { kind: 'parts', parts: { glasses: 'none' } },
          traits: [],
          isVictim: false,
        },
        {
          id: 'Amir',
          name: 'Amir',
          initial: 'A',
          color: '#224488',
          clue: '',
          gender: 'man',
          portrait: { kind: 'parts', parts: { glasses: 'square' } },
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Amir in a corner of Garden (0,5), Grey in Kitchen (1,1) -> different rooms -> broken
    let gbBad = placePerson(emptyBoard(), glassPuzzle.grids[0]!, 'Grey', '1,1').board;
    gbBad = placePerson(gbBad, glassPuzzle.grids[0]!, 'Amir', '0,5').board;
    expect(checkClues(glassPuzzle, gbBad).broken).toHaveLength(1);
    // Amir in a corner of Kitchen (0,0), Grey in Kitchen (1,1) -> same room -> ok
    let gbOk = placePerson(emptyBoard(), glassPuzzle.grids[0]!, 'Grey', '1,1').board;
    gbOk = placePerson(gbOk, glassPuzzle.grids[0]!, 'Amir', '0,0').board;
    expect(checkClues(glassPuzzle, gbOk).broken).toHaveLength(0);

    // 5. otherCheck geometric feasibility: “One column west of him, there was someone in a chair” fails in col 0
    let gChair = house();
    gChair = addObject(gChair, 'chair', ['1,1'], 'ch1');
    const offsetPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gChair],
      people: [
        {
          id: 'Fabian',
          name: 'Fabian',
          initial: 'F',
          color: '#224488',
          clue: 'One column west of him, there was someone in a chair.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Kyle',
          name: 'Kyle',
          initial: 'K',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Chair is only in col 1, so Fabian in col 0 (or col 4) fails immediately before Kyle is placed
    expect(
      checkClues(offsetPuzzle, placePerson(emptyBoard(), gChair, 'Fabian', '0,0').board).broken,
    ).toHaveLength(1);
    expect(
      checkClues(offsetPuzzle, placePerson(emptyBoard(), gChair, 'Fabian', '0,4').board).broken,
    ).toHaveLength(1);
    expect(
      checkClues(offsetPuzzle, placePerson(emptyBoard(), gChair, 'Fabian', '0,2').board).broken,
    ).toHaveLength(0);

    // 6. Winding room direction (“west of the River” / “east of the River”) uses per-row column span, not bounding box
    const gRiver = createPuzzle(4, 5).grids[0]!;
    gRiver.rooms = [
      {
        id: 'west',
        name: 'Woods',
        tint: '#d8e4c8',
        squares: ['0,0', '0,1', '0,2', '1,0', '1,1', '2,0', '3,0'],
      },
      { id: 'river', name: 'River', tint: '#c8dce8', squares: ['0,3', '1,2', '2,1', '3,1'] },
      {
        id: 'east',
        name: 'Plains',
        tint: '#e8e0c8',
        squares: ['0,4', '1,3', '1,4', '2,2', '2,3', '2,4', '3,2', '3,3', '3,4'],
      },
    ];
    const riverPuzzle: Puzzle = {
      ...createPuzzle(4, 5),
      grids: [gRiver],
      generalClues: ['There were one people west of the River and one people east of the River.'],
      people: [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: 'She was west of the River.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bob',
          name: 'Bob',
          initial: 'B',
          color: '#224488',
          clue: 'He was east of the River.',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Row 0 has River at col 3 -> (0,2) IS west of River even though River reaches col 1 in row 3
    // Row 2 has River at col 1 -> (2,2) IS east of River even though River reaches col 3 in row 0
    let rb = placePerson(emptyBoard(), gRiver, 'Ann', '0,2').board;
    rb = placePerson(rb, gRiver, 'Bob', '2,2').board;
    expect(checkClues(riverPuzzle, rb).broken).toHaveLength(0);
    // Standing IN the River is neither west nor east of the River
    let rbIn = placePerson(emptyBoard(), gRiver, 'Ann', '1,2').board;
    rbIn = placePerson(rbIn, gRiver, 'Bob', '2,2').board;
    expect(checkClues(riverPuzzle, rbIn).broken.length).toBeGreaterThan(0);

    // 7. “alone with a man and the only woman sitting in a chair” = 3 people in the room (not Joana in a chair)
    let gSpa = house();
    gSpa = addObject(gSpa, 'chair', ['0,0'], 'ch1');
    const spaPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gSpa],
      people: [
        {
          id: 'Joana',
          name: 'Joana',
          initial: 'J',
          color: '#224488',
          clue: 'She was alone with a man and the only woman sitting in a chair.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Bettina',
          name: 'Bettina',
          initial: 'B',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Dennis',
          name: 'Dennis',
          initial: 'D',
          color: '#224488',
          clue: '',
          gender: 'man',
          traits: [],
          isVictim: false,
        },
      ],
    };
    let sb = placePerson(emptyBoard(), gSpa, 'Bettina', '0,0').board; // Bettina in chair
    sb = placePerson(sb, gSpa, 'Joana', '1,1').board; // Joana in same room (Kitchen), not in chair
    sb = placePerson(sb, gSpa, 'Dennis', '2,2').board; // Dennis (man) in Kitchen
    expect(checkClues(spaPuzzle, sb).broken).toHaveLength(0);

    // 8. “beside a water square” does not match standing ON a water square
    const gWater = house();
    gWater.floors['0,0'] = 'water';
    gWater.floors['0,1'] = 'water';
    const waterPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gWater],
      people: [
        {
          id: 'Anna',
          name: 'Anna',
          initial: 'A',
          color: '#224488',
          clue: 'She was beside a water square.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    expect(
      checkClues(waterPuzzle, placePerson(emptyBoard(), gWater, 'Anna', '0,0').board).broken,
    ).toHaveLength(1);
    expect(
      checkClues(waterPuzzle, placePerson(emptyBoard(), gWater, 'Anna', '1,0').board).broken,
    ).toHaveLength(0);

    // 9. “Both were not beside a tree.” fails immediately on the speaker even before the named person is placed
    let gTree = house();
    gTree = addObject(gTree, 'tree', ['0,0'], 'tr1');
    const bothPuzzle: Puzzle = {
      ...createPuzzle(6, 6),
      grids: [gTree],
      people: [
        {
          id: 'Helena',
          name: 'Helena',
          initial: 'H',
          color: '#224488',
          clue: 'She was with Denise. Both were not beside a tree.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Denise',
          name: 'Denise',
          initial: 'D',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Helena at (0,1) is beside the tree at (0,0) -> broken even while Denise is unplaced
    expect(
      checkClues(bothPuzzle, placePerson(emptyBoard(), gTree, 'Helena', '0,1').board).broken,
    ).toHaveLength(1);
    // Helena at (2,2) is not beside the tree -> waiting for Denise
    expect(
      checkClues(bothPuzzle, placePerson(emptyBoard(), gTree, 'Helena', '2,2').board).broken,
    ).toHaveLength(0);

    // 10. “on the same island” rejects non-island rooms such as Sea
    const gIsl = createPuzzle(4, 4).grids[0]!;
    gIsl.rooms = [
      {
        id: 'sea',
        name: 'Sea',
        tint: '#c8dce8',
        squares: ['0,0', '0,1', '1,0', '1,1', '2,0', '2,1', '3,0', '3,1'],
      },
      {
        id: 'isl1',
        name: 'Desert Island',
        type: 'Island',
        tint: '#e8e0c8',
        squares: ['0,2', '0,3', '1,2', '1,3', '2,2', '2,3', '3,2', '3,3'],
      },
    ];
    const islPuzzle: Puzzle = {
      ...createPuzzle(4, 4),
      grids: [gIsl],
      people: [
        {
          id: 'Irene',
          name: 'Irene',
          initial: 'I',
          color: '#224488',
          clue: 'She was north of Nikita and on the same island.',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
        {
          id: 'Nikita',
          name: 'Nikita',
          initial: 'N',
          color: '#224488',
          clue: '',
          gender: 'woman',
          traits: [],
          isVictim: false,
        },
      ],
    };
    // Both in Sea -> broken (Sea is not an Island)
    let ibBad = placePerson(emptyBoard(), gIsl, 'Irene', '0,0').board;
    ibBad = placePerson(ibBad, gIsl, 'Nikita', '2,1').board;
    expect(checkClues(islPuzzle, ibBad).broken).toHaveLength(1);
    // Both on Desert Island with Irene north of Nikita -> fits
    let ibOk = placePerson(emptyBoard(), gIsl, 'Irene', '0,2').board;
    ibOk = placePerson(ibOk, gIsl, 'Nikita', '2,3').board;
    expect(checkClues(islPuzzle, ibOk).broken).toHaveLength(0);
  });
});

describe('only right or wrong', () => {
  const verdict = (clue: string, places: [string, string][], absent: string[] = []) => {
    const grid = house();
    const people = [...places.map(([name]) => name), ...absent].map((name, i): Person => ({
      id: name,
      name,
      initial: name[0]!,
      color: '#224488',
      clue: i ? '' : clue,
      traits: [],
      isVictim: false,
    }));
    const board = places.reduce(
      (now, [name, square]) => placePerson(now, grid, name, square).board,
      emptyBoard(),
    );
    return checkVerdict({ ...createPuzzle(6, 6), grids: [grid], people }, board);
  };

  it('is told without a reason', () => {
    const clue = 'She was in the Kitchen.';
    expect(verdict(clue, [['Ann', '1,1']])).toEqual({ result: 'right', unread: 0 });
    expect(verdict(clue, [['Ann', '1,4']])).toEqual({ result: 'wrong', unread: 0 });
    expect(verdict(clue, [['Ann', '1,1']], ['Bob'])).toEqual({ result: 'open', unread: 0 });
    // The same row.
    const shared = verdict(clue, [
      ['Ann', '1,1'],
      ['Bob', '1,4'],
    ]);
    expect(shared).toEqual({ result: 'wrong', unread: 0 });
  });

  it('never calls a board right when a clue could not be read', () => {
    expect(verdict('She hummed a tune.', [['Ann', '1,1']])).toEqual({ result: 'open', unread: 1 });
  });
});
