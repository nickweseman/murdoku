import {
  addFound,
  addText,
  drawRooms,
  followLegend,
  nameRooms,
  readableName,
  type Measured,
  type NewObject,
} from './assemble.ts';
import type { CustomObject } from './customObjects.ts';
import { isEdgeInGrid, parseSquare, squareKey } from './geometry.ts';
import { pathTo, type History } from './history.ts';
import type { Grid, GridPhoto, Puzzle, ReviewItem } from './puzzle.ts';
import {
  boardParts,
  readObjects,
  readRooms,
  readText,
  type ObjectsReading,
  type Part,
  type PortraitSpot,
  type ReadingProblem,
  type RoomsReading,
} from './reading.ts';
import { isUndrawn, photoPlace } from './tracing.ts';

/** Reading the pages of one board: which questions there are, and using the answers as they come in. */

export type Ask =
  | { about: 'text' }
  | { about: 'rooms'; gridId: string }
  | {
      about: 'objects';
      gridId: string;
      part: number;
    };

export type AskProblem = ReadingProblem | 'offline' | 'signed-out' | 'no-page';

/** Kept on the device that asked, so nothing that was answered has to be asked again. */
export interface ReadingJob {
  puzzleId: string;
  /** The photos and corners that the answers are about. */
  about: Record<string, string>;
  /** Gemini's answers as text, by question. */
  answers: Record<string, string>;
  problems: Record<string, AskProblem>;
  /** Answers that are on the board already, and `drawn:<grid>` once its walls are. */
  used: string[];
  /**
   * The undo step that put each answer on the board. Undo leaves that step, and redo comes back to it.
   * Jobs from before this was kept don't have it.
   */
  placed?: { stepId: string | null; keys: string[] }[];
  /** Answers whose step is still behind the board, even when the player has cleared the grid since. */
  applied?: string[];
}

export const keyOfAsk = (ask: Ask): string =>
  ask.about === 'text'
    ? 'text'
    : ask.about === 'rooms'
      ? `rooms:${ask.gridId}`
      : `objects:${ask.gridId}:${ask.part}`;

export const readableGrids = (puzzle: Puzzle) =>
  puzzle.grids.filter((grid): grid is Grid & { photo: GridPhoto } =>
    (puzzle.photos ?? []).includes(grid.photo?.pictureId ?? ''),
  );

export const questionsFor = (puzzle: Puzzle): Ask[] => [
  ...readableGrids(puzzle).flatMap((grid): Ask[] => [
    { about: 'rooms', gridId: grid.id },
    ...boardParts(grid.photo.rows, grid.photo.columns).map((_, part): Ask => ({
      about: 'objects',
      gridId: grid.id,
      part,
    })),
  ]),
  { about: 'text' },
];

const photoText = ({ photo }: Grid) =>
  JSON.stringify([photo?.pictureId, photo?.corners, photo?.rows, photo?.columns]);

/** False when the player has cleared what an answer drew, so it can be used again. */
function isStillThere(puzzle: Puzzle, key: string, answer: string | undefined): boolean {
  const gridId = key.split(':')[1];
  if (gridId === undefined) {
    // Some pages only have a title or a legend, and then nobody can be missing.
    if (puzzle.people.length > 0) return true;
    return answer !== undefined && !readText(answer)?.people.length;
  }
  return puzzle.grids.some((grid) => grid.id === gridId && !isUndrawn(grid));
}

/** Answers whose undo step is behind the board as it is now. */
function appliedKeys(job: ReadingJob, history: Pick<History, 'steps' | 'current'>): string[] {
  const known = new Set<string | null>([null, ...history.steps.map((step) => step.id)]);
  const path = new Set(pathTo(history, history.current));
  // Without its step, such as after a damaged history, an answer counts as used.
  const placed = (job.placed ?? []).filter(({ stepId }) => known.has(stepId));
  const dated = new Set(placed.flatMap(({ keys }) => keys));
  return [
    ...new Set([
      ...job.used.filter((key) => !dated.has(key)),
      ...placed.filter(({ stepId }) => path.has(stepId)).flatMap(({ keys }) => keys),
    ]),
  ];
}

/** Notes which step put the answers on the board that `before` didn't have there yet. */
export function withPlaced(before: ReadingJob, used: string[], stepId: string | null): ReadingJob {
  const keys = used.filter((key) => !before.used.includes(key));
  return { ...before, used, placed: [...(before.placed ?? []), { stepId, keys }] };
}

/** The job for the board as it is now. Answers about other photos or corners are forgotten. */
export function currentJob(
  puzzle: Puzzle,
  job: ReadingJob | undefined,
  history: Pick<History, 'steps' | 'current'> = { steps: [], current: null },
): ReadingJob {
  const about: Record<string, string> = { text: JSON.stringify(puzzle.photos ?? []) };
  for (const grid of readableGrids(puzzle)) about[grid.id] = photoText(grid);
  const before = job?.puzzleId === puzzle.id ? job : undefined;
  const isCurrent = (key: string) => {
    const subject = key.split(':')[1] ?? 'text';
    return about[subject] !== undefined && about[subject] === before?.about[subject];
  };
  const keep = <T>(items: Record<string, T> = {}) =>
    Object.fromEntries(Object.entries(items).filter(([key]) => isCurrent(key)));
  const applied = before ? appliedKeys(before, history).filter(isCurrent) : [];
  // Without a step, only the board can tell whether undo took an answer away.
  const answerOf = (key: string) =>
    before?.placed?.some(({ keys }) => keys.includes(key)) ? before.answers[key] : undefined;
  return {
    puzzleId: puzzle.id,
    about,
    answers: keep(before?.answers),
    problems: keep(before?.problems),
    used: applied.filter((key) => isStillThere(puzzle, key, answerOf(key))),
    placed: (before?.placed ?? []).map(({ stepId, keys }) => ({
      stepId,
      keys: keys.filter(isCurrent),
    })),
    applied,
  };
}

/** The job of a new board, when its people and clues were already read from the same photos. */
export const jobWithText = (puzzle: Puzzle, photos: string[], answer: string): ReadingJob => ({
  ...currentJob({ ...puzzle, photos }, undefined),
  answers: { text: answer },
});

/** Whether an answer has anything in it that can be used. */
export function isUsable(puzzle: Puzzle, ask: Ask, text: string): boolean {
  if (ask.about === 'text') return readText(text) !== undefined;
  const photo = puzzle.grids.find((grid) => grid.id === ask.gridId)?.photo;
  if (!photo) return false;
  if (ask.about === 'rooms') return readRooms(text, photo.rows, photo.columns) !== undefined;
  return readObjects(text, boardParts(photo.rows, photo.columns)[ask.part]!) !== undefined;
}

export interface PortraitCrop {
  personId: string;
  spot: PortraitSpot;
}

export interface Assembled {
  puzzle: Puzzle;
  /** Objects that aren't in the catalog. They still need their pictures. */
  created: NewObject[];
  portraits: PortraitCrop[];
  used: string[];
}

/**
 * Answers count squares on the photo. Once a grid is drawn, rows and columns can have been added or
 * taken away in front, so this moves an answer to where its squares are now.
 */
function placeOnGrid(grid: Grid) {
  const { x, y } = photoPlace(grid);
  const move = (by: 1 | -1) => (square: string) => {
    const { row, column } = parseSquare(square);
    return squareKey(row + by * y, column + by * x) as string;
  };
  const here = move(1);
  const byKey = <T>(items: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(items).map(([square, value]) => [here(square), value]));
  return {
    rooms: (found: RoomsReading): RoomsReading => ({
      ...found,
      roomOf: byKey(found.roomOf),
      missing: found.missing.map(here),
      rooms: found.rooms.map((room) => ({
        ...room,
        ...(room.label && { label: room.label.map(here) }),
      })),
      floors: byKey(found.floors),
      openings: found.openings.flatMap((opening) => {
        const [axis, r, c] = opening.edge.split(':');
        const [row, column] = [Number(r) + y, Number(c) + x];
        const edge = `${axis}:${row}:${column}`;
        return row >= 0 && column >= 0 && isEdgeInGrid(edge, grid) ? [{ ...opening, edge }] : [];
      }),
    }),
    objects: (found: ObjectsReading['objects']) =>
      found.map((object) => ({ ...object, squares: object.squares.map(here) })),
    part: ({ rows, columns }: Part): Part => ({
      rows: [rows[0] + y, rows[1] + y],
      columns: [columns[0] + x, columns[1] + x],
    }),
    busy: (busy: Measured['busy']) => byKey(busy),
    squares: (squares: ReadonlySet<string>) => new Set([...squares].map(here)),
    /** Back to the photo, where a picture of it is cut out. */
    onPhoto: (squares: string[]) => squares.map(move(-1)),
  };
}

/** Puts every answer on the board that isn't there yet. The first ones draw a grid afresh. */
export function putOnBoard(
  puzzle: Puzzle,
  job: ReadingJob,
  measured: Record<string, Measured>,
  own: CustomObject[],
): Assembled {
  const used = new Set(job.used);
  const created: NewObject[] = [];
  let portraits: PortraitCrop[] = [];
  let review: ReviewItem[] = [...(puzzle.review ?? [])];
  let next = puzzle;

  const text = job.answers.text ? readText(job.answers.text) : undefined;
  const legend = text?.legend ?? [];
  const newText = text !== undefined && !used.has('text');
  if (newText) {
    const added = addText(next, text);
    next = added.puzzle;
    review = [...review.filter((i) => i.kind !== 'person' && i.kind !== 'case'), ...added.items];
    portraits = findPortraits(next, text);
    used.add('text');
  }

  const grids = next.grids.map((grid) => {
    const found = measured[grid.id];
    if (!found || !grid.photo) return grid;
    const { rows, columns } = grid.photo;
    const roomsKey = `rooms:${grid.id}`;
    const rooms = job.answers[roomsKey]
      ? readRooms(job.answers[roomsKey], rows, columns)
      : undefined;
    let now: Grid = grid;
    if (!used.has(`drawn:${grid.id}`)) {
      const drawn = drawRooms(grid, found, rooms);
      now = drawn.grid;
      review = [...review.filter((i) => i.gridId !== grid.id), ...drawn.items];
      used.add(`drawn:${grid.id}`);
      if (rooms) used.add(roomsKey);
    } else if (rooms && !used.has(roomsKey)) {
      const named = nameRooms(now, placeOnGrid(now).rooms(rooms));
      now = named.grid;
      const unnamed = new Set(now.rooms.filter((room) => !room.name).map((room) => room.id));
      review = [
        ...review.filter(
          (i) => i.gridId !== grid.id || i.kind !== 'room' || unnamed.has(i.targetId ?? ''),
        ),
        ...named.items.filter((i) => !review.some((r) => r.targetId && r.targetId === i.targetId)),
      ];
      used.add(roomsKey);
    }
    if (newText) now = followLegend(now, legend, own);
    const place = placeOnGrid(now);
    const busy = place.busy(found.busy);
    const copy = found.worksheet && {
      blocked: place.squares(found.worksheet.blocked),
      hidden: place.squares(found.worksheet.hidden),
    };
    boardParts(rows, columns).forEach((part, i) => {
      const key = `objects:${grid.id}:${i}`;
      const answer = job.answers[key];
      const objects = answer && !used.has(key) ? readObjects(answer, part) : undefined;
      if (!objects) return;
      const added = addFound(
        now,
        place.part(part),
        place.objects(objects.objects),
        legend,
        busy,
        [...own, ...created.map((c) => c.object)],
        copy,
      );
      now = added.grid;
      created.push(
        ...added.created.map((made) => ({ ...made, squares: place.onPhoto(made.squares) })),
      );
      review.push(...added.items);
      used.add(key);
    });
    return now;
  });
  const named = addHeadings({ ...next, grids }, job, (key) => used.has(key), text?.title);
  return {
    puzzle: { ...named, review: review.slice(0, 1000) },
    created,
    portraits,
    used: [...used],
  };
}

/**
 * Names grids that have none after the heading printed at them. Only once for each answer, so a name
 * that was cleared stays cleared.
 */
function addHeadings(
  puzzle: Puzzle,
  job: ReadingJob,
  isUsed: (key: string) => boolean,
  printedTitle = '',
): Puzzle {
  if (puzzle.grids.length < 2) return puzzle;
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  let { grids } = puzzle;
  for (const { id, name, photo, rooms } of puzzle.grids) {
    const key = `rooms:${id}`;
    const answer = job.answers[key];
    // An answer can be used again after the grid was cleared by hand, but it has named the grid before.
    const hadIts = (job.applied ?? job.used).includes(key);
    if (name || !photo || !answer || hadIts || !isUsed(key)) continue;
    const reading = readRooms(answer, photo.rows, photo.columns);
    if (!reading?.heading) continue;
    const heading = readableName(reading.heading);
    // Models also give the title of the page or the largest room.
    const others = [
      puzzle.title,
      printedTitle,
      ...rooms.map((room) => room.name),
      ...reading.rooms.map((room) => room.name),
      ...grids.map((grid) => grid.name),
    ];
    if (others.some((other) => same(other, heading))) continue;
    grids = grids.map((grid) => (grid.id === id ? { ...grid, name: heading } : grid));
  }
  return { ...puzzle, grids };
}

/** Only for people who still have the drawn portrait they started with. */
function findPortraits(
  puzzle: Puzzle,
  text: NonNullable<ReturnType<typeof readText>>,
): PortraitCrop[] {
  const pages = puzzle.photos?.length ?? 0;
  const left = [...puzzle.people];
  return text.people.flatMap(({ name, portrait }) => {
    const at = left.findIndex((person) => person.name.toLowerCase() === name.toLowerCase());
    const person = at >= 0 ? left.splice(at, 1)[0]! : undefined;
    if (!portrait || portrait.page >= pages || !person || person.portrait) return [];
    return [{ personId: person.id, spot: portrait }];
  });
}

/** Whether reading would draw over something. */
export const wouldReplace = (puzzle: Puzzle, job: ReadingJob): boolean =>
  readableGrids(puzzle).some((grid) => !isUndrawn(grid) && !job.used.includes(`drawn:${grid.id}`));
