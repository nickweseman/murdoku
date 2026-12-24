/**
 * Working out how a printed grid lies on a photo. Four corners are enough for a flat page seen at an
 * angle. How far a page of an open book curves is found from the printed lines themselves (`findBend`).
 */

export interface Spot {
  x: number;
  y: number;
}
/** Red, green, blue and see-through values, as a canvas gives them. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const DEFAULT_CORNERS: Spot[] = [
  { x: 0.15, y: 0.2 },
  { x: 0.85, y: 0.2 },
  { x: 0.85, y: 0.8 },
  { x: 0.15, y: 0.8 },
];

/** The corners after a quarter turn of the photo to the right, still starting at the grid's top left. */
export const turnCorners = (corners: Spot[]): Spot[] =>
  corners.map(({ x, y }) => ({ x: 1 - y, y: x }));

/** False when the corners cross over or lie almost on one line, because no grid looks like that. */
export function areUsable(corners: Spot[]): boolean {
  return corners.every((corner, i) => {
    const next = corners[(i + 1) % 4]!;
    const after = corners[(i + 2) % 4]!;
    const turn =
      (next.x - corner.x) * (after.y - next.y) - (next.y - corner.y) * (after.x - next.x);
    return turn > 0.0005;
  });
}

type Projection = [number, number, number, number, number, number, number, number];

/** Finds the projection that takes the unit square to the corners. */
function projection(corners: Spot[]): Projection {
  const [p0, p1, p2, p3] = corners as [Spot, Spot, Spot, Spot];
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const [ax, ay, bx, by] = [p1.x - p2.x, p1.y - p2.y, p3.x - p2.x, p3.y - p2.y];
  const den = ax * by - bx * ay;
  const g = (sx * by - bx * sy) / den;
  const h = (ax * sy - sx * ay) / den;
  return [
    p1.x - p0.x + g * p1.x,
    p3.x - p0.x + h * p3.x,
    p0.x,
    p1.y - p0.y + g * p1.y,
    p3.y - p0.y + h * p3.y,
    p0.y,
    g,
    h,
  ];
}

/** Where a place on the grid is on the photo. (0, 0) is the grid's top left and (1, 1) its bottom right. */
export function onPhoto(corners: Spot[], bend?: Bend): (u: number, v: number) => Spot {
  const [a, b, c, d, e, f, g, h] = projection(corners);
  return (flatU, flatV) => {
    const { x: u, y: v } = bend ? bent(bend, flatU, flatV) : { x: flatU, y: flatV };
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
  };
}

/**
 * The printed grid seen from straight above. `margin` adds a strip around it, as a part of the grid's
 * width and height. Places outside the photo come out white.
 */
export function straighten(
  photo: Pixels,
  corners: Spot[],
  width: number,
  height: number,
  margin: Spot = { x: 0, y: 0 },
  bend?: Bend,
): Pixels {
  const [a, b, c, d, e, f, g, h] = projection(corners);
  const { data: from, width: w, height: tall } = photo;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let row = 0; row < height; row++) {
    const flatV = ((row + 0.5) / height) * (1 + 2 * margin.y) - margin.y;
    for (let column = 0; column < width; column++) {
      const flatU = ((column + 0.5) / width) * (1 + 2 * margin.x) - margin.x;
      const { x: u, y: v } = bend ? bent(bend, flatU, flatV) : { x: flatU, y: flatV };
      const depth = g * u + h * v + 1;
      if (depth <= 0) continue;
      const x = ((a * u + b * v + c) / depth) * w - 0.5;
      const y = ((d * u + e * v + f) / depth) * tall - 0.5;
      const left = Math.floor(x);
      const top = Math.floor(y);
      if (left < 0 || top < 0 || left >= w - 1 || top >= tall - 1) continue;
      const fx = x - left;
      const fy = y - top;
      const at = (top * w + left) * 4;
      const below = at + w * 4;
      const to = (row * width + column) * 4;
      for (let i = 0; i < 3; i++) {
        data[to + i] =
          (from[at + i]! * (1 - fx) + from[at + 4 + i]! * fx) * (1 - fy) +
          (from[below + i]! * (1 - fx) + from[below + 4 + i]! * fx) * fy;
      }
    }
  }
  return { data, width, height };
}

// --- Pages that curve -----------------------------------------------------------------------------

/** How far the printed lines are from where a flat page would have them, as parts of the grid's size. */
export interface Bend {
  /** One weight for each of `bendTerms`. */
  x: number[];
  y: number[];
  /** Never further than this, because nothing is known about places without lines. */
  most: Spot;
}

/** Enough to follow a page that rises steeply at the fold and lies flat further on. */
const bendTerms = (u: number, v: number): number[] => {
  const [a, b] = [2 * u - 1, 2 * v - 1];
  const across = [1, a, a * a, a * a * a, a * a * a * a];
  return [...across, ...across.map((term) => term * b), ...across.map((term) => term * b * b)];
};
const TERMS = 15;

function bent({ x, y, most }: Bend, u: number, v: number): Spot {
  // Outside the grid the curve would run away, so the edge's own bend goes on.
  const terms = bendTerms(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)));
  let [dx, dy] = [0, 0];
  for (let i = 0; i < TERMS; i++) {
    dx += terms[i]! * x[i]!;
    dy += terms[i]! * y[i]!;
  }
  return {
    x: u + Math.min(most.x, Math.max(-most.x, dx)),
    y: v + Math.min(most.y, Math.max(-most.y, dy)),
  };
}

/** Pixels per square of the small picture that the bend is looked for on. */
const BEND_SQUARE = 44;
/** Squares around the grid on it. */
const BEND_MARGIN = 1.2;
/** How far a line may be from its place, in squares. */
const FARTHEST = 1;
/** A piece of a line between two crossings, and how dark each distance from its place is. */
interface Piece {
  terms: number[];
  profile: Float32Array;
}
/** The best curves that differ from each other, because the best start isn't always the best end. */
function bestApart(tried: { curve: number[]; score: number }[]): number[][] {
  const chosen: number[][] = [];
  for (const { curve } of tried.sort((a, b) => b.score - a.score)) {
    const apart = (other: number[]) =>
      curve.reduce((sum, weight, i) => sum + Math.abs(weight - other[i]!), 0) > 0.5;
    if (chosen.every(apart)) chosen.push(curve);
    if (chosen.length === 5) break;
  }
  return chosen;
}
/** Each round looks closer around the curve found so far. */
const ROUNDS = [0.4, 0.3, 0.25, 0.2, 0.14, 0.1, 0.1];

/**
 * Finds how the page curves by following the printed lines, so every square can be cut out straight.
 * It also makes up for corners that aren't quite in place. Undefined when there is little to go by.
 */
export function findBend(
  photo: Pixels,
  corners: Spot[],
  rows: number,
  columns: number,
): Bend | undefined {
  if (!areUsable(corners)) return undefined;
  const [width, height] = [columns, rows].map((n) =>
    Math.round((n + 2 * BEND_MARGIN) * BEND_SQUARE),
  );
  const { data } = straighten(photo, corners, width!, height!, {
    x: BEND_MARGIN / columns,
    y: BEND_MARGIN / rows,
  });
  const light = new Float32Array(width! * height!);
  for (let i = 0; i < light.length; i++) {
    light[i] = data[i * 4]! * 0.3 + data[i * 4 + 1]! * 0.6 + data[i * 4 + 2]! * 0.1;
  }
  /** One piece of a line between two crossings: how dark each distance from its place is. */
  const pieceOf = (along: number, line: number, isRow: boolean) => {
    const half = Math.round(FARTHEST * BEND_SQUARE);
    const reach = Math.round(0.09 * BEND_SQUARE);
    const profile = new Float32Array(2 * half + 1);
    const middle = Math.round((line + BEND_MARGIN) * BEND_SQUARE);
    const [step, other] = isRow ? [width!, 1] : [1, width!];
    for (let s = 0; s < 14; s++) {
      const at = Math.round((along + 0.12 + (0.76 * (s + 0.5)) / 14 + BEND_MARGIN) * BEND_SQUARE);
      for (let i = -half; i <= half; i++) {
        const here = (middle + i) * step + at * other;
        const drop =
          Math.min(light[here - reach * step] ?? 0, light[here + reach * step] ?? 0) - light[here]!;
        // Walls say no more than thin lines, and shadows and print less.
        if (drop > 4) profile[i + half]! += Math.min(drop, 24) / (24 * 14);
      }
    }
    return profile;
  };
  /**
   * A first guess. Between corners that are in place, the lines of a book page rise in the middle or
   * nearer to the fold, and at the top more or less than at the bottom. More than half a square
   * can't be followed from line to line, so all of them are compared with such a curve at once.
   */
  const bulge = (pieces: Piece[], isRow: boolean) => {
    // Curves that are 0 at both ends: a(1 - x²) and one that leans to a side, a·x(1 - x²).
    const curveOf = (first: number, last: number, lean: number) => {
      const [middle, change] = [(first + last) / 2, (last - first) / 2];
      const curve = new Array<number>(TERMS).fill(0);
      // Terms come in fives by power of v. For columns the curve runs along v instead.
      if (isRow) {
        for (const [at, size] of [
          [0, middle],
          [5, change],
        ] as const) {
          curve[at] = size;
          curve[at + 2] = -size;
          curve[at + 1] = size * lean;
          curve[at + 3] = -size * lean;
        }
      } else {
        curve[0] = middle;
        curve[10] = -middle;
        curve[1] = change;
        curve[11] = -change;
      }
      return curve;
    };
    const tried: { curve: number[]; score: number }[] = [];
    for (let first = -9; first <= 9; first++) {
      for (let last = -9; last <= 9; last++) {
        for (const lean of isRow ? [-0.8, -0.4, 0, 0.4] : [0]) {
          const curve = curveOf(first / 10, last / 10, lean);
          let score = 0;
          for (const { terms, profile } of pieces) {
            let offset = 0;
            for (let i = 0; i < 12; i++) if (curve[i]) offset += terms[i]! * curve[i]!;
            const at = (profile.length - 1) / 2 + Math.round(offset * BEND_SQUARE);
            for (let i = at - 3; i <= at + 3; i++) score += profile[i] ?? 0;
          }
          // A flat page is the simplest explanation.
          score *= 1 - 0.0004 * (first * first + last * last);
          tried.push({ curve, score });
        }
      }
    }
    return [curveOf(0, 0, 0), ...bestApart(tried)];
  };
  const follow = (isRow: boolean): number[] | undefined => {
    const [lines, length] = isRow ? [rows, columns] : [columns, rows];
    const pieces = Array.from({ length: (lines + 1) * length }, (_, i) => {
      const [line, along] = [Math.floor(i / length), i % length];
      const [u, v] = isRow
        ? [(along + 0.5) / columns, line / rows]
        : [line / columns, (along + 0.5) / rows];
      return { terms: bendTerms(u, v), profile: pieceOf(along, line, isRow) };
    });
    /** How much ink lies along a curve. */
    const inkOn = (curve: number[]) =>
      pieces.reduce((sum, { terms, profile }) => {
        const offset = terms.reduce((all, term, i) => all + term * curve[i]!, 0);
        const at = (profile.length - 1) / 2 + Math.round(offset * BEND_SQUARE);
        return sum + Math.max(profile[at - 1] ?? 0, profile[at] ?? 0, profile[at + 1] ?? 0);
      }, 0);
    let best: { curve: number[]; ink: number } | undefined;
    for (const start of bulge(pieces, isRow)) {
      const curve = refine(pieces, start);
      const ink = curve ? inkOn(curve) : 0;
      if (curve && ink > (best?.ink ?? 0)) best = { curve, ink };
    }
    return best?.curve.map((weight) => weight / lines);
  };
  const refine = (pieces: Piece[], start: number[]): number[] | undefined => {
    let curve = start;
    for (const reach of ROUNDS) {
      const sums = Array.from({ length: TERMS }, () => new Array<number>(TERMS + 1).fill(0));
      let found = 0;
      for (const { terms, profile } of pieces) {
        const guess = terms.reduce((sum, term, i) => sum + term * curve[i]!, 0);
        const half = (profile.length - 1) / 2;
        let [best, place] = [0, 0];
        for (let i = 0; i < profile.length; i++) {
          const offset = (i - half) / BEND_SQUARE;
          const away = Math.abs(offset - guess) / reach;
          if (away >= 1) continue;
          const score = profile[i]! * (1 - 0.6 * away * away);
          if (score > best) [best, place] = [score, offset];
        }
        if (best < 0.2) continue;
        found++;
        const weight = best * best;
        for (let i = 0; i < TERMS; i++) {
          for (let j = 0; j < TERMS; j++) sums[i]![j]! += weight * terms[i]! * terms[j]!;
          sums[i]![TERMS]! += weight * terms[i]! * place;
        }
      }
      if (found < pieces.length * 0.35) return undefined;
      // Without lines to hold it, a curve stays flat.
      for (let i = 0; i < TERMS; i++) sums[i]![i]! += 0.004 * found * (1 + (i % 5));
      curve = solve(sums);
    }
    return curve;
  };
  const [x, y] = [follow(false), follow(true)];
  if (!x || !y || ![...x, ...y].every(Number.isFinite)) return undefined;
  return { x, y, most: { x: FARTHEST / columns, y: FARTHEST / rows } };
}

// --- How many squares -----------------------------------------------------------------------------

const LENGTH = 1000;
const SAMPLES = 160;
/** Half the widest line that counts, so furniture and shadows don't. */
const REACH = 10;
/** The two fits together have to reach this. */
const ENOUGH = 0.35;

/** A page that curves moves its lines a little, but hardly within one strip across them. */
const STRIPS = 8;
/** How far the lines of a strip may lie from their place, in squares. */
const SHIFTS = [-0.28, -0.21, -0.14, -0.07, 0, 0.07, 0.14, 0.21, 0.28];

/** How much of a thin dark line there is at each place across the grid, for every strip. */
function lineProfiles(photo: Pixels, corners: Spot[]): number[][] {
  const place = onPhoto(corners);
  const light = new Float32Array(LENGTH);
  return Array.from({ length: STRIPS }, (_, strip) => {
    const profile = new Array<number>(LENGTH).fill(0);
    for (let sample = 0; sample < SAMPLES / STRIPS; sample++) {
      const v = (strip * (SAMPLES / STRIPS) + sample + 0.5) / SAMPLES;
      for (let i = 0; i < LENGTH; i++) {
        const { x, y } = place((i + 0.5) / LENGTH, v);
        const column = Math.min(photo.width - 1, Math.max(0, Math.floor(x * photo.width)));
        const row = Math.min(photo.height - 1, Math.max(0, Math.floor(y * photo.height)));
        const at = (row * photo.width + column) * 4;
        light[i] = photo.data[at]! * 0.3 + photo.data[at + 1]! * 0.6 + photo.data[at + 2]! * 0.1;
      }
      for (let i = REACH; i < LENGTH - REACH; i++) {
        const drop = Math.min(light[i - REACH]!, light[i + REACH]!) - light[i]!;
        // A wall is much darker than a grid line, but it says no more about the count.
        if (drop > 0) profile[i]! += Math.min(drop, 30);
      }
    }
    return profile;
  });
}

/** How well lines at equal distances explain a profile, from -1 to 1. */
function fit(profile: number[], count: number, shift: number): number {
  const from = 20;
  const to = LENGTH - 20;
  const step = 2;
  const n = (to - from) / step;
  let [sumA, sumB, sumAA, sumBB, sumAB] = [0, 0, 0, 0, 0];
  for (let i = from; i < to; i += step) {
    const place = ((i + 0.5) / LENGTH) * count - shift;
    const line = Math.round(place);
    const distance = ((place - line) / count) * LENGTH;
    const a =
      line <= 0 || line >= count || Math.abs(distance) > 20
        ? 0
        : Math.exp(-(distance * distance) / 40);
    const b = profile[i]!;
    sumA += a;
    sumB += b;
    sumAA += a * a;
    sumBB += b * b;
    sumAB += a * b;
  }
  const spread = Math.sqrt((n * sumAA - sumA * sumA) * (n * sumBB - sumB * sumB));
  return spread === 0 ? 0 : (n * sumAB - sumA * sumB) / spread;
}

/** The best fit of every strip, on average. Being out of place counts a little against it. */
const fitAll = (profiles: number[][], count: number) =>
  profiles.reduce(
    (sum, profile) =>
      sum + Math.max(...SHIFTS.map((shift) => fit(profile, count, shift) - 0.15 * Math.abs(shift))),
    0,
  ) / profiles.length;

/**
 * Guesses how many squares are printed between the corners. Only a starting point for the player:
 * undefined when nothing on the photo looks like grid lines.
 */
export function guessSize(
  photo: Pixels,
  corners: Spot[],
): { rows: number; columns: number } | undefined {
  if (!areUsable(corners)) return undefined;
  const [p0, p1, p2, p3] = corners as [Spot, Spot, Spot, Spot];
  const across = lineProfiles(photo, corners);
  const down = lineProfiles(photo, [p0, p3, p2, p1]);
  let best = { rows: 0, columns: 0, score: ENOUGH };
  const counts = Array.from({ length: 21 }, (_, i) => i + 4);
  const rowFits = counts.map((count) => fitAll(down, count));
  const columnFits = counts.map((count) => fitAll(across, count));
  counts.forEach((rows, i) =>
    counts.forEach((columns, j) => {
      // Most boards are square.
      const score = rowFits[i]! + columnFits[j]! + (rows === columns ? 0.05 : 0);
      if (score > best.score) best = { rows, columns, score };
    }),
  );
  return best.rows ? { rows: best.rows, columns: best.columns } : undefined;
}

// --- Light ----------------------------------------------------------------------------------------

const CELLS = 16;
/** Terms of a surface that bends once each way, which is how light falls on a page. */
const terms = (u: number, v: number) => [1, u, v, u * v, u * u, v * v];

/** Solves a small set of equations by elimination. The last number in each row is the answer. */
function solve(rows: number[][]): number[] {
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(rows[j]![i]!) > Math.abs(rows[best]![i]!)) best = j;
    }
    [rows[i], rows[best]] = [rows[best]!, rows[i]!];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const share = rows[j]![i]! / rows[i]![i]!;
      for (let k = i; k <= n; k++) rows[j]![k]! -= share * rows[i]![k]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/**
 * Takes shadow and warm lamplight off a photo of a page, by finding how bright the paper is in
 * every part. Returns the same object when the light is even already.
 */
export function evenLight(photo: Pixels): Pixels {
  const { data, width, height } = photo;
  // The bright end of each part of the page, which is mostly paper.
  const paper: { u: number; v: number; colors: number[] }[] = [];
  const step = Math.max(1, Math.floor(Math.min(width, height) / CELLS / 24));
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const counts = [0, 1, 2].map(() => new Uint32Array(256));
      let total = 0;
      const bottom = Math.floor(((row + 1) * height) / CELLS);
      const right = Math.floor(((column + 1) * width) / CELLS);
      for (let y = Math.floor((row * height) / CELLS); y < bottom; y += step) {
        for (let x = Math.floor((column * width) / CELLS); x < right; x += step) {
          const at = (y * width + x) * 4;
          for (let c = 0; c < 3; c++) counts[c]![data[at + c]!]!++;
          total++;
        }
      }
      const colors = counts.map((count) => {
        let level = 255;
        for (let seen = 0; level > 1; level--) {
          seen += count[level]!;
          if (seen >= total * 0.1) break;
        }
        return Math.log(level);
      });
      paper.push({ u: (column + 0.5) / CELLS, v: (row + 0.5) / CELLS, colors });
    }
  }

  const surfaces = [0, 1, 2].map((c) => {
    let kept = paper;
    let surface: number[] = [];
    // Parts without paper are darker than the rest. Each round leaves out more of them.
    for (let round = 0; round < 8; round++) {
      const rows = Array.from({ length: 6 }, () => new Array<number>(7).fill(0));
      for (const { u, v, colors } of kept) {
        const t = [...terms(u, v), colors[c]!];
        for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) rows[i]![j]! += t[i]! * t[j]!;
      }
      surface = solve(rows);
      const next = paper.filter(({ u, v, colors }) => {
        const light = terms(u, v).reduce((sum, term, i) => sum + term * surface[i]!, 0);
        return colors[c]! > light - 0.06;
      });
      if (next.length < 60) break;
      kept = next;
    }
    return surface;
  });
  if (surfaces.some((surface) => surface.some((value) => !Number.isFinite(value)))) return photo;
  const lightAt = (c: number, u: number, v: number) => {
    const [a, b, d, e, f, g] = surfaces[c]! as [number, number, number, number, number, number];
    return Math.exp(a + b * u + d * v + e * u * v + f * u * u + g * v * v);
  };
  const isEven = [0, 1, 2].every((c) => {
    const seen = [0, 0.5, 1].flatMap((v) => [0, 0.5, 1].map((u) => lightAt(c, u, v)));
    // Colored paper is darker too, but the same everywhere.
    return Math.min(...seen) > 150 && Math.max(...seen) / Math.min(...seen) < 1.55;
  });
  if (isEven) return photo;

  const result = new Uint8ClampedArray(data.length);
  // Light changes slowly, so it is worked out once for every few pixels.
  const wide = 8;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x += wide) {
      const gains = [0, 1, 2].map((c) =>
        Math.min(4, Math.max(0.8, 248 / lightAt(c, x / width, y / height))),
      );
      const end = Math.min(width, x + wide);
      for (let i = (y * width + x) * 4; i < (y * width + end) * 4; i += 4) {
        result[i] = data[i]! * gains[0]!;
        result[i + 1] = data[i + 1]! * gains[1]!;
        result[i + 2] = data[i + 2]! * gains[2]!;
        result[i + 3] = 255;
      }
    }
  }
  return { data: result, width, height };
}
