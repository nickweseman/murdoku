import { edgeKey, squareKey } from './geometry.ts';
import type { Pixels } from './straighten.ts';

/**
 * Finds the thick printed lines on a straightened photo. Every square has a thin line around it, so
 * what counts is how much ink there is across the line, compared with the other lines on the page.
 */

/** How far to each side of a line to look, in squares. A printed line is rarely quite in place. */
const REACH = 0.16;
/** The parts of a line near its ends are left out, because other lines cross there. */
const SKIP = 0.14;
const SAMPLES = 25;

/** Wider than this, in squares, is a wall. Thin lines are about 0.02 to 0.04, walls 0.06 and more. */
const THICK = 0.052;

/**
 * How much each line inside the grid looks like a wall: the part of its length that is thick, from
 * 0 to 1. Art in front of a wall hides some of it. `margin` is in squares.
 */
export function measureLines(
  flat: Pixels,
  rows: number,
  columns: number,
  margin: number,
): Map<string, number> {
  const { data, width, height } = flat;
  const wide = width / (columns + 2 * margin);
  const tall = height / (rows + 2 * margin);
  const light = (x: number, y: number) => {
    const column = Math.min(width - 1, Math.max(0, Math.floor((x + margin) * wide)));
    const row = Math.min(height - 1, Math.max(0, Math.floor((y + margin) * tall)));
    const at = (row * width + column) * 4;
    return data[at]! * 0.3 + data[at + 1]! * 0.6 + data[at + 2]! * 0.1;
  };
  const inkAt = (across: (offset: number) => number, step: number): number => {
    const steps = Math.ceil(REACH / step);
    const values = Array.from({ length: 2 * steps + 1 }, (_, i) => across((i - steps) * step));
    // The paper next to the line, however dark the light on it is.
    const paper = [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.7)]!;
    const black = paper * 0.45;
    // The widest unbroken dark stretch, so a dark object further away doesn't count.
    let [best, run] = [0, 0];
    for (const value of values) {
      run = value < black ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best * step;
  };
  const measure = (at: (along: number, offset: number) => number, step: number) => {
    const widths = Array.from({ length: SAMPLES }, (_, i) => {
      const along = SKIP + ((1 - 2 * SKIP) * (i + 0.5)) / SAMPLES;
      return inkAt((offset) => at(along, offset), step);
    });
    return widths.filter((ink) => ink > THICK).length / SAMPLES;
  };

  const lines = new Map<string, number>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (row > 0) {
        lines.set(
          edgeKey(row, column, 'top'),
          measure((along, offset) => light(column + along, row + offset), 1 / tall),
        );
      }
      if (column > 0) {
        lines.set(
          edgeKey(row, column, 'left'),
          measure((along, offset) => light(column + offset, row + along), 1 / wide),
        );
      }
    }
  }
  return lines;
}

/**
 * How much is drawn on each square: the part of its middle where the picture changes sharply, from 0
 * to 1. The top is left out, because room names are printed there. Tells whether an object stands there.
 */
export function measureBusy(
  flat: Pixels,
  rows: number,
  columns: number,
  margin: number,
): Record<string, number> {
  const { data, width, height } = flat;
  const wide = width / (columns + 2 * margin);
  const tall = height / (rows + 2 * margin);
  const [ACROSS, DOWN] = [30, 24];
  const light = (x: number, y: number) => {
    const column = Math.min(width - 1, Math.max(0, Math.round((x + margin) * wide)));
    const row = Math.min(height - 1, Math.max(0, Math.round((y + margin) * tall)));
    const at = (row * width + column) * 4;
    return data[at]! * 0.3 + data[at + 1]! * 0.6 + data[at + 2]! * 0.1;
  };
  // In dim light every difference is smaller, so it is compared with the brightest parts.
  const lights: number[] = [];
  for (let i = 0; i < 4000; i++) {
    lights.push(light((columns * ((i * 37) % 4000)) / 4000, (rows * i) / 4000));
  }
  const sharp = 40 * Math.max(0.4, lights.sort((a, b) => a - b)[3800]! / 250);

  const busy: Record<string, number> = {};
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const at = (i: number, j: number) =>
        light(column + 0.15 + (0.7 * i) / ACROSS, row + 0.3 + (0.55 * j) / DOWN);
      let count = 0;
      for (let i = 1; i < ACROSS; i++) {
        for (let j = 1; j < DOWN; j++) {
          const here = at(i, j);
          if (Math.abs(here - at(i, j - 1)) + Math.abs(here - at(i - 1, j)) > sharp) count++;
        }
      }
      busy[squareKey(row, column)] = count / ((ACROSS - 1) * (DOWN - 1));
    }
  }
  return busy;
}

/** How much the lines straight before and after a line say about it. */
const NEIGHBORS = 0.3;

/** Walls run on, so a hidden piece shows in the pieces next to it, and a lone dark one counts less. */
function smooth(lines: ReadonlyMap<string, number>): Map<string, number> {
  return new Map(
    [...lines].map(([edge, share]) => {
      const [axis, r, c] = edge.split(':');
      const [row, column] = [Number(r), Number(c)];
      const next =
        axis === 'h'
          ? [`h:${row}:${column - 1}`, `h:${row}:${column + 1}`]
          : [`v:${row - 1}:${column}`, `v:${row + 1}:${column}`];
      // Beyond the border there is nothing to go by, so the line counts for itself.
      const [before, after] = next.map((key) => lines.get(key) ?? share);
      return [edge, share * (1 - NEIGHBORS) + ((before! + after!) / 2) * NEIGHBORS];
    }),
  );
}

export interface MeasuredRooms {
  /** The number of the area each square is in. */
  areaOf: Record<string, number>;
  count: number;
}

/**
 * Areas closed off by walls. Squares are joined where the whole border between them looks least like
 * a wall, so one hidden piece of wall doesn't let two rooms run together, and one dark object beside
 * a line doesn't cut a room in two. `apart` lists squares that aren't part of the board.
 */
export function measureRooms(
  lines: ReadonlyMap<string, number>,
  rows: number,
  columns: number,
  apart: ReadonlySet<string> = new Set(),
  enough = 0.6,
): MeasuredRooms {
  const walls = smooth(lines);
  const areas = new Map<number, string[]>();
  /** Total wall and length of the border between two areas, kept on both sides. */
  const borders = new Map<number, Map<number, { wall: number; length: number }>>();
  const number = (row: number, column: number) => row * columns + column;
  const touch = (a: number, b: number, wall: number, length: number) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const known = borders.get(from)!.get(to);
      borders
        .get(from)!
        .set(to, { wall: (known?.wall ?? 0) + wall, length: (known?.length ?? 0) + length });
    }
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const square = squareKey(row, column);
      if (apart.has(square)) continue;
      const own = number(row, column);
      areas.set(own, [square]);
      borders.set(own, new Map());
      if (row > 0 && areas.has(own - columns)) {
        touch(own, own - columns, walls.get(edgeKey(row, column, 'top')) ?? 0, 1);
      }
      if (column > 0 && areas.has(own - 1)) {
        touch(own, own - 1, walls.get(edgeKey(row, column, 'left')) ?? 0, 1);
      }
    }
  }
  for (;;) {
    let weakest = { a: -1, b: -1, share: enough };
    for (const [a, others] of borders) {
      for (const [b, { wall, length }] of others) {
        // Long borders first, because they say more.
        const share = wall / length - Math.min(length, 5) * 0.0001;
        if (a < b && share < weakest.share) weakest = { a, b, share };
      }
    }
    const { a, b } = weakest;
    if (a < 0) break;
    areas.get(a)!.push(...areas.get(b)!);
    areas.delete(b);
    const moved = borders.get(b)!;
    borders.delete(b);
    borders.get(a)!.delete(b);
    for (const [other, { wall, length }] of moved) {
      if (other === a) continue;
      borders.get(other)!.delete(b);
      touch(a, other, wall, length);
    }
  }
  const areaOf: Record<string, number> = {};
  [...areas.values()].forEach((squares, i) => squares.forEach((square) => (areaOf[square] = i)));
  return { areaOf, count: areas.size };
}
