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

  it('reads adjacent rooms, empty rooms, room borders, and empty objects', () => {
    expect(
      judge('She was beside an empty room.', [
        ['Ann', '1,2'],
        ['Bob', '3,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was beside an empty room.', [
        ['Ann', '1,2'],
        ['Bob', '3,4'],
      ]),
    ).toBe('broken');
    expect(judge('Her square was beside the Garden, in another area.', [['Ann', '1,2']])).toBe(
      'fits',
    );
    expect(judge('Her square was beside the Garden, in another area.', [['Ann', '1,1']])).toBe(
      'broken',
    );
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
    expect(judge('She was not beside the border of her area.', [['Ann', '1,1']])).toBe('fits');
    expect(judge('She was not beside the border of her area.', [['Ann', '1,2']])).toBe('broken');
    expect(
      judge('She was beside an empty chair.', [
        ['Ann', '0,1'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was beside an empty chair.', [
        ['Ann', '0,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('broken');
  });

  it('reads standing/not sitting, sea/land, and inside/outside clues', () => {
    expect(judge('She was standing.', [['Ann', '1,1']])).toBe('fits');
    expect(judge('She was standing.', [['Ann', '0,0']])).toBe('broken');
    expect(judge('She was not sitting.', [['Ann', '1,1']])).toBe('fits');
    expect(judge('She was not sitting.', [['Ann', '4,4']])).toBe('broken');
    expect(
      judge('No one in her room was sitting.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('No one in her room was sitting.', [
        ['Ann', '1,1'],
        ['Bob', '0,0'],
      ]),
    ).toBe('broken');

    // Inside/outside defined by general clues.
    const farmRules = ['The Garden is outside. The other rooms are inside.'];
    expect(judge('She was inside.', [['Ann', '1,1']], { generalClues: farmRules })).toBe('fits');
    expect(judge('She was inside.', [['Ann', '1,4']], { generalClues: farmRules })).toBe('broken');
    expect(
      judge(
        'She and Bob were neither both inside nor both outside.',
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
        { generalClues: farmRules },
      ),
    ).toBe('fits');
    expect(
      judge(
        'She and Bob were neither both inside nor both outside.',
        [
          ['Ann', '1,1'],
          ['Bob', '3,0'],
        ],
        { generalClues: farmRules },
      ),
    ).toBe('broken');

    // Sea vs land based on Water room / Ship room type.
    const seaGrid: Grid = {
      ...house(),
      rooms: [
        { ...house().rooms[0]!, name: 'Water' },
        { ...house().rooms[1]!, name: 'Shore' },
      ],
    };
    const people: Person[] = [
      {
        id: 'Ann',
        name: 'Ann',
        initial: 'A',
        color: '#224488',
        clue: 'Either she or Bob was at sea; the other was on land.',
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
    const seaPuzzle: Puzzle = { ...createPuzzle(6, 6), grids: [seaGrid], people };
    const bOk = placePerson(
      placePerson(emptyBoard(), seaGrid, 'Ann', '1,1').board,
      seaGrid,
      'Bob',
      '3,4',
    ).board;
    const bBad = placePerson(
      placePerson(emptyBoard(), seaGrid, 'Ann', '1,1').board,
      seaGrid,
      'Bob',
      '3,0',
    ).board;
    expect(checkClues(seaPuzzle, bOk).broken).toHaveLength(0);
    expect(checkClues(seaPuzzle, bOk).fits).toBe(1);
    expect(checkClues(seaPuzzle, bBad).broken).toHaveLength(1);
  });

  it('reads multi-grid, floor comparison, and same-position clues', () => {
    const g1: Grid = { ...house(), id: 'g1', name: '2nd Floor' };
    const g2: Grid = { ...house(), id: 'g2', name: '1st Floor' };
    const checkMulti = (
      annClue: string,
      places: [string, Grid, string][],
      generalClues: string[] = [],
    ) => {
      const people: Person[] = [
        {
          id: 'Ann',
          name: 'Ann',
          initial: 'A',
          color: '#224488',
          clue: annClue,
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
      const puzzle: Puzzle = { ...createPuzzle(6, 6), grids: [g1, g2], people, generalClues };
      const board = places.reduce(
        (now, [id, grid, sq]) => placePerson(now, grid, id, sq).board,
        emptyBoard(),
      );
      const res = checkClues(puzzle, board);
      return res.broken.length
        ? 'broken'
        : res.unread.length
          ? 'unread'
          : res.waiting.length
            ? 'waiting'
            : 'fits';
    };
    expect(
      checkMulti('She was in the same position as Bob, on another floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '1,1'],
      ]),
    ).toBe('fits');
    expect(
      checkMulti('She was in the same position as Bob, on another floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '3,3'],
      ]),
    ).toBe('broken');
    expect(
      checkMulti('Her floor number was higher than Bob’s.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '3,3'],
      ]),
    ).toBe('fits');
    expect(
      checkMulti('Her floor number was higher than Bob’s.', [
        ['Ann', g2, '1,1'],
        ['Bob', g1, '3,3'],
      ]),
    ).toBe('broken');
    expect(
      checkMulti('No one was in the same position in the other floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '3,3'],
      ]),
    ).toBe('fits');
    expect(
      checkMulti('No one was in the same position in the other floor.', [
        ['Ann', g1, '1,1'],
        ['Bob', g2, '1,1'],
      ]),
    ).toBe('broken');
    expect(
      checkMulti(
        '',
        [
          ['Ann', g2, '1,1'],
          ['Bob', g1, '3,3'],
        ],
        ['There were more men in 2nd Floor than in 1st Floor.'],
      ),
    ).toBe('fits');
  });

  it('resolves cross-sentence pronouns, anaphora, and guards opposite-gender subjects', () => {
    expect(
      judge('She was with Bob. She was north of him.', [
        ['Ann', '1,1'],
        ['Bob', '3,0'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was with Bob. She was north of him.', [
        ['Ann', '3,1'],
        ['Bob', '1,0'],
      ]),
    ).toBe('broken');
    // Opposite-gender subject refers to the person from the previous sentence, never `me`.
    expect(
      judge(
        'He was in the Kitchen. There was a woman one row north of him. She was in the Garden.',
        [
          ['Bob', '2,1'],
          ['Ann', '1,4'],
        ],
      ),
    ).toBe('fits');
    expect(
      judge(
        'He was in the Kitchen. There was a woman one row north of him. She was in the Garden.',
        [
          ['Bob', '2,1'],
          ['Ann', '1,0'],
        ],
      ),
    ).toBe('broken');
    // Opposite-gender subject with no prior referent stays unread rather than misreading `me`.
    expect(
      judge('She was in the Garden.', [
        ['Bob', '2,1'],
        ['Ann', '1,4'],
      ]),
    ).toBe('unread');
    expect(
      judge('She was alone with a man. Both were sitting in a chair.', [
        ['Ann', '0,0'],
        ['Bob', '4,4'],
      ]),
    ).toBe('broken');
    expect(judge('There was a table in her area. She was not beside it.', [['Ann', '0,0']])).toBe(
      'fits',
    );
    expect(judge('There was a table in her area. She was not beside it.', [['Ann', '2,1']])).toBe(
      'broken',
    );
    expect(
      judge('She was beside a table. Someone else was beside the same table.', [
        ['Ann', '2,1'],
        ['Bob', '3,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was beside a table. Someone else was beside the same table.', [
        ['Ann', '2,1'],
        ['Bob', '4,4'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was in either the first or last column. The other column was empty.', [
        ['Ann', '1,0'],
        ['Bob', '3,3'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was in either the first or last column. The other column was empty.', [
        ['Ann', '1,0'],
        ['Bob', '3,5'],
      ]),
    ).toBe('broken');
    expect(
      judge('She was beside a wall. The room on the other side was the Garden.', [['Ann', '1,2']]),
    ).toBe('fits');
    expect(
      judge('She was beside a wall. The room on the other side was the Garden.', [['Ann', '0,1']]),
    ).toBe('broken');
  });

  it('reads compound, comparative, directional-subject, and new general clues', () => {
    expect(
      judge('Either she or Bob was in a chair.', [
        ['Ann', '1,1'],
        ['Bob', '4,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('Either she or Bob was in a chair.', [
        ['Ann', '1,1'],
        ['Bob', '3,4'],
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
      judge('She was more than two columns away from Bob.', [
        ['Ann', '1,0'],
        ['Bob', '3,4'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was more than two columns away from Bob.', [
        ['Ann', '1,0'],
        ['Bob', '3,2'],
      ]),
    ).toBe('broken');
    expect(
      judge('Her column was not adjacent to Bob’s column.', [
        ['Ann', '1,0'],
        ['Bob', '3,2'],
      ]),
    ).toBe('fits');
    expect(
      judge('Her column was not adjacent to Bob’s column.', [
        ['Ann', '1,0'],
        ['Bob', '3,1'],
      ]),
    ).toBe('broken');
    expect(
      judge('Two rows north of her, someone was beside a table.', [
        ['Ann', '4,4'],
        ['Bob', '2,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('Two rows north of her, someone was beside a table.', [
        ['Ann', '4,4'],
        ['Bob', '1,1'],
      ]),
    ).toBe('broken');
    expect(
      judge('Someone one row north of her was beside a table.', [
        ['Ann', '3,4'],
        ['Bob', '2,1'],
      ]),
    ).toBe('fits');
    expect(
      judge('She was at least two rows north of a chair and in the same column.', [['Ann', '1,4']]),
    ).toBe('fits');
    expect(
      judge('She was at least two rows north of a chair and in the same column.', [['Ann', '3,4']]),
    ).toBe('broken');
    expect(
      judge(
        '',
        [
          ['Ann', '1,1'],
          ['Bob', '3,4'],
        ],
        { generalClues: ['Only women can be in the Kitchen.'] },
      ),
    ).toBe('fits');
    expect(
      judge(
        '',
        [
          ['Ann', '1,4'],
          ['Bob', '3,0'],
        ],
        { generalClues: ['Only women can be in the Kitchen.'] },
      ),
    ).toBe('broken');
    expect(
      judge(
        '',
        [
          ['Ann', '1,1'],
          ['Bob', '3,0'],
        ],
        { generalClues: ['The Garden is the only empty area.'] },
      ),
    ).toBe('fits');
  });
});
