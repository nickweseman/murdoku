import { z } from 'zod';
import { idSchema, squareSchema, timestampSchema, type Puzzle } from './puzzle.ts';

/**
 * One try at a puzzle. It holds only what the player did: row and column shading is worked out on
 * screen from the placements and is never saved.
 */
export const ATTEMPT_SCHEMA_VERSION = 1;

const squareMarksSchema = z.strictObject({
  people: z.record(idSchema, z.enum(['possible', 'eliminated'])),
  /** Initials stay in `people` underneath an X and show again when it is removed. */
  x: z.boolean(),
  symbols: z.array(z.enum(['triangle', 'circle', 'square', 'star'])),
});

const boardStateSchema = z.strictObject({
  /** Grid id, then square. */
  marks: z.record(idSchema, z.record(squareSchema, squareMarksSchema)),
  /** Keyed by person, so nobody can be on the board twice. */
  placements: z.record(idSchema, z.strictObject({ gridId: idSchema, square: squareSchema })),
});

/** One stroke: the values it replaced and the values it set, so it can be undone and redone. */
const historyStepSchema = z.strictObject({
  at: timestampSchema,
  changes: z.array(
    z.strictObject({
      path: z.array(z.string().max(64)).min(1),
      before: z.json().optional(),
      after: z.json().optional(),
    }),
  ),
});

export const attemptSchema = z.strictObject({
  schemaVersion: z.literal(ATTEMPT_SCHEMA_VERSION),
  id: idSchema,
  puzzleId: idSchema,
  status: z.enum(['in-progress', 'finished', 'abandoned']),
  board: boardStateSchema,
  clueNotes: z.record(
    idSchema,
    z.strictObject({ used: z.boolean(), highlighted: z.boolean(), note: z.string().max(2000) }),
  ),
  struckPeople: z.array(idSchema),
  elapsedSeconds: z.number().int().min(0),
  undo: z.array(historyStepSchema),
  redo: z.array(historyStepSchema),
  snapshots: z.array(
    z.strictObject({
      id: idSchema,
      name: z.string().max(80),
      at: timestampSchema,
      board: boardStateSchema,
    }),
  ),
  /** Goes up by one on every synced save; used to notice changes made on another device. */
  revision: z.number().int().min(0),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export type SquareMarks = z.infer<typeof squareMarksSchema>;
export type BoardState = z.infer<typeof boardStateSchema>;
export type Attempt = z.infer<typeof attemptSchema>;

export function createAttempt(puzzle: Pick<Puzzle, 'id'>, now = new Date()): Attempt {
  const timestamp = now.toISOString();
  return {
    schemaVersion: ATTEMPT_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    puzzleId: puzzle.id,
    status: 'in-progress',
    board: { marks: {}, placements: {} },
    clueNotes: {},
    struckPeople: [],
    elapsedSeconds: 0,
    undo: [],
    redo: [],
    snapshots: [],
    revision: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
