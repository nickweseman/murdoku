import { edgeKey, parseSquare, squareKey, type EdgeKey, type Side } from './geometry.ts';
import type { Grid, Room } from './puzzle.ts';

/**
 * Keeps walls (`edges`) and rooms (`squares`) in step.
 *
 * Any stored edge separates two squares. The outer border, and the border of a cut-away area, always
 * counts as a wall and is not stored.
 *
 * A closed area becomes a room by itself when it covers at most half of the board. A larger area
 * stays blank paper until the player claims it, so closing the first small room doesn't also turn
 * the whole rest of the board into one.
 */
export interface RoomContext {
  newId: () => string;
  /** Rooms from earlier steps, newest first. An area that closes again gets its old name back. */
  remembered: Room[];
}

export const ROOM_TINTS = [
  '#f3d9a4',
  '#bfdcc4',
  '#c3d6ee',
  '#efc4bd',
  '#d9cbea',
  '#e6e2a6',
  '#b9dfe0',
  '#efcfe0',
  '#dccbb5',
  '#cfd6d9',
];

const SIDES: { side: Side; dr: number; dc: number }[] = [
  { side: 'top', dr: -1, dc: 0 },
  { side: 'right', dr: 0, dc: 1 },
  { side: 'bottom', dr: 1, dc: 0 },
  { side: 'left', dr: 0, dc: -1 },
];

export interface Neighbor {
  side: Side;
  edge: EdgeKey;
  /** Missing when the board ends here. */
  square?: string;
}

/** Every square that exists, row by row. */
export function boardSquares(grid: Grid): string[] {
  const missing = new Set(grid.missing);
  const squares: string[] = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      const key = squareKey(row, column);
      if (!missing.has(key)) squares.push(key);
    }
  }
  return squares;
}

export function neighbors(square: string, onBoard: ReadonlySet<string>): Neighbor[] {
  const { row, column } = parseSquare(square);
  return SIDES.map(({ side, dr, dc }) => {
    const other = squareKey(row + dr, column + dc);
    const edge = edgeKey(row, column, side);
    return onBoard.has(other) ? { side, edge, square: other } : { side, edge };
  });
}

export function isInteriorEdge(edge: string, onBoard: ReadonlySet<string>): boolean {
  const [axis, r, c] = edge.split(':');
  const row = Number(r);
  const column = Number(c);
  const before = axis === 'h' ? squareKey(row - 1, column) : squareKey(row, column - 1);
  return onBoard.has(before) && onBoard.has(squareKey(row, column));
}

/** Areas closed off by edges, each listed row by row. */
export function findRegions(grid: Grid): string[][] {
  const all = boardSquares(grid);
  const onBoard = new Set(all);
  const regionOf = new Map<string, number>();
  let count = 0;
  for (const start of all) {
    if (regionOf.has(start)) continue;
    const queue = [start];
    regionOf.set(start, count);
    for (let square = queue.pop(); square !== undefined; square = queue.pop()) {
      for (const next of neighbors(square, onBoard)) {
        if (!next.square || grid.edges[next.edge] || regionOf.has(next.square)) continue;
        regionOf.set(next.square, count);
        queue.push(next.square);
      }
    }
    count++;
  }
  const regions: string[][] = Array.from({ length: count }, () => []);
  for (const square of all) regions[regionOf.get(square)!]!.push(square);
  return regions;
}

export function roomAt(grid: Grid, square: string): Room | undefined {
  return grid.rooms.find((room) => room.squares.includes(square));
}

/** Closed areas that aren't rooms yet. */
export function openRegions(grid: Grid): string[][] {
  const taken = new Set(grid.rooms.flatMap((room) => room.squares));
  return findRegions(grid).filter((region) => !taken.has(region[0]!));
}

const sameSquares = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((square) => set.has(square));
};

function pickTint(squares: string[], rooms: Room[], onBoard: ReadonlySet<string>): string {
  const around = new Set(
    squares.flatMap((square) => neighbors(square, onBoard).map((next) => next.square)),
  );
  const nearby = new Set(
    rooms.filter((room) => room.squares.some((s) => around.has(s))).map((room) => room.tint),
  );
  const uses = (tint: string) =>
    rooms.filter((room) => room.tint === tint).length + (nearby.has(tint) ? 100 : 0);
  return ROOM_TINTS.reduce((best, tint) => (uses(tint) < uses(best) ? tint : best));
}

/** Rebuilds rooms after an edge change. Names and colors follow the largest overlap. */
export function reconcileRooms(grid: Grid, context: RoomContext): Grid {
  const regions = findRegions(grid);
  const onBoard = new Set(regions.flat());
  const ownerOf = new Map<string, string>();
  for (const room of grid.rooms) for (const square of room.squares) ownerOf.set(square, room.id);

  const claims: { region: number; roomId: string; overlap: number }[] = [];
  const blank = new Set<number>();
  regions.forEach((region, index) => {
    const overlaps = new Map<string, number>();
    let unowned = 0;
    for (const square of region) {
      const owner = ownerOf.get(square);
      if (owner) overlaps.set(owner, (overlaps.get(owner) ?? 0) + 1);
      else unowned++;
    }
    if (region.length > onBoard.size / 2 && unowned > Math.max(0, ...overlaps.values())) {
      blank.add(index);
      return;
    }
    for (const [roomId, overlap] of overlaps) claims.push({ region: index, roomId, overlap });
  });

  claims.sort((a, b) => b.overlap - a.overlap);
  const regionOfRoom = new Map<string, number>();
  const claimed = new Set<number>();
  for (const { region, roomId } of claims) {
    if (claimed.has(region) || regionOfRoom.has(roomId)) continue;
    regionOfRoom.set(roomId, region);
    claimed.add(region);
  }

  const rooms: Room[] = [];
  for (const room of grid.rooms) {
    const index = regionOfRoom.get(room.id);
    if (index === undefined) continue;
    const squares = regions[index]!;
    rooms.push(sameSquares(room.squares, squares) ? room : { ...room, squares });
  }
  regions.forEach((squares, index) => {
    if (claimed.has(index) || blank.has(index)) return;
    const before = context.remembered.find(
      (room) => sameSquares(room.squares, squares) && !rooms.some((r) => r.id === room.id),
    );
    rooms.push(
      before ?? {
        id: context.newId(),
        name: '',
        tint: pickTint(squares, rooms, onBoard),
        squares,
      },
    );
  });

  const unchanged =
    rooms.length === grid.rooms.length && rooms.every((room, i) => room === grid.rooms[i]);
  return unchanged ? grid : { ...grid, rooms };
}

export function addWalls(grid: Grid, edges: Iterable<string>, context: RoomContext): Grid {
  const onBoard = new Set(boardSquares(grid));
  const added = [...new Set(edges)].filter(
    (edge) => !grid.edges[edge] && isInteriorEdge(edge, onBoard),
  );
  if (added.length === 0) return grid;
  const next = { ...grid.edges };
  for (const edge of added) next[edge] = 'wall';
  return reconcileRooms({ ...grid, edges: next }, context);
}

export function removeEdges(grid: Grid, edges: Iterable<string>, context: RoomContext): Grid {
  const removed = [...edges].filter((edge) => grid.edges[edge]);
  if (removed.length === 0) return grid;
  const next = { ...grid.edges };
  for (const edge of removed) delete next[edge];
  return reconcileRooms({ ...grid, edges: next }, context);
}

/**
 * Paints squares as one room and draws the walls around it. With `growId` the squares join that
 * room; otherwise they become a new one, taken from whatever was there.
 */
export function paintRoom(
  grid: Grid,
  squares: Iterable<string>,
  context: RoomContext,
  growId?: string,
): Grid {
  const onBoard = new Set(boardSquares(grid));
  const painted = new Set([...squares].filter((square) => onBoard.has(square)));
  if (painted.size === 0) return grid;
  const grown = grid.rooms.find((room) => room.id === growId);
  const area = new Set([...painted, ...(grown?.squares ?? [])]);
  // Painting exactly over a room would only throw away its name.
  if (grid.rooms.some((room) => sameSquares(room.squares, [...area]))) return grid;

  const edges = { ...grid.edges };
  for (const square of area) {
    for (const next of neighbors(square, onBoard)) {
      if (!next.square) continue;
      if (!area.has(next.square)) edges[next.edge] ??= 'wall';
      else if (painted.has(square) || painted.has(next.square)) delete edges[next.edge];
    }
  }

  const others = grid.rooms
    .filter((room) => room !== grown)
    .map((room) =>
      room.squares.some((square) => area.has(square))
        ? { ...room, squares: room.squares.filter((square) => !area.has(square)) }
        : room,
    )
    .filter((room) => room.squares.length > 0);
  const areaSquares = [...area];
  const room: Room = grown
    ? { ...grown, squares: areaSquares }
    : {
        id: context.newId(),
        name: '',
        tint: pickTint(areaSquares, others, onBoard),
        squares: areaSquares,
      };
  return reconcileRooms({ ...grid, edges, rooms: [...others, room] }, context);
}

/** Turns a large blank area into a room, for boards where one room covers more than half. */
export function claimRegion(grid: Grid, squares: string[], id: string): Grid {
  const tint = pickTint(squares, grid.rooms, new Set(boardSquares(grid)));
  return { ...grid, rooms: [...grid.rooms, { id, name: '', tint, squares }] };
}

export function renameRoom(grid: Grid, id: string, name: string): Grid {
  const clean = name.trim().slice(0, 80);
  if (grid.rooms.find((room) => room.id === id)?.name === clean) return grid;
  return {
    ...grid,
    rooms: grid.rooms.map((room) => (room.id === id ? { ...room, name: clean } : room)),
  };
}
