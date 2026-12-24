// What the scripts in this folder share: where the pages are, their pictures, and measuring a grid.
// Pages, pictures and boards stay in test-pages/, which git ignores. See docs/BOOK-PAGES.md.
import fs from 'node:fs';
import {
  createCanvas,
  loadImage,
} from '../../test-pages/tools/node_modules/@napi-rs/canvas/index.js';
import { evenLight, findBend, straighten } from '../../src/model/straighten.ts';
import { findSlips, transcriptSchema } from '../../src/model/transcript.ts';
import { measureLines, measureRooms } from '../../src/model/walls.ts';
import { readWorksheet } from '../../src/model/worksheet.ts';

export const folder = new URL('../../test-pages/book/', import.meta.url);

/** The pages named on the command line, or every page that has been written out. */
export function pageIds(args = process.argv.slice(2)) {
  const all = fs
    .readdirSync(new URL('data/', folder))
    .flatMap((f) => f.match(/^(.+)\.json$/)?.[1] ?? []);
  return args.length > 0 ? args : all.sort();
}

export const readRaw = (id) =>
  JSON.parse(fs.readFileSync(new URL(`data/${id}.json`, folder), 'utf8'));

/** A page, or what is wrong with it. */
export function readPage(id) {
  let raw;
  try {
    raw = readRaw(id);
  } catch (error) {
    return { slips: [`can't be read: ${error.message}`] };
  }
  const parsed = transcriptSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      slips: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message.slice(0, 160)}`),
    };
  }
  return { page: parsed.data, slips: findSlips(parsed.data) };
}

export async function pixels(id) {
  const picture = await loadImage(fs.readFileSync(new URL(`pages/${id}.jpg`, folder)));
  const canvas = createCanvas(picture.width, picture.height);
  canvas.getContext('2d').drawImage(picture, 0, 0);
  const { data, width, height } = canvas
    .getContext('2d')
    .getImageData(0, 0, picture.width, picture.height);
  return evenLight({ data, width, height });
}

export function toCanvas({ data, width, height }) {
  const canvas = createCanvas(width, height);
  const image = canvas.getContext('2d').createImageData(width, height);
  image.data.set(data);
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
}

/** Straightens one grid with half a square around it, and measures it the way the app does. */
export async function measureGrid(photo, { corners, rows, columns }) {
  // Corners are written down in pixels of the small picture, which is 1500 on its longest side.
  const small = 1500 / Math.max(photo.width, photo.height);
  const parts = corners.map(([x, y]) => ({
    x: x / (photo.width * small),
    y: y / (photo.height * small),
  }));
  const size = Math.min(150, 2000 / (Math.max(rows, columns) + 1));
  const flat = straighten(
    photo,
    parts,
    Math.round((columns + 1) * size),
    Math.round((rows + 1) * size),
    { x: 0.5 / columns, y: 0.5 / rows },
    findBend(photo, parts, rows, columns),
  );
  const lines = measureLines(flat, rows, columns, 0.5);
  const copy = readWorksheet(photo, parts, rows, columns, lines);
  const { areaOf } = measureRooms(copy?.lines ?? lines, rows, columns, copy?.missing ?? new Set());
  return { flat, size, lines, copy, areaOf };
}
