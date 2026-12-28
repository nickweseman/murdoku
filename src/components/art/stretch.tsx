import type { ReactNode } from 'react';
import { parseSquare } from '../../model/geometry.ts';
import { all, c, e, INK, l, p, r } from './draw.tsx';

const across = (count: number, draw: (i: number) => ReactNode) =>
  Array.from({ length: count }, (_, i) => draw(i));

/** A sailing ship from above, with its bow on the right. */
const ship = (masts: number, hull: string, sail: string) => (w: number, h: number) =>
  all(
    l(`M${w - 0.2} ${h / 2}H${w + 0.06}`, INK, 0.06),
    p(
      `M.08 .24Q.08 .14 .2 .14H${w - 0.75}Q${w - 0.25} .18 ${w - 0.08} ${h / 2}Q${w - 0.25} ${h - 0.18} ${w - 0.75} ${h - 0.14}H.2Q.08 ${h - 0.14} .08 ${h - 0.24}Z`,
      hull,
    ),
    p(
      `M.18 .28Q.18 .24 .24 .24H${w - 0.78}Q${w - 0.4} .28 ${w - 0.26} ${h / 2}Q${w - 0.4} ${h - 0.28} ${w - 0.78} ${h - 0.24}H.24Q.18 ${h - 0.24} .18 ${h - 0.28}Z`,
      '#d6a566',
      true,
    ),
    l(`M.3 ${h / 3}H${w - 0.6}M.3 ${(h * 2) / 3}H${w - 0.6}`, '#8a5a3c', 0.02, 0.6),
    r(0.16, 0.24, 0.24, h - 0.48, 0.02, '#8a5a3c'),
    ...across(masts, (i) => {
      const x = 0.62 + ((w - 1.15) * (i + 0.5)) / masts - 0.05;
      return all(
        p(`M${x} .02Q${x + 0.7} ${h / 2} ${x} ${h - 0.02}Q${x + 0.14} ${h / 2} ${x} .02Z`, sail),
        c(x + 0.02, h / 2, 0.05, '#6b4a35'),
      );
    }),
  );

/** A car from above, with its front on the right. */
const car = (body: string, roof: string) => (w: number, h: number) =>
  all(
    p(`M.35 .1h.3v${h - 0.2}h-.3zM${w - 0.65} .1h.3v${h - 0.2}h-.3z`, INK, true),
    r(0.07, 0.16, w - 0.14, h - 0.32, 0.24, body),
    r(w * 0.3, 0.26, w * 0.32, h - 0.52, 0.1, '#b8dfe6'),
    r(w * 0.36, 0.26, w * 0.18, h - 0.52, 0.03, roof),
    l(`M${w - 0.15} .3v.08M${w - 0.15} ${h - 0.38}v.08`, '#ffe9a3', 0.09),
  );

/** A shipping container: a plain roof, and a ribbed side in a darker shade. */
const container = (roof: string, side: string) => (w: number, h: number) =>
  all(
    r(0.07, 0.1, w - 0.14, h - 0.2, 0.03, side),
    r(0.07, 0.1, w - 0.14, (h - 0.2) * 0.66, 0.03, roof),
    ...across(Math.max(1, Math.round(w * 6) - 1), (i) =>
      l(
        `M${((i + 1) * w) / Math.round(w * 6)} ${0.18 + (h - 0.2) * 0.66}V${h - 0.16}`,
        INK,
        0.025,
        0.5,
      ),
    ),
  );

/**
 * Objects that can be made longer or wider. They are drawn for the size they cover, before turning.
 */
export const BOXES: Record<string, (w: number, h: number) => ReactNode> = {
  bed: (w, h) => {
    const pillows = Math.max(1, Math.round(w));
    const each = (w - 0.28) / pillows;
    return all(
      r(0.08, 0.06, w - 0.16, h - 0.12, 0.1, '#8a5a3c'),
      r(0.14, 0.2, w - 0.28, h - 0.34, 0.08, '#fbf6ea', true),
      ...Array.from({ length: pillows }, (_, i) =>
        r(0.14 + each * i + each * 0.11, 0.26, each * 0.78, 0.34, 0.12, '#fff'),
      ),
      r(0.14, 0.72, w - 0.28, h - 0.86, 0.08, '#5f8fb8'),
      r(0.14, 0.72, w - 0.28, 0.2, 0.04, '#9cc0dc'),
    );
  },
  sofa: (w, h) => {
    const seats = Math.max(1, Math.round(w));
    const each = (w - 0.56) / seats;
    return all(
      r(0.08, 0.1, w - 0.16, h - 0.2, 0.16, '#7a5a94'),
      ...Array.from({ length: seats }, (_, i) =>
        r(0.28 + each * i + 0.02, 0.34, each - 0.04, h - 0.52, 0.09, '#ab8bc4'),
      ),
      c(0.44, 0.44, 0.12, '#f0c765'),
    );
  },
  car: car('#cf4f43', '#e2695b'),
  bluecar: car('#5f8fc4', '#86aede'),
  whitecar: car('#f4f1ea', '#fffefa'),
  rug: (w, h) =>
    all(
      l(
        Array.from({ length: Math.round(w * 5) - 1 }, (_, i) => {
          const x = (i + 1) / 5;
          return `M${x} .1V.2M${x} ${h - 0.2}V${h - 0.1}`;
        }).join(''),
        INK,
        0.05,
        0.5,
      ),
      r(0.12, 0.2, w - 0.24, h - 0.4, 0.05, '#b9574d'),
      <rect
        x=".24"
        y=".32"
        width={w - 0.48}
        height={h - 0.64}
        fill="none"
        stroke="#f3d9a4"
        strokeWidth=".05"
      />,
      h * w > 1 &&
        p(
          `M${w / 2} .5L${w - 0.5} ${h / 2}L${w / 2} ${h - 0.5}L.5 ${h / 2}Z`,
          h > 1.2 && w > 1.2 ? '#f3d9a4' : 'none',
          true,
        ),
      c(w / 2, h / 2, 0.14, '#46798a', true),
    ),
  redcontainer: container('#cf4f43', '#96352d'),
  bluecontainer: container('#5f8fb8', '#3f6688'),
  desk: (w, h) =>
    all(
      r(0.06, 0.12, w - 0.12, h - 0.24, 0.05, '#a56d43'),
      r(0.12, 0.18, w - 0.24, h - 0.36, 0.03, '#c28a5c', true),
      r(0.24, 0.3, 0.34, 0.4, 0.02, '#fff'),
      l('M.3 .42H.52M.3 .52H.48', INK, 0.02, 0.5),
      c(w - 0.36, 0.42, 0.1, '#5f8fb8'),
    ),
  bench: (w, h) =>
    all(
      r(0.08, 0.18, w - 0.16, h - 0.36, 0.05, '#8a5a3c'),
      ...[0, 1, 2].map((i) =>
        r(0.08, 0.2 + ((h - 0.4) / 3) * i, w - 0.16, (h - 0.4) / 3 - 0.03, 0.03, '#c28a5c'),
      ),
    ),
  boat: (w, h) =>
    all(
      p(
        `M.1 .3Q.1 .12 .3 .12H${w - 0.7}Q${w - 0.2} .16 ${w - 0.04} ${h / 2}Q${w - 0.2} ${h - 0.16} ${w - 0.7} ${h - 0.12}H.3Q.1 ${h - 0.12} .1 ${h - 0.3}Z`,
        '#a56d43',
      ),
      p(
        `M.22 .32Q.22 .24 .34 .24H${w - 0.72}Q${w - 0.36} .28 ${w - 0.22} ${h / 2}Q${w - 0.36} ${h - 0.28} ${w - 0.72} ${h - 0.24}H.34Q.22 ${h - 0.24} .22 ${h - 0.32}Z`,
        '#e2c393',
      ),
      r(w * 0.36, 0.22, 0.16, h - 0.44, 0.02, '#8a5a3c'),
    ),
  tent: (w, h) =>
    all(
      p(`M.08 .12H${w - 0.08}V${h - 0.12}H.08Z`, '#e2a24a'),
      p(`M.08 .12L${w / 2} ${h / 2}L.08 ${h - 0.12}Z`, '#f3c476'),
      p(`M${w - 0.08} .12L${w / 2} ${h / 2}L${w - 0.08} ${h - 0.12}Z`, '#c9832f'),
    ),
  house: (w, h) =>
    all(
      r(w * 0.7, 0.02, 0.13, 0.3, 0.01, '#8f8a86'),
      r(0.14, h * 0.42, w - 0.28, h * 0.5, 0.02, '#c28a5c'),
      l(`M.18 ${h * 0.6}H${w - 0.18}M.18 ${h * 0.75}H${w - 0.18}`, '#8a5a3c', 0.025),
      p(`M.03 ${h * 0.48}L${w / 2} ${h * 0.08}L${w - 0.03} ${h * 0.48}Z`, '#8f4a3a'),
      r(w / 2 - 0.11, h * 0.92 - 0.3, 0.2, 0.3, 0.02, '#5b3a25'),
      r(w * 0.72 - 0.06, h * 0.58, 0.13, 0.13, 0.01, '#fbe7a0'),
    ),
  bus: (w, h) =>
    all(
      p(`M.4 .06h.34v${h - 0.12}h-.34zM${w - 0.8} .06h.34v${h - 0.12}h-.34z`, INK, true),
      r(0.05, 0.12, w - 0.1, h - 0.24, 0.12, '#f0b93f'),
      r(0.18, 0.24, w - 0.52, h - 0.48, 0.06, '#f7d580'),
      ...across(Math.max(1, Math.round(w * 2) - 2), (i) =>
        r(0.28 + i * 0.5, h / 2 - 0.12, 0.28, 0.24, 0.03, '#fff6d8'),
      ),
      r(w - 0.27, 0.2, 0.14, h - 0.4, 0.04, '#b8dfe6'),
    ),
  jeep: (w, h) =>
    all(
      p(`M.26 .06h.36v${h - 0.12}h-.36zM${w - 0.62} .06h.36v${h - 0.12}h-.36z`, INK, true),
      r(0.12, 0.16, w - 0.2, h - 0.32, 0.08, '#8a9a5b'),
      r(0.24, 0.26, w * 0.46, h - 0.52, 0.04, '#5d6a3e'),
      ...[0.3, 0.72].map((x) => r(x, 0.3, 0.26, h - 0.6, 0.05, '#d6c59c')),
      r(w * 0.6, 0.22, 0.1, h - 0.44, 0.02, '#b8dfe6'),
      c(0.08, h / 2, 0.13, '#4b4657'),
      l(`M${w - 0.3} .32V${h - 0.32}M${w - 0.2} .32V${h - 0.32}`, '#5d6a3e', 0.03),
    ),
  motorboat: (w, h) =>
    all(
      r(0.02, h / 2 - 0.12, 0.16, 0.24, 0.03, '#4b4657'),
      p(
        `M.12 .2H${w * 0.55}Q${w - 0.2} .24 ${w - 0.04} ${h / 2}Q${w - 0.2} ${h - 0.24} ${w * 0.55} ${h - 0.2}H.12Z`,
        '#fbfaf5',
      ),
      r(0.24, 0.3, w * 0.42, h - 0.6, 0.06, '#d2553f'),
      r(0.34, 0.36, 0.2, h - 0.72, 0.04, '#f7e3c4'),
      p(
        `M${w * 0.48} .28Q${w * 0.66} ${h / 2} ${w * 0.48} ${h - 0.28}H${w * 0.56}Q${w * 0.76} ${h / 2} ${w * 0.56} .28Z`,
        '#9cd0e8',
      ),
    ),
  yacht: (w, h) =>
    all(
      p(
        `M.06 .16H${w * 0.6}Q${w - 0.25} .2 ${w - 0.03} ${h / 2}Q${w - 0.25} ${h - 0.2} ${w * 0.6} ${h - 0.16}H.06Z`,
        '#fbfaf5',
      ),
      r(0.12, 0.24, 0.42, h - 0.48, 0.03, '#d6a566'),
      r(0.62, 0.24, w * 0.4, h - 0.48, 0.12, '#dfe7ec'),
      r(0.8, 0.32, w * 0.24, h - 0.64, 0.06, '#fff'),
      p(
        `M${0.52 + w * 0.4} .3Q${0.72 + w * 0.4} ${h / 2} ${0.52 + w * 0.4} ${h - 0.3}Z`,
        '#4d84b5',
      ),
      c(w - 0.5, h / 2, 0.06, '#f0c765'),
    ),
  sloop: ship(1, '#8a5a3c', '#fffbe8'),
  brig: ship(2, '#7a4a3a', '#f7efdc'),
  frigate: ship(3, '#5d5470', '#fffbe8'),
  galleon: ship(3, '#6b3f2c', '#f3dcb0'),
  bridge: (w, h) =>
    all(
      r(0.02, 0.16, w - 0.04, h - 0.32, 0.02, '#b47a4c'),
      l(
        across(Math.round(w * 5) - 1, (i) => `M${(i + 1) / 5} .18V${h - 0.18}`).join(''),
        '#6b4a35',
        0.025,
      ),
      r(0, 0.1, w, 0.11, 0.02, '#8a5a3c'),
      r(0, h - 0.21, w, 0.11, 0.02, '#8a5a3c'),
    ),
};

interface ShapeStyle {
  fill: string;
  /** Lighter surface inside the outline. */
  top: string;
  inset: number;
  /** Drawn once in every covered square. */
  detail?: (seed: number) => ReactNode;
}

/** Objects that can bend. Each covered square joins its neighbors, whatever the shape. */
export const SHAPES: Record<string, ShapeStyle> = {
  table: {
    fill: '#b97a4a',
    top: '#cf935f',
    inset: 0.08,
    detail: () => l('M.24 .34H.6M.4 .5H.76M.24 .67H.54', INK, 0.022, 0.3),
  },
  counter: {
    fill: '#8d98a4',
    top: '#eceae4',
    inset: 0.06,
    detail: () => l('M.3 .3h.02M.62 .4h.02M.4 .64h.02M.7 .7h.02', '#8d98a4', 0.05),
  },
  shelf: {
    fill: '#8a5a3c',
    top: '#5d3b28',
    inset: 0.08,
    detail: () =>
      all(
        l('M.18 .5H.82', '#8a5a3c', 0.07),
        l('M.26 .24V.42M.6 .24V.42M.3 .6V.78', '#d9654f', 0.08),
        l('M.37 .22V.42M.71 .26V.42M.52 .6V.78', '#5fa08a', 0.07),
        l('M.48 .26V.42M.41 .62V.78', '#f0c765', 0.07),
        c(0.7, 0.7, 0.07, '#9cc0dc', true),
      ),
  },
  display: {
    fill: '#a56d43',
    top: '#cfe9f3',
    inset: 0.08,
    detail: () =>
      all(
        l('M.28 .4L.4 .26M.32 .5L.5 .28', '#fff', 0.035),
        p('M.6 .54l.09-.1l.09 .1l-.09 .14z', '#b57cc9', true),
        c(0.36, 0.66, 0.07, '#f0c765', true),
      ),
  },
  bar: {
    fill: '#5b3a25',
    top: '#a86a3d',
    inset: 0.07,
    detail: () => all(e(0.5, 0.5, 0.11, 0.11, '#f7fbfc', true), c(0.5, 0.5, 0.07, '#e8b44a', true)),
  },
  hedge: {
    fill: '#4f8f55',
    top: '#6fae69',
    inset: 0.05,
    detail: () =>
      l(
        'M.24 .34q.07-.1 .14 0M.58 .3q.07-.1 .14 0M.4 .56q.07-.1 .14 0M.2 .74q.07-.1 .14 0M.64 .7q.07-.1 .14 0',
        '#2f6a38',
        0.03,
      ),
  },
  pond: {
    fill: '#5fa3c4',
    top: '#86c5e3',
    inset: 0.05,
    detail: () => l('M.2 .36q.1-.08 .2 0t.2 0M.42 .68q.1-.08 .2 0t.2 0', '#fff', 0.035, 0.8),
  },
  fence: {
    fill: '#a56d43',
    top: '#c28a5c',
    inset: 0.3,
    detail: () => l('M.5 .34V.66', INK, 0.05, 0.5),
  },
  path: {
    fill: '#b99f78',
    top: '#cdb48c',
    inset: 0.04,
    detail: () =>
      all(
        e(0.3, 0.3, 0.15, 0.12, '#b9b4ae'),
        e(0.7, 0.38, 0.14, 0.12, '#cfcac3'),
        e(0.36, 0.7, 0.16, 0.12, '#cfcac3'),
        e(0.74, 0.74, 0.12, 0.1, '#b9b4ae'),
      ),
  },
  sandpatch: {
    fill: '#e0c27c',
    top: '#f3dfa6',
    inset: 0.05,
    detail: () =>
      l('M.2 .36Q.35 .26 .5 .36T.8 .36M.2 .66Q.35 .56 .5 .66T.8 .66', '#b8914a', 0.022, 0.7),
  },
  // A carpet that bends. One that fills a box has its own drawing above.
  rug: {
    fill: '#b9574d',
    top: '#cf7466',
    inset: 0.12,
    detail: () => p('M.5 .34L.66 .5L.5 .66L.34 .5Z', '#f3d9a4', true),
  },
  lavapool: {
    fill: '#c9452f',
    top: '#ee7f45',
    inset: 0.03,
    detail: () =>
      all(
        l('M.18 .34Q.32 .22 .46 .34T.76 .32M.3 .72Q.46 .6 .6 .72T.84 .68', '#fbd35a', 0.045),
        c(0.68, 0.5, 0.05, '#fbd35a', true),
      ),
  },
  mud: {
    fill: '#7a5238',
    top: '#94674a',
    inset: 0.06,
    detail: () =>
      all(
        l('M.24 .4Q.36 .3 .48 .4M.5 .68Q.62 .58 .74 .68', '#c79a78', 0.035),
        c(0.7, 0.34, 0.045, '#7a5238', true),
        c(0.3, 0.68, 0.035, '#7a5238', true),
      ),
  },
  deepwater: {
    fill: '#3a6f9c',
    top: '#4d8abb',
    inset: 0.03,
    detail: () =>
      l(
        'M.18 .32q.1-.08 .2 0t.2 0M.42 .54q.1-.08 .2 0t.2 0M.16 .76q.1-.08 .2 0t.2 0',
        '#bfe0f2',
        0.03,
        0.8,
      ),
  },
  barrier: {
    fill: '#b8b3ab',
    top: '#fbfaf5',
    inset: 0.26,
    detail: () => p('M.36 .36H.5V.64H.36ZM.62 .36H.67V.64H.62Z', '#d2553f', true),
  },
};

/** Whether it is drawn square by square. A type with both kinds of art bends only when it has to. */
export function isBent(type: string, squares: string[]): boolean {
  if (!SHAPES[type] || !BOXES[type]) return type in SHAPES;
  const at = squares.map(parseSquare);
  const [rows, columns] = [at.map((s) => s.row), at.map((s) => s.column)];
  const height = Math.max(...rows) - Math.min(...rows) + 1;
  const width = Math.max(...columns) - Math.min(...columns) + 1;
  return width * height !== squares.length;
}

/** Covers the squares, set in from the outside and joined on the inside. */
function joinedPath(squares: string[], inset: number): string {
  const own = new Set(squares);
  const size = 1 - 2 * inset;
  return squares
    .map((square) => {
      const { row, column } = parseSquare(square);
      const right = own.has(`${row},${column + 1}`);
      const below = own.has(`${row + 1},${column}`);
      const x = column + inset;
      const y = row + inset;
      const parts = [`M${x} ${y}h${size}v${size}h${-size}z`];
      if (right) parts.push(`M${x} ${y}h1v${size}h-1z`);
      if (below) parts.push(`M${x} ${y}h${size}v1h${-size}z`);
      if (right && below && own.has(`${row + 1},${column + 1}`)) {
        parts.push(`M${x} ${y}h1v1h-1z`);
      }
      return parts.join('');
    })
    .join('');
}

export function ShapeArt({ type, squares }: { type: string; squares: string[] }) {
  const { fill, top, inset, detail } = SHAPES[type]!;
  const outer = joinedPath(squares, inset);
  return (
    <>
      {/* A thick line behind the fill leaves an outline around the whole shape only. */}
      <path d={outer} fill={INK} stroke={INK} strokeWidth=".07" strokeLinejoin="round" />
      <path d={outer} fill={fill} stroke={fill} strokeWidth=".01" strokeLinejoin="round" />
      <path d={joinedPath(squares, inset + 0.07)} fill={top} />
      {detail &&
        squares.map((square, i) => {
          const { row, column } = parseSquare(square);
          return (
            <g key={square} transform={`translate(${column} ${row})`}>
              {detail(i)}
            </g>
          );
        })}
    </>
  );
}
