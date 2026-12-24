import { edgeKey, parseSquare, squareKey } from './geometry.ts';
import type { BoardObject, Grid } from './puzzle.ts';
import {
  boardSquares,
  liftRoom,
  pickUpRoom,
  placeRoom,
  type RoomContext,
  type RoomPiece,
} from './rooms.ts';

/** Several things handled as one: any objects, and at most one room with its floor and walls. */
export interface Selection {
  objectIds: string[];
  roomId?: string;
}

export const NOTHING: Selection = { objectIds: [] };

export const isEmpty = (selection: Selection) =>
  selection.objectIds.length === 0 && !selection.roomId;

export const selectedObjects = (grid: Grid, { objectIds }: Selection): BoardObject[] =>
  grid.objects.filter((object) => objectIds.includes(object.id));

/** Leaves out anything that is no longer on the board, after an undo for example. */
export function presentSelection(grid: Grid, selection: Selection): Selection {
  const objectIds = selectedObjects(grid, selection).map((object) => object.id);
  const room = grid.rooms.find((r) => r.id === selection.roomId);
  if (objectIds.length === selection.objectIds.length && room?.id === selection.roomId) {
    return selection;
  }
  return room ? { objectIds, roomId: room.id } : { objectIds };
}

export function selectionSquares(grid: Grid, selection: Selection): string[] {
  const room = grid.rooms.find((r) => r.id === selection.roomId);
  return [
    ...new Set([
      ...(room?.squares ?? []),
      ...selectedObjects(grid, selection).flatMap((object) => object.squares),
    ]),
  ];
}

export function squareBounds(squares: string[]) {
  const parsed = squares.map(parseSquare);
  const top = Math.min(...parsed.map((s) => s.row));
  const left = Math.min(...parsed.map((s) => s.column));
  return {
    top,
    left,
    height: Math.max(...parsed.map((s) => s.row)) - top + 1,
    width: Math.max(...parsed.map((s) => s.column)) - left + 1,
  };
}

/** A room and every object that stands wholly inside it. */
export function selectRoom(grid: Grid, roomId: string): Selection {
  const inside = new Set(grid.rooms.find((room) => room.id === roomId)?.squares);
  return {
    roomId,
    objectIds: grid.objects
      .filter((object) => object.squares.every((square) => inside.has(square)))
      .map((object) => object.id),
  };
}

export function toggleObject(selection: Selection, id: string): Selection {
  const { objectIds } = selection;
  return {
    objectIds: objectIds.includes(id) ? objectIds.filter((o) => o !== id) : [...objectIds, id],
  };
}

/** Adds every object that touches a box, given in square units. */
export function selectInBox(
  grid: Grid,
  selection: Selection,
  box: { x0: number; y0: number; x1: number; y1: number },
): Selection {
  const touched = grid.objects.filter((object) =>
    object.squares.some((square) => {
      const { row, column } = parseSquare(square);
      return column < box.x1 && column + 1 > box.x0 && row < box.y1 && row + 1 > box.y0;
    }),
  );
  return {
    objectIds: [...new Set([...selection.objectIds, ...touched.map((object) => object.id)])],
  };
}

/** Keeps a move on the board. */
export function clampShift(grid: Grid, selection: Selection, dr: number, dc: number) {
  const squares = selectionSquares(grid, selection);
  if (squares.length === 0) return { dr: 0, dc: 0 };
  const { top, left, width, height } = squareBounds(squares);
  return {
    dr: Math.max(-top, Math.min(grid.rows - height - top, dr)),
    dc: Math.max(-left, Math.min(grid.columns - width - left, dc)),
  };
}

const shift = (dr: number, dc: number) => (square: string) => {
  const { row, column } = parseSquare(square);
  return squareKey(row + dr, column + dc) as string;
};

/** The result with everything at its new place, or the same grid when it doesn't fit there. */
function transform(
  grid: Grid,
  selection: Selection,
  place: (square: string) => string,
  context: RoomContext,
  {
    mirrored = false,
    copy,
  }: { mirrored?: boolean; copy?: { roomId: string; objectIds: string[] } },
): Grid {
  const onBoard = new Set(boardSquares(grid));
  const objects = selectedObjects(grid, selection).map((object, i): BoardObject => ({
    ...object,
    id: copy ? copy.objectIds[i]! : object.id,
    squares: object.squares.map(place),
    ...(mirrored
      ? {
          flipped: !object.flipped,
          rotation: ((360 - object.rotation) % 360) as BoardObject['rotation'],
        }
      : {}),
  }));
  if (!objects.every((object) => object.squares.every((square) => onBoard.has(square))))
    return grid;

  let next = grid;
  const room = grid.rooms.find((r) => r.id === selection.roomId);
  if (room) {
    let piece: RoomPiece = pickUpRoom(grid, room, place, mirrored);
    if (!piece.room.squares.every((square) => onBoard.has(square))) return grid;
    if (copy) piece = { ...piece, room: { ...piece.room, id: copy.roomId } };
    next = placeRoom(copy ? grid : liftRoom(grid, room.id), piece, context);
  }
  if (copy) return { ...next, objects: [...next.objects, ...objects] };
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { ...next, objects: next.objects.map((object) => byId.get(object.id) ?? object) };
}

export function moveSelection(
  grid: Grid,
  selection: Selection,
  dr: number,
  dc: number,
  context: RoomContext,
): Grid {
  const by = clampShift(grid, selection, dr, dc);
  if (by.dr === 0 && by.dc === 0) return grid;
  return transform(grid, selection, shift(by.dr, by.dc), context, {});
}

/** Mirrors left to right inside the selection's own box. */
export function flipSelection(grid: Grid, selection: Selection, context: RoomContext): Grid {
  const squares = selectionSquares(grid, selection);
  if (squares.length === 0) return grid;
  const { left, width } = squareBounds(squares);
  const mirror = (square: string) => {
    const { row, column } = parseSquare(square);
    return squareKey(row, 2 * left + width - 1 - column) as string;
  };
  return transform(grid, selection, mirror, context, { mirrored: true });
}

/**
 * Puts a copy in the nearest free place: blank paper for a room, squares with no object for objects.
 * Undefined when a room has nowhere to go. Objects then go on top of the originals instead.
 */
export function copySelection(
  grid: Grid,
  selection: Selection,
  context: RoomContext,
): { grid: Grid; selection: Selection } | undefined {
  const squares = selectionSquares(grid, selection);
  if (squares.length === 0) return undefined;
  const box = squareBounds(squares);
  const onBoard = new Set(boardSquares(grid));
  const objects = selectedObjects(grid, selection);
  const lowest = Math.min(...objects.map((object) => object.layer));
  const taken = new Set(
    selection.roomId
      ? grid.rooms.flatMap((room) => room.squares)
      : grid.objects.filter((o) => o.layer >= lowest).flatMap((o) => o.squares),
  );
  let best: { dr: number; dc: number; distance: number } | undefined;
  for (let top = 0; top <= grid.rows - box.height; top++) {
    for (let left = 0; left <= grid.columns - box.width; left++) {
      const dr = top - box.top;
      const dc = left - box.left;
      const distance = Math.hypot(dr, dc);
      if (best && distance >= best.distance) continue;
      if (squares.map(shift(dr, dc)).every((s) => onBoard.has(s) && !taken.has(s))) {
        best = { dr, dc, distance };
      }
    }
  }
  if (!best && selection.roomId) return undefined;
  const copy = { roomId: context.newId(), objectIds: objects.map(() => context.newId()) };
  const { dr, dc } = best ?? { dr: 0, dc: 0 };
  return {
    grid: transform(grid, selection, shift(dr, dc), context, { copy }),
    selection: selection.roomId ? copy : { objectIds: copy.objectIds },
  };
}

/** Deletes the objects, and the room if one is selected. */
export function removeSelection(grid: Grid, selection: Selection): Grid {
  if (isEmpty(selection)) return grid;
  const next = selection.roomId ? liftRoom(grid, selection.roomId) : grid;
  return { ...next, objects: next.objects.filter((o) => !selection.objectIds.includes(o.id)) };
}

/** Border of a set of squares, for the selection outline. */
export function outlineEdges(squares: string[]): string[] {
  const inside = new Set(squares);
  return squares.flatMap((square) => {
    const { row, column } = parseSquare(square);
    return [
      !inside.has(squareKey(row - 1, column)) && edgeKey(row, column, 'top'),
      !inside.has(squareKey(row + 1, column)) && edgeKey(row, column, 'bottom'),
      !inside.has(squareKey(row, column - 1)) && edgeKey(row, column, 'left'),
      !inside.has(squareKey(row, column + 1)) && edgeKey(row, column, 'right'),
    ].filter((edge) => edge !== false);
  });
}
