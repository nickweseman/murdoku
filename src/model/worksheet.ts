import { parseSquare, squareKey } from './geometry.ts';
import { findBend, onPhoto, straighten, type Pixels, type Spot } from './straighten.ts';
import { measureRooms } from './walls.ts';

/**
 * Some books print a small plain copy of the board under it, to write on: only the lines, with the
 * squares nobody can stand on in gray. Nothing hides a wall there, so where a copy is found it says
 * more about the walls than the board itself.
 */

export interface Worksheet {
  /** How much each line inside the grid looks like a wall, from 0 to 1. */
  lines: Map<string, number>;
  /** Squares outside the outline, which are cut away from the board. */
  missing: Set<string>;
  /** Gray squares, where nobody can stand. */
  blocked: Set<string>;
  /** Squares under a finger. Their lines come from the board, and nothing is known about the rest. */
  hidden: Set<string>;
}

const lightAt = ({ data }: Pixels, at: number) =>
  data[at * 4]! * 0.3 + data[at * 4 + 1]! * 0.6 + data[at * 4 + 2]! * 0.1;
const middleOf = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** The part of the page that is searched, in widths and heights of the board. */
const AREA = { left: -0.15, right: 1.15, top: 1, bottom: 2.3 };
/** How wide a copy can be, in widths of the board. */
const WIDTHS = { from: 0.36, to: 0.8, steps: 23 };
/** Copies on 82 test pages scored .43 to .78, and other print under a board up to .34. */
const CLEAR = 0.4;
/** Pixels for one square of a copy half as wide as the board. */
const SQUARE = 12;

/** Looks for evenly spaced lines below the board, with as many squares as the board has. */
function findCorners(
  photo: Pixels,
  corners: Spot[],
  rows: number,
  columns: number,
): Spot[] | undefined {
  const across = columns * 2 * SQUARE;
  const down = rows * 2 * SQUARE;
  const width = Math.round((AREA.right - AREA.left) * across);
  const height = Math.round((AREA.bottom - AREA.top) * down);
  // The margin goes around both sides, so the picture is made for the whole area and cut.
  const all = onPhoto(corners);
  const area = [
    all(AREA.left, AREA.top),
    all(AREA.right, AREA.top),
    all(AREA.right, AREA.bottom),
    all(AREA.left, AREA.bottom),
  ];
  const flat = straighten(photo, area, width, height);
  const light = Float32Array.from({ length: width * height }, (_, i) => lightAt(flat, i));

  /** Sums of how much of a line there is, along columns and along rows. */
  const sums = (isRow: boolean) => {
    const step = isRow ? width : 1;
    const drop = new Float32Array(width * height);
    for (let y = 3; y < height - 3; y++) {
      for (let x = 3; x < width - 3; x++) {
        const at = y * width + x;
        const d = Math.min(light[at - 3 * step]!, light[at + 3 * step]!) - light[at]!;
        drop[at] = d > 3 ? Math.min(d, 20) / 20 : 0;
      }
    }
    const total = new Float32Array((width + 1) * (height + 1));
    for (let y = 3; y < height - 3; y++) {
      for (let x = 3; x < width - 3; x++) {
        const at = y * width + x;
        // A page that curves puts lines a little off.
        const near = Math.max(drop[at]!, drop[at - step]!, drop[at + step]!);
        const to = isRow ? x + 1 + y * (width + 1) : x + (y + 1) * (width + 1);
        total[to] = total[to - (isRow ? 1 : width + 1)]! + near;
      }
    }
    return total;
  };
  const upright = sums(false);
  const level = sums(true);
  const score = (left: number, top: number, wide: number, tall: number) => {
    let [on, off] = [0, 0];
    const [y0, y1] = [Math.round(top), Math.round(top + tall)];
    const [x0, x1] = [Math.round(left), Math.round(left + wide)];
    for (let i = 0; i <= 2 * columns; i++) {
      const x = Math.round(left + (wide * i) / (2 * columns));
      const ink = (upright[x + y1 * (width + 1)]! - upright[x + y0 * (width + 1)]!) / tall;
      if (i % 2) off += ink / columns;
      else on += ink / (columns + 1);
    }
    for (let i = 0; i <= 2 * rows; i++) {
      const y = Math.round(top + (tall * i) / (2 * rows));
      const ink = (level[x1 + y * (width + 1)]! - level[x0 + y * (width + 1)]!) / wide;
      if (i % 2) off += ink / rows;
      else on += ink / (rows + 1);
    }
    return (on - off) / 2;
  };
  let best = { left: 0, top: 0, wide: 0, tall: 0, score: 0 };
  const look = (left: number, top: number, wide: number, tall: number) => {
    if (left < 3 || top < 3 || left + wide > width - 4 || top + tall > height - 4) return;
    const found = score(left, top, wide, tall);
    if (found > best.score) best = { left, top, wide, tall, score: found };
  };
  for (let i = 0; i <= WIDTHS.steps; i++) {
    const wide = (WIDTHS.from + ((WIDTHS.to - WIDTHS.from) * i) / WIDTHS.steps) * across;
    for (const stretch of [0.88, 0.94, 1, 1.06, 1.12]) {
      const tall = (wide / across) * down * stretch;
      for (let top = 3; top + tall < height - 4; top += 2) {
        for (let left = 3; left + wide < width - 4; left += 2) look(left, top, wide, tall);
      }
    }
  }
  for (const by of [3, 2, 1, 1]) {
    const { left, top, wide, tall } = best;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (let d = -1; d <= 1; d++)
            look(left + a * by, top + b * by, wide + (c - a) * by, tall + (d - b) * by);
  }
  if (best.score < CLEAR) return undefined;
  const place = onPhoto(area);
  const at = (x: number, y: number) => place((x + 0.5) / width, (y + 0.5) / height);
  const { left, top, wide, tall } = best;
  return [at(left, top), at(left + wide, top), at(left + wide, top + tall), at(left, top + tall)];
}

// --- Measuring it ---------------------------------------------------------------------------------

/** Pixels for each square of the straightened copy, and squares around it. */
const FINE = 40;
const MARGIN = 1.5;
/** How far from its place a line is looked for, in pixels. */
const WIDEST = 5;

/** Splits numbers into low and high where the two groups lie furthest apart (Otsu's method). */
function split(values: number[]): { low: number; high: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  let best = { low: sorted[0] ?? 0, high: sorted.at(-1) ?? 0, apart: -1 };
  let sum = 0;
  for (let i = 1; i < sorted.length; i++) {
    sum += sorted[i - 1]!;
    const [low, high] = [sum / i, (total - sum) / (sorted.length - i)];
    const apart = i * (sorted.length - i) * (high - low) ** 2;
    if (apart > best.apart) best = { low, high, apart };
  }
  return best;
}

/** What is printed at every place of the copy and around it, for rows and columns from -1. */
function measure(photo: Pixels, corners: Spot[], rows: number, columns: number) {
  const width = Math.round((columns + 2 * MARGIN) * FINE);
  const height = Math.round((rows + 2 * MARGIN) * FINE);
  const margin = { x: MARGIN / columns, y: MARGIN / rows };
  const bend = findBend(photo, corners, rows, columns);
  const flat = straighten(photo, corners, width, height, margin, bend);
  const light = (x: number, y: number) =>
    lightAt(flat, Math.round((y + MARGIN) * FINE) * width + Math.round((x + MARGIN) * FINE));
  /** Ink across a line, as the width of a fully black one, in squares. */
  const ink = (row: number, column: number, isRow: boolean) => {
    const pieces = Array.from({ length: 13 }, (_, i) => {
      const along = 0.2 + (0.6 * i) / 12;
      const at = (offset: number) =>
        isRow ? light(column + along, row + offset) : light(column + offset, row + along);
      const across = Array.from({ length: 2 * WIDEST + 1 }, (_, j) => at((j - WIDEST) / FINE));
      const line = across.indexOf(Math.min(...across.slice(2, -2)));
      // The outline of a chair is printed close by, so only what belongs to the line counts.
      const [before, after] = [
        Math.max(...across.slice(0, line)),
        Math.max(...across.slice(line + 1)),
      ];
      return across.reduce((sum, value, j) => {
        if (Math.abs(j - line) > 3) return sum;
        const floor = j < line ? before : j > line ? after : Math.min(before, after);
        return sum + Math.max(0, 1 - value / Math.max(1, floor)) / FINE;
      }, 0);
    });
    return middleOf(pieces);
  };
  const known = new Map<string, number>();
  for (let row = -1; row <= rows + 1; row++) {
    for (let column = -1; column <= columns + 1; column++) {
      if (column <= columns) known.set(`h:${row}:${column}`, ink(row, column, true));
      if (row <= rows) known.set(`v:${row}:${column}`, ink(row, column, false));
    }
  }
  const { low, high } = split([...known.values()]);
  const wall = (axis: string, row: number, column: number) => {
    const share = ((known.get(`${axis}:${row}:${column}`) ?? low) - low) / (high - low);
    return Math.min(1, Math.max(0, share));
  };
  const colorAt = (x: number, y: number, c: number) =>
    flat.data[(Math.round((y + MARGIN) * FINE) * width + Math.round((x + MARGIN) * FINE)) * 4 + c]!;
  const colors = new Map<string, Color>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const color = [0, 1, 2].map((c) =>
        middleOf(
          Array.from({ length: 25 }, (_, i) =>
            colorAt(column + 0.3 + 0.1 * (i % 5), row + 0.3 + 0.1 * Math.floor(i / 5), c),
          ),
        ),
      );
      colors.set(squareKey(row, column), color as Color);
    }
  }
  return { wall, colors };
}

type Color = [number, number, number];
type Walls = (axis: string, row: number, column: number) => number;

/** How much a copy has to go together with the board. On test pages it was .58 and more. */
const BELIEVED = 0.45;

/**
 * Reads the copy printed under the board, when there is one. `lines` are the walls as measured on the
 * board itself: only a copy that has mostly the same ones is believed.
 */
export function readWorksheet(
  photo: Pixels,
  corners: Spot[],
  rows: number,
  columns: number,
  lines: ReadonlyMap<string, number>,
): Worksheet | undefined {
  const place = findCorners(photo, corners, rows, columns);
  if (!place) return undefined;
  const all = [...lines].map(([edge, share]) => {
    const [axis, row, column] = edge.split(':');
    return { edge, axis: axis!, row: Number(row), column: Number(column), share };
  });
  /** How much the walls of the copy go together with those of the board, from -1 to 1. */
  const agreement = (wall: Walls, down: number, right: number) => {
    let [a, b, aa, bb, ab] = [0, 0, 0, 0, 0];
    for (const { axis, row, column, share } of all) {
      const here = wall(axis, row + down, column + right);
      a += here;
      b += share;
      aa += here * here;
      bb += share * share;
      ab += here * share;
    }
    const n = all.length;
    const spread = Math.sqrt((n * aa - a * a) * (n * bb - b * b));
    return spread === 0 ? 0 : (n * ab - a * b) / spread;
  };

  let copy = measure(photo, place, rows, columns);
  // Where corners are cut away, the lines fit just as well one square further.
  const shifts = [0, -1, 1].flatMap((down) => [0, -1, 1].map((right) => ({ down, right })));
  const { down, right } = shifts
    .map((shift) => ({ ...shift, agrees: agreement(copy.wall, shift.down, shift.right) }))
    .reduce((a, b) => (b.agrees > a.agrees ? b : a));
  if (down || right) {
    copy = measure(photo, moved(place, down / rows, right / columns), rows, columns);
  }
  const { wall, colors } = copy;

  if (agreement(wall, 0, 0) < BELIEVED) return undefined;

  const hidden = coveredOnes(partsOf(colors));
  const walls = new Map(
    all.map(({ edge, axis, row, column, share }) => {
      const before = axis === 'h' ? squareKey(row - 1, column) : squareKey(row, column - 1);
      const isHidden = hidden.has(before) || hidden.has(squareKey(row, column));
      return [edge, isHidden ? share : wall(axis, row, column)];
    }),
  );
  // Outside the outline nothing thick is printed along the edge.
  const { areaOf } = measureRooms(walls, rows, columns);
  const outline = new Map<number, number[]>();
  const along = (row: number, column: number, share: number) => {
    const square = squareKey(row, column);
    const area = areaOf[square]!;
    // Nobody can tell what is under a finger. It counts as printed, so nothing is cut away by it.
    if (hidden.has(square)) share = 1;
    outline.set(area, [...(outline.get(area) ?? []), share]);
  };
  for (let row = 0; row < rows; row++) {
    along(row, 0, wall('v', row, 0));
    along(row, columns - 1, wall('v', row, columns));
  }
  for (let column = 0; column < columns; column++) {
    along(0, column, wall('h', 0, column));
    along(rows - 1, column, wall('h', rows, column));
  }
  const missing = new Set(
    Object.keys(areaOf).filter((square) => {
      const shares = outline.get(areaOf[square]!);
      return shares && middleOf(shares) < 0.4;
    }),
  );
  const parts = partsOf(new Map([...colors].filter(([square]) => !missing.has(square))));
  const blocked = new Set(
    [...parts]
      .filter(([square, color]) => !hidden.has(square) && isGray(color))
      .map(([square]) => square),
  );
  return { lines: walls, missing, blocked, hidden };
}

/** The same corners, a part of the grid further. */
function moved(corners: Spot[], down: number, right: number): Spot[] {
  const at = onPhoto(corners);
  return [at(right, down), at(1 + right, down), at(1 + right, 1 + down), at(right, 1 + down)];
}

/** Every color as a part of the paper nearby. Light changes slowly, so the neighbors tell. */
function partsOf(colors: ReadonlyMap<string, Color>): Map<string, Color> {
  const known = [...colors].map(([square, color]) => ({ square, ...parseSquare(square), color }));
  return new Map(
    known.map(({ square, row, column, color }) => {
      const near = known.filter(
        (other) => Math.max(Math.abs(other.row - row), Math.abs(other.column - column)) <= 3,
      );
      const part = color.map((value, c) => {
        const values = near.map((other) => other.color[c]!).sort((a, b) => a - b);
        return value / values[Math.floor(near.length * 0.85)]!;
      });
      return [square, part as Color];
    }),
  );
}

/**
 * On test pages gray squares had .73 to .84 of the paper's blue, and .78 to .93 of its red. Water has a
 * lilac tint and keeps its blue, and sand is yellow and keeps its red.
 */
const isGray = ([red, green, blue]: Color) =>
  (blue < 0.87 && red < 0.95 && blue < red * 0.98) ||
  // On white pages the gray has no tint at all.
  (blue < 0.88 && red + green < 1.8 && blue - red < 0.03);

/** Fingers that hold the book open. Skin takes away more green than any print on a copy. */
const coveredOnes = (parts: ReadonlyMap<string, Color>) =>
  new Set([...parts].filter(([, [red, green]]) => green < red * 0.88).map(([square]) => square));
