import { edgeKey, squareKey } from './geometry.ts';
import type { Pixels } from './straighten.ts';

/**
 * Finds the thick printed lines on a straightened photo. Every square has a thin line around it, so
 * what counts is how much ink there is across the line, compared with the other lines on the page.
 */

/** How far from its place a line is looked for, in squares. A printed line is rarely quite in place. */
const REACH = 0.1;
/** Where the floor beside a line starts and ends, in squares from its place. */
const BESIDE = [0.12, 0.22] as const;
/** The parts of a line near its ends are left out, because other lines cross there. */
const SKIP = 0.14;
/** A line is measured in this many pieces, and each piece is averaged from a few places next to it. */
const PIECES = 15;
const AVERAGED = 4;

/** Wider than this, in squares, is a wall. Thin lines are about 0.02 to 0.04, walls 0.06 and more. */
const THICK = 0.052;
/** Ink ends where a color is this part of the way from the ink to the floor. */
const EDGE = 0.5;
/** Colors closer than this can't be told apart. */
const FAINT = 16;
/** Colors this close are one ink. */
const SAME = 30;
/** A step or quay is drawn as two thin lines with a dark strip of at most this width between them. */
const STEP = 0.12;

type Color = [number, number, number];
const apartness = (a: Color, b: Color) =>
  Math.hypot((a[0] - b[0]) * 0.6, a[1] - b[1], (a[2] - b[2]) * 0.6);
const lightOf = (color: Color) => color[0] * 0.3 + color[1] * 0.6 + color[2] * 0.1;
const middleOf = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
const middleColor = (colors: Color[]): Color =>
  [0, 1, 2].map((c) => middleOf(colors.map((color) => color[c]!))) as Color;

/** The colors across a line at one place, and the floor on both sides of it. */
interface Cut {
  colors: Color[];
  floors: [Color, Color];
}

/** Every line inside the grid, cut across in `PIECES` places. */
function cutLines(flat: Pixels, rows: number, columns: number, margin: number) {
  const { data, width, height } = flat;
  const wide = width / (columns + 2 * margin);
  const tall = height / (rows + 2 * margin);
  const cut = (row: number, column: number, isRow: boolean) => {
    const [across, along] = isRow ? [tall, wide] : [wide, tall];
    const half = Math.round(BESIDE[1] * across);
    const near = Math.round(BESIDE[0] * across);
    const middle = Math.floor(((isRow ? row : column) + margin) * across);
    const start = ((isRow ? column : row) + margin + SKIP) * along;
    const step = ((1 - 2 * SKIP) * along) / (PIECES * AVERAGED);
    const cuts = Array.from({ length: PIECES }, (_, piece): Cut => {
      const colors: Color[] = [];
      for (let offset = -half; offset <= half; offset++) {
        const sum: Color = [0, 0, 0];
        for (let i = 0; i < AVERAGED; i++) {
          const place = Math.floor(start + (piece * AVERAGED + i + 0.5) * step);
          const [x, y] = isRow ? [place, middle + offset] : [middle + offset, place];
          const at =
            (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) *
            4;
          for (let c = 0; c < 3; c++) sum[c]! += data[at + c]! / AVERAGED;
        }
        colors.push(sum);
      }
      return {
        colors,
        floors: [
          middleColor(colors.slice(0, half - near + 1)),
          middleColor(colors.slice(half + near)),
        ],
      };
    });
    return { across, cuts };
  };
  const lines = new Map<string, ReturnType<typeof cut>>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (row > 0) lines.set(edgeKey(row, column, 'top'), cut(row, column, true));
      if (column > 0) lines.set(edgeKey(row, column, 'left'), cut(row, column, false));
    }
  }
  return lines;
}

/** How wide the ink is at one place, in steps. Zero when it can't be told from the floor. */
function inkWidth({ colors, floors }: Cut, ink: Color, reach: number, step: number): number {
  const half = (colors.length - 1) / 2;
  const contrasts = floors.map((floor) => apartness(floor, ink));
  if (Math.min(...contrasts) < FAINT) return 0;
  const dark = Math.min(...floors.map(lightOf)) * 0.86;
  let [best, run, gap, before] = [0, 0, 0, 0];
  for (let i = half - 2 * reach; i <= half + 2 * reach; i++) {
    const color = colors[i];
    if (!color) continue;
    const limit = i < half ? contrasts[0]! : i > half ? contrasts[1]! : Math.min(...contrasts);
    if (apartness(color, ink) < Math.min(limit * EDGE, 2 * SAME)) {
      run++;
      const whole = before > 0 && gap > 0 ? before + gap + run : run;
      if (i - whole < half + reach && i >= half - reach) best = Math.max(best, whole);
      continue;
    }
    if (run > 1) [before, gap] = [run, 0];
    run = 0;
    if (before > 0) gap++;
    if (gap > step || lightOf(color) > dark) [before, gap] = [0, 0];
  }
  return best;
}

/** Whether any printed line can be seen here. Every square has one around it. */
function hasLine({ colors, floors }: Cut, reach: number): boolean {
  const half = (colors.length - 1) / 2;
  const line = Math.min(...colors.slice(half - reach, half + reach + 1).map(lightOf));
  return line < Math.min(...floors.map(lightOf)) * 0.88;
}

/**
 * The inks that walls are printed in. Books use black, and other colors for some rooms, such as
 * purple for royal ones. A color counts when several thick lines have it all along.
 */
function findInks(lines: ReturnType<typeof cutLines>): Color[] {
  const found: { color: Color; members: Color[] }[] = [];
  let total = 0;
  for (const { across, cuts } of lines.values()) {
    const reach = Math.round(REACH * across);
    const thick = cuts.flatMap((cut) => {
      const half = (cut.colors.length - 1) / 2;
      const near = cut.colors.slice(half - reach, half + reach + 1);
      // The place that is most unlike the floor on both sides.
      const line = near.reduce((a, b) =>
        Math.min(...cut.floors.map((floor) => apartness(b, floor))) >
        Math.min(...cut.floors.map((floor) => apartness(a, floor)))
          ? b
          : a,
      );
      if (lightOf(line) > Math.min(...cut.floors.map(lightOf))) return [];
      return inkWidth(cut, line, reach, 0) > THICK * across ? [line] : [];
    });
    if (thick.length < PIECES * 0.8) continue;
    const color = middleColor(thick);
    // A shadow or a piece of furniture changes along the way.
    if (thick.filter((c) => apartness(c, color) < SAME * 0.6).length < PIECES * 0.7) continue;
    total++;
    const like = found.find((group) => apartness(group.color, color) < SAME);
    if (!like) found.push({ color, members: [color] });
    else {
      like.members.push(color);
      like.color = middleColor(like.members);
    }
  }
  return found
    .filter(({ members }) => members.length >= Math.max(3, total * 0.08))
    .map(({ color }) => color);
}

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
  const lines = cutLines(flat, rows, columns, margin);
  const inks = findInks(lines);
  return new Map(
    [...lines].map(([edge, { across, cuts }]) => {
      const reach = Math.round(REACH * across);
      const step = Math.round(STEP * across);
      let [thick, thin] = [0, 0];
      for (const cut of cuts) {
        const inked = Math.max(...inks.map((ink) => inkWidth(cut, ink, reach, step)), 0);
        if (inked > THICK * across) thick++;
        else if (hasLine(cut, reach)) thin++;
      }
      // Where a name or an object covers the line, it could be either.
      return [edge, (thick + (PIECES - thick - thin) * 0.5) / PIECES];
    }),
  );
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
