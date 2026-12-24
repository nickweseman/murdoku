import { parseSquare } from '../model/geometry.ts';
import type { Grid } from '../model/puzzle.ts';
import { openRegions } from '../model/rooms.ts';
import type { Point } from '../model/strokes.ts';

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

/** Puts the box along the top of the room's widest run of squares. */
function place(squares: string[], text: string) {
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
  const room = best.length - 0.16;
  // Letters average a bit over half the font size wide.
  const fontSize = Math.min(0.2, (room - 0.16) / (text.length * 0.56));
  return {
    x: best.column + best.length / 2,
    y: best.row + 0.06 + HEIGHT / 2,
    width: Math.min(room, text.length * fontSize * 0.56 + 0.26),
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
      ...place(room.squares, text),
    };
  });
  // On a blank board there is nothing to name yet.
  if (grid.rooms.length > 0) {
    for (const squares of openRegions(grid)) {
      const text = '+ Room';
      labels.push({ squares, text, named: false, ...place(squares, text) });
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
