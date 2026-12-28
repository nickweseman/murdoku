import {
  edgeKey,
  MAX_SIDE,
  MIN_SIDE,
  parseSquare,
  squareKey,
  type EdgeKey,
  type Side,
} from './geometry.ts';
import { diff } from './history.ts';
import type { EdgeType, Grid, Room } from './puzzle.ts';

/**
 * Keeps walls (`edges`) and rooms (`squares`) in step.
 *
 * Any stored edge separates two squares. The outer border, and the border of a cut-away area, always
 * counts as a wall and is not stored.
 *
 * A closed area becomes a room by itself when it covers at most half of the board. A larger area
 * stays blank paper until the player claims it, so closing the first small room doesn't also turn
 * the whole rest of the board into one.
 *
 * A room can be several separate areas joined by the player. Each area is followed on its own through
 * a wall change, so joined areas stay joined, while a wall across one area still splits it.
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

/** One closed area of a room before a change, and the room it belongs to. */
interface Claimant {
  roomId: string;
  squares: string[];
}

function roomAreas(grid: Grid): Claimant[] {
  const ownerOf = new Map<string, string>();
  for (const room of grid.rooms) for (const square of room.squares) ownerOf.set(square, room.id);
  return findRegions(grid).flatMap((squares) => {
    const roomId = ownerOf.get(squares[0]!);
    return roomId ? [{ roomId, squares }] : [];
  });
}

/** The separate areas of one room. */
export const areasOfRoom = (grid: Grid, id: string): string[][] =>
  roomAreas(grid).flatMap((area) => (area.roomId === id ? [area.squares] : []));

/**
 * Rebuilds rooms after an edge change. Names and colors follow the largest overlap. `isPaper` picks
 * the areas with no room before that should stay blank.
 */
function reconcileRooms(
  grid: Grid,
  context: RoomContext,
  claimants: Claimant[],
  isPaper: (region: string[]) => boolean,
): Grid {
  const regions = findRegions(grid);
  const onBoard = new Set(regions.flat());
  const ownerOf = new Map<string, number>();
  claimants.forEach(({ squares }, index) => {
    for (const square of squares) ownerOf.set(square, index);
  });

  const claims: { region: number; claimant: number; overlap: number }[] = [];
  const blank = new Set<number>();
  regions.forEach((region, index) => {
    const overlaps = new Map<number, number>();
    const byRoom = new Map<string, number>();
    let unowned = 0;
    for (const square of region) {
      const owner = ownerOf.get(square);
      if (owner !== undefined) {
        overlaps.set(owner, (overlaps.get(owner) ?? 0) + 1);
        const { roomId } = claimants[owner]!;
        byRoom.set(roomId, (byRoom.get(roomId) ?? 0) + 1);
      } else unowned++;
    }
    if (region.length > onBoard.size / 2 && unowned > Math.max(0, ...byRoom.values())) {
      blank.add(index);
      return;
    }
    for (const [claimant, overlap] of overlaps) claims.push({ region: index, claimant, overlap });
  });

  claims.sort((a, b) => b.overlap - a.overlap);
  const regionsOfRoom = new Map<string, number[]>();
  const settled = new Set<number>();
  const claimed = new Set<number>();
  for (const { region, claimant } of claims) {
    if (claimed.has(region) || settled.has(claimant)) continue;
    const { roomId } = claimants[claimant]!;
    regionsOfRoom.set(roomId, [...(regionsOfRoom.get(roomId) ?? []), region]);
    settled.add(claimant);
    claimed.add(region);
  }

  const rooms: Room[] = [];
  for (const room of grid.rooms) {
    const own = regionsOfRoom.get(room.id);
    if (!own) continue;
    const squares = own.sort((a, b) => a - b).flatMap((index) => regions[index]!);
    rooms.push(sameSquares(room.squares, squares) ? room : { ...room, squares });
  }
  regions.forEach((squares, index) => {
    if (claimed.has(index) || blank.has(index)) return;
    if (!squares.some((square) => ownerOf.has(square)) && isPaper(squares)) return;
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

/** Blank areas that a change left as they were. Only drawing around paper makes a room of it. */
function sameAsBefore(grid: Grid) {
  const paper = openRegions(grid);
  return (region: string[]) => paper.some((before) => sameSquares(before, region));
}

const isOpening = (type: EdgeType | undefined) => type === 'door' || type === 'window';

/** Draws walls or light boundaries. A line drawn along a door or window leaves it in place. */
export function addWalls(
  grid: Grid,
  edges: Iterable<string>,
  context: RoomContext,
  type: 'wall' | 'light' = 'wall',
): Grid {
  const onBoard = new Set(boardSquares(grid));
  const added = [...new Set(edges)].filter(
    (edge) =>
      grid.edges[edge] !== type && !isOpening(grid.edges[edge]) && isInteriorEdge(edge, onBoard),
  );
  if (added.length === 0) return grid;
  const next = { ...grid.edges };
  for (const edge of added) next[edge] = type;
  return reconcileRooms({ ...grid, edges: next }, context, roomAreas(grid), sameAsBefore(grid));
}

/** Whether an edge has the board on at least one side, so it can hold a door or window. */
export function isWallEdge(edge: string, grid: Grid, onBoard: ReadonlySet<string>): boolean {
  if (isInteriorEdge(edge, onBoard)) return grid.edges[edge] !== undefined;
  return edgeSquares(edge).some((square) => onBoard.has(square));
}

/** The squares above and below, or left and right of an edge. Either may be off the board. */
export function edgeSquares(edge: string): [string, string] {
  const [axis, r, c] = edge.split(':');
  const row = Number(r);
  const column = Number(c);
  return [
    axis === 'h' ? squareKey(row - 1, column) : squareKey(row, column - 1),
    squareKey(row, column),
  ];
}

/** Puts doors or windows on existing walls, including the outer border. */
export function addOpenings(grid: Grid, edges: Iterable<string>, type: 'door' | 'window'): Grid {
  const onBoard = new Set(boardSquares(grid));
  const added = [...edges].filter(
    (edge) => grid.edges[edge] !== type && isWallEdge(edge, grid, onBoard),
  );
  if (added.length === 0) return grid;
  const next = { ...grid.edges };
  for (const edge of added) next[edge] = type;
  return { ...grid, edges: next };
}

/** Erases walls. A door or window goes first, leaving its wall for a second pass. */
export function removeEdges(grid: Grid, edges: Iterable<string>, context: RoomContext): Grid {
  const removed = [...edges].filter((edge) => grid.edges[edge]);
  if (removed.length === 0) return grid;
  const onBoard = new Set(boardSquares(grid));
  const next = { ...grid.edges };
  for (const edge of removed) {
    if (isOpening(next[edge]) && isInteriorEdge(edge, onBoard)) next[edge] = 'wall';
    else delete next[edge];
  }
  return reconcileRooms({ ...grid, edges: next }, context, roomAreas(grid), sameAsBefore(grid));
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
  const next = { ...grid, edges, rooms: [...others, room] };
  return reconcileRooms(
    next,
    context,
    [...remainingAreas(grid, area, grown?.id), ...ownAreas(next, room)],
    sameAsBefore(grid),
  );
}

/** Areas of the other rooms after `taken` squares went to one room. */
const remainingAreas = (grid: Grid, taken: ReadonlySet<string>, exceptId?: string): Claimant[] =>
  roomAreas(grid)
    .filter((area) => area.roomId !== exceptId)
    .map((area) => ({ ...area, squares: area.squares.filter((square) => !taken.has(square)) }))
    .filter((area) => area.squares.length > 0);

/** The closed areas a room covers now. */
function ownAreas(grid: Grid, room: Room): Claimant[] {
  const own = new Set(room.squares);
  return findRegions(grid)
    .filter((region) => own.has(region[0]!))
    .map((squares) => ({ roomId: room.id, squares }));
}

/** Turns a large blank area into a room, for boards where one room covers more than half. */
export function claimRegion(grid: Grid, squares: string[], id: string): Grid {
  const tint = pickTint(squares, grid.rooms, new Set(boardSquares(grid)));
  return { ...grid, rooms: [...grid.rooms, { id, name: '', tint, squares }] };
}

export function renameRoom(grid: Grid, id: string, name: string): Grid {
  return changeRoom(grid, id, { name: name.trim().slice(0, 80) });
}

/** Changes a room's name, type, color or label place. An empty type or label is removed. */
export function changeRoom(
  grid: Grid,
  id: string,
  fields: Partial<Pick<Room, 'name' | 'type' | 'tint' | 'label' | 'labelLook'>>,
): Grid {
  const room = grid.rooms.find((r) => r.id === id);
  if (!room) return grid;
  const next = { ...room, ...fields };
  if (!next.type) delete next.type;
  if (!next.label) delete next.label;
  const { font, size } = next.labelLook ?? {};
  if (font || size) next.labelLook = { ...(font && { font }), ...(size && { size }) };
  else delete next.labelLook;
  if (diff(room, next).length === 0) return grid;
  return { ...grid, rooms: grid.rooms.map((r) => (r === room ? next : r)) };
}

/** Joins the closed area around a square to a room, without removing the walls between them. */
export function joinArea(grid: Grid, id: string, square: string): Grid {
  const region = findRegions(grid).find((squares) => squares.includes(square));
  const room = grid.rooms.find((r) => r.id === id);
  if (!region || !room || room.squares.includes(square)) return grid;
  const area = new Set(region);
  const rooms = grid.rooms.flatMap((r) => {
    if (r === room) return [{ ...r, squares: [...r.squares, ...region] }];
    if (!r.squares.some((s) => area.has(s))) return [r];
    const squares = r.squares.filter((s) => !area.has(s));
    return squares.length > 0 ? [{ ...r, squares }] : [];
  });
  return { ...grid, rooms };
}

/** Undoes joining: the largest area stays, and the others become rooms with the same name. */
export function separateAreas(grid: Grid, id: string, newId: () => string): Grid {
  const room = grid.rooms.find((r) => r.id === id);
  const areas = areasOfRoom(grid, id).sort((a, b) => b.length - a.length);
  if (!room || areas.length < 2) return grid;
  const { label: _, ...rest } = room;
  const parts = areas.map((squares, i) =>
    i === 0 ? { ...room, squares } : { ...rest, id: newId(), squares },
  );
  return { ...grid, rooms: grid.rooms.flatMap((r) => (r === room ? parts : [r])) };
}

// --- Floors ---------------------------------------------------------------------------------------

/** Paints a floor texture. Without one, the squares go back to the plain floor. */
export function paintFloor(grid: Grid, squares: Iterable<string>, floor: string | undefined): Grid {
  const missing = new Set(grid.missing);
  const changed = [...squares].filter((s) => !missing.has(s) && grid.floors[s] !== floor);
  if (changed.length === 0) return grid;
  const floors = { ...grid.floors };
  for (const square of changed) {
    if (floor) floors[square] = floor;
    else delete floors[square];
  }
  return { ...grid, floors };
}

// --- Board shape ----------------------------------------------------------------------------------

/**
 * Gives the board a new shape, moving everything by `dr` rows and `dc` columns. Objects that would
 * lose a square go. A room that touched the old border keeps its wall there.
 */
function reshape(
  grid: Grid,
  shape: { rows: number; columns: number; missing: string[] },
  dr: number,
  dc: number,
  context: RoomContext,
): Grid {
  const move = (square: string) => {
    const { row, column } = parseSquare(square);
    return squareKey(row + dr, column + dc) as string;
  };
  const before = boardSquares(grid);
  const wasOnBoard = new Set(before.map(move));
  const next: Grid = { ...grid, ...shape };
  const onBoard = new Set(boardSquares(next));
  const kept = (squares: string[]) => squares.map(move).filter((square) => onBoard.has(square));

  const roomSquares = new Set(grid.rooms.flatMap((room) => room.squares.map(move)));
  const oldEdges = new Map(
    Object.entries(grid.edges).map(([edge, type]) => {
      const [axis, r, c] = edge.split(':');
      return [`${axis}:${Number(r) + dr}:${Number(c) + dc}`, type];
    }),
  );
  next.edges = {};
  for (const square of onBoard) {
    for (const { edge, square: other } of neighbors(square, onBoard)) {
      const type = oldEdges.get(edge);
      if (!other) {
        if (isOpening(type)) next.edges[edge] = type!;
      } else if (type) {
        next.edges[edge] = type;
      } else if (wasOnBoard.has(square) !== wasOnBoard.has(other)) {
        // This was the border of the board, which is a wall even though it isn't stored.
        if (roomSquares.has(square) || roomSquares.has(other)) next.edges[edge] = 'wall';
      }
    }
  }
  next.floors = Object.fromEntries(
    Object.entries(grid.floors)
      .map(([square, floor]) => [move(square), floor] as const)
      .filter(([square]) => onBoard.has(square)),
  );
  next.objects = grid.objects
    .map((object) => (dr || dc ? { ...object, squares: object.squares.map(move) } : object))
    .filter((object) => object.squares.every((square) => onBoard.has(square)));
  next.rooms = grid.rooms
    .map((room) => ({
      ...room,
      squares: kept(room.squares),
      ...(room.label ? { label: { x: room.label.x + dc, y: room.label.y + dr } } : {}),
    }))
    .filter((room) => room.squares.length > 0);
  if (dr || dc) {
    const { row, column } = grid.origin ?? { row: 0, column: 0 };
    next.origin = { row: row + dr, column: column + dc };
  }
  const areas = roomAreas(grid)
    .map((area) => ({ ...area, squares: kept(area.squares) }))
    .filter((area) => area.squares.length > 0);
  return reconcileRooms(next, context, areas, () => true);
}

/** Cuts squares away from the board, or puts them back. */
export function cutSquares(
  grid: Grid,
  squares: Iterable<string>,
  cut: boolean,
  context: RoomContext,
): Grid {
  const missing = new Set(grid.missing);
  const before = missing.size;
  for (const square of squares) {
    if (cut) missing.add(square);
    else missing.delete(square);
  }
  // At least one square has to be left.
  if (missing.size === before || missing.size >= grid.rows * grid.columns) return grid;
  const { rows, columns } = grid;
  return reshape(grid, { rows, columns, missing: [...missing] }, 0, 0, context);
}

/** How far a side can move out (positive) or in (negative). */
export function clampResize(grid: Grid, side: Side, amount: number): number {
  const length = side === 'top' || side === 'bottom' ? grid.rows : grid.columns;
  return Math.max(MIN_SIDE - length, Math.min(MAX_SIDE - length, Math.round(amount)));
}

/** Adds rows or columns on one side, or takes them away. */
export function resizeBoard(grid: Grid, side: Side, amount: number, context: RoomContext): Grid {
  const by = clampResize(grid, side, amount);
  if (by === 0) return grid;
  const vertical = side === 'top' || side === 'bottom';
  const rows = grid.rows + (vertical ? by : 0);
  const columns = grid.columns + (vertical ? 0 : by);
  const dr = side === 'top' ? by : 0;
  const dc = side === 'left' ? by : 0;
  const missing = grid.missing
    .map(parseSquare)
    .map(({ row, column }) => ({ row: row + dr, column: column + dc }))
    .filter(({ row, column }) => row >= 0 && column >= 0 && row < rows && column < columns)
    .map(({ row, column }) => squareKey(row, column));
  if (missing.length >= rows * columns) return grid;
  return reshape(grid, { rows, columns, missing }, dr, dc, context);
}

// --- Moving a room --------------------------------------------------------------------------------

/** A room picked up with everything that belongs to its squares. */
export interface RoomPiece {
  room: Room;
  /** By the squares' new places. */
  floors: Record<string, string>;
  edges: { square: string; side: Side; type: EdgeType }[];
}

const MIRROR: Record<Side, Side> = { top: 'top', bottom: 'bottom', left: 'right', right: 'left' };

/** Describes a room as it would be with each square at `place(square)`. */
export function pickUpRoom(
  grid: Grid,
  room: Room,
  place: (square: string) => string,
  mirrored = false,
): RoomPiece {
  const floors: Record<string, string> = {};
  const edges: RoomPiece['edges'] = [];
  for (const square of room.squares) {
    const target = place(square);
    if (grid.floors[square]) floors[target] = grid.floors[square];
    for (const { side } of SIDES) {
      const { row, column } = parseSquare(square);
      const type = grid.edges[edgeKey(row, column, side)];
      if (type) edges.push({ square: target, side: mirrored ? MIRROR[side] : side, type });
    }
  }
  // A dragged label goes back to its automatic place, because it may no longer be inside.
  const { label: _, ...rest } = room;
  return { room: { ...rest, squares: room.squares.map(place) }, floors, edges };
}

/** Takes a room off the board, leaving blank paper. Walls shared with other rooms stay. */
export function liftRoom(grid: Grid, id: string): Grid {
  const room = grid.rooms.find((r) => r.id === id);
  if (!room) return grid;
  const own = new Set(room.squares);
  const others = new Set(grid.rooms.filter((r) => r !== room).flatMap((r) => r.squares));
  const edges = Object.fromEntries(
    Object.entries(grid.edges).filter(([edge]) => {
      const sides = edgeSquares(edge);
      return !sides.some((s) => own.has(s)) || sides.some((s) => others.has(s));
    }),
  );
  const floors = Object.fromEntries(
    Object.entries(grid.floors).filter(([square]) => !own.has(square)),
  );
  return { ...grid, edges, floors, rooms: grid.rooms.filter((r) => r !== room) };
}

/** Sets a picked-up room down, taking its squares from whatever is there. */
export function placeRoom(grid: Grid, piece: RoomPiece, context: RoomContext): Grid {
  const onBoard = new Set(boardSquares(grid));
  const { room } = piece;
  if (!room.squares.every((square) => onBoard.has(square))) return grid;
  const area = new Set(room.squares);
  const edges = { ...grid.edges };
  for (const square of area) {
    for (const next of neighbors(square, onBoard)) {
      if (!next.square) continue;
      if (area.has(next.square)) delete edges[next.edge];
      else edges[next.edge] ??= 'wall';
    }
  }
  for (const { square, side, type } of piece.edges) {
    const { row, column } = parseSquare(square);
    const edge = edgeKey(row, column, side);
    if (isInteriorEdge(edge, onBoard) || isOpening(type)) edges[edge] = type;
  }
  const floors = { ...grid.floors };
  for (const square of area) delete floors[square];
  const next: Grid = {
    ...grid,
    edges,
    floors: { ...floors, ...piece.floors },
    rooms: [
      ...grid.rooms
        .map((r) => ({ ...r, squares: r.squares.filter((square) => !area.has(square)) }))
        .filter((r) => r.squares.length > 0),
      room,
    ],
  };
  const areas = [...remainingAreas(grid, area), ...ownAreas(next, room)];
  return reconcileRooms(next, context, areas, () => true);
}
