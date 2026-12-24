import { parseSquare, squareKey } from './geometry.ts';
import type { Grid } from './puzzle.ts';
import {
  addOpenings,
  addWalls,
  boardSquares,
  cutSquares,
  isInteriorEdge,
  isWallEdge,
  paintFloor,
  paintRoom,
  removeEdges,
  roomAt,
  type RoomContext,
} from './rooms.ts';

/** A position in square units from the board's top left corner. */
export interface Point {
  x: number;
  y: number;
}

export type DrawTool = 'wall' | 'erase' | 'brush' | 'rectangle';

/** What the wall pen puts down. Doors and windows go on walls that are already there. */
export type LineKind = 'wall' | 'light' | 'door' | 'window';
/** What the brush and the box fill with. */
export type FillKind = 'room' | 'floor' | 'cut';

export interface DrawOptions {
  line: LineKind;
  fill: FillKind;
  /** For the floor fill. Empty means the plain floor. */
  floor: string;
}

type Fill = { kind: 'room' } | { kind: 'floor'; floor: string } | { kind: 'cut'; cut: boolean };

/** One drag, from press to release. Nothing changes on the board until it is applied. */
export type Stroke =
  | { tool: 'wall'; type: 'wall' | 'light'; start: Point; at: Point; path: Point[] }
  | { tool: 'opening'; type: 'door' | 'window'; at: Point; edges: string[] }
  | { tool: 'erase'; at: Point; edges: string[] }
  | { tool: 'brush'; fill: Fill; at: Point; squares: string[] }
  | { tool: 'rectangle'; fill: Fill; start: Point; at: Point };

/** How far past a grid point the pointer goes before the wall takes that segment. */
const WALL_STEP = 0.6;
const EDGE_REACH = 0.35;
const SAMPLE = 0.1;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function squareAtPoint({ x, y }: Point, grid: Grid): string {
  return squareKey(
    clamp(Math.floor(y), 0, grid.rows - 1),
    clamp(Math.floor(x), 0, grid.columns - 1),
  );
}

/**
 * The grid line under a point: interior ones, unless `accept` says otherwise. `margin` ignores the
 * ends, where lines cross.
 */
export function edgeAtPoint(
  { x, y }: Point,
  grid: Grid,
  margin = 0,
  accept: (edge: string, onBoard: ReadonlySet<string>) => boolean = isInteriorEdge,
): string | undefined {
  const onBoard = new Set(boardSquares(grid));
  const row = Math.floor(y);
  const column = Math.floor(x);
  const candidates = [
    {
      edge: `h:${Math.round(y)}:${column}`,
      distance: Math.abs(y - Math.round(y)),
      along: x - column,
    },
    { edge: `v:${row}:${Math.round(x)}`, distance: Math.abs(x - Math.round(x)), along: y - row },
  ];
  return candidates
    .filter(
      ({ edge, distance, along }) =>
        distance <= EDGE_REACH && along >= margin && along <= 1 - margin && accept(edge, onBoard),
    )
    .sort((a, b) => a.distance - b.distance)[0]?.edge;
}

const DEFAULT_OPTIONS: DrawOptions = { line: 'wall', fill: 'room', floor: '' };

export function startStroke(
  tool: DrawTool,
  at: Point,
  grid: Grid,
  options = DEFAULT_OPTIONS,
): Stroke {
  const fill = (): Fill => {
    if (options.fill === 'floor') return { kind: 'floor', floor: options.floor };
    // Starting on a cut-away square puts squares back.
    if (options.fill === 'cut') {
      return { kind: 'cut', cut: !grid.missing.includes(squareAtPoint(at, grid)) };
    }
    return { kind: 'room' };
  };
  switch (tool) {
    case 'wall': {
      const type = options.line;
      if (type === 'door' || type === 'window') {
        return extendStroke({ tool: 'opening', type, at, edges: [] }, at, grid);
      }
      const corner = {
        x: clamp(Math.round(at.x), 0, grid.columns),
        y: clamp(Math.round(at.y), 0, grid.rows),
      };
      return { tool, type, start: at, at, path: [corner] };
    }
    case 'erase':
      return extendStroke({ tool, at, edges: [] }, at, grid);
    case 'brush':
      return { tool, fill: fill(), at, squares: [squareAtPoint(at, grid)] };
    case 'rectangle':
      return { tool, fill: fill(), start: at, at };
  }
}

/** Continues a stroke to a new pointer position, filling in anything a fast drag skipped. */
export function extendStroke(stroke: Stroke, to: Point, grid: Grid): Stroke {
  switch (stroke.tool) {
    case 'wall':
      return { ...stroke, at: to, path: followWall(stroke.path, to, grid) };
    case 'erase':
    case 'opening': {
      const edges = new Set(stroke.edges);
      const accept =
        stroke.tool === 'erase'
          ? (edge: string) => grid.edges[edge] !== undefined
          : (edge: string, onBoard: ReadonlySet<string>) => isWallEdge(edge, grid, onBoard);
      for (const point of pointsBetween(stroke.at, to)) {
        const edge = edgeAtPoint(point, grid, 0.2, accept);
        if (edge) edges.add(edge);
      }
      return { ...stroke, at: to, edges: [...edges] };
    }
    case 'brush': {
      const squares = new Set(stroke.squares);
      let last = parseSquare(squareAtPoint(stroke.at, grid));
      for (const point of pointsBetween(stroke.at, to)) {
        const next = parseSquare(squareAtPoint(point, grid));
        // Crossing a corner also takes the square beside it, so the room stays in one piece.
        if (next.row !== last.row && next.column !== last.column) {
          squares.add(squareKey(last.row, next.column));
        }
        squares.add(squareKey(next.row, next.column));
        last = next;
      }
      return { ...stroke, at: to, squares: [...squares] };
    }
    case 'rectangle':
      return { ...stroke, at: to };
  }
}

function pointsBetween(from: Point, to: Point): Point[] {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / SAMPLE));
  return Array.from({ length: steps }, (_, i) => ({
    x: from.x + ((to.x - from.x) * (i + 1)) / steps,
    y: from.y + ((to.y - from.y) * (i + 1)) / steps,
  }));
}

/** Walks grid point by grid point toward the pointer. Going straight back shortens the wall. */
function followWall(path: Point[], to: Point, grid: Grid): Point[] {
  const target = { x: clamp(to.x, 0, grid.columns), y: clamp(to.y, 0, grid.rows) };
  const next = [...path];
  for (;;) {
    const last = next[next.length - 1]!;
    const dx = target.x - last.x;
    const dy = target.y - last.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < WALL_STEP) return next;
    const step =
      Math.abs(dx) >= Math.abs(dy)
        ? { x: last.x + Math.sign(dx), y: last.y }
        : { x: last.x, y: last.y + Math.sign(dy) };
    const previous = next[next.length - 2];
    if (previous && previous.x === step.x && previous.y === step.y) next.pop();
    else next.push(step);
  }
}

function pathEdges(path: Point[]): string[] {
  return path.slice(1).map((to, i) => {
    const from = path[i]!;
    return from.y === to.y
      ? `h:${to.y}:${Math.min(from.x, to.x)}`
      : `v:${Math.min(from.y, to.y)}:${to.x}`;
  });
}

export function rectangleBounds(stroke: { start: Point; at: Point }, grid: Grid) {
  const a = parseSquare(squareAtPoint(stroke.start, grid));
  const b = parseSquare(squareAtPoint(stroke.at, grid));
  const top = Math.min(a.row, b.row);
  const left = Math.min(a.column, b.column);
  return {
    top,
    left,
    rows: Math.abs(a.row - b.row) + 1,
    columns: Math.abs(a.column - b.column) + 1,
  };
}

/**
 * The board after a stroke. Used for the live preview and, with `released`, for the final result.
 * It returns the same grid when nothing changes.
 */
export function applyStroke(
  grid: Grid,
  stroke: Stroke,
  context: RoomContext,
  released = false,
): Grid {
  switch (stroke.tool) {
    case 'wall': {
      const edges = pathEdges(stroke.path);
      // A press without a drag adds the one segment under the pointer.
      const tapped =
        released &&
        edges.length === 0 &&
        Math.hypot(stroke.at.x - stroke.start.x, stroke.at.y - stroke.start.y) < 0.2
          ? edgeAtPoint(stroke.start, grid)
          : undefined;
      return addWalls(grid, tapped ? [tapped] : edges, context, stroke.type);
    }
    case 'opening':
      return addOpenings(grid, stroke.edges, stroke.type);
    case 'erase':
      return removeEdges(grid, stroke.edges, context);
    case 'brush': {
      if (stroke.fill.kind !== 'room') return applyFill(grid, stroke.squares, stroke.fill, context);
      // Dragging out of a room grows it. A stroke that stays inside carves out a new room.
      const from = roomAt(grid, stroke.squares[0]!);
      const leaves = from && stroke.squares.some((square) => !from.squares.includes(square));
      return paintRoom(grid, stroke.squares, context, leaves ? from.id : undefined);
    }
    case 'rectangle': {
      const { top, left, rows, columns } = rectangleBounds(stroke, grid);
      const squares: string[] = [];
      for (let r = top; r < top + rows; r++) {
        for (let c = left; c < left + columns; c++) squares.push(squareKey(r, c));
      }
      return applyFill(grid, squares, stroke.fill, context);
    }
  }
}

function applyFill(grid: Grid, squares: string[], fill: Fill, context: RoomContext): Grid {
  switch (fill.kind) {
    case 'room':
      return paintRoom(grid, squares, context);
    case 'floor':
      return paintFloor(grid, squares, fill.floor || undefined);
    case 'cut':
      return cutSquares(grid, squares, fill.cut, context);
  }
}
