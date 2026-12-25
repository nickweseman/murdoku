import { customObject, type CustomObject } from './customObjects.ts';
import { parseSquare, squareKey } from './geometry.ts';
import { DIFFICULTIES } from './library.ts';
import { objectType } from './objects.ts';
import { createPerson, setVictim } from './people.ts';
import type { BoardObject, Grid, Person, Puzzle, ReviewItem } from './puzzle.ts';
import type { ObjectsReading, Part, RoomsReading, TextReading } from './reading.ts';
import {
  addOpenings,
  addWalls,
  boardSquares,
  claimRegion,
  cutSquares,
  edgeSquares,
  joinArea,
  neighbors,
  openRegions,
  roomAt,
  type RoomContext,
} from './rooms.ts';
import { measureRooms } from './walls.ts';
import type { Worksheet } from './worksheet.ts';

/**
 * Turns what was measured and read into a board. Everything that our own checks doubt becomes a
 * review item; how sure Gemini says it is counts for little, because it nearly always says "high".
 */

const newId = () => crypto.randomUUID();
const context: RoomContext = { newId, remembered: [] };

/** What was measured on the straightened photo of one grid. */
export interface Measured {
  /** How much each line looks like a wall, from 0 to 1. */
  lines: ReadonlyMap<string, number>;
  /** How much is drawn on each square, from 0 to 1. */
  busy: Readonly<Record<string, number>>;
  /** What the small copy under the board shows, on pages that have one. */
  worksheet?: Worksheet | undefined;
}

/** A line that disagrees with its surroundings by more than this is worth a look. */
const DOUBT = 0.3;
/** On test pages 18 of 21 invented objects had a square quieter than this, and 13 of 210 real ones. */
const QUIET = 0.15;
/** Squares with more on them than this and no object found: 38 of 47 missed ones. */
const BUSY = 0.2;

const item = (gridId: string, kind: ReviewItem['kind'], why: string, more: Partial<ReviewItem>) =>
  ({ id: newId(), gridId, kind, why, ...more }) as ReviewItem;

// --- Rooms and walls ------------------------------------------------------------------------------

/**
 * A fresh drawing of the printed grid. It keeps the grid's id, name and photo, and player marks stay
 * on the squares of the page they were made on.
 */
export function drawRooms(
  grid: Grid,
  measured: Measured,
  reading: RoomsReading | undefined,
): { grid: Grid; items: ReviewItem[] } {
  const photo = grid.photo!;
  const { rows, columns } = photo;
  const { origin: _, ...rest } = grid;
  const { row, column } = photo.at;
  let next: Grid = {
    ...rest,
    rows,
    columns,
    ...((row || column) && { origin: { row: 0 - row, column: 0 - column } }),
    missing: [],
    floors: {},
    edges: {},
    rooms: [],
    objects: [],
  };
  const items: ReviewItem[] = [];

  // A copy without furniture or labels says more than the board itself.
  const lines = measured.worksheet?.lines ?? measured.lines;
  const missing = measured.worksheet
    ? withoutLabels(measured.worksheet, reading, rows, columns)
    : (reading?.missing ?? []);
  const apart = cutAway([...missing], rows, columns);
  if (apart.length > 0) {
    next = cutSquares(next, apart, true, context);
    items.push(
      item(grid.id, 'cut', 'These squares were left out of the board.', { squares: apart }),
    );
  }
  const { areaOf } = measureRooms(lines, rows, columns, new Set(apart));
  const between = (edge: string) => edgeSquares(edge).map((square) => areaOf[square]);
  const walls = [...lines.keys()].filter((edge) => {
    const [a, b] = between(edge);
    return a !== undefined && b !== undefined && a !== b;
  });
  next = addWalls(next, walls, context);
  // One room can be more than half of the board, and then it is left blank.
  for (const region of openRegions(next)) next = claimRegion(next, region, newId());

  // Pieces of one doubtful wall are looked at together.
  const doubts = new Map<string, string[]>();
  for (const [edge, share] of lines) {
    const [a, b] = between(edge);
    if (a === undefined || b === undefined) continue;
    const isWall = a !== b;
    if (isWall ? share >= DOUBT : share <= 1 - DOUBT) continue;
    const key = isWall ? [a, b].sort((x, y) => x - y).join('-') : `in ${a}`;
    doubts.set(key, [...(doubts.get(key) ?? []), edge]);
  }
  for (const [key, edges] of doubts) {
    const why = key.startsWith('in')
      ? 'There may be a wall here.'
      : 'This wall was hard to see. Check that it belongs here.';
    items.push(item(grid.id, 'wall', why, { edges }));
  }
  const named = reading ? nameRooms(next, reading) : { grid: next, items: [] };
  return { grid: named.grid, items: [...items, ...named.items] };
}

/** Squares outside the outline of the copy. A room with a name printed on it is never cut away. */
function withoutLabels(
  { lines, missing }: Worksheet,
  reading: RoomsReading | undefined,
  rows: number,
  columns: number,
): string[] {
  const { areaOf } = measureRooms(lines, rows, columns);
  const named = new Set<number | undefined>();
  for (const { name, label = [] } of reading?.rooms ?? []) {
    // A label can stick out over the edge, so most of it has to be on the area.
    const areas = label.map((square) => areaOf[square]);
    const most = areas.find((area) => areas.filter((a) => a === area).length > areas.length / 2);
    if (name && most !== undefined) named.add(most);
  }
  return [...missing].filter((square) => !named.has(areaOf[square]));
}

/** Only what is open to the outside can be cut away. A hole in the middle is more likely a slip. */
function cutAway(squares: string[], rows: number, columns: number): string[] {
  const all = new Set(squares);
  const found = new Set<string>();
  const queue = squares.filter((square) => {
    const { row, column } = parseSquare(square);
    return row === 0 || column === 0 || row === rows - 1 || column === columns - 1;
  });
  while (queue.length > 0) {
    const square = queue.pop()!;
    if (found.has(square)) continue;
    found.add(square);
    const { row, column } = parseSquare(square);
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const next = `${row + dr},${column + dc}`;
      if (all.has(next) && !found.has(next)) queue.push(next);
    }
  }
  // An answer that throws away most of the board is wrong.
  return found.size > (rows * columns) / 2 ? [] : [...found];
}

/** Labels are often printed in capitals, which are hard to read when they are small. */
export const readableName = (name: string): string =>
  name.length > 3 && name === name.toUpperCase()
    ? name
        .toLowerCase()
        .replace(
          /(^|[\s(/-])(\p{L})/gu,
          (_, gap: string, letter: string) => gap + letter.toUpperCase(),
        )
    : name;

/** Names, floors, doors and windows for rooms that are drawn. What the player already named stays. */
export function nameRooms(grid: Grid, reading: RoomsReading): { grid: Grid; items: ReviewItem[] } {
  const items: ReviewItem[] = [];
  const printed = reading.rooms.map((): string[] => []);
  for (const [square, index] of Object.entries(reading.roomOf)) printed[index]!.push(square);
  // Gemini often gets the squares wrong and the names right. Where a name is printed says more than
  // which squares it thinks the room has, and both together say most.
  const claims = grid.rooms.flatMap((room) => {
    const own = new Set(room.squares);
    return reading.rooms.flatMap(({ name, label = [] }, index) => {
      if (!name) return [];
      const overlap = printed[index]!.filter((square) => own.has(square)).length;
      const fit = overlap / (own.size + printed[index]!.length - overlap);
      const labeled = label.filter((square) => own.has(square)).length / (label.length || 1);
      return fit + labeled > 0 ? [{ room, index, fit, labeled }] : [];
    });
  });
  claims.sort((a, b) => b.fit + b.labeled - a.fit - a.labeled);
  const taken = new Set<number>();
  const chosen = new Map<string, (typeof claims)[number]>();
  for (const claim of claims) {
    if (chosen.has(claim.room.id) || taken.has(claim.index)) continue;
    taken.add(claim.index);
    chosen.set(claim.room.id, claim);
  }
  // A room can lie on both sides of another one, such as a road, and has one label then.
  const partOf = new Map<string, number>();
  for (const room of grid.rooms) {
    if (room.name || chosen.has(room.id)) continue;
    const indexes = room.squares.map((square) => reading.roomOf[square]);
    const index = [...taken].find(
      (i) => indexes.filter((found) => found === i).length > room.squares.length * 0.7,
    );
    const whole = [...chosen.values()].find((claim) => claim.index === index);
    // A piece that Gemini took for a part of a room it got wrong anyway says nothing.
    const found = indexes.filter((i) => i === index).length / (printed[index ?? -1]?.length ?? 1);
    // There would be no wall between two pieces that lie side by side.
    const own = new Set(whole?.room.squares);
    const touches = room.squares.some((square) =>
      neighbors(square, own).some((next) => next.square),
    );
    if (index !== undefined && whole && !touches && whole.fit + found > 0.6) {
      partOf.set(room.id, index);
    }
  }
  const unused = reading.rooms.flatMap(({ name }, index) =>
    name && !taken.has(index) ? [readableName(name)] : [],
  );

  const floors = { ...grid.floors };
  const rooms = grid.rooms.map((room) => {
    const choice = chosen.get(room.id);
    const found = reading.rooms[choice?.index ?? partOf.get(room.id) ?? -1];
    if (found?.floor) for (const square of room.squares) floors[square] ??= found.floor;
    if (room.name || partOf.has(room.id)) return room;
    if (!found?.name) {
      const others = unused.length > 0 ? ` Names without a room: ${unused.join(', ')}.` : '';
      const why = `No name was found for this room.${others}`.slice(0, 300);
      items.push(item(grid.id, 'room', why, { targetId: room.id }));
      return room;
    }
    const inside = claims.filter((c) => c.room === room && c.labeled > 0.5 && c.fit < 0.9);
    const names = new Set(inside.map((c) => readableName(reading.rooms[c.index]!.name)));
    if (names.size > 1) {
      const why = `More than one name is printed here: ${[...names].join(', ')}. A wall may be missing.`;
      items.push(item(grid.id, 'room', why.slice(0, 300), { targetId: room.id }));
    } else if (choice!.fit + choice!.labeled < 0.8 || found.sure === 'low') {
      const why = 'Check the name and the shape of this room.';
      items.push(item(grid.id, 'room', why, { targetId: room.id }));
    }
    return {
      ...room,
      name: readableName(found.name),
      ...(found.type && !room.type && { type: found.type }),
    };
  });
  const onBoard = new Set(boardSquares(grid));
  for (const [square, floor] of Object.entries(reading.floors)) {
    if (!onBoard.has(square) || grid.floors[square]) continue;
    if (floor === 'plain') delete floors[square];
    else floors[square] = floor;
  }
  let next: Grid = { ...grid, rooms, floors };
  for (const [id, index] of partOf) {
    const [whole] = [...chosen.values()].filter((claim) => claim.index === index);
    const { squares } = grid.rooms.find((room) => room.id === id)!;
    next = joinArea(next, whole!.room.id, squares[0]!);
    const why = 'This was read as one room in separate pieces. Check that they belong together.';
    items.push(item(grid.id, 'room', why, { targetId: whole!.room.id }));
  }
  for (const { edge, kind } of reading.openings) {
    const before = next;
    if (next.edges[edge] !== 'door' && next.edges[edge] !== 'window') {
      next = addOpenings(next, [edge], kind);
    }
    // Only two of six doors were right on the test pages, so each one is looked at.
    if (next !== before) {
      items.push(item(grid.id, 'opening', `Is there a ${kind} here?`, { edges: [edge] }));
    }
  }
  return { grid: next, items };
}

// --- Objects --------------------------------------------------------------------------------------

type Legend = TextReading['legend'];
type FoundObject = ObjectsReading['objects'][number];

export const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/s$/, '');
const sameThing = (a: string, b: string) => {
  const [x, y] = [plain(a), plain(b)];
  return (
    x !== '' && y !== '' && (x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `))
  );
};

const inLegend = (legend: Legend, name: string, type: string) =>
  legend.find((entry) => plain(entry.name) === plain(name)) ??
  legend.find((entry) => sameThing(entry.name, name)) ??
  legend.find((entry) => entry.type !== 'other' && entry.type === type);

/** An object that isn't in the catalog. Its picture is cut from the page. */
export interface NewObject {
  object: CustomObject;
  gridId: string;
  /** Where one of them stands on the photo. */
  squares: string[];
}

const isBox = (squares: string[]) => {
  const at = squares.map(parseSquare);
  const [rows, columns] = [at.map((s) => s.row), at.map((s) => s.column)];
  const height = Math.max(...rows) - Math.min(...rows) + 1;
  const width = Math.max(...columns) - Math.min(...columns) + 1;
  return { width, height, full: width * height === squares.length };
};

/**
 * Models give all fish squares as one thing with five squares. What doesn't touch is several things,
 * and something that always covers one square is one thing for each.
 */
function apart(thing: FoundObject): FoundObject[] {
  const { width, height, stretch } = objectType(thing.type);
  if (thing.type !== 'other' && width * height === 1 && !stretch) {
    return thing.squares.map((square) => ({ ...thing, squares: [square] }));
  }
  const left = new Set(thing.squares);
  const pieces: FoundObject[] = [];
  for (const start of thing.squares) {
    if (!left.delete(start)) continue;
    const squares = [start];
    for (const square of squares) {
      const { row, column } = parseSquare(square);
      for (const next of [
        squareKey(row - 1, column),
        squareKey(row + 1, column),
        squareKey(row, column - 1),
        squareKey(row, column + 1),
      ]) {
        if (left.delete(next)) squares.push(next);
      }
    }
    pieces.push({ ...thing, squares });
  }
  return pieces;
}

/** Adds what was read on one part of a grid. Something of the same type on the same squares stays. */
export function addFound(
  grid: Grid,
  { rows, columns }: Part,
  found: FoundObject[],
  legend: Legend,
  busy: Measured['busy'],
  /** The player's own objects, and new ones from earlier parts. */
  own: CustomObject[],
  /** Gray squares on the small copy, when the page has one, and squares under a finger. */
  copy?: Pick<Worksheet, 'blocked' | 'hidden'>,
): { grid: Grid; items: ReviewItem[]; created: NewObject[] } {
  const blocked = copy?.blocked;
  const items: ReviewItem[] = [];
  const created: NewObject[] = [];
  const objects: BoardObject[] = [...grid.objects];
  const onBoard = new Set(boardSquares(grid));

  for (const thing of found.flatMap(apart)) {
    const squares = thing.squares.filter((square) => onBoard.has(square));
    if (squares.length === 0) continue;
    const entry = inLegend(legend, thing.name, thing.type);
    const doubts: string[] = [];
    let type = thing.type === 'other' ? (entry?.type ?? 'other') : thing.type;
    const shape = isBox(squares);
    const seen = copy && !squares.some((square) => copy.hidden.has(square));
    const gray = seen ? squares.filter((square) => blocked!.has(square)).length : undefined;
    // Water and lava that people can stand in are floors, and models list them as things anyway.
    if (gray === 0 && (type === 'deepwater' || type === 'lavapool')) continue;
    const shown = gray === 0 ? true : gray === squares.length ? false : undefined;
    if (type === 'other') {
      const name = thing.name || 'Object';
      const canBeOccupied = entry?.canBeOccupied ?? shown ?? false;
      const known = [...own, ...created.map((c) => c.object)].find(
        (object) => !object.hidden && plain(object.name) === plain(name),
      );
      type = known?.id ?? newId();
      if (!known) {
        const object: CustomObject = {
          id: type,
          name,
          width: Math.min(6, shape.width),
          height: Math.min(6, shape.height),
          canBeOccupied,
          hidden: false,
          createdAt: new Date().toISOString(),
        };
        created.push({ object, gridId: grid.id, squares });
      }
    }
    const fresh = created.find((c) => c.object.id === type)?.object;
    const catalog = objectType(type);
    const normal = fresh ?? own.find((o) => o.id === type) ?? catalog;
    if (objects.some((o) => o.type === type && sameSquares(o.squares, squares))) continue;
    // Beds and boats are drawn one way round and have to be turned to lie the other way.
    const lies = Math.sign(shape.width - shape.height);
    const turned = lies !== 0 && lies === -Math.sign(normal.width - normal.height);
    // The copy says it for each square, and it is measured. A gray square under a carpet is gray
    // because of what stands on the carpet.
    const sure = shown === false && catalog.flat ? undefined : shown;
    const occupied = sure ?? entry?.canBeOccupied ?? normal.canBeOccupied;
    const object: BoardObject = {
      id: newId(),
      type,
      squares,
      rotation: turned ? 90 : 0,
      flipped: false,
      layer: catalog.flat ? 0 : 1,
      // Kept even when it is the usual, so a legend that is read later doesn't change it.
      ...((sure !== undefined || occupied !== normal.canBeOccupied) && { canBeOccupied: occupied }),
    };

    if (Math.min(...squares.map((square) => busy[square] ?? 1)) < QUIET) {
      doubts.push('Little or nothing is drawn on part of this spot.');
    }
    if (squares.length > 1 && !catalog.flat) doubts.push('Check how many squares it covers.');
    if (!shape.full && catalog.stretch !== 'shape') doubts.push('Check its shape.');
    if (new Set(squares.map((square) => roomAt(grid, square)?.id)).size > 1) {
      doubts.push('It crosses a wall.');
    }
    if (legend.length > 0 && !entry) doubts.push('The legend on the page doesn’t show it.');
    // Things that can be occupied may stand on a gray square because of something else there.
    if (gray !== undefined && !occupied && gray < squares.length) {
      doubts.push('The small board on the page shows that people can stand here.');
    } else if (gray && occupied && !catalog.flat) {
      doubts.push('The small board on the page shows that nobody can stand here.');
    }
    if (thing.type === 'other' && !entry && shown === undefined)
      doubts.push('Check whether it can be occupied.');
    const under = objects.find(
      (o) => o.layer > 0 === object.layer > 0 && o.squares.some((s) => squares.includes(s)),
    );
    if (under) doubts.push('Something else was found on the same square.');
    if (thing.sure === 'low') doubts.push('It was hard to make out.');
    objects.push(object);
    if (doubts.length > 0) {
      items.push(item(grid.id, 'object', doubts.join(' '), { targetId: object.id }));
    }
  }

  const canStandOn = ({ type, canBeOccupied }: BoardObject) =>
    canBeOccupied ??
    ([...own, ...created.map((c) => c.object)].find((o) => o.id === type) ?? objectType(type))
      .canBeOccupied;
  const covered = new Set(objects.flatMap((object) => object.squares));
  for (const square of onBoard) {
    const { row, column } = parseSquare(square);
    if (row < rows[0] || row >= rows[1] || column < columns[0] || column >= columns[1]) continue;
    if (blocked?.has(square)) {
      const isBlocked = objects.some((o) => o.squares.includes(square) && !canStandOn(o));
      const why = 'The small board on the page shows that nobody can stand here. What is missing?';
      if (!isBlocked) items.push(item(grid.id, 'square', why, { squares: [square] }));
      continue;
    }
    if (covered.has(square) || (busy[square] ?? 0) <= BUSY) continue;
    // Grass or water can be busy all over. Then a busy square says nothing.
    const room = (roomAt(grid, square)?.squares ?? []).filter((s) => !covered.has(s));
    const usual = room.map((s) => busy[s] ?? 0).sort((a, b) => a - b)[room.length >> 1] ?? 0;
    if (room.length > 2 && busy[square]! < usual + 0.12) continue;
    items.push(item(grid.id, 'square', 'Something may be missing here.', { squares: [square] }));
  }
  return { grid: { ...grid, objects }, items, created };
}

const sameSquares = (a: string[], b: string[]) =>
  a.length === b.length && a.every((square) => b.includes(square));

/** Occupancy from a legend that was read after the objects. What the player set stays. */
export function followLegend(grid: Grid, legend: Legend, own: CustomObject[]): Grid {
  let changed = false;
  const objects = grid.objects.map((object) => {
    if (object.canBeOccupied !== undefined) return object;
    const custom = own.find((o) => o.id === object.type) ?? customObject(object.type);
    const type = custom ?? objectType(object.type);
    const entry = inLegend(legend, type.name, type.id);
    if (!entry || entry.canBeOccupied === type.canBeOccupied) return object;
    changed = true;
    return { ...object, canBeOccupied: entry.canBeOccupied };
  });
  return changed ? { ...grid, objects } : grid;
}

// --- People and text ------------------------------------------------------------------------------

/**
 * People and clues from the page. Somebody with the same name keeps their id, color, initial and
 * portrait, so marks and notes stay with them.
 */
export function addText(
  puzzle: Puzzle,
  reading: TextReading,
): { puzzle: Puzzle; items: ReviewItem[] } {
  const items: ReviewItem[] = [];
  const gone = [...puzzle.people];
  const people: Person[] = [];
  let victimId: string | undefined;
  for (const found of reading.people) {
    if (!found.name && !found.clue) continue;
    const at = gone.findIndex((person) => plain(person.name) === plain(found.name));
    const known = at >= 0 ? gone.splice(at, 1)[0]! : undefined;
    const name = readableName(found.name);
    const made = createPerson({ name, clue: found.clue }, [...people, ...gone]);
    const person: Person = known
      ? {
          ...known,
          clue: found.clue || known.clue,
          ...(!known.gender && made.gender && { gender: made.gender }),
        }
      : made;
    if (found.group && !person.group) person.group = found.group;
    people.push(person);
    if (found.isVictim) {
      if (victimId) items.push(textItem(person.id, 'Two people were read as the victim.'));
      else victimId = person.id;
    }
    if (found.clue.includes('[?]')) {
      items.push(textItem(person.id, 'Part of this clue couldn’t be read. It is marked [?].'));
    } else if (!found.clue && !found.isVictim) {
      items.push(textItem(person.id, 'No clue was read for this person.'));
    } else if (!found.name) {
      items.push(textItem(person.id, 'The name couldn’t be read.'));
    } else if (found.sure === 'low') {
      items.push(textItem(person.id, 'The words were hard to read.'));
    }
  }
  const lines = (now: string[], found: string[]) => [
    ...now,
    ...found.filter((line) => !now.some((old) => plain(old) === plain(line))),
  ];
  const level = DIFFICULTIES.find((name) => plain(name) === plain(reading.difficulty));
  const difficulty = puzzle.difficulty ?? (level || reading.difficulty);
  const caseNumber = puzzle.source.caseNumber ?? reading.caseNumber;
  let next: Puzzle = {
    ...puzzle,
    title: puzzle.title || readableName(reading.title),
    ...(difficulty && { difficulty }),
    source: { ...puzzle.source, ...(caseNumber && { caseNumber }) },
    // People who aren't on the page were added by the player.
    people: [...people, ...gone],
    generalClues: lines(puzzle.generalClues, reading.generalClues),
    specialRules: lines(puzzle.specialRules, reading.specialRules),
  };
  if (victimId) next = setVictim(next, victimId);
  else if (people.length > 0 && !next.people.some((person) => person.isVictim)) {
    items.push({
      id: newId(),
      kind: 'case',
      why: 'The victim wasn’t found. Choose them under People.',
    });
  }
  for (const line of [...reading.generalClues, ...reading.specialRules]) {
    if (line.includes('[?]')) {
      items.push({
        id: newId(),
        kind: 'case',
        why: 'Part of a general clue couldn’t be read. It is marked [?].',
      });
      break;
    }
  }
  return { puzzle: next, items };
}
const textItem = (targetId: string, why: string): ReviewItem => ({
  id: newId(),
  kind: 'person',
  targetId,
  why,
});
