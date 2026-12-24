import type { ReactNode } from 'react';
import { parseSquare } from '../../model/geometry.ts';
import { all, c, e, INK, l, p, r } from './draw.tsx';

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
  car: (w, h) =>
    all(
      p(`M.35 .1h.3v${h - 0.2}h-.3zM${w - 0.65} .1h.3v${h - 0.2}h-.3z`, INK, true),
      r(0.07, 0.16, w - 0.14, h - 0.32, 0.24, '#cf4f43'),
      r(w * 0.3, 0.26, w * 0.32, h - 0.52, 0.1, '#b8dfe6'),
      r(w * 0.36, 0.26, w * 0.18, h - 0.52, 0.03, '#e2695b'),
      l(`M${w - 0.15} .3v.08M${w - 0.15} ${h - 0.38}v.08`, '#ffe9a3', 0.09),
    ),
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
};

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
