import { parseSquare, squareKey } from './geometry.ts';
import type { BoardObject, Grid } from './puzzle.ts';
import type { Point } from './strokes.ts';

export interface ObjectType {
  id: string;
  name: string;
  /** Size in squares before rotation. */
  width: number;
  height: number;
  canBeOccupied: boolean;
  /** Flat things, such as rugs, stay under everything else. */
  flat?: boolean;
}

/**
 * The Phase 1 starter set. Occupancy follows the official legend for chair, bed, car, television,
 * shelf, box, table and shrub. The legend doesn't cover sofa, rug, stove and lamp.
 */
export const OBJECT_TYPES: ObjectType[] = [
  { id: 'chair', name: 'Chair', width: 1, height: 1, canBeOccupied: true },
  { id: 'table', name: 'Table', width: 1, height: 1, canBeOccupied: false },
  { id: 'bed', name: 'Bed', width: 1, height: 2, canBeOccupied: true },
  { id: 'sofa', name: 'Sofa', width: 2, height: 1, canBeOccupied: true },
  { id: 'television', name: 'Television', width: 1, height: 1, canBeOccupied: false },
  { id: 'shelf', name: 'Shelf', width: 1, height: 1, canBeOccupied: false },
  { id: 'box', name: 'Box', width: 1, height: 1, canBeOccupied: false },
  { id: 'shrub', name: 'Shrub', width: 1, height: 1, canBeOccupied: false },
  { id: 'rug', name: 'Rug', width: 2, height: 2, canBeOccupied: true, flat: true },
  { id: 'stove', name: 'Stove', width: 1, height: 1, canBeOccupied: false },
  { id: 'lamp', name: 'Lamp', width: 1, height: 1, canBeOccupied: false },
  { id: 'car', name: 'Car', width: 2, height: 1, canBeOccupied: true },
];

export function objectType(id: string): ObjectType {
  return (
    OBJECT_TYPES.find((type) => type.id === id) ?? {
      id,
      name: 'Object',
      width: 1,
      height: 1,
      canBeOccupied: false,
    }
  );
}

export function objectBounds(object: BoardObject) {
  const squares = object.squares.map(parseSquare);
  const top = Math.min(...squares.map((s) => s.row));
  const left = Math.min(...squares.map((s) => s.column));
  return {
    top,
    left,
    height: Math.max(...squares.map((s) => s.row)) - top + 1,
    width: Math.max(...squares.map((s) => s.column)) - left + 1,
  };
}

export function isOccupiable(object: BoardObject): boolean {
  return object.canBeOccupied ?? objectType(object.type).canBeOccupied;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Squares for a box, pushed back inside the board if part of it would hang off. */
function boxSquares(top: number, left: number, width: number, height: number, grid: Grid) {
  const r0 = clamp(top, 0, grid.rows - height);
  const c0 = clamp(left, 0, grid.columns - width);
  const squares: string[] = [];
  for (let r = r0; r < r0 + height; r++) {
    for (let c = c0; c < c0 + width; c++) squares.push(squareKey(r, c));
  }
  return squares;
}

/** Where a new object lands when its middle is at `center`. Nothing when that is off the board. */
export function dropSquares(typeId: string, center: Point, grid: Grid): string[] | undefined {
  const { x, y } = center;
  if (x < 0 || y < 0 || x > grid.columns || y > grid.rows) return undefined;
  const { width, height } = objectType(typeId);
  return boxSquares(Math.round(y - height / 2), Math.round(x - width / 2), width, height, grid);
}

const covers = (object: BoardObject, squares: string[]) =>
  object.squares.length === squares.length && squares.every((s) => object.squares.includes(s));

export function addObject(grid: Grid, typeId: string, squares: string[], id: string): Grid {
  // Tapping the same spot twice while stamping shouldn't hide a second copy under the first.
  if (grid.objects.some((o) => o.type === typeId && covers(o, squares))) return grid;
  const object: BoardObject = {
    id,
    type: typeId,
    squares,
    rotation: 0,
    flipped: false,
    layer: objectType(typeId).flat ? 0 : 1,
  };
  return { ...grid, objects: [...grid.objects, object] };
}

/** Bottom to top. */
export function stackedObjects(grid: Grid): BoardObject[] {
  return [...grid.objects].sort((a, b) => a.layer - b.layer);
}

export function objectAt(grid: Grid, square: string): BoardObject | undefined {
  return stackedObjects(grid)
    .reverse()
    .find((object) => object.squares.includes(square));
}

function change(grid: Grid, id: string, update: (object: BoardObject) => BoardObject): Grid {
  let changed = false;
  const objects = grid.objects.map((object) => {
    if (object.id !== id) return object;
    const next = update(object);
    changed ||= next !== object;
    return next;
  });
  return changed ? { ...grid, objects } : grid;
}

/** Squares after moving an object's top left corner. */
export function movedSquares(object: BoardObject, top: number, left: number, grid: Grid) {
  const box = objectBounds(object);
  const dr = clamp(top, 0, grid.rows - box.height) - box.top;
  const dc = clamp(left, 0, grid.columns - box.width) - box.left;
  return object.squares.map((key) => {
    const { row, column } = parseSquare(key);
    return squareKey(row + dr, column + dc) as string;
  });
}

export function moveObject(grid: Grid, id: string, top: number, left: number): Grid {
  return change(grid, id, (object) => {
    const squares = movedSquares(object, top, left, grid);
    return covers(object, squares) ? object : { ...object, squares };
  });
}

/** A quarter turn clockwise. */
export function rotateObject(grid: Grid, id: string): Grid {
  return change(grid, id, (object) => {
    const { top, left, width, height } = objectBounds(object);
    // Turn each square inside the box, so shapes that aren't rectangles turn correctly too.
    const r0 = clamp(top, 0, grid.rows - width);
    const c0 = clamp(left, 0, grid.columns - height);
    return {
      ...object,
      rotation: ((object.rotation + 90) % 360) as BoardObject['rotation'],
      squares: object.squares.map((key) => {
        const { row, column } = parseSquare(key);
        return squareKey(r0 + (column - left), c0 + (height - 1 - (row - top)));
      }),
    };
  });
}

/** Mirrors left to right as seen on the board, whichever way the object is turned. */
export function flipObject(grid: Grid, id: string): Grid {
  return change(grid, id, (object) => {
    const { left, width } = objectBounds(object);
    return {
      ...object,
      flipped: !object.flipped,
      rotation: ((360 - object.rotation) % 360) as BoardObject['rotation'],
      squares: object.squares.map((key) => {
        const { row, column } = parseSquare(key);
        return squareKey(row, left + (width - 1 - (column - left)));
      }),
    };
  });
}

export function toggleOccupiable(grid: Grid, id: string): Grid {
  return change(grid, id, (object) => ({ ...object, canBeOccupied: !isOccupiable(object) }));
}

export function removeObject(grid: Grid, id: string): Grid {
  return { ...grid, objects: grid.objects.filter((object) => object.id !== id) };
}

/** Puts a copy in the nearest spot with no other object. On a full board, it goes on top. */
export function duplicateObject(grid: Grid, id: string, newId: string): Grid {
  const object = grid.objects.find((o) => o.id === id);
  if (!object) return grid;
  const box = objectBounds(object);
  const taken = new Set(
    grid.objects.filter((o) => o.layer >= object.layer).flatMap((o) => o.squares),
  );
  const missing = new Set(grid.missing);
  let best: { squares: string[]; distance: number } | undefined;
  for (let top = 0; top <= grid.rows - box.height; top++) {
    for (let left = 0; left <= grid.columns - box.width; left++) {
      const squares = movedSquares(object, top, left, grid);
      if (squares.some((s) => taken.has(s) || missing.has(s))) continue;
      const distance = Math.hypot(top - box.top, left - box.left);
      if (!best || distance < best.distance) best = { squares, distance };
    }
  }
  const copy = { ...object, id: newId, squares: best?.squares ?? object.squares };
  return { ...grid, objects: [...grid.objects, copy] };
}
