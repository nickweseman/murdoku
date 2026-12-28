import { factor, useSettings } from '../lib/settings.ts';
import type { ReactNode } from 'react';
import { squareKey } from '../model/geometry.ts';
import { customObject, type CustomObject } from '../model/customObjects.ts';
import { objectBounds, objectType } from '../model/objects.ts';
import type { BoardObject } from '../model/puzzle.ts';
import { all, l, r } from './art/draw.tsx';
import { INDOOR } from './art/home.tsx';
import { MORE } from './art/more.tsx';
import { OUTDOORS } from './art/outdoors.tsx';
import { BOXES, isBent, ShapeArt, SHAPES } from './art/stretch.tsx';
import { TOUR } from './art/tour.tsx';
import { TRAVEL } from './art/travel.tsx';
import { WORLD } from './art/world.tsx';

/** Original art. One unit is one square; each picture fills its type's size and may spill past it. */
const FIXED: Record<string, ReactNode> = {
  ...INDOOR,
  ...OUTDOORS,
  ...TRAVEL,
  ...MORE,
  ...TOUR,
  ...WORLD,
};

export const hasArt = (type: string) => type in FIXED || type in BOXES || type in SHAPES;

const UNKNOWN = all(
  r(0.12, 0.12, 0.76, 0.76, 0.1, '#cfc8d6'),
  l('M.38 .4Q.38 .28 .5 .28T.62 .4Q.62 .5 .5 .54V.6M.5 .72v.01', undefined, 0.06),
);

function CustomArt({
  object,
  width,
  height,
}: {
  object: CustomObject;
  width: number;
  height: number;
}) {
  if (object.picture) {
    return (
      <image
        href={object.picture}
        x=".04"
        y=".04"
        width={width - 0.08}
        height={height - 0.08}
        preserveAspectRatio="xMidYMid meet"
      />
    );
  }
  const size = Math.min(width, height) * 0.76;
  return (
    <text x={width / 2} y={height / 2} dy=".36em" textAnchor="middle" fontSize={size}>
      {object.emoji ?? object.name.slice(0, 1)}
    </text>
  );
}

/** The picture before turning, with its corner at 0,0. */
function TypeArt({ type, width, height }: { type: string; width: number; height: number }) {
  const custom = customObject(type);
  if (custom) return <CustomArt object={custom} width={width} height={height} />;
  if (BOXES[type]) return BOXES[type](width, height);
  const usual = objectType(type);
  const art = FIXED[type] ?? UNKNOWN;
  if (!FIXED[type] || (usual.width === width && usual.height === height)) return art;
  // The books draw a cat small, on the point where four squares meet.
  if (type === 'cat') {
    return (
      <g transform={`translate(${(width - usual.width) / 2} ${(height - usual.height) / 2})`}>
        {art}
      </g>
    );
  }
  // Printed larger or smaller than usual, so the drawing grows with it.
  const [across, down] = [width / usual.width, height / usual.height];
  return <g transform={`scale(${across} ${down})`}>{art}</g>;
}

/** An object where it stands on the board. */
export function PlacedArt({ object }: { object: BoardObject }) {
  const size = factor(useSettings().objectSize, 0.7, 1.2);
  if (size === 1) return <NormalArt object={object} />;
  const { top, left, width, height } = objectBounds(object);
  const [x, y] = [left + width / 2, top + height / 2];
  return (
    <g transform={`translate(${x} ${y}) scale(${size}) translate(${-x} ${-y})`}>
      <NormalArt object={object} />
    </g>
  );
}

function NormalArt({ object }: { object: BoardObject }) {
  if (isBent(object.type, object.squares))
    return <ShapeArt type={object.type} squares={object.squares} />;
  const { top, left, width, height } = objectBounds(object);
  const turned = object.rotation === 90 || object.rotation === 270;
  const [w, h] = turned ? [height, width] : [width, height];
  const move = `translate(${left + width / 2} ${top + height / 2})`;
  const turn = `rotate(${object.rotation}) scale(${object.flipped ? -1 : 1} 1)`;
  return (
    <g transform={`${move} ${turn} translate(${-w / 2} ${-h / 2})`}>
      <TypeArt type={object.type} width={w} height={h} />
    </g>
  );
}

/** A picture on its own, for the palette and the drag preview. */
export function TypePicture({ type, className }: { type: string; className?: string }) {
  const { width, height } = objectType(type);
  const squares = Array.from({ length: width * height }, (_, i) =>
    squareKey(Math.floor(i / width), i % width),
  );
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      overflow="visible"
      aria-hidden="true"
    >
      {isBent(type, squares) ? (
        <ShapeArt type={type} squares={squares} />
      ) : (
        <TypeArt type={type} width={width} height={height} />
      )}
    </svg>
  );
}
