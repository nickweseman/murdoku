import { describe, expect, it } from 'vitest';
import { attemptSchema, createAttempt, emptyBoard } from '../src/model/attempt.ts';
import { clueSegments, plainDirections, plainSegments } from '../src/model/clueWords.ts';
import { neighborGrid, roomTitle, whichGrid } from '../src/model/grids.ts';
import { roomCodes } from '../src/model/lists.ts';
import { addObject } from '../src/model/objects.ts';
import { createPerson } from '../src/model/people.ts';
import {
  columnTarget,
  markKey,
  marksAt,
  markSquares,
  namedInClue,
  placePerson,
  rowTarget,
  shadedSquares,
  startAction,
} from '../src/model/play.ts';
import { createGrid, createPuzzle, puzzleSchema, type Puzzle } from '../src/model/puzzle.ts';
import { paintRoom, renameRoom, resizeBoard } from '../src/model/rooms.ts';
import { ruleSentence, targetName } from '../src/model/rules.ts';
import { addPages, MAX_PAGES } from '../src/model/tracing.ts';

const context = () => ({ newId: () => crypto.randomUUID(), remembered: [] });

/** Two named locations that both have a hallway, and one without a name. */
function setup(): Puzzle {
  const grids = ['Paddock', 'Pit Lane', ''].map((name, i) => {
    let grid = createGrid(5, 5, name);
    const rooms = [
      [`hall${i}`, i < 2 ? 'Hallway' : 'Cellar', '0,0'],
      [`other${i}`, i === 0 ? '' : `Office ${i}`, '2,2'],
    ] as const;
    for (const [id, title, square] of rooms) {
      // The rest of the grid can become a room too, so only the painted one gets the short id.
      grid = paintRoom(grid, [square], context());
      grid = {
        ...grid,
        rooms: grid.rooms.map((room) => (room.squares.includes(square) ? { ...room, id } : room)),
      };
      grid = renameRoom(grid, id, title);
    }
    return grid;
  });
  const person = { ...createPerson({ name: 'Andy', clue: '' }, []), id: 'andy' };
  return puzzleSchema.parse({ ...createPuzzle(), grids, people: [person] });
}

describe('shading over several grids', () => {
  const shade = (mode: Puzzle['multiGridShading'], puzzle = setup()) => {
    const { board } = placePerson(emptyBoard(), puzzle.grids[0]!, 'andy', '1,3');
    const shaded = shadedSquares({ ...puzzle, multiGridShading: mode }, board);
    return puzzle.grids.map((grid) => [...shaded.get(grid.id)!].sort());
  };
  const row = ['1,0', '1,1', '1,2', '1,3', '1,4'];
  const column = ['0,3', '1,3', '2,3', '3,3', '4,3'];
  const both = [...new Set([...row, ...column])].sort();
  const own = both.filter((square) => square !== '1,3');

  it('runs the rows, the columns, both or neither', () => {
    expect(shade('separate')).toEqual([own, [], []]);
    expect(shade('rows')).toEqual([own, row, row]);
    expect(shade('columns')).toEqual([own, column, column]);
    expect(shade('continuous')).toEqual([own, both, both]);
  });

  it('follows the person when a row is added at the top', () => {
    const puzzle = setup();
    const { board } = placePerson(emptyBoard(), puzzle.grids[0]!, 'andy', '1,3');
    const grids = [resizeBoard(puzzle.grids[0]!, 'top', 1, context()), ...puzzle.grids.slice(1)];
    const taller: Puzzle = { ...puzzle, grids, multiGridShading: 'rows' };
    const shaded = shadedSquares(taller, board);
    expect(shaded.get(grids[0]!.id)!.has('2,0')).toBe(true);
    expect([...shaded.get(grids[1]!.id)!].sort()).toEqual(['2,0', '2,1', '2,2', '2,3', '2,4']);
  });
});

describe('names over several grids', () => {
  it('say the location only where the room’s name isn’t enough', () => {
    const puzzle = setup();
    const name = (roomId: string) => targetName(puzzle, { kind: 'room', roomId });
    expect(name('hall0')).toBe('the Hallway (Paddock)');
    expect(name('hall1')).toBe('the Hallway (Pit Lane)');
    expect(name('hall2')).toBe('the Cellar');
    expect(name('other0')).toBe('an unnamed room (Paddock)');
    expect(name('other2')).toBe('the Office 2');
    expect(roomTitle(puzzle, puzzle.grids[1]!.rooms[0]!)).toBe('Hallway (Pit Lane)');
    const rule = {
      type: 'in-one-of' as const,
      targets: [
        { kind: 'person' as const, personId: 'andy' },
        { kind: 'room' as const, roomId: 'hall0' },
        { kind: 'room' as const, roomId: 'hall1' },
      ],
    };
    expect(ruleSentence(puzzle, rule)).toBe(
      'Andy is in the Hallway (Paddock) or the Hallway (Pit Lane)',
    );
  });

  it('stay short with one grid', () => {
    const puzzle = setup();
    const one = { ...puzzle, grids: puzzle.grids.slice(0, 1) };
    expect(targetName(one, { kind: 'room', roomId: 'hall0' })).toBe('the Hallway');
    expect(targetName(one, rowTarget(one.grids[0]!, 2))).toBe('row 3');
    expect(whichGrid(one, one.grids[0]!.id)).toBeUndefined();
    expect(whichGrid(puzzle, puzzle.grids[2]!.id)).toBe('Grid 3');
  });

  it('give every room its own code', () => {
    const codes = [...roomCodes(setup(), {}).values()];
    expect(new Set(codes).size).toBe(6);
  });

  it('say so when a row, column or square was cut off', () => {
    const puzzle = setup();
    const grid = puzzle.grids[0]!;
    const targets = [
      rowTarget(grid, 0),
      columnTarget(grid, 4),
      { kind: 'square' as const, gridId: grid.id, square: markKey(grid, '0,1') },
    ];
    const smaller = resizeBoard(resizeBoard(grid, 'top', -1, context()), 'right', -1, context());
    const cut = { ...puzzle, grids: [smaller] };
    expect(targets.map((target) => targetName(cut, target))).toEqual([
      'a removed row',
      'a removed column',
      'a removed square',
    ]);
  });

  it('go around when switching grids', () => {
    const { grids } = setup();
    expect(neighborGrid(grids, grids[2]!.id, 1)).toBe(grids[0]);
    expect(neighborGrid(grids, grids[0]!.id, -1)).toBe(grids[2]);
  });
});

describe('grid names in clues', () => {
  it('are known by the player’s own name only', () => {
    const puzzle = setup();
    const named = (clue: string) => namedInClue(puzzle, clue).grids;
    expect(named('She was in the pit lane.')).toEqual([puzzle.grids[1]!.id]);
    expect(named('He was on Grid 3')).toEqual([]);
    const one = { ...puzzle, grids: puzzle.grids.slice(0, 1) };
    expect(namedInClue(one, 'In the Paddock').grids).toEqual([]);
  });

  it('light up together with a room of the same name', () => {
    const puzzle = setup();
    const grids = [{ ...puzzle.grids[0]!, name: 'Hallway' }, ...puzzle.grids.slice(1)];
    const found = namedInClue({ ...puzzle, grids }, 'In the Hallway');
    expect(found.rooms).toEqual(['hall0', 'hall1']);
    expect(found.grids).toEqual([grids[0]!.id]);
  });
});

describe('plain directions', () => {
  const plain = (clue: string, puzzle = setup()) => plainDirections(puzzle, clue);

  it('read well for a part of something and for a side', () => {
    expect(plain('In the north of the garden')).toBe('In the top of the garden');
    expect(plain('in the northwest of the garden')).toBe('in the top left of the garden');
    expect(plain('A chair to the north')).toBe('A chair above');
    expect(plain('beside the east wall')).toBe('beside the right wall');
    expect(plain('northwest of Andy')).toBe('above and to the left of Andy');
    expect(plain('One row north of Andy')).toBe('One row above Andy');
  });

  it('leave names of rooms, grids, people and objects alone', () => {
    const puzzle = setup();
    const grids = [{ ...puzzle.grids[0]!, name: 'North Stand' }, ...puzzle.grids.slice(1)];
    expect(plain('North of the North Stand', { ...puzzle, grids })).toBe('Above the North Stand');
  });

  it('keep what the printed word means', () => {
    const segments = plainSegments(setup(), 'He was south of a chair, alone.');
    expect(segments.map(({ text }) => text).join('')).toBe('He was below a chair, alone.');
    expect(segments.find(({ text }) => text === 'below')!.term).toBe('south');
    expect(segments.find(({ text }) => text === 'alone')!.term).toBe('alone');
  });

  it('change nothing in a clue without directions', () => {
    const clue = 'Someone was “beside” a table (row 3)…';
    expect(plainSegments(setup(), clue)).toEqual(clueSegments(setup(), clue));
  });
});

it('erases for one person only when one is chosen', () => {
  const puzzle = setup();
  const grid = addObject(puzzle.grids[0]!, 'rug', ['3,3'], 'r');
  const { board } = placePerson(emptyBoard(), grid, 'andy', '1,1');
  expect(startAction(board, grid, '1,1', 'erase', { onlyOwner: true })).toBeUndefined();
  const all = startAction(board, grid, '1,1', 'erase', {})!;
  expect(markSquares(board, grid, ['1,1'], all).board.placements).toEqual({});
  const x = markSquares(board, grid, ['3,3'], { tool: 'x', on: true }).board;
  const mine = startAction(x, grid, '3,3', 'erase', { onlyOwner: true, ownerId: 'andy' })!;
  expect(marksAt(markSquares(x, grid, ['3,3'], mine).board, grid, '3,3')!.x).toBe(true);
});

describe('data from before Phase 8', () => {
  /** As stored by the build of 2026-12-24, written out so a later change of the factories can't hide a break. */
  const stored = {
    schemaVersion: 1,
    id: 'old',
    title: 'Race day',
    source: { book: 'Volume 3', caseNumber: '7' },
    status: 'ready',
    archived: false,
    grids: ['a', 'b'].map((id) => ({
      id,
      name: id === 'a' ? 'Paddock' : '',
      rows: 4,
      columns: 5,
      ...(id === 'a' && { origin: { row: 1, column: 0 } }),
      missing: ['3,4'],
      floors: { '0,0': 'road' },
      edges: { 'v:0:1': 'door' },
      rooms: [{ id: `room-${id}`, name: 'Hallway', tint: '#aabbcc', squares: ['0,0'] }],
      objects: [{ id: 'o', type: 'car', squares: ['1,1'], rotation: 0, flipped: false, layer: 0 }],
    })),
    multiGridShading: 'continuous',
    people: [
      {
        id: 'andy',
        name: 'Andy',
        initial: 'A',
        color: '#112233',
        clue: 'He was in a car.',
        group: 'Crew',
        traits: [],
        isVictim: false,
      },
    ],
    photos: ['p1', 'p2', 'p3', 'p4'],
    generalClues: ['One'],
    specialRules: [],
    version: 3,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:00.000Z',
  };

  it('opens unchanged', () => {
    expect(puzzleSchema.parse(stored)).toEqual(stored);
    const attempt = {
      ...createAttempt({ id: 'old' }),
      board: { ...emptyBoard(), placements: { andy: { gridId: 'a', square: '-1,2' } } },
    };
    expect(attemptSchema.parse(attempt)).toEqual(attempt);
  });

  it('accepts as many pages as can be added', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `page-${i}`);
    const full = addPages({ ...createPuzzle(), photos: [] }, ids);
    expect(full.photos).toHaveLength(MAX_PAGES);
    expect(puzzleSchema.safeParse(full).success).toBe(true);
    const over = { ...full, photos: ids.slice(0, MAX_PAGES + 1) };
    expect(puzzleSchema.safeParse(over).success).toBe(false);
  });

  it('accepts the new shading, and still nothing unknown', () => {
    for (const mode of ['separate', 'rows', 'columns', 'continuous']) {
      expect(puzzleSchema.safeParse({ ...stored, multiGridShading: mode }).success, mode).toBe(
        true,
      );
    }
    expect(puzzleSchema.safeParse({ ...stored, multiGridShading: 'both' }).success).toBe(false);
    expect(puzzleSchema.safeParse({ ...stored, solution: {} }).success).toBe(false);
  });
});
