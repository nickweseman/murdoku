import { parseSquare } from './geometry.ts';
import type { Grid } from './puzzle.ts';
import { openRegions } from './rooms.ts';
import type { Point } from './strokes.ts';

/** A room's name box, in square units. */
export interface RoomLabel {
  /** Missing for a large blank area that isn't a room yet. */
  roomId?: string;
  squares: string[];
  text: string;
  named: boolean;
  /** Center of the box. */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
}

const HEIGHT = 0.3;

/** Room for a longer name than a one-square room is wide. It then crosses the walls, as in the books. */
const MIN_ROOM = 1.5;

/** Keeps the middle of a name box on its own room. */
export function nearestInside(squares: string[], { x, y }: Point): Point {
  let best = { x, y, distance: Infinity };
  for (const square of squares) {
    const { row, column } = parseSquare(square);
    const at = {
      x: Math.min(column + 0.95, Math.max(column + 0.05, x)),
      y: Math.min(row + 0.85, Math.max(row + 0.15, y)),
    };
    const distance = Math.hypot(at.x - x, at.y - y);
    if (distance < best.distance) best = { ...at, distance };
  }
  return { x: best.x, y: best.y };
}

/** Puts the box along the top of the room's widest run of squares. */
function place(squares: string[], text: string, grid: Grid, label?: Point) {
  const taken = new Set(squares);
  let best = { row: 0, column: 0, length: 0 };
  for (const square of squares) {
    const { row, column } = parseSquare(square);
    if (taken.has(`${row},${column - 1}`)) continue;
    let length = 1;
    while (taken.has(`${row},${column + length}`)) length++;
    if (length > best.length || (length === best.length && row < best.row)) {
      best = { row, column, length };
    }
  }
  const room = Math.max(best.length - 0.16, MIN_ROOM);
  // Letters average a bit over half the font size wide.
  const fontSize = Math.min(0.2, (room - 0.16) / (text.length * 0.56));
  const width = Math.min(room, text.length * fontSize * 0.56 + 0.26);
  const dragged = label && nearestInside(squares, label);
  const x = dragged?.x ?? best.column + best.length / 2;
  return {
    x: Math.min(grid.columns - width / 2, Math.max(width / 2, x)),
    y: dragged?.y ?? best.row + 0.06 + HEIGHT / 2,
    width,
    height: HEIGHT,
    fontSize,
  };
}

export function roomLabels(grid: Grid): RoomLabel[] {
  const labels: RoomLabel[] = grid.rooms.map((room) => {
    const text = room.name || 'Name…';
    return {
      roomId: room.id,
      squares: room.squares,
      text,
      named: room.name !== '',
      ...place(room.squares, text, grid, room.label),
    };
  });
  // On a blank board there is nothing to name yet.
  if (grid.rooms.length > 0) {
    for (const squares of openRegions(grid)) {
      const text = '+ Room';
      labels.push({ squares, text, named: false, ...place(squares, text, grid) });
    }
  }
  return labels;
}

export function labelAt(labels: RoomLabel[], { x, y }: Point): RoomLabel | undefined {
  return labels.find(
    (label) =>
      Math.abs(x - label.x) <= label.width / 2 + 0.05 &&
      Math.abs(y - label.y) <= label.height / 2 + 0.05,
  );
}
