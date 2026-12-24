import { describe, expect, it } from 'vitest';
import { attemptSchema, createAttempt, type BoardState, type Rule } from '../src/model/attempt.ts';
import { edgeKey, isEdgeInGrid } from '../src/model/geometry.ts';
import { createHistory, diff, goTo, historySchema, record } from '../src/model/history.ts';
import { createPuzzle, puzzleSchema, type Grid, type Puzzle } from '../src/model/puzzle.ts';

function puzzleWithGrid(changes: Partial<Grid>): Puzzle {
  const puzzle = createPuzzle();
  puzzle.grids[0] = { ...puzzle.grids[0]!, ...changes };
  return puzzle;
}
const accepts = (puzzle: unknown) => puzzleSchema.safeParse(puzzle).success;

describe('edges', () => {
  it('gives the segment between two squares one key from either side', () => {
    expect(edgeKey(2, 3, 'right')).toBe(edgeKey(2, 4, 'left'));
    expect(edgeKey(2, 3, 'bottom')).toBe(edgeKey(3, 3, 'top'));
  });

  it('includes the outer border and nothing past it', () => {
    const size = { rows: 6, columns: 9 };
    expect(isEdgeInGrid(edgeKey(5, 8, 'bottom'), size)).toBe(true);
    expect(isEdgeInGrid(edgeKey(5, 8, 'right'), size)).toBe(true);
    expect(isEdgeInGrid(edgeKey(6, 8, 'bottom'), size)).toBe(false);
    expect(isEdgeInGrid(edgeKey(6, 0, 'left'), size)).toBe(false);
  });
});

describe('puzzle', () => {
  it('accepts blank graph paper', () => {
    expect(accepts(createPuzzle())).toBe(true);
  });

  it('accepts cut-away corners, an L-shaped object and rooms sharing a name', () => {
    const room = { name: '???', tint: '#aabbcc' };
    expect(
      accepts(
        puzzleWithGrid({
          missing: ['0,0'],
          rooms: [
            { id: 'a', ...room, squares: ['1,1', '1,2'] },
            { id: 'b', ...room, squares: ['3,3'] },
          ],
          objects: [
            {
              id: 'counter',
              type: 'counter',
              squares: ['4,1', '5,1', '5,2'],
              rotation: 0,
              flipped: false,
              layer: 0,
            },
          ],
          edges: { 'h:6:0': 'window', 'v:1:3': 'door' },
        }),
      ),
    ).toBe(true);
  });

  it('accepts two grids', () => {
    const puzzle = createPuzzle();
    puzzle.grids.push({ ...puzzle.grids[0]!, id: 'second', rows: 24, columns: 4 });
    expect(accepts(puzzle)).toBe(true);
  });

  it.each([
    ['a square outside the grid', { missing: ['6,0'] }],
    ['a wall outside the grid', { edges: { 'v:6:0': 'wall' as const } }],
    ['too few rows', { rows: 3 }],
    ['too many columns', { columns: 25 }],
    [
      'a square in two rooms',
      {
        rooms: ['a', 'b'].map((id) => ({ id, name: '', tint: '#aabbcc', squares: ['1,1'] })),
      },
    ],
  ])('rejects %s', (_name, changes) => {
    expect(accepts(puzzleWithGrid(changes))).toBe(false);
  });

  it('rejects a stored solution', () => {
    expect(accepts({ ...createPuzzle(), solution: {} })).toBe(false);
  });
});

describe('attempt', () => {
  it('starts with no people, X marks or placements', () => {
    const attempt = createAttempt(createPuzzle());
    expect(attempt.board).toEqual({ marks: {}, placements: {}, rules: [] });
    expect(attemptSchema.safeParse(attempt).success).toBe(true);
  });

  it('keeps initials under an X, and survives being saved as JSON', () => {
    const attempt = createAttempt(createPuzzle());
    attempt.board.marks.grid = {
      '2,2': { people: { andy: 'possible', beth: 'eliminated' }, x: true, symbols: [] },
    };
    attempt.history = record(
      attempt.history,
      [{ path: ['marks', 'grid', '2,2', 'x'], before: false, after: true }],
      new Date(),
    );
    expect(attemptSchema.parse(JSON.parse(JSON.stringify(attempt)))).toEqual(attempt);
  });

  it('rejects saved shading', () => {
    const attempt = createAttempt(createPuzzle());
    expect(attemptSchema.safeParse({ ...attempt, shading: [] }).success).toBe(false);
  });

  const irene: Rule = {
    id: 'rule',
    type: 'in-one-of',
    targets: [
      { kind: 'person', personId: 'irene' },
      { kind: 'room', roomId: 'bedroom' },
      { kind: 'room', roomId: 'bathroom' },
    ],
    tickedOff: false,
    enabled: true,
  };

  it('saves notes and rules by id', () => {
    const attempt = createAttempt(createPuzzle());
    attempt.notes = { general: 'Case', people: { irene: 'Hat' }, rooms: { bedroom: 'Bed' } };
    attempt.board.rules = [
      irene,
      {
        ...irene,
        id: 'own',
        type: 'custom',
        text: 'Someone sat here',
        targets: [
          { kind: 'row', gridId: 'grid', row: 0 },
          { kind: 'column', gridId: 'grid', column: 5 },
          { kind: 'square', gridId: 'grid', square: '2,2' },
        ],
      },
    ];
    expect(attemptSchema.parse(JSON.parse(JSON.stringify(attempt)))).toEqual(attempt);
  });

  it('restores marks and rules on going back, leaves notes alone, and keeps the other path', () => {
    const attempt = createAttempt(createPuzzle());
    const at = new Date();
    const play = (board: BoardState) => {
      attempt.history = record(attempt.history, diff(attempt.board, board), at);
      attempt.board = board;
      return attempt.history.current!;
    };
    const jump = (id: string | null) => {
      const result = goTo(attempt.history, attempt.board, id);
      attempt.history = result.history;
      attempt.board = result.state;
    };
    const guess = play({ ...attempt.board, rules: [irene] });
    attempt.history.labels.push({
      id: 'label',
      stepId: guess,
      text: 'Guessed Irene',
      at: at.toISOString(),
    });
    const placed = { irene: { gridId: 'grid', square: '1,1' } };
    const left = play({ ...attempt.board, placements: placed, rules: [] });
    attempt.notes.general = 'That was wrong';

    jump(guess);
    expect(attempt.board).toEqual({ marks: {}, placements: {}, rules: [irene] });
    expect(attempt.notes.general).toBe('That was wrong');

    play({ ...attempt.board, rules: [{ ...irene, tickedOff: true }] });
    jump(left);
    expect(attempt.board).toEqual({ marks: {}, placements: placed, rules: [] });
    jump(null);
    expect(attempt.board).toEqual({ marks: {}, placements: {}, rules: [] });
    expect(attempt.history.steps).toHaveLength(3);
    expect(attemptSchema.safeParse(attempt).error).toBeUndefined();
  });
});

describe('history', () => {
  it.each([
    ['a missing current step', { current: 'gone' }],
    ['a missing branch', { tip: 'gone' }],
    [
      'a label on a missing step',
      { labels: [{ id: 'l', stepId: 'gone', text: '', at: '2026-01-01T00:00:00Z' }] },
    ],
    [
      'a step without its parent',
      { steps: [{ id: 'a', parentId: 'gone', at: '2026-01-01T00:00:00Z', changes: [] }] },
    ],
  ])('rejects %s', (_name, changes) => {
    expect(historySchema.safeParse({ ...createHistory(), ...changes }).success).toBe(false);
  });
});

describe('people', () => {
  it('can be marked as a man or a woman, or left open', () => {
    const person = {
      id: 'p',
      name: 'Andy',
      initial: 'A',
      color: '#aabbcc',
      clue: '',
      traits: [],
      isVictim: false,
    };
    for (const extra of [{}, { gender: 'man' }, { gender: 'woman' }]) {
      expect(accepts({ ...createPuzzle(), people: [{ ...person, ...extra }] })).toBe(true);
    }
    expect(accepts({ ...createPuzzle(), people: [{ ...person, gender: 'cat' }] })).toBe(false);
  });
});
