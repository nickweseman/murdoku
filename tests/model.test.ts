import { describe, expect, it } from 'vitest';
import { attemptSchema, createAttempt } from '../src/model/attempt.ts';
import { edgeKey, isEdgeInGrid } from '../src/model/geometry.ts';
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
    expect(attempt.board).toEqual({ marks: {}, placements: {} });
    expect(attemptSchema.safeParse(attempt).success).toBe(true);
  });

  it('keeps initials under an X, and survives being saved as JSON', () => {
    const attempt = createAttempt(createPuzzle());
    attempt.board.marks.grid = {
      '2,2': { people: { andy: 'possible', beth: 'eliminated' }, x: true, symbols: [] },
    };
    attempt.undo.push({
      at: attempt.createdAt,
      changes: [{ path: ['marks', 'grid', '2,2', 'x'], before: false, after: true }],
    });
    expect(attemptSchema.parse(JSON.parse(JSON.stringify(attempt)))).toEqual(attempt);
  });

  it('rejects saved shading', () => {
    const attempt = createAttempt(createPuzzle());
    expect(attemptSchema.safeParse({ ...attempt, shading: [] }).success).toBe(false);
  });
});
