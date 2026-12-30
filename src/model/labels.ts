import { parseSquare } from './geometry.ts';
import type { Grid, Room } from './puzzle.ts';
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
  /** Its own font, instead of the one for all names. */
  font?: string;
}

/** Boxes that only ask for a name are smaller, so they don't cover a small room. */
const NAMED = { height: 0.3, font: 0.2, padding: 0.28 };
const UNNAMED = { height: 0.21, font: 0.135, padding: 0.17 };

/** Room for a longer name than a one-square room is wide. It then crosses the walls, as in the books. */
const MIN_ROOM = 1.5;

/** Letters never get smaller than this. A name that is still too long crosses the walls too. */
const MIN_FONT = 0.14;

/** How much smaller the letters may get to keep a name in a lower row. */
const SHRINK = 0.8;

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

/**
 * Puts the box along the bottom of the room, as in the books: in the lowest run of squares that holds the
 * name. One square by itself doesn't count, so the name of a hallway isn't squeezed into its end. Without
 * such a run it goes to the widest one.
 */
function place(
  squares: string[],
  text: string,
  grid: Grid,
  named: boolean,
  own?: Pick<Room, 'label' | 'labelLook'>,
) {
  const label = own?.label;
  const look = named ? NAMED : UNNAMED;
  const size = (named && own?.labelLook?.size) || 1;
  const taken = new Set(squares);
  const needed = Math.max(1.5, SHRINK * text.length * look.font * 0.56 + look.padding + 0.16);
  let best = { row: 0, column: 0, length: 0 };
  for (const square of squares) {
    const { row, column } = parseSquare(square);
    if (taken.has(`${row},${column - 1}`)) continue;
    let length = 1;
    while (taken.has(`${row},${column + length}`)) length++;
    const [fits, didFit] = [length >= needed, best.length >= needed];
    const isBetter =
      fits && didFit && row !== best.row
        ? row > best.row
        : length > best.length || (length === best.length && row > best.row);
    if (isBetter) best = { row, column, length };
  }
  const room = Math.max(best.length - 0.16, MIN_ROOM);
  // Letters average a bit over half the font size wide.
  const fontSize = Math.min(
    look.font,
    Math.max(Math.min(MIN_FONT, look.font), (room - 0.16) / (text.length * 0.56)),
  );
  // A size of its own grows the whole box, also past the walls.
  const letters = text.length * fontSize * 0.56;
  const width = size * Math.max(Math.min(room, letters + look.padding), letters + 0.16);
  const height = size * look.height;
  const dragged = label && nearestInside(squares, label);
  const x = dragged?.x ?? best.column + best.length / 2;
  return {
    x: Math.min(grid.columns - width / 2, Math.max(width / 2, x)),
    y: dragged?.y ?? best.row + 0.94 - height / 2,
    width,
    height,
    fontSize: size * fontSize,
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
      font: room.labelLook?.font,
      ...place(room.squares, text, grid, room.name !== '', room),
    };
  });
  // On a blank board there is nothing to name yet.
  if (grid.rooms.length > 0) {
    for (const squares of openRegions(grid)) {
      const text = '+ Room';
      labels.push({ squares, text, named: false, ...place(squares, text, grid, false) });
    }
  }
  return labels;
}

export function labelAt(labels: RoomLabel[], { x, y }: Point): RoomLabel | undefined {
  return labels.find((label) => {
    // A small box is as easy to hit as a large one.
    const reach = label.named ? 0.05 : 0.1;
    return (
      Math.abs(x - label.x) <= label.width / 2 + reach &&
      Math.abs(y - label.y) <= label.height / 2 + reach
    );
  });
}
