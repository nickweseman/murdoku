import { describe, expect, it } from 'vitest';
import { commitPuzzle, createDraft, undo } from '../src/model/draft.ts';
import { addObject } from '../src/model/objects.ts';
import { createGrid, puzzleSchema } from '../src/model/puzzle.ts';
import { resizeBoard } from '../src/model/rooms.ts';
import {
  evenLight,
  areUsable,
  DEFAULT_CORNERS,
  guessSize,
  onPhoto,
  straighten,
  turnCorners,
  type Pixels,
  type Spot,
} from '../src/model/straighten.ts';
import { addPages, photoPlace, placePhoto, removePage, turnPage } from '../src/model/tracing.ts';

const TILTED: Spot[] = [
  { x: 0.2, y: 0.15 },
  { x: 0.82, y: 0.22 },
  { x: 0.9, y: 0.86 },
  { x: 0.1, y: 0.78 },
];

/** A made-up page with a grid on it, photographed at an angle, with uneven light and noise. */
function page(rows: number, columns: number, corners: Spot[], width = 1100, height = 1400): Pixels {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // The projection backwards, from the photo to the grid.
  const inverse = invert(corners);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { x: u, y: v } = inverse((x + 0.5) / width, (y + 0.5) / height);
      let light = 235;
      if (u > -0.004 && v > -0.004 && u < 1.004 && v < 1.004) {
        const [column, row] = [Math.floor(u * columns), Math.floor(v * rows)];
        light = 205 + ((column * 7 + row * 3) % 5) * 6;
        const offX = Math.abs(u * columns - Math.round(u * columns)) / columns;
        const offY = Math.abs(v * rows - Math.round(v * rows)) / rows;
        if (Math.min(offX, offY) < 0.0018) light = 165;
        // Two walls and a piece of furniture.
        if (offX < 0.005 && Math.round(u * columns) === 2) light = 40;
        if (offY < 0.005 && Math.round(v * rows) === 3 && u > 0.4) light = 40;
        if (u > 0.55 && u < 0.72 && v > 0.52 && v < 0.6) light = 110;
      }
      const at = (y * width + x) * 4;
      const shown = light * (0.75 + 0.25 * (x / width)) + (random() - 0.5) * 16;
      data[at] = data[at + 1] = data[at + 2] = shown;
    }
  }
  return { data, width, height };
}

function invert(corners: Spot[]) {
  const place = onPhoto(corners);
  const o = place(0, 0);
  const [p, q, r] = [place(1, 0), place(0, 1), place(1, 1)];
  const sx = o.x - p.x + r.x - q.x;
  const sy = o.y - p.y + r.y - q.y;
  const [ax, ay, bx, by] = [p.x - r.x, p.y - r.y, q.x - r.x, q.y - r.y];
  const den = ax * by - bx * ay;
  const g = (sx * by - bx * sy) / den;
  const h = (ax * sy - sx * ay) / den;
  const m = [p.x - o.x + g * p.x, q.x - o.x + h * q.x, o.x];
  const n = [p.y - o.y + g * p.y, q.y - o.y + h * q.y, o.y];
  return (x: number, y: number): Spot => {
    const [A, B, C] = [m[0]! - g * x, m[1]! - h * x, x - m[2]!];
    const [D, E, F] = [n[0]! - g * y, n[1]! - h * y, y - n[2]!];
    const det = A * E - B * D;
    return { x: (C * E - B * F) / det, y: (A * F - C * D) / det };
  };
}

describe('straightening', () => {
  it('puts the corners where they were set', () => {
    const place = onPhoto(TILTED);
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].forEach(([u, v], i) => {
      expect(place(u!, v!).x).toBeCloseTo(TILTED[i]!.x, 9);
      expect(place(u!, v!).y).toBeCloseTo(TILTED[i]!.y, 9);
    });
  });

  it('brings every grid line within a twentieth of a square', () => {
    const [rows, columns] = [9, 7];
    const flat = straighten(page(rows, columns, TILTED), TILTED, 700, 900);
    const dark = (x: number, y: number) => flat.data[(y * flat.width + x) * 4]!;
    for (let line = 1; line < columns; line++) {
      let [best, place] = [Infinity, 0];
      for (let x = line * 100 - 30; x <= line * 100 + 30; x++) {
        let sum = 0;
        for (let y = 5; y < 895; y++) sum += dark(x, y);
        if (sum < best) [best, place] = [sum, x];
      }
      expect(Math.abs(place - line * 100)).toBeLessThanOrEqual(5);
    }
  });

  it('refuses corners that cross or fall on one line', () => {
    expect(areUsable(DEFAULT_CORNERS)).toBe(true);
    expect(areUsable(TILTED)).toBe(true);
    const [a, b, c, d] = TILTED as [Spot, Spot, Spot, Spot];
    expect(areUsable([b, a, c, d])).toBe(false);
    expect(areUsable([a, b, { x: 0.5, y: 0.18 }, d])).toBe(false);
  });

  it('is back where it was after four quarter turns', () => {
    const turned = turnCorners(turnCorners(turnCorners(turnCorners(TILTED))));
    turned.forEach((corner, i) => {
      expect(corner.x).toBeCloseTo(TILTED[i]!.x, 9);
      expect(corner.y).toBeCloseTo(TILTED[i]!.y, 9);
    });
  });
});

describe('guessing the size', () => {
  it.each([
    [6, 6],
    [9, 9],
    [12, 12],
    [16, 16],
    [8, 11],
  ])('finds %i by %i', (rows, columns) => {
    expect(guessSize(page(rows, columns, TILTED), TILTED)).toEqual({ rows, columns });
  });

  it('says nothing about an empty page', () => {
    const data = new Uint8ClampedArray(400 * 400 * 4).fill(240);
    expect(guessSize({ data, width: 400, height: 400 }, DEFAULT_CORNERS)).toBeUndefined();
  });
});

describe('a photo behind a board', () => {
  const photo = { pictureId: 'page-1', corners: TILTED, rows: 9, columns: 8 };
  const context = { remembered: [], newId: () => crypto.randomUUID() };

  it('gives its size to an empty grid only', () => {
    expect(placePhoto(createGrid(), photo)).toMatchObject({ rows: 9, columns: 8 });
    const drawn = addObject(createGrid(), 'box', ['0,0'], 'box');
    expect(placePhoto(drawn, photo)).toMatchObject({ rows: 6, columns: 6, photo });
  });

  it('stays on its squares when the board is resized, and when it is lined up again', () => {
    let grid = addObject(placePhoto(createGrid(), photo), 'box', ['1,1'], 'box');
    grid = resizeBoard(grid, 'top', 2, context);
    grid = resizeBoard(grid, 'left', -1, context);
    expect(photoPlace(grid)).toEqual({ x: -1, y: 2 });
    expect(photoPlace(placePhoto(grid, { ...photo, rows: 10 }))).toEqual({ x: -1, y: 2 });
  });

  it('can be turned, removed and undone', () => {
    const draft = createDraft();
    let next = commitPuzzle(draft, addPages(draft.puzzle, ['page-1', 'page-2']));
    next = commitPuzzle(next, {
      ...next.puzzle,
      grids: [placePhoto(next.puzzle.grids[0]!, photo)],
    });
    expect(puzzleSchema.safeParse(next.puzzle).success).toBe(true);
    const turned = turnPage(next.puzzle, 'page-1', 'page-3');
    expect(turned.photos).toEqual(['page-3', 'page-2']);
    expect(turned.grids[0]!.photo).toMatchObject({ pictureId: 'page-3', rows: 9 });
    const removed = commitPuzzle(next, removePage(next.puzzle, 'page-1'));
    expect(removed.puzzle.photos).toEqual(['page-2']);
    expect(removed.puzzle.grids[0]!.photo).toBeUndefined();
    expect(undo(removed).puzzle.grids).toEqual(next.puzzle.grids);
    expect(removePage(removed.puzzle, 'page-2')).not.toHaveProperty('photos');
  });
});

describe('the light on a page', () => {
  /** Paper with some ink on it, under light that depends on the place. */
  const page = (light: (u: number, v: number) => number) => {
    const [width, height] = [480, 360];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const ink = x % 40 < 4 || (x > 300 && y > 200 && x < 380 && y < 280);
        const value = (ink ? 60 : 245) * light(x / width, y / height);
        data.set([value, value * 0.98, value * 0.9], (y * width + x) * 4);
      }
    }
    return { data, width, height };
  };
  const at = ({ data, width }: { data: Uint8ClampedArray; width: number }, x: number, y: number) =>
    data[(y * width + x) * 4]!;

  it('takes a shadow away and keeps the ink dark', () => {
    const shaded = page((u, v) => (0.4 + 0.6 * u) * (1 - 0.2 * v));
    const even = evenLight(shaded);
    for (const [x, y] of [
      [20, 340],
      [20, 20],
      [460, 20],
      [460, 340],
      [260, 180],
    ] as const) {
      expect(at(even, x, y)).toBeGreaterThan(230);
      expect(at(even, x - (x % 40) + 1, y)).toBeLessThan(90);
    }
  });

  it('leaves a page in good light alone', () => {
    const clean = page(() => 1);
    expect(evenLight(clean)).toBe(clean);
  });
});
