import { describe, expect, it } from 'vitest';
import { findBend, guessSize, straighten, type Pixels } from '../src/model/straighten.ts';
import { measureLines, measureRooms } from '../src/model/walls.ts';
import { readWorksheet } from '../src/model/worksheet.ts';

/** An invented board: letters are rooms, "." is cut away. */
const MAP = [
  '..BBBBCC',
  '..BBBBCC',
  'AAABBBCC',
  'AAABBBCC',
  'AAADDDDD',
  'AAADDEED',
  'FFFFDEED',
  'FFFFDDDD',
];
const GRAY = ['0,2', '2,7', '3,0', '5,5', '7,1', '7,6'];
const BLACK = [30, 28, 34] as const;
const PURPLE = [92, 40, 130] as const;
const SIZE = 8;
type Color = readonly [number, number, number];

/** A page with the board in one ink for some rooms and another for the rest, and a small copy below. */
function page({ copy = true, curve = 0 } = {}): {
  photo: Pixels;
  corners: { x: number; y: number }[];
} {
  const [width, height] = [900, 1300];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = (x0: number, y0: number, x1: number, y1: number, color: Color) => {
    for (let x = Math.round(x0); x < x1; x++) {
      // The page rises toward the fold on the left.
      const lift = Math.round(curve * (1 - x / width) ** 2);
      for (let y = Math.round(y0); y < y1; y++) {
        const at = ((y + lift) * width + x) * 4;
        data.set(color, at);
      }
    }
  };
  fill(0, 0, width, height - 200, [226, 214, 236]);
  const at = (row: number, column: number) => MAP[row]?.[column] ?? '.';
  const draw = (
    left: number,
    top: number,
    square: number,
    floor: (key: string) => Color,
    wall: number,
    ink: (a: string, b: string) => Color,
  ) => {
    for (let row = 0; row < SIZE; row++) {
      for (let column = 0; column < SIZE; column++) {
        if (at(row, column) === '.') continue;
        fill(
          left + column * square,
          top + row * square,
          left + (column + 1) * square,
          top + (row + 1) * square,
          floor(`${row},${column}`),
        );
      }
    }
    for (const isWall of [false, true]) {
      for (let row = 0; row <= SIZE; row++) {
        for (let column = 0; column <= SIZE; column++) {
          const here = at(row, column);
          for (const [other, upright] of [
            [at(row - 1, column), false],
            [column ? at(row, column - 1) : '.', true],
          ] as const) {
            if ((here === '.' && other === '.') || (here !== other) !== isWall) continue;
            const half = isWall ? wall / 2 : 1;
            const [x, y] = [left + column * square, top + row * square];
            const color: Color = isWall ? ink(here, other) : [120, 110, 125];
            if (upright) fill(x - half, y - half, x + half, y + square + half, color);
            else fill(x - half, y - half, x + square + half, y + half, color);
          }
        }
      }
    }
  };
  const [left, top, square] = [130, 90, 80];
  draw(
    left,
    top,
    square,
    (key) =>
      at(...(key.split(',').map(Number) as [number, number])) === 'E'
        ? [120, 96, 150]
        : [214, 190, 150],
    9,
    (a, b) => ([a, b].includes('E') ? PURPLE : BLACK),
  );
  // Furniture beside a line, and a name printed over a wall.
  fill(
    left + 4.1 * square,
    top + 0.1 * square,
    left + 4.9 * square,
    top + 0.95 * square,
    [70, 50, 40],
  );
  fill(
    left + 0.4 * square,
    top + 5.8 * square,
    left + 2.3 * square,
    top + 6.2 * square,
    [255, 255, 255],
  );
  if (copy) {
    draw(
      150,
      850,
      42,
      (key) => (GRAY.includes(key) ? [205, 198, 200] : [250, 248, 244]),
      4,
      () => [110, 100, 112],
    );
  }
  const lift = (x: number) => Math.round(curve * (1 - x / width) ** 2);
  const [right, bottom] = [left + SIZE * square, top + SIZE * square];
  return {
    photo: { data, width, height },
    corners: [
      { x: left / width, y: (top + lift(left)) / height },
      { x: right / width, y: (top + lift(right)) / height },
      { x: right / width, y: (bottom + lift(right)) / height },
      { x: left / width, y: (bottom + lift(left)) / height },
    ],
  };
}

const flatten = (
  { photo, corners }: ReturnType<typeof page>,
  bend = findBend(photo, corners, SIZE, SIZE),
) => straighten(photo, corners, 900, 900, { x: 0.5 / SIZE, y: 0.5 / SIZE }, bend);
const missing = new Set(['0,0', '0,1', '1,0', '1,1']);

/** Lines between two squares that are drawn as a wall but aren't one, or the other way round. */
function wrongLines(areaOf: Record<string, number>): string[] {
  const wrong: string[] = [];
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      for (const [r, c] of [
        [row - 1, column],
        [row, column - 1],
      ] as const) {
        if (r < 0 || c < 0 || MAP[row]![column] === '.' || MAP[r]![c] === '.') continue;
        const isWall = MAP[row]![column] !== MAP[r]![c];
        if (isWall !== (areaOf[`${row},${column}`] !== areaOf[`${r},${c}`])) {
          wrong.push(`${r},${c} ${row},${column}`);
        }
      }
    }
  }
  return wrong;
}

describe('a page that curves', () => {
  it('is cut out straight', () => {
    const made = page({ curve: 160 });
    const lines = (flat: Pixels) =>
      measureRooms(measureLines(flat, SIZE, SIZE, 0.5), SIZE, SIZE, missing);
    expect(wrongLines(lines(flatten(made)).areaOf)).toEqual([]);
    const without = straighten(made.photo, made.corners, 900, 900, {
      x: 0.5 / SIZE,
      y: 0.5 / SIZE,
    });
    expect(wrongLines(lines(without).areaOf).length).toBeGreaterThan(5);
  });

  it('still tells its size', () => {
    const { photo, corners } = page({ curve: 160 });
    expect(guessSize(photo, corners)).toEqual({ rows: SIZE, columns: SIZE });
  });

  it('has no curve to find on an empty page', () => {
    const data = new Uint8ClampedArray(400 * 400 * 4).fill(240);
    const { corners } = page();
    expect(findBend({ data, width: 400, height: 400 }, corners, SIZE, SIZE)).toBeUndefined();
  });
});

describe('walls in several inks', () => {
  it('finds both, also under a name', () => {
    const lines = measureLines(flatten(page()), SIZE, SIZE, 0.5);
    expect(lines.get('v:5:5')).toBeGreaterThan(0.8);
    expect(lines.get('v:3:6')).toBeGreaterThan(0.8);
    expect(lines.get('v:1:4')).toBeLessThan(0.2);
    expect(wrongLines(measureRooms(lines, SIZE, SIZE, missing).areaOf)).toEqual([]);
  });
});

describe('the small copy under a board', () => {
  const read = (options?: Parameters<typeof page>[0]) => {
    const made = page(options);
    const lines = measureLines(flatten(made), SIZE, SIZE, 0.5);
    return readWorksheet(made.photo, made.corners, SIZE, SIZE, lines);
  };

  it.each([0, 60])(
    'gives walls, cut-away and gray squares on a page that curves by %i',
    (curve) => {
      const sheet = read({ curve })!;
      expect([...sheet.missing].sort()).toEqual([...missing].sort());
      expect([...sheet.blocked].sort()).toEqual([...GRAY].sort());
      expect(wrongLines(measureRooms(sheet.lines, SIZE, SIZE, sheet.missing).areaOf)).toEqual([]);
    },
  );

  it('is only used when it is there and shows the same board', () => {
    expect(read({ copy: false })).toBeUndefined();
    const { photo, corners } = page();
    const other = new Map(
      [...measureLines(flatten(page()), SIZE, SIZE, 0.5)].map(([edge, share]) => [edge, 1 - share]),
    );
    expect(readWorksheet(photo, corners, SIZE, SIZE, other)).toBeUndefined();
  });
});
