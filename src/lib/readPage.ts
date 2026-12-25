import { type Grid, type GridPhoto, type Puzzle } from '../model/puzzle.ts';
import {
  isUsable,
  keyOfAsk,
  putOnBoard,
  type Ask,
  type AskProblem,
  type ReadingJob,
} from '../model/pageReading.ts';
import type { Measured } from '../model/assemble.ts';
import type { CustomObject } from '../model/customObjects.ts';
import { objectBounds } from '../model/objects.ts';
import {
  answerText,
  boardParts,
  buildRequest,
  READING_MARGIN,
  readText,
  shrinkToFit,
  type Part,
} from '../model/reading.ts';
import { evenLight, findBend, straighten, type Pixels } from '../model/straighten.ts';
import { changePerson } from '../model/people.ts';
import { measureBusy, measureLines } from '../model/walls.ts';
import { readWorksheet } from '../model/worksheet.ts';
import { done, inTransaction } from './draftStore.ts';
import { findPage, readPixels } from './pages.ts';
import { cropPicture } from './pictures.ts';

/** Asking Gemini about the pages of a board, and making the pictures it is sent. */

// --- Kept on this device --------------------------------------------------------------------------

const jobKey = (puzzleId: string) => `reading ${puzzleId}`;
export const loadJob = (puzzleId: string) =>
  inTransaction(
    'readonly',
    async (store) => (await done(store('state').get(jobKey(puzzleId)))) as ReadingJob | undefined,
  );
export const saveJob = (job: ReadingJob) =>
  inTransaction('readwrite', async (store) => void store('state').put(job, jobKey(job.puzzleId)));
export const dropJob = (puzzleId: string) =>
  inTransaction('readwrite', async (store) => void store('state').delete(jobKey(puzzleId)));

// --- Pictures -------------------------------------------------------------------------------------

/** The straightened board, larger than the one that is traced, because small print has to be read. */
interface FlatBoard {
  pixels: Pixels;
  canvas: HTMLCanvasElement;
  /** Pixels per square. */
  scale: number;
}

function toCanvas({ data, width, height }: Pixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(width, height);
  image.data.set(data);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}

async function flatBoard({ corners, rows, columns }: GridPhoto, page: Pixels): Promise<FlatBoard> {
  const around = 2 * READING_MARGIN;
  const scale = Math.min(150, 2000 / (Math.max(rows, columns) + around));
  const pixels = straighten(
    page,
    corners,
    Math.round((columns + around) * scale),
    Math.round((rows + around) * scale),
    { x: READING_MARGIN / columns, y: READING_MARGIN / rows },
    findBend(page, corners, rows, columns),
  );
  return { pixels, canvas: toCanvas(pixels), scale };
}

/** A copy with "row,column" in every square, because models can read numbers but not count squares. */
function numbered({ canvas: from, scale }: FlatBoard, rows: number, columns: number) {
  const canvas = document.createElement('canvas');
  canvas.width = from.width;
  canvas.height = from.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(from, 0, 0);
  context.font = `bold ${scale * 0.17}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = (column + READING_MARGIN + 0.2) * scale;
      const y = (row + READING_MARGIN + 0.13) * scale;
      context.fillStyle = 'rgba(255,255,255,.85)';
      context.fillRect(x - scale * 0.18, y - scale * 0.1, scale * 0.36, scale * 0.2);
      context.fillStyle = '#0033cc';
      context.fillText(`${row + 1},${column + 1}`, x, y);
    }
  }
  return canvas;
}

function cutPart(from: HTMLCanvasElement, scale: number, { rows, columns }: Part) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((columns[1] - columns[0] + 2 * READING_MARGIN) * scale);
  canvas.height = Math.round((rows[1] - rows[0] + 2 * READING_MARGIN) * scale);
  const [x, y] = [Math.round(columns[0] * scale), Math.round(rows[0] * scale)];
  const { width, height } = canvas;
  canvas.getContext('2d')!.drawImage(from, x, y, width, height, 0, 0, width, height);
  return canvas;
}

const asJpeg = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.88);

function smaller(from: HTMLCanvasElement, share: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(from.width * share);
  canvas.height = Math.round(from.height * share);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(from, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Many pages together would be more than the server takes, so then all of them get smaller. */
function asSheets(pages: Pixels[]): string[] {
  let share = 1;
  for (;;) {
    // One canvas at a time, because eight large ones can be too much for a phone.
    const sheets = pages.map((pixels) => {
      const canvas = toCanvas(pixels);
      return asJpeg(share < 1 ? smaller(canvas, share) : canvas);
    });
    const next = shrinkToFit(sheets.reduce((sum, sheet) => sum + sheet.length, 0));
    if (next === 1) return sheets;
    share *= next;
  }
}

/** Remembers the last few boards, because every question about one needs the same picture. */
function createPictures(find: (id: string) => Promise<string | undefined> = findPage) {
  const boards = new Map<string, Promise<FlatBoard | undefined>>();
  const pages = new Map<string, Promise<Pixels | undefined>>();
  /** A page in even light. */
  const page = (id: string) => {
    const known =
      pages.get(id) ??
      find(id).then(async (found) =>
        found ? evenLight(await readPixels(found, 2400)) : undefined,
      );
    pages.set(id, known);
    return known;
  };
  let sheets: Promise<string[] | undefined> | undefined;
  return {
    page,
    /** Every page of the case, ready to send. Undefined when one isn't on this device. */
    pages: (ids: string[]) =>
      (sheets ??= Promise.all(ids.map(page)).then((all) =>
        all.length > 0 && all.every((pixels) => pixels !== undefined)
          ? asSheets(all as Pixels[])
          : undefined,
      )),
    board(photo: GridPhoto) {
      const key = JSON.stringify([photo.pictureId, photo.corners, photo.rows, photo.columns]);
      const known =
        boards.get(key) ??
        page(photo.pictureId).then((pixels) => pixels && flatBoard(photo, pixels));
      boards.set(key, known);
      return known;
    },
  };
}
type Pictures = ReturnType<typeof createPictures>;

// --- Asking ---------------------------------------------------------------------------------------

/** Answers took up to a minute on busy days. */
const TIMEOUT_MS = 150_000;

async function send(
  body: string,
  stop: AbortSignal,
): Promise<{ text: string } | { problem: AskProblem }> {
  let response: Response;
  let answer: string;
  try {
    response = await fetch('/api/read', {
      method: 'POST',
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT_MS)]),
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (response.type === 'opaqueredirect' || response.status === 401) {
      return { problem: 'signed-out' };
    }
    if (response.status === 503) return { problem: 'key' };
    if (!response.ok) return { problem: response.status >= 500 ? 'busy' : 'unreadable' };
    answer = await response.text();
  } catch {
    return { problem: 'offline' };
  }
  return answerText(answer);
}

/** Requests a minute that Google allowed when it was tried on 2026-12-24. */
const PER_MINUTE: Record<string, number> = { 'gemini-3.5-flash-lite': 12 };
const AT_ONCE = 3;
/** Asking again won't help, so the rest isn't asked either. */
const FINAL: AskProblem[] = ['daily-limit', 'key', 'model', 'signed-out', 'offline'];

export interface Progress {
  job: ReadingJob;
  /** Waiting for the next minute, because of Google's limit. */
  resting: boolean;
}

/**
 * Asks what has no answer yet. Every question is sent once: a refused one counts against the limit
 * too, so only the player may try again.
 */
export async function askAll(
  puzzle: Puzzle,
  start: ReadingJob,
  asks: Ask[],
  model: string,
  stop: AbortSignal,
  onProgress: (progress: Progress) => void,
): Promise<ReadingJob> {
  let job = start;
  let resting = 0;
  const tell = () => onProgress({ job, resting: resting > 0 });
  const settle = async (ask: Ask, result: { text: string } | { problem: AskProblem }) => {
    const key = keyOfAsk(ask);
    const { [key]: _, ...problems } = job.problems;
    if ('text' in result && isUsable(puzzle, ask, result.text)) {
      job = { ...job, problems, answers: { ...job.answers, [key]: result.text } };
    } else {
      const problem = 'problem' in result ? result.problem : 'unreadable';
      job = { ...job, problems: { ...problems, [key]: problem } };
    }
    // Kept at once, because a phone can close the app in the middle.
    await saveJob(job).catch(() => {});
    tell();
  };

  const pictures = createPictures();
  const queue = [...asks];
  const sent: number[] = [];
  let over: AskProblem | undefined;
  const limit = PER_MINUTE[model] ?? 5;

  const work = async () => {
    for (let ask = queue.shift(); ask && !stop.aborted; ask = queue.shift()) {
      if (over) {
        await settle(ask, { problem: over });
        continue;
      }
      let body: string | undefined;
      try {
        body = await makeRequest(puzzle, ask, pictures, model);
      } catch {
        body = undefined;
      }
      if (!body) {
        await settle(ask, { problem: 'no-page' });
        continue;
      }
      let hasRested = false;
      while (!stop.aborted && !over) {
        const recent = sent.filter((at) => Date.now() - at < 62_000);
        if (recent.length < limit) break;
        hasRested = true;
        resting++;
        tell();
        await new Promise((next) => setTimeout(next, 1000));
        resting--;
      }
      if (stop.aborted) return;
      if (hasRested) tell();
      // Another question found out in the meantime, and asking anyway would count toward the limit.
      if (over) {
        await settle(ask, { problem: over });
        continue;
      }
      sent.push(Date.now());
      const result = await send(body, stop);
      if (stop.aborted) return;
      if ('problem' in result && FINAL.includes(result.problem)) over = result.problem;
      await settle(ask, result);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return job;
}

/**
 * Asks for the people and clues on photos that aren't stored anywhere. One request, sent once. After
 * `stop` the result means nothing.
 */
export async function askAboutPhotos(
  /** Page photos by id, in order. */
  photos: Record<string, string>,
  model: string,
  stop: AbortSignal,
): Promise<{ text: string } | { problem: AskProblem }> {
  let body: string | undefined;
  try {
    const pages = await createPictures(async (id) => photos[id]).pages(Object.keys(photos));
    body = pages && buildRequest({ about: 'text', pages }, model);
  } catch {
    body = undefined;
  }
  if (!body) return { problem: 'no-page' };
  // Closed while the photos were prepared, so the request can still be saved.
  if (stop.aborted) return { problem: 'offline' };
  const result = await send(body, stop);
  return 'text' in result && !readText(result.text) ? { problem: 'unreadable' } : result;
}

async function makeRequest(
  puzzle: Puzzle,
  ask: Ask,
  pictures: Pictures,
  model: string,
): Promise<string | undefined> {
  if (ask.about === 'text') {
    const pages = await pictures.pages(puzzle.photos ?? []);
    return pages && buildRequest({ about: 'text', pages }, model);
  }
  const photo = puzzle.grids.find((grid) => grid.id === ask.gridId)?.photo;
  const board = photo && (await pictures.board(photo));
  if (!board) return undefined;
  const { rows, columns } = photo;
  const picture = numbered(board, rows, columns);
  if (ask.about === 'rooms') {
    // Another page could have a board with the same rooms.
    const page = await pictures.page(photo.pictureId);
    const pages = page ? asSheets([page]) : [];
    const question = { about: 'rooms', board: asJpeg(picture), pages, rows, columns } as const;
    return buildRequest(question, model);
  }
  // The legend can be on any page.
  const pages = await pictures.pages(puzzle.photos ?? []);
  if (!pages) return undefined;
  const part = boardParts(rows, columns)[ask.part]!;
  const cut = asJpeg(cutPart(picture, board.scale, part));
  return buildRequest({ about: 'objects', board: cut, pages, part }, model);
}

// --- Using the answers ----------------------------------------------------------------------------

export interface Reading {
  puzzle: Puzzle;
  objects: CustomObject[];
  /** Portraits, by picture id. */
  pictures: Record<string, string>;
  used: string[];
}

/** Measures the photos, puts the answers on the board and cuts out what needs a picture. */
export async function applyAnswers(
  puzzle: Puzzle,
  job: ReadingJob,
  own: CustomObject[],
): Promise<Reading> {
  const boards = new Map<string, FlatBoard>();
  const measured: Record<string, Measured> = {};
  const pictures = createPictures();
  for (const { id, photo } of puzzle.grids) {
    const hasAnswer = Object.keys(job.answers).some((key) => key.includes(id));
    // Without any answer about it, a drawn grid is better left alone.
    if (!photo || !hasAnswer) continue;
    const board = await pictures.board(photo);
    if (!board) continue;
    const { rows, columns, corners } = photo;
    boards.set(id, board);
    const lines = measureLines(board.pixels, rows, columns, READING_MARGIN);
    const page = await pictures.page(photo.pictureId);
    measured[id] = {
      lines,
      busy: measureBusy(board.pixels, rows, columns, READING_MARGIN),
      worksheet: page && readWorksheet(page, corners, rows, columns, lines),
    };
  }
  const result = putOnBoard(puzzle, job, measured, own);

  const objects = result.created.map(({ object, gridId, squares }): CustomObject => {
    const board = boards.get(gridId)!;
    const { top, left, width, height } = objectBounds({ squares } as Grid['objects'][number]);
    // Just inside the printed lines.
    const inset = 0.04;
    const picture = cropPicture(board.canvas, {
      x: (left + READING_MARGIN + inset) * board.scale,
      y: (top + READING_MARGIN + inset) * board.scale,
      width: (width - 2 * inset) * board.scale,
      height: (height - 2 * inset) * board.scale,
    });
    return { ...object, picture };
  });

  let next = result.puzzle;
  const portraits: Record<string, string> = {};
  const pages = new Map<number, HTMLCanvasElement>();
  for (const { personId, spot } of result.portraits) {
    try {
      let image = pages.get(spot.page);
      if (!image) {
        const page = await pictures.page(puzzle.photos![spot.page]!);
        if (!page) continue;
        image = toCanvas(page);
        pages.set(spot.page, image);
      }
      const { width: wide, height: tall } = image;
      const crop = {
        x: spot.x * wide,
        y: spot.y * tall,
        width: spot.width * wide,
        height: spot.height * tall,
      };
      const pictureId = crypto.randomUUID();
      portraits[pictureId] = cropPicture(image, crop);
      next = changePerson(next, personId, { portrait: { kind: 'picture', pictureId } });
    } catch {
      // The drawn portrait stays.
    }
  }
  return { puzzle: next, objects, pictures: portraits, used: result.used };
}
