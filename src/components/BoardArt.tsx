import { useMemo } from 'react';
import { parseSquare } from '../model/geometry.ts';
import { stackedObjects } from '../model/objects.ts';
import type { Grid } from '../model/puzzle.ts';
import { boardSquares, neighbors } from '../model/rooms.ts';
import { PlacedArt } from './ObjectArt.tsx';

/** Drawing shared by the board on screen and its thumbnails. One unit is one square. */
export const INK = '#332b3b';

export function squaresPath(squares: string[]): string {
  return squares
    .map((square) => {
      const { row, column } = parseSquare(square);
      return `M${column} ${row}h1v1h-1z`;
    })
    .join('');
}

export function edgesPath(edges: string[]): string {
  return edges
    .map((edge) => {
      const [axis, row, column] = edge.split(':');
      return `M${column} ${row}${axis === 'h' ? 'h1' : 'v1'}`;
    })
    .join('');
}

export function BoardDefs() {
  return (
    <defs>
      <pattern id="planks" width="1" height="1" patternUnits="userSpaceOnUse">
        <path
          d="M0 .25H1M0 .5H1M0 .75H1M.3 0V.25M.75 .25V.5M.15 .5V.75M.6 .75V1"
          stroke="#5b3d1e"
          strokeOpacity=".07"
          strokeWidth=".015"
        />
      </pattern>
      <filter id="resting" x="-20%" y="-20%" width="150%" height="150%">
        <feDropShadow dx=".04" dy=".06" stdDeviation=".035" floodColor={INK} floodOpacity=".35" />
      </filter>
      <filter id="lifted" x="-30%" y="-30%" width="170%" height="190%">
        <feDropShadow dx=".08" dy=".22" stdDeviation=".09" floodColor={INK} floodOpacity=".4" />
      </filter>
    </defs>
  );
}

export function Floor({ grid }: { grid: Grid }) {
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  return (
    <>
      <path d={paper} fill="#fffdf6" />
      {grid.rooms.map((room) => {
        const area = squaresPath(room.squares);
        return (
          <g key={room.id} className="room-floor">
            {/* The thin outline hides hairline gaps between neighboring squares. */}
            <path d={area} fill={room.tint} stroke={room.tint} strokeWidth=".02" />
            <path d={area} fill="url(#planks)" />
          </g>
        );
      })}
      <path d={paper} fill="none" stroke="#7d7160" strokeOpacity=".65" strokeWidth=".02" />
    </>
  );
}

export function Walls({ grid }: { grid: Grid }) {
  const path = useMemo(() => {
    const squares = boardSquares(grid);
    const onBoard = new Set(squares);
    const border = squares.flatMap((square) =>
      neighbors(square, onBoard)
        .filter((next) => !next.square)
        .map((next) => next.edge),
    );
    return edgesPath([...border, ...Object.keys(grid.edges)]);
  }, [grid]);
  return (
    <g fill="none" strokeLinecap="round">
      <path
        d={path}
        stroke={INK}
        strokeOpacity=".22"
        strokeWidth=".1"
        transform="translate(.05 .07)"
      />
      <path d={path} stroke={INK} strokeWidth=".1" />
    </g>
  );
}

/** A small still picture of a board, for the library. */
export function Thumbnail({ grid, className }: { grid: Grid; className?: string }) {
  const paper = useMemo(() => squaresPath(boardSquares(grid)), [grid]);
  return (
    <svg
      viewBox={`-0.1 -0.1 ${grid.columns + 0.2} ${grid.rows + 0.2}`}
      className={className}
      aria-hidden="true"
    >
      <path d={paper} fill="#fffdf6" />
      {grid.rooms.map((room) => (
        <path
          key={room.id}
          d={squaresPath(room.squares)}
          fill={room.tint}
          stroke={room.tint}
          strokeWidth=".02"
        />
      ))}
      <path d={paper} fill="none" stroke="#7d7160" strokeOpacity=".5" strokeWidth=".02" />
      {stackedObjects(grid).map((object) => (
        <PlacedArt key={object.id} object={object} />
      ))}
      <Walls grid={grid} />
    </svg>
  );
}
