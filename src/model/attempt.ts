import { z } from 'zod';
import { createHistory, historySchema } from './history.ts';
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

/** Something a rule mentions. People and rooms go by id, so renaming one doesn't affect the rule. */
const ruleTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('person'), personId: idSchema }),
  z.strictObject({ kind: z.literal('room'), roomId: idSchema }),
  z.strictObject({ kind: z.literal('row'), gridId: idSchema, row: z.number().int().min(0) }),
  z.strictObject({ kind: z.literal('column'), gridId: idSchema, column: z.number().int().min(0) }),
  z.strictObject({ kind: z.literal('square'), gridId: idSchema, square: squareSchema }),
]);

/** Written by the player. The app shows it as a sentence and never checks or acts on it. */
const ruleSchema = z.strictObject({
  id: idSchema,
  type: z.enum(['in-one-of', 'not-in-any', 'together', 'not-together', 'alone', 'custom']),
  targets: z.array(ruleTargetSchema),
  /** The player's own wording, for a custom rule. */
  text: z.string().max(500).optional(),
  tickedOff: z.boolean(),
  enabled: z.boolean(),
});

/** Everything that undo and jumping back restore. */
const boardStateSchema = z.strictObject({
  /** Grid id, then square. */
  marks: z.record(idSchema, z.record(squareSchema, squareMarksSchema)),
  /** Keyed by person, so nobody can be on the board twice. */
  placements: z.record(idSchema, z.strictObject({ gridId: idSchema, square: squareSchema })),
  rules: z.array(ruleSchema),
});

const noteSchema = z.string().max(10000);

export const attemptSchema = z.strictObject({
  schemaVersion: z.literal(ATTEMPT_SCHEMA_VERSION),
  id: idSchema,
  puzzleId: idSchema,
  status: z.enum(['in-progress', 'finished', 'abandoned']),
  board: boardStateSchema,
  /** By person. */
  clueMarks: z.record(idSchema, z.strictObject({ used: z.boolean(), highlighted: z.boolean() })),
  /**
   * Outside `board`, so going back never changes a note. A missing entry is an empty note. A note
   * whose room or person is gone is kept, because undoing a board edit can bring them back.
   */
  notes: z.strictObject({
    general: noteSchema,
    people: z.record(idSchema, noteSchema),
    rooms: z.record(idSchema, noteSchema),
  }),
  struckPeople: z.array(idSchema),
  elapsedSeconds: z.number().int().min(0),
  /** Paths start at `board`. Labeled points take the place of snapshots. */
  history: historySchema,
  /** Goes up by one on every synced save; used to notice changes made on another device. */
  revision: z.number().int().min(0),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export type SquareMarks = z.infer<typeof squareMarksSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type BoardState = z.infer<typeof boardStateSchema>;
export type Attempt = z.infer<typeof attemptSchema>;

export function createAttempt(puzzle: Pick<Puzzle, 'id'>, now = new Date()): Attempt {
  const timestamp = now.toISOString();
  return {
    schemaVersion: ATTEMPT_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    puzzleId: puzzle.id,
    status: 'in-progress',
    board: { marks: {}, placements: {}, rules: [] },
    clueMarks: {},
    notes: { general: '', people: {}, rooms: {} },
    struckPeople: [],
    elapsedSeconds: 0,
    history: createHistory(),
    revision: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
