import { z } from 'zod';
import { edgeKey, MAX_SIDE, MIN_SIDE, parseSquare, squareKey } from './geometry.ts';
import { FLOORS } from './floors.ts';
import { objectType } from './objects.ts';
import { OBJECT_TYPES } from './objectTypes.ts';
import { createPerson } from './people.ts';
import { PORTRAIT_PARTS } from './portraits.ts';
import {
  createGrid,
  puzzleSchema,
  PUZZLE_SCHEMA_VERSION,
  type BoardObject,
  type Grid,
  type Person,
  type Puzzle,
  type ReviewItem,
} from './puzzle.ts';
import {
  addOpenings,
  addWalls,
  areasOfRoom,
  changeRoom,
  claimRegion,
  cutSquares,
  joinArea,
  openRegions,
  paintFloor,
  roomAt,
  type RoomContext,
} from './rooms.ts';

/**
 * A book page written out as data, and the board made from it. Pages are written out on the computer
 * (docs/BOOK-PAGES.md), never by the app itself. Squares are "row,column" counted from 1, as somebody
 * reading a page would count. Unknown fields are refused, so a slip or a solution can't get through.
 */

const place = z.string().regex(/^[1-9]\d?,[1-9]\d?$/);
const places = z.array(place).min(1);
const line = z.string().min(1).max(2000);

/** What the books mark single squares with, and the object that stands for it. */
export const MARKS = {
  hunter: 'hunttask',
  fisher: 'fishtask',
  toolmaker: 'tooltask',
  gatherer: 'gathertask',
  wolftamer: 'wolftask',
  anubis: 'anubissymbol',
  ra: 'rasymbol',
} as const;

const floor = z.enum(['plain', ...FLOORS.map(({ id }) => id)]);

const gridTranscript = z.strictObject({
  name: z.string().max(80).default(''),
  /** On the photo, in pixels of the picture that is 1500 wide. Clockwise from the top left. */
  corners: z.array(z.tuple([z.number(), z.number()])).length(4),
  rows: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
  columns: z.number().int().min(MIN_SIDE).max(MAX_SIDE),
  /** One letter per room, the same letter for separate pieces of a room, and "." for cut away. */
  map: z.array(z.string()),
  rooms: z.record(
    z.string().length(1),
    z.strictObject({ name: z.string().max(80), type: z.string().max(80).optional(), floor }),
  ),
  otherFloors: z.array(z.strictObject({ floor, squares: places })).default([]),
  /** Thick lines inside one area, with the area on both sides. The map gives all other walls. */
  innerWalls: z
    .array(z.strictObject({ square: place, side: z.enum(['top', 'right', 'bottom', 'left']) }))
    .default([]),
  openings: z
    .array(
      z.strictObject({
        kind: z.enum(['door', 'window']),
        square: place,
        side: z.enum(['top', 'right', 'bottom', 'left']),
      }),
    )
    .default([]),
  objects: z
    .array(
      z.strictObject({
        type: z.enum(OBJECT_TYPES.map(({ id }) => id)),
        name: z.string(),
        squares: places,
        canBeOccupied: z.boolean(),
        /** Mirrored, for when a clue depends on which way something faces. */
        flipped: z.boolean().optional(),
        /** Turned by hand, for things of one square, whose direction can't be seen from the squares. */
        rotation: z.literal([0, 90, 180, 270]).optional(),
      }),
    )
    .default([]),
  squareMarks: z
    .array(
      z.strictObject({
        mark: z.enum(Object.keys(MARKS) as (keyof typeof MARKS)[]),
        squares: places,
      }),
    )
    .default([]),
});

export const transcriptSchema = z.strictObject({
  photo: z.string(),
  /** Only when it isn't the book that `book.json` names. */
  book: z.string().min(1).max(200).optional(),
  /** Rules pages and stories are kept too, so every photo is accounted for. They make no board. */
  kind: z.enum(['case', 'rules', 'other']),
  pages: z.array(z.number().int()).default([]),
  caseNumber: z.string().default(''),
  title: z.string().max(200).default(''),
  flavor: z.string().default(''),
  difficulty: z.string().max(40).optional(),
  /** A family puzzle, where nobody was killed. Its rule for finding the culprit is a special rule. */
  victimless: z.boolean().optional(),
  grids: z.array(gridTranscript).default([]),
  people: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(80),
        clue: line,
        isVictim: z.boolean(),
        group: z.string().max(80).default(''),
        /** Parts of the portrait, only when a clue depends on how somebody looks: { "beard": "full" }. */
        look: z.record(z.string(), z.string()).optional(),
        /** Only when a clue needs gender and the person's own clue has no pronoun. */
        gender: z.enum(['man', 'woman']).optional(),
      }),
    )
    .default([]),
  generalClues: z.array(line).default([]),
  specialRules: z.array(line).default([]),
  legend: z.array(z.unknown()).default([]),
  /** For whoever checks the page. Not shown in the app. */
  notes: z.array(z.string()).default([]),
});
export type Transcript = z.infer<typeof transcriptSchema>;
type GridTranscript = z.infer<typeof gridTranscript>;

const slug = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The same page always gives the same id, so importing it again finds the board that is there. */
export const boardId = (book: string, caseNumber: string) =>
  `${slug(book).slice(0, 36)}-case-${slug(caseNumber)}`;

/** From "row,column" counted from 1 to a square of the board. */
const fromOne = (at: string) => {
  const { row, column } = parseSquare(at);
  return squareKey(row - 1, column - 1);
};

/** What is wrong with a page that has the right form. Empty when a board can be made from it. */
export function findSlips(page: Transcript): string[] {
  const slips: string[] = [];
  if (page.kind !== 'case') return page.people.length ? ['Only a case has people.'] : [];
  if (!page.caseNumber) slips.push('The case number is missing.');
  if (!page.title) slips.push('The title is missing.');
  if (page.grids.length === 0) slips.push('There is no grid.');
  const victims = page.people.filter((person) => person.isVictim).length;
  if (victims !== (page.victimless ? 0 : 1)) slips.push(`There are ${victims} victims.`);
  for (const { name, look = {} } of page.people) {
    for (const [part, choice] of Object.entries(look)) {
      const choices = (PORTRAIT_PARTS as Record<string, readonly string[]>)[part];
      if (!choices?.includes(choice)) slips.push(`${name} can't have ${part} "${choice}".`);
    }
  }
  const names = page.people.map((person) => slug(person.name));
  if (new Set(names).size < names.length) slips.push('Two people have the same name.');
  page.grids.forEach((grid, i) => {
    const say = (slip: string) => slips.push(`Grid ${i + 1}: ${slip}`);
    if (grid.map.length !== grid.rows || grid.map.some((row) => [...row].length !== grid.columns)) {
      say(`the map isn't ${grid.rows} by ${grid.columns}.`);
      return;
    }
    const used = new Set(grid.map.join(''));
    used.delete('.');
    for (const letter of used) if (!grid.rooms[letter]) say(`room ${letter} isn't described.`);
    for (const letter of Object.keys(grid.rooms)) {
      if (!used.has(letter)) say(`room ${letter} isn't on the map.`);
    }
    const check = (what: string, squares: string[]) => {
      for (const at of squares) {
        const { row, column } = parseSquare(at);
        if ((grid.map[row - 1]?.[column - 1] ?? '.') === '.')
          say(`${what} at ${at} is off the board.`);
      }
      if (new Set(squares).size < squares.length) say(`${what} lists a square twice.`);
    };
    for (const { type, name, squares } of grid.objects) {
      check(name || type, squares);
      const at = squares.map(parseSquare);
      const size = (key: 'row' | 'column') =>
        Math.max(...at.map((s) => s[key])) - Math.min(...at.map((s) => s[key])) + 1;
      const bent = size('row') * size('column') !== squares.length;
      if (bent && objectType(type).stretch !== 'shape' && !objectType(type).arch) {
        say(`${name || type} at ${squares[0]} isn't a rectangle, and can't be drawn that way.`);
      }
    }
    for (const { mark, squares } of grid.squareMarks) check(mark, squares);
    for (const { floor: id, squares } of grid.otherFloors) check(`floor ${id}`, squares);
    for (const { square } of grid.innerWalls) check('inner wall', [square]);
    for (const { kind, square } of grid.openings) check(kind, [square]);
  });
  return slips;
}

function drawGrid(page: GridTranscript, id: string): Grid {
  const { rows, columns, map } = page;
  let count = 0;
  const context: RoomContext = { newId: () => `${id}-new-${count++}`, remembered: [] };
  const letterAt = (row: number, column: number) => map[row]?.[column] ?? '.';
  const missing: string[] = [];
  const walls: string[] = [];
  const squaresOf = new Map<string, string[]>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const letter = letterAt(row, column);
      const square = squareKey(row, column);
      if (letter === '.') missing.push(square);
      else squaresOf.set(letter, [...(squaresOf.get(letter) ?? []), square]);
      if (row > 0 && letter !== letterAt(row - 1, column)) walls.push(edgeKey(row, column, 'top'));
      if (column > 0 && letter !== letterAt(row, column - 1)) {
        walls.push(edgeKey(row, column, 'left'));
      }
    }
  }
  let grid: Grid = { ...createGrid(rows, columns, page.name), id };
  grid = addWalls(cutSquares(grid, missing, true, context), walls, context);
  for (const region of openRegions(grid)) grid = claimRegion(grid, region, context.newId());

  // Rooms are named after their letter, so correcting a page keeps the player's notes on the rest.
  grid = {
    ...grid,
    rooms: [...squaresOf].map(([letter, squares]) => ({
      ...roomAt(grid, squares[0]!)!,
      id: `${id}-room-${letter.codePointAt(0)!.toString(36)}`,
    })),
  };
  for (const [letter, squares] of squaresOf) {
    const room = grid.rooms.find((r) => r.squares.includes(squares[0]!))!;
    for (const square of squares) {
      if (!roomAt(grid, square)) grid = joinArea(grid, room.id, square);
    }
    const { name, type, floor: ground } = page.rooms[letter]!;
    grid = changeRoom(grid, room.id, { name, ...(type && { type }) });
    if (ground !== 'plain') grid = paintFloor(grid, squares, ground);
  }
  for (const { floor: ground, squares } of page.otherFloors) {
    grid = paintFloor(grid, squares.map(fromOne), ground === 'plain' ? undefined : ground);
  }
  for (const { square, side } of page.innerWalls) {
    const { row, column } = parseSquare(fromOne(square));
    grid = addWalls(grid, [edgeKey(row, column, side)], context);
  }
  for (const { kind, square, side } of page.openings) {
    const { row, column } = parseSquare(fromOne(square));
    grid = addOpenings(grid, [edgeKey(row, column, side)], kind);
  }

  // Marks come last, because some are printed on a carpet.
  const things: Omit<GridTranscript['objects'][number], 'name'>[] = [
    ...page.objects,
    ...page.squareMarks.flatMap(({ mark, squares }) =>
      squares.map((at) => ({ type: MARKS[mark], squares: [at], canBeOccupied: true })),
    ),
  ];
  const objects = things.map(
    ({ type, squares, canBeOccupied, flipped = false, rotation }, i): BoardObject => {
      const usual = objectType(type);
      const at = squares.map(parseSquare);
      const wide = new Set(at.map((s) => s.column)).size - new Set(at.map((s) => s.row)).size;
      // Drawn one way round, so the art has to be turned to lie the other way.
      const turned = wide !== 0 && Math.sign(wide) === -Math.sign(usual.width - usual.height);
      return {
        id: `${id}-object-${i + 1}`,
        type,
        squares: squares.map(fromOne),
        rotation: rotation ?? (turned ? 90 : 0),
        flipped,
        layer: usual.flat ? 0 : 1,
        ...(canBeOccupied !== usual.canBeOccupied && { canBeOccupied }),
      };
    },
  );
  return { ...grid, objects };
}

/** The board of a page without slips. Unreadable words are left for the player to look at. */
export function toPuzzle(page: Transcript, book: string, now: Date): Puzzle {
  const slips = findSlips(page);
  if (page.kind !== 'case' || slips.length > 0) {
    throw new Error(`No board can be made from ${page.photo}: ${slips.join(' ') || page.kind}`);
  }
  const id = boardId(book, page.caseNumber);
  const people: Person[] = [];
  for (const { name, clue, isVictim, group, look, gender } of page.people) {
    people.push({
      ...createPerson({ name, clue, isVictim }, people),
      id: `${id}-${slug(name)}`.slice(-64).replace(/^-/, ''),
      ...(group && { group }),
      ...(gender && { gender }),
      ...(look && { portrait: { kind: 'parts', parts: look } }),
    });
  }
  const review: ReviewItem[] = [];
  for (const person of people) {
    if (!person.clue.includes('[?]')) continue;
    const why = 'Part of this clue is hidden on the photo. It is marked [?].';
    review.push({ id: `check-${review.length + 1}`, kind: 'person', targetId: person.id, why });
  }
  if ([...page.generalClues, ...page.specialRules].some((text) => text.includes('[?]'))) {
    const why = 'Part of a rule or a general clue is hidden on the photo. It is marked [?].';
    review.push({ id: `check-${review.length + 1}`, kind: 'case', why });
  }
  const timestamp = now.toISOString();
  return puzzleSchema.parse({
    schemaVersion: PUZZLE_SCHEMA_VERSION,
    id,
    title: page.title,
    source: {
      book,
      caseNumber: page.caseNumber,
      ...(page.pages.length > 0 && { page: page.pages.join('–') }),
    },
    ...(page.difficulty && { difficulty: page.difficulty }),
    status: review.length > 0 ? 'draft' : 'ready',
    archived: false,
    grids: page.grids.map((grid, i) => drawGrid(grid, `${id}-g${i + 1}`)),
    multiGridShading: 'separate',
    people,
    ...(review.length > 0 && { review }),
    generalClues: page.generalClues,
    specialRules: page.specialRules,
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  } satisfies Puzzle);
}

/** Compares a finished board with the map it came from, square by square and line by line. */
export function differsFromMap(page: Transcript, puzzle: Puzzle): string[] {
  return page.grids.flatMap((source, i) => {
    const grid = puzzle.grids[i]!;
    const wrong: string[] = [];
    const names = new Map<string, string>();
    for (let row = 0; row < source.rows; row++) {
      for (let column = 0; column < source.columns; column++) {
        const letter = source.map[row]![column]!;
        const room = roomAt(grid, squareKey(row, column));
        const known = room && names.get(room.id);
        if ((letter === '.') !== !room || (known && known !== letter)) {
          wrong.push(`Grid ${i + 1}: ${row + 1},${column + 1}`);
        } else if (room) names.set(room.id, letter);
      }
    }
    // A wall inside a room, or one that is missing, shows as a wrong number of closed areas.
    const pieces = grid.rooms.reduce((sum, room) => sum + areasOfRoom(grid, room.id).length, 0);
    if (names.size !== grid.rooms.length || pieces < grid.rooms.length) {
      wrong.push(`Grid ${i + 1}: rooms`);
    }
    return wrong;
  });
}
