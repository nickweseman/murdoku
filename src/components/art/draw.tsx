import { createElement, Fragment, type ReactNode } from 'react';

/** Short helpers for original object art. One unit is one square, with 0,0 at the top left. */
export const INK = '#3a3142';
export const line = { stroke: INK, strokeWidth: 0.035, strokeLinejoin: 'round' as const };
export const thin = {
  stroke: INK,
  strokeWidth: 0.022,
  strokeLinecap: 'round' as const,
  fill: 'none',
};

export const all = (...nodes: ReactNode[]) => createElement(Fragment, null, ...nodes);

/** Rectangle. The last value removes the outline. */
export const r = (
  x: number,
  y: number,
  width: number,
  height: number,
  rx: number,
  fill: string,
  plain = false,
) => <rect {...{ x, y, width, height, rx, fill }} {...(plain ? {} : line)} />;

/** Circle. */
export const c = (cx: number, cy: number, radius: number, fill: string, plain = false) => (
  <circle {...{ cx, cy, fill }} r={radius} {...(plain ? {} : line)} />
);

/** Ellipse. */
export const e = (cx: number, cy: number, rx: number, ry: number, fill: string, plain = false) => (
  <ellipse {...{ cx, cy, rx, ry, fill }} {...(plain ? {} : line)} />
);

/** Filled path. */
export const p = (d: string, fill: string, plain = false) => (
  <path d={d} fill={fill} {...(plain ? {} : line)} />
);

/** Drawn line, thin and dark unless told otherwise. */
export const l = (d: string, stroke = INK, strokeWidth = 0.025, opacity = 1) => (
  <path
    {...{ d, stroke, strokeWidth, opacity }}
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

/** Two eyes. */
export const eyes = (x: number, y: number, gap = 0.12) =>
  all(c(x, y, 0.025, INK, true), c(x + gap, y, 0.025, INK, true));
