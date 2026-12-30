import { z } from 'zod';
import { createHistory, historySchema } from './history.ts';
import { FIRST_PLAYER, idSchema, timestampSchema, type Puzzle } from './puzzle.ts';

/**
 * One attempt at a puzzle. It holds only what the player did: row and column shading is worked out on
 * screen from the placements and is never saved.
 *
 * Squares, rows and columns count from where the grid started (`Grid.origin`), so they can be negative
 * and resizing the board doesn't move a mark. Use the functions in play.ts to convert them.
 */
export const ATTEMPT_SCHEMA_VERSION = 1;

const markSquareSchema = z.string().regex(/^-?\d{1,3},-?\d{1,3}$/);
const lineSchema = z.string().regex(/^-?\d{1,3}$/);
const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

export const SYMBOLS = ['triangle', 'circle', 'square', 'star'] as const;

const markStyleSchema = z.strictObject({
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  size: z.enum(['small', 'large']).optional(),
});

const squareMarksSchema = z.strictObject({
  /** By owner: the id of a person or of a custom row. */
  owners: z.record(idSchema, z.enum(['possible', 'eliminated'])),
  /** Per-letter color overrides on this square, keyed by owner id. */
  colors: z.record(idSchema, colorSchema).optional(),
  /** Per-letter style overrides on this square, keyed by owner id. */
  styles: z.record(idSchema, markStyleSchema).optional(),
  /** Initials stay in `owners` underneath an X and show again when it is removed. */
  x: z.boolean(),
  symbols: z.array(z.enum(SYMBOLS)),
});

/** Something a rule mentions. People and rooms go by id, so renaming one doesn't affect the rule. */
const ruleTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('person'), personId: idSchema }),
  z.strictObject({ kind: z.literal('room'), roomId: idSchema }),
  z.strictObject({ kind: z.literal('row'), gridId: idSchema, row: z.number().int() }),
  z.strictObject({ kind: z.literal('column'), gridId: idSchema, column: z.number().int() }),
  z.strictObject({ kind: z.literal('square'), gridId: idSchema, square: markSquareSchema }),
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

/** One choice in a list row, set by the player. A choice that isn't there hasn't been added yet. */
const entrySchema = z.strictObject({
  state: z.enum(['open', 'crossed', 'circled']),
  highlighted: z.boolean(),
});
const entriesSchema = z.record(idSchema, entrySchema);

/** The solving lists. They never change the board, and the board never changes them. */
const listsSchema = z.strictObject({
  /** By person: a short clue in the player's words, and possible rooms. */
  people: z.record(idSchema, z.strictObject({ hint: z.string().max(200), rooms: entriesSchema })),
  /** By room: how many people it could hold, keyed by the number. */
  counts: z.record(idSchema, entriesSchema),
  custom: z.array(
    z.strictObject({
      id: idSchema,
      name: z.string().max(80),
      color: colorSchema,
      /** The character shown on the board. */
      symbol: z.string().min(1).max(4),
      rooms: entriesSchema,
      people: entriesSchema,
    }),
  ),
});

/** Everything that undo, jumping back and switching tries restore. */
export const boardStateSchema = z.strictObject({
  /** Grid id, then square. */
  marks: z.record(idSchema, z.record(markSquareSchema, squareMarksSchema)),
  /** Keyed by person, so nobody can be on the board twice. */
  placements: z.record(idSchema, z.strictObject({ gridId: idSchema, square: markSquareSchema })),
  rules: z.array(ruleSchema),
  lists: listsSchema,
  /** By grid: the player's own text beside rows and columns. */
  margins: z.record(
    idSchema,
    z.strictObject({
      rows: z.record(lineSchema, z.string().max(40)),
      columns: z.record(lineSchema, z.string().max(40)),
    }),
  ),
});

const noteSchema = z.string().max(10000);

export const attemptSchema = z
  .strictObject({
    schemaVersion: z.literal(ATTEMPT_SCHEMA_VERSION),
    id: idSchema,
    puzzleId: idSchema,
    /** Whose marks these are. Left out for the first player; read it with `playerOf`. */
    player: idSchema.optional(),
    status: z.enum(['in-progress', 'finished', 'abandoned']),
    board: boardStateSchema,
    /** By person. */
    clueMarks: z.record(idSchema, z.strictObject({ used: z.boolean(), highlighted: z.boolean() })),
    /**
     * Outside `board`, so going back never changes a note, and all tries share them. A missing entry is
     * an empty note. A note whose room or person is gone is kept, because undoing a board edit can
     * bring them back.
     */
    notes: z.strictObject({
      general: noteSchema,
      people: z.record(idSchema, noteSchema),
      rooms: z.record(idSchema, noteSchema),
    }),
    struckPeople: z.array(idSchema),
    /** Short room names the player changed. The rest are suggested from the names. */
    roomCodes: z.record(idSchema, z.string().min(1).max(4)),
    /**
     * Named tries, each a place in the history. The open one is wherever the history is now; its `at`
     * and `tip` are brought up to date when the player leaves it.
     */
    tries: z.array(
      z.strictObject({
        id: idSchema,
        name: z.string().max(80),
        at: idSchema.nullable(),
        tip: idSchema.nullable(),
      }),
    ),
    openTry: idSchema.optional(),
    elapsedSeconds: z.number().int().min(0),
    /** Paths start at `board`. Labeled points take the place of snapshots. */
    history: historySchema,
    /** Goes up by one on every synced save; used to notice changes made on another device. */
    revision: z.number().int().min(0),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .superRefine((attempt, ctx) => {
    const steps = new Set<string | null>([null, ...attempt.history.steps.map((step) => step.id)]);
    for (const { id, at, tip } of attempt.tries) {
      if (!steps.has(at) || !steps.has(tip)) {
        ctx.addIssue({ code: 'custom', message: `Try ${id} points to a missing step` });
      }
    }
  });

export type Symbol = (typeof SYMBOLS)[number];
export type MarkStyle = z.infer<typeof markStyleSchema>;
export type SquareMarks = z.infer<typeof squareMarksSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type RuleTarget = z.infer<typeof ruleTargetSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type Entries = z.infer<typeof entriesSchema>;
export type Lists = z.infer<typeof listsSchema>;
export type CustomRow = Lists['custom'][number];
export type BoardState = z.infer<typeof boardStateSchema>;
export type Attempt = z.infer<typeof attemptSchema>;

export const emptyBoard = (): BoardState => ({
  marks: {},
  placements: {},
  rules: [],
  lists: { people: {}, counts: {}, custom: [] },
  margins: {},
});

export function createAttempt(
  puzzle: Pick<Puzzle, 'id'>,
  now = new Date(),
  player?: string,
): Attempt {
  const timestamp = now.toISOString();
  return {
    schemaVersion: ATTEMPT_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    puzzleId: puzzle.id,
    ...(player !== undefined && player !== FIRST_PLAYER && { player }),
    status: 'in-progress',
    board: emptyBoard(),
    clueMarks: {},
    notes: { general: '', people: {}, rooms: {} },
    struckPeople: [],
    roomCodes: {},
    tries: [],
    elapsedSeconds: 0,
    history: createHistory(),
    revision: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
