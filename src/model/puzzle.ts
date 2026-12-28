import { z } from 'zod';
import { isEdgeInGrid, isSquareInGrid, MAX_SIDE, MIN_SIDE } from './geometry.ts';

/**
 * The puzzle as printed: board, people and clues. Player marks live in attempt.ts.
 * Objects are strict, so an unexpected field (a stored solution, for example) is rejected.
 * Unfinished drafts must validate, so completeness (a victim, unique initials) isn't checked here.
 */
export const PUZZLE_SCHEMA_VERSION = 1;

/** Owns every attempt that doesn't say whose it is, such as the ones from before there were two. */
export const FIRST_PLAYER = 'player-1';

export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const squareSchema = z.string().regex(/^(0|[1-9]\d?),(0|[1-9]\d?)$/);
const edgeKeySchema = z.string().regex(/^[hv]:(0|[1-9]\d?):(0|[1-9]\d?)$/);
export const timestampSchema = z.iso.datetime();
const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
const text = (max: number) => z.string().max(max);

export const edgeTypeSchema = z.enum(['wall', 'door', 'window', 'light']);

export const roomSchema = z.strictObject({
  id: idSchema,
  name: text(80),
  /** Kind of room used by a case rule, such as "Habitat". */
  type: text(80).optional(),
  tint: colorSchema,
  /** May be separate areas joined as one room. */
  squares: z.array(squareSchema),
  /** Where the label was dragged to, in square units from the top left. */
  label: z.strictObject({ x: z.number(), y: z.number() }).optional(),
  /** How its name is written, when that differs from the other rooms. A size of 1 is the usual one. */
  labelLook: z
    .strictObject({ font: text(40).optional(), size: z.number().min(0.4).max(3).optional() })
    .optional(),
});

export const boardObjectSchema = z.strictObject({
  id: idSchema,
  /** Palette type, or the id of a custom object. */
  type: idSchema,
  squares: z.array(squareSchema).min(1),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  flipped: z.boolean(),
  layer: z.number().int(),
  /** Overrides the type's default when set. */
  canBeOccupied: z.boolean().optional(),
});

/** Where the grid is printed on a photo of its page. */
const gridPhotoSchema = z.strictObject({
  pictureId: idSchema,
  /** The printed grid's corners, clockwise from its top left, as parts of the photo's size. */
  corners: z.array(z.strictObject({ x: z.number(), y: z.number() })).length(4),
  /** How many squares are printed between the corners. The board itself may be resized later. */
  rows: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
  columns: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
  /** The square at the top left corner, counted like player marks, from `Grid.origin`. */
  at: z.strictObject({ row: z.number().int(), column: z.number().int() }),
});

export const gridSchema = z
  .strictObject({
    id: idSchema,
    name: text(80),
    rows: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
    columns: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
    /**
     * How far the first square has moved from where it was when the grid was made, after adding or
     * removing rows at the top or columns at the left. Player marks count from there, so a resize
     * doesn't move them.
     */
    origin: z.strictObject({ row: z.number().int(), column: z.number().int() }).optional(),
    missing: z.array(squareSchema),
    floors: z.record(squareSchema, text(40)),
    edges: z.record(edgeKeySchema, edgeTypeSchema),
    rooms: z.array(roomSchema),
    objects: z.array(boardObjectSchema),
    /** Shown behind the board while building. */
    photo: gridPhotoSchema.optional(),
  })
  .superRefine((grid, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const checkSquares = (squares: string[], owner: string) => {
      for (const square of squares) {
        if (!isSquareInGrid(square, grid)) fail(`${owner} uses square ${square} outside the grid`);
      }
    };
    checkSquares(grid.missing, 'Cut-away area');
    checkSquares(Object.keys(grid.floors), 'Floor');
    for (const edge of Object.keys(grid.edges)) {
      if (!isEdgeInGrid(edge, grid)) fail(`Edge ${edge} is outside the grid`);
    }
    const roomBySquare = new Map<string, string>();
    for (const room of grid.rooms) {
      checkSquares(room.squares, `Room ${room.id}`);
      for (const square of room.squares) {
        if (roomBySquare.has(square)) fail(`Square ${square} is in more than one room`);
        roomBySquare.set(square, room.id);
      }
    }
    for (const object of grid.objects) checkSquares(object.squares, `Object ${object.id}`);
    if (hasDuplicateIds(grid.rooms)) fail('Two rooms share an id');
    if (hasDuplicateIds(grid.objects)) fail('Two objects share an id');
  });

export const personSchema = z.strictObject({
  id: idSchema,
  name: text(80),
  initial: text(2),
  color: colorSchema,
  portrait: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('parts'), parts: z.record(text(40), text(40)) }),
      z.strictObject({ kind: z.literal('picture'), pictureId: idSchema }),
    ])
    .optional(),
  clue: text(2000),
  /** For clues such as "There was a man on the bed". Missing until the player says. */
  gender: z.enum(['man', 'woman']).optional(),
  group: text(80).optional(),
  traits: z.array(text(80)),
  isVictim: z.boolean(),
});

/** Something read from a page photo that the player should look at. */
export const reviewItemSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['room', 'wall', 'opening', 'cut', 'object', 'square', 'person', 'case']),
  gridId: idSchema.optional(),
  /** The room, object or person. */
  targetId: idSchema.optional(),
  squares: z.array(squareSchema).optional(),
  edges: z.array(edgeKeySchema).optional(),
  why: text(300),
});

export const puzzleSchema = z
  .strictObject({
    schemaVersion: z.literal(PUZZLE_SCHEMA_VERSION),
    id: idSchema,
    title: text(200),
    source: z.strictObject({
      book: text(120).optional(),
      caseNumber: text(40).optional(),
      page: text(40).optional(),
    }),
    difficulty: text(40).optional(),
    status: z.enum(['draft', 'ready']),
    archived: z.boolean(),
    grids: z.array(gridSchema).min(1),
    /** Whether shading stops at each grid, or its rows, its columns or both run across all of them. */
    multiGridShading: z.enum(['separate', 'rows', 'columns', 'continuous']),
    people: z.array(personSchema),
    /** Photos of the book's pages, as picture ids. */
    photos: z.array(idSchema).max(8).optional(),
    /** Here from reading a page until the player accepts the board. Playing waits for that. */
    review: z.array(reviewItemSchema).max(1000).optional(),
    generalClues: z.array(text(2000)),
    specialRules: z.array(text(2000)),
    /** Goes up by one on every saved change. */
    version: z.number().int().min(1),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .superRefine((puzzle, ctx) => {
    if (hasDuplicateIds(puzzle.grids)) {
      ctx.addIssue({ code: 'custom', message: 'Two grids share an id' });
    }
    // Notes and rules refer to a room by id alone, whichever grid it is on.
    if (hasDuplicateIds(puzzle.grids.flatMap((grid) => grid.rooms))) {
      ctx.addIssue({ code: 'custom', message: 'Two rooms share an id' });
    }
    if (hasDuplicateIds(puzzle.people)) {
      ctx.addIssue({ code: 'custom', message: 'Two people share an id' });
    }
  });

function hasDuplicateIds(items: { id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size !== items.length;
}

export type EdgeType = z.infer<typeof edgeTypeSchema>;
export type Room = z.infer<typeof roomSchema>;
export type BoardObject = z.infer<typeof boardObjectSchema>;
export type GridPhoto = z.infer<typeof gridPhotoSchema>;
export type Grid = z.infer<typeof gridSchema>;
export type Person = z.infer<typeof personSchema>;
export type ReviewItem = z.infer<typeof reviewItemSchema>;
export type Puzzle = z.infer<typeof puzzleSchema>;

/** Blank graph paper. */
export function createGrid(rows = 6, columns = 6, name = ''): Grid {
  return {
    id: crypto.randomUUID(),
    name,
    rows,
    columns,
    missing: [],
    floors: {},
    edges: {},
    rooms: [],
    objects: [],
  };
}

/** A new puzzle, ready to draw on. Everything else can wait. */
export function createPuzzle(rows = 6, columns = 6, now = new Date()): Puzzle {
  const timestamp = now.toISOString();
  return {
    schemaVersion: PUZZLE_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    title: '',
    source: {},
    status: 'draft',
    archived: false,
    grids: [createGrid(rows, columns)],
    multiGridShading: 'separate',
    people: [],
    generalClues: [],
    specialRules: [],
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
