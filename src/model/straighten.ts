/**
 * Working out how a printed grid lies on a photo. Four corners are enough for a flat page seen at an
 * angle. A page that curves can't be flattened this way, so its lines stay a little off.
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
export function onPhoto(corners: Spot[]): (u: number, v: number) => Spot {
  const [a, b, c, d, e, f, g, h] = projection(corners);
  return (u, v) => {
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
): Pixels {
  const [a, b, c, d, e, f, g, h] = projection(corners);
  const { data: from, width: w, height: tall } = photo;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let row = 0; row < height; row++) {
    const v = ((row + 0.5) / height) * (1 + 2 * margin.y) - margin.y;
    for (let column = 0; column < width; column++) {
      const u = ((column + 0.5) / width) * (1 + 2 * margin.x) - margin.x;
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

const LENGTH = 1000;
const SAMPLES = 160;
/** Half the widest line that counts, so furniture and shadows don't. */
const REACH = 10;

/** How much of a thin dark line there is at each place across the grid. */
function lineProfile(photo: Pixels, corners: Spot[]): number[] {
  const place = onPhoto(corners);
  const profile = new Array<number>(LENGTH).fill(0);
  const light = new Float32Array(LENGTH);
  for (let sample = 0; sample < SAMPLES; sample++) {
    for (let i = 0; i < LENGTH; i++) {
      const { x, y } = place((i + 0.5) / LENGTH, (sample + 0.5) / SAMPLES);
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
}

/** How well lines at equal distances explain the profile, from -1 to 1. */
function fit(profile: number[], count: number): number {
  const from = 20;
  const to = LENGTH - 20;
  const n = to - from;
  let [sumA, sumB, sumAA, sumBB, sumAB] = [0, 0, 0, 0, 0];
  for (let i = from; i < to; i++) {
    const place = ((i + 0.5) / LENGTH) * count;
    const line = Math.round(place);
    const distance = ((place - line) / count) * LENGTH;
    const a = line === 0 || line === count ? 0 : Math.exp(-(distance * distance) / 40);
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
  const across = lineProfile(photo, corners);
  const down = lineProfile(photo, [p0, p3, p2, p1]);
  let best = { rows: 0, columns: 0, score: 0.5 };
  const counts = Array.from({ length: 21 }, (_, i) => i + 4);
  const rowFits = counts.map((count) => fit(down, count));
  const columnFits = counts.map((count) => fit(across, count));
  counts.forEach((rows, i) =>
    counts.forEach((columns, j) => {
      // Most boards are square.
      const score = rowFits[i]! + columnFits[j]! + (rows === columns ? 0.05 : 0);
      if (score > best.score) best = { rows, columns, score };
    }),
  );
  return best.rows ? { rows: best.rows, columns: best.columns } : undefined;
}
