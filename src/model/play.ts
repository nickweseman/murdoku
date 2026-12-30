import type { BoardState, MarkStyle, RuleTarget, SquareMarks, Symbol } from './attempt.ts';
import { clueSegments } from './clueWords.ts';
import { parseSquare, squareKey } from './geometry.ts';
import { isOccupiable, objectType } from './objects.ts';
import type { Grid, Person, Puzzle } from './puzzle.ts';
import { boardSquares, roomAt } from './rooms.ts';

/**
 * What the player does on the board. Every function changes only the squares it is given: nothing here
 * checks a mark or draws a conclusion from one. Only `crossLines` puts down marks nobody drew, and only
 * for a player who chose that in Settings.
 */

const originOf = (grid: Grid) => grid.origin ?? { row: 0, column: 0 };

/** A square on the grid as it is now, to the key its marks are kept under. */
export function markKey(grid: Grid, square: string): string {
  const { row, column } = parseSquare(square);
  const origin = originOf(grid);
  return `${row - origin.row},${column - origin.column}`;
}

/** The other way. The result can lie outside the grid when a row or column was removed. */
export function gridSquare(grid: Grid, key: string): string {
  const [row, column] = key.split(',').map(Number) as [number, number];
  const origin = originOf(grid);
  return `${row + origin.row},${column + origin.column}`;
}

/** Names of the things that keep people off their squares, by square. */
export function blockedSquares(grid: Grid): Map<string, string> {
  const blocked = new Map<string, string>();
  for (const object of grid.objects) {
    if (isOccupiable(object)) continue;
    for (const square of object.squares) blocked.set(square, objectType(object.type).name);
  }
  return blocked;
}

/** Squares a person could stand on. */
export function openSquares(grid: Grid): Set<string> {
  const blocked = blockedSquares(grid);
  return new Set(boardSquares(grid).filter((square) => !blocked.has(square)));
}

export const marksAt = (
  board: Pick<BoardState, 'marks'>,
  grid: Grid,
  square: string,
): SquareMarks | undefined => board.marks[grid.id]?.[markKey(grid, square)];

/** Squares with something on them, where an X is drawn lighter so it can still be seen. */
export const furnishedSquares = (grid: Grid): Set<string> =>
  new Set(grid.objects.flatMap((object) => object.squares));

/** The marks to draw. Only an X can be on an object that keeps people off. */
export function shownMarks(
  board: Pick<BoardState, 'marks'>,
  grid: Grid,
): { square: string; marks: SquareMarks }[] {
  const open = openSquares(grid);
  return [...open, ...blockedSquares(grid).keys()].flatMap((square) => {
    const marks = marksAt(board, grid, square);
    if (!marks) return [];
    if (open.has(square)) return [{ square, marks }];
    // Anything else was there before the object.
    return marks.x ? [{ square, marks: { ...marks, symbols: [] } }] : [];
  });
}

export function placedAt(board: BoardState, grid: Grid, square: string): string | undefined {
  const key = markKey(grid, square);
  return Object.entries(board.placements).find(
    ([, place]) => place.gridId === grid.id && place.square === key,
  )?.[0];
}

/**
 * The board without people who were deleted from the case. They don't show, so they mustn't shade a
 * line or hold a square either.
 */
export function withoutAbsent(puzzle: Puzzle, board: BoardState): BoardState {
  const here = new Set(puzzle.people.map((person) => person.id));
  const entries = Object.entries(board.placements);
  const present = entries.filter(([id]) => here.has(id));
  return present.length === entries.length
    ? board
    : { ...board, placements: Object.fromEntries(present) };
}

/** Makes a change on the board without them, and keeps their places, because undo can bring them back. */
export function changePresent(
  puzzle: Puzzle,
  board: BoardState,
  change: (board: BoardState) => BoardState,
): BoardState {
  const shown = withoutAbsent(puzzle, board);
  const next = change(shown);
  if (shown === board) return next;
  if (next === shown) return board;
  const absent = Object.entries(board.placements).filter(([id]) => !(id in shown.placements));
  return { ...next, placements: { ...Object.fromEntries(absent), ...next.placements } };
}

// --- Strokes --------------------------------------------------------------------------------------

export type MarkTool = 'mark' | 'strike' | 'x' | 'erase' | 'symbol';

/** What one stroke does to every square it touches. */
export type MarkAction =
  | { tool: 'mark'; ownerId: string; on: boolean; /** Also undo strikes. */ restore: boolean }
  | { tool: 'strike'; ownerId: string; on: boolean }
  | { tool: 'x'; on: boolean }
  | { tool: 'symbol'; symbol: Symbol; on: boolean }
  /** Without an owner it clears everything the player put on the square. */
  | { tool: 'erase'; ownerId?: string };

/** Squares a tool can do something on. */
const markable = (grid: Grid, tool: MarkTool) =>
  tool === 'x' ? new Set(boardSquares(grid)) : openSquares(grid);

/** Decided by the first square touched. Undefined while nothing there says what to do. */
export function startAction(
  board: BoardState,
  grid: Grid,
  square: string,
  tool: MarkTool,
  options: {
    ownerId?: string;
    symbol?: Symbol;
    /** Erase nothing at all while nobody is chosen, instead of everything. */
    onlyOwner?: boolean;
  },
): MarkAction | undefined {
  const { ownerId, symbol } = options;
  const usable = markable(grid, tool);
  // Only squares that show their marks can decide or change.
  if (tool !== 'erase' && (placedAt(board, grid, square) || !usable.has(square))) {
    return undefined;
  }
  const marks = marksAt(board, grid, square);
  const mine = ownerId === undefined ? undefined : marks?.owners[ownerId];
  switch (tool) {
    case 'mark':
      // Initials under an X are out of sight, so they can't decide what the stroke does.
      return ownerId === undefined || marks?.x
        ? undefined
        : { tool, ownerId, on: mine !== 'possible', restore: mine === 'eliminated' };
    case 'strike':
      return ownerId === undefined || !mine || marks?.x
        ? undefined
        : { tool, ownerId, on: mine === 'possible' };
    case 'x':
      return { tool, on: !marks?.x };
    case 'symbol':
      return symbol && { tool, symbol, on: !marks?.symbols.includes(symbol) };
    case 'erase':
      return options.onlyOwner && ownerId === undefined ? undefined : { tool, ownerId };
  }
}

const NO_MARKS: SquareMarks = { owners: {}, x: false, symbols: [] };

function withoutColor(marks: SquareMarks, ownerId: string): SquareMarks {
  if (!marks.colors || !(ownerId in marks.colors)) return marks;
  const { [ownerId]: _, ...rest } = marks.colors;
  if (Object.keys(rest).length) return { ...marks, colors: rest };
  const { colors: __, ...without } = marks;
  return without;
}

function withoutStyle(marks: SquareMarks, ownerId: string): SquareMarks {
  if (!marks.styles || !(ownerId in marks.styles)) return marks;
  const { [ownerId]: _, ...rest } = marks.styles;
  if (Object.keys(rest).length) return { ...marks, styles: rest };
  const { styles: __, ...without } = marks;
  return without;
}

const withoutLook = (marks: SquareMarks, ownerId: string): SquareMarks =>
  withoutStyle(withoutColor(marks, ownerId), ownerId);

function changeMarks(marks: SquareMarks, action: MarkAction): SquareMarks {
  switch (action.tool) {
    case 'mark': {
      const mine = marks.owners[action.ownerId];
      // Initials under an X are out of sight, so leave them as they are.
      if (marks.x) return marks;
      if (!action.on) {
        if (mine !== 'possible') return marks;
        const { [action.ownerId]: _, ...owners } = marks.owners;
        return withoutLook({ ...marks, owners }, action.ownerId);
      }
      if (mine === 'possible' || (mine === 'eliminated' && !action.restore)) return marks;
      return { ...marks, owners: { ...marks.owners, [action.ownerId]: 'possible' } };
    }
    case 'strike': {
      const from = action.on ? 'possible' : 'eliminated';
      if (marks.x || marks.owners[action.ownerId] !== from) return marks;
      const to = action.on ? 'eliminated' : 'possible';
      return { ...marks, owners: { ...marks.owners, [action.ownerId]: to } };
    }
    case 'x':
      return marks.x === action.on ? marks : { ...marks, x: action.on };
    case 'symbol': {
      const { symbol, on } = action;
      if (marks.symbols.includes(symbol) === on) return marks;
      return {
        ...marks,
        symbols: on ? [...marks.symbols, symbol] : marks.symbols.filter((s) => s !== symbol),
      };
    }
    case 'erase': {
      if (action.ownerId === undefined) return NO_MARKS;
      if (!(action.ownerId in marks.owners)) return marks;
      const { [action.ownerId]: _, ...owners } = marks.owners;
      return withoutLook({ ...marks, owners }, action.ownerId);
    }
  }
}

const isBlank = ({ owners, x, symbols }: SquareMarks) =>
  !x && symbols.length === 0 && Object.keys(owners).length === 0;

export interface MarkResult {
  board: BoardState;
  /** Squares that changed. */
  count: number;
}

export function markSquares(
  board: BoardState,
  grid: Grid,
  squares: Iterable<string>,
  action: MarkAction,
): MarkResult {
  const open = markable(grid, action.tool);
  const onGrid = { ...board.marks[grid.id] };
  let placements = board.placements;
  let count = 0;
  for (const square of new Set(squares)) {
    // Erasing also clears marks that ended up under an object.
    if (action.tool !== 'erase' && (!open.has(square) || placedAt(board, grid, square))) continue;
    const key = markKey(grid, square);
    const before = onGrid[key] ?? NO_MARKS;
    const after = changeMarks(before, action);
    const changed = after !== before && !(isBlank(after) && isBlank(before));
    if (changed && isBlank(after)) delete onGrid[key];
    else if (changed) onGrid[key] = after;
    let removed = false;
    if (action.tool === 'erase') {
      const placed = placedAt({ ...board, placements }, grid, square);
      if (placed && (action.ownerId === undefined || action.ownerId === placed)) {
        const { [placed]: _, ...rest } = placements;
        placements = rest;
        removed = true;
      }
    }
    if (changed || removed) count++;
  }
  if (count === 0) return { board, count };
  const { [grid.id]: _, ...otherGrids } = board.marks;
  const marks = Object.keys(onGrid).length ? { ...otherGrids, [grid.id]: onGrid } : otherGrids;
  return { board: { ...board, marks, placements }, count };
}

/** Sets or clears a custom color for one possible letter on one square. */
export function setMarkColor(
  board: BoardState,
  grid: Grid,
  square: string,
  ownerId: string,
  color?: string,
): BoardState {
  if (placedAt(board, grid, square) || !openSquares(grid).has(square)) return board;
  const key = markKey(grid, square);
  const before = board.marks[grid.id]?.[key];
  if (!before || before.x || !(ownerId in before.owners)) return board;
  const current = before.colors?.[ownerId];
  if (current === color) return board;
  const after =
    color === undefined
      ? withoutColor(before, ownerId)
      : { ...before, colors: { ...before.colors, [ownerId]: color } };
  return {
    ...board,
    marks: {
      ...board.marks,
      [grid.id]: { ...board.marks[grid.id], [key]: after },
    },
  };
}

function normalizeMarkStyle(style?: MarkStyle): MarkStyle | undefined {
  if (!style) return undefined;
  const next: MarkStyle = {};
  if (style.bold) next.bold = true;
  if (style.italic) next.italic = true;
  if (style.underline) next.underline = true;
  if (style.size === 'small' || style.size === 'large') next.size = style.size;
  return Object.keys(next).length ? next : undefined;
}

const sameMarkStyle = (a?: MarkStyle, b?: MarkStyle) =>
  !!a?.bold === !!b?.bold &&
  !!a?.italic === !!b?.italic &&
  !!a?.underline === !!b?.underline &&
  a?.size === b?.size;

/** Sets or clears style overrides (bold, italic, underline, size) for one letter on one square. */
export function setMarkStyle(
  board: BoardState,
  grid: Grid,
  square: string,
  ownerId: string,
  style?: MarkStyle,
): BoardState {
  if (placedAt(board, grid, square) || !openSquares(grid).has(square)) return board;
  const key = markKey(grid, square);
  const before = board.marks[grid.id]?.[key];
  if (!before || before.x || !(ownerId in before.owners)) return board;
  const normalized = normalizeMarkStyle(style);
  if (sameMarkStyle(before.styles?.[ownerId], normalized)) return board;
  const after =
    normalized === undefined
      ? withoutStyle(before, ownerId)
      : { ...before, styles: { ...before.styles, [ownerId]: normalized } };
  return {
    ...board,
    marks: {
      ...board.marks,
      [grid.id]: { ...board.marks[grid.id], [key]: after },
    },
  };
}

/** Positions of possible letters inside a 1×1 square, shared by drawing and tap hit-testing. */
export function markLayout(count: number, hasSymbols: boolean) {
  const across = count < 2 ? 1 : count < 5 ? 2 : count < 10 ? 3 : 4;
  const down = Math.max(1, Math.ceil(count / across));
  const room = hasSymbols ? 0.76 : 0.94;
  const position = (i: number) => ({
    x: 0.04 + (0.92 / across) * ((i % across) + 0.5),
    y: 0.03 + (room / down) * (Math.floor(i / across) + 0.5),
  });
  return { across, down, room, position };
}

/** The shown owner whose letter is nearest to a point inside the square (0..1 on each axis). */
export function markAtPoint(
  ownerIds: readonly string[],
  hasSymbols: boolean,
  point: { x: number; y: number },
): string | undefined {
  if (ownerIds.length === 0) return undefined;
  if (ownerIds.length === 1) return ownerIds[0];
  const { position } = markLayout(ownerIds.length, hasSymbols);
  let best = ownerIds[0]!;
  let bestDist = Infinity;
  for (let i = 0; i < ownerIds.length; i++) {
    const { x, y } = position(i);
    const dist = Math.hypot(point.x - x, point.y - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = ownerIds[i]!;
    }
  }
  return best;
}

/** Squares from one to another in a straight line, so a quick drag doesn't skip any. */
export function squaresBetween(from: string, to: string): string[] {
  const a = parseSquare(from);
  const b = parseSquare(to);
  const steps = Math.max(Math.abs(b.row - a.row), Math.abs(b.column - a.column));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = steps === 0 ? 0 : i / steps;
    return squareKey(
      Math.round(a.row + (b.row - a.row) * t),
      Math.round(a.column + (b.column - a.column) * t),
    );
  });
}

// --- Placing --------------------------------------------------------------------------------------

/**
 * Puts a person on a square, moving them if they were somewhere else, or takes them off if they were
 * already there. No other square changes. A square holds one person, so a taken one stays as it is.
 */
export function placePerson(
  board: BoardState,
  grid: Grid,
  personId: string,
  square: string,
): { board: BoardState; result: 'placed' | 'removed' | 'taken' | 'blocked' } {
  const there = placedAt(board, grid, square);
  if (there === personId) {
    const { [personId]: _, ...placements } = board.placements;
    return { board: { ...board, placements }, result: 'removed' };
  }
  if (there) return { board, result: 'taken' };
  if (!openSquares(grid).has(square)) return { board, result: 'blocked' };
  const place = { gridId: grid.id, square: markKey(grid, square) };
  return {
    board: { ...board, placements: { ...board.placements, [personId]: place } },
    result: 'placed',
  };
}

/** Whether rows and columns run on over the other grids. */
const linesRun = ({ multiGridShading: run }: Puzzle) => ({
  rows: run === 'rows' || run === 'continuous',
  columns: run === 'columns' || run === 'continuous',
});

/** The rest of the row and column of a placed person, also on other grids when the lines run on. */
function linesFrom(puzzle: Puzzle, place: BoardState['placements'][string]): GridSquares[] {
  const { rows: rowsRun, columns: columnsRun } = linesRun(puzzle);
  const home = puzzle.grids.find((grid) => grid.id === place.gridId);
  if (!home) return [];
  const at = gridSquare(home, place.square);
  // Somebody whose square was cut away doesn't show, so their lines don't either.
  if (!openSquares(home).has(at)) return [];
  const { row, column } = parseSquare(at);
  // Lines match by their number on the grids as they are now, also after a resize.
  return puzzle.grids.flatMap((grid) => {
    const inRow = grid === home || rowsRun;
    const inColumn = grid === home || columnsRun;
    const squares = boardSquares(grid).filter((square) => {
      const here = parseSquare(square);
      if (!(inRow && here.row === row) && !(inColumn && here.column === column)) return false;
      return grid !== home || square !== at;
    });
    return squares.length ? [{ grid, squares }] : [];
  });
}

/** The rest of the row and column of everybody placed, by grid. For display only. */
export function shadedSquares(puzzle: Puzzle, board: BoardState): Map<string, Set<string>> {
  const shaded = new Map(puzzle.grids.map((grid) => [grid.id, new Set<string>()]));
  for (const place of Object.values(withoutAbsent(puzzle, board).placements)) {
    for (const { grid, squares } of linesFrom(puzzle, place)) {
      for (const square of squares) shaded.get(grid.id)!.add(square);
    }
  }
  return shaded;
}

/** Puts an X on the rest of a placed person's row and column. Squares with other people stay as they are. */
export function crossLines(board: BoardState, puzzle: Puzzle, personId: string): MarkResult {
  const place = board.placements[personId];
  let next = board;
  let count = 0;
  for (const { grid, squares } of place ? linesFrom(puzzle, place) : []) {
    const done = markSquares(next, grid, squares, { tool: 'x', on: true });
    next = done.board;
    count += done.count;
  }
  return { board: next, count };
}

export interface BasicCheck {
  /** People who aren't on the board, or whose square was cut away. */
  missing: Person[];
  /** Rows and columns with more than one person, numbered from 1. `gridId` is missing when the line runs over all grids. */
  shared: { line: 'row' | 'column'; number: number; gridId?: string; people: Person[] }[];
}

/** Whether everybody is placed, each in a row and column of their own. It knows no answers and reads no clues. */
export function checkBasics(puzzle: Puzzle, board: BoardState): BasicCheck {
  const run = linesRun(puzzle);
  const missing: Person[] = [];
  const lines = new Map<string, BasicCheck['shared'][number]>();
  for (const person of puzzle.people) {
    const place = board.placements[person.id];
    const grid = puzzle.grids.find(({ id }) => id === place?.gridId);
    const at = place && grid && gridSquare(grid, place.square);
    if (!grid || !at || !openSquares(grid).has(at)) {
      missing.push(person);
      continue;
    }
    const square = parseSquare(at);
    for (const line of ['row', 'column'] as const) {
      const gridId = run[`${line}s`] ? undefined : grid.id;
      const number = square[line] + 1;
      const key = `${line} ${number} ${gridId ?? ''}`;
      const people = [...(lines.get(key)?.people ?? []), person];
      lines.set(key, { line, number, gridId, people });
    }
  }
  return { missing, shared: [...lines.values()].filter(({ people }) => people.length > 1) };
}

// --- Several squares at once ----------------------------------------------------------------------

export interface GridSquares {
  grid: Grid;
  squares: string[];
}

/** The open squares a rule's place covers. */
export function targetSquares(puzzle: Puzzle, target: RuleTarget): GridSquares[] {
  if (target.kind === 'person') return [];
  return puzzle.grids.flatMap((grid) => {
    if (target.kind !== 'room' && target.gridId !== grid.id) return [];
    const origin = originOf(grid);
    const squares = [...openSquares(grid)].filter((square) => {
      const { row, column } = parseSquare(square);
      switch (target.kind) {
        case 'room':
          return roomAt(grid, square)?.id === target.roomId;
        case 'row':
          return row === target.row + origin.row;
        case 'column':
          return column === target.column + origin.column;
        case 'square':
          return square === gridSquare(grid, target.square);
      }
    });
    return squares.length ? [{ grid, squares }] : [];
  });
}

/** Adds an initial wherever there is none yet. Struck ones and X squares stay as they are. */
export function fillSquares(board: BoardState, places: GridSquares[], ownerId: string): MarkResult {
  let next = board;
  let count = 0;
  for (const { grid, squares } of places) {
    const done = markSquares(next, grid, squares, {
      tool: 'mark',
      ownerId,
      on: true,
      restore: false,
    });
    next = done.board;
    count += done.count;
  }
  return { board: next, count };
}

/** Strikes out an owner's initials everywhere except in these places. */
export function strikeElsewhere(
  board: BoardState,
  puzzle: Puzzle,
  places: GridSquares[],
  ownerId: string,
): MarkResult {
  let next = board;
  let count = 0;
  for (const grid of puzzle.grids) {
    const keep = new Set(places.filter((p) => p.grid.id === grid.id).flatMap((p) => p.squares));
    const rest = [...openSquares(grid)].filter((square) => !keep.has(square));
    const done = markSquares(next, grid, rest, { tool: 'strike', ownerId, on: true });
    next = done.board;
    count += done.count;
  }
  return { board: next, count };
}

/** Clears marks and people. Rules, lists and margin labels stay. */
export const clearBoard = (board: BoardState): BoardState =>
  Object.keys(board.marks).length + Object.keys(board.placements).length === 0
    ? board
    : { ...board, marks: {}, placements: {} };

export function setMargin(
  board: BoardState,
  grid: Grid,
  side: 'rows' | 'columns',
  line: number,
  text: string,
): BoardState {
  const origin = originOf(grid);
  const key = String(line - (side === 'rows' ? origin.row : origin.column));
  const mine = board.margins[grid.id] ?? { rows: {}, columns: {} };
  if ((mine[side][key] ?? '') === text) return board;
  const { [key]: _, ...rest } = mine[side];
  const next = { ...mine, [side]: text ? { ...rest, [key]: text } : rest };
  return { ...board, margins: { ...board.margins, [grid.id]: next } };
}

/** Labels beside each row and column that is on the grid now. */
export function marginTexts(board: BoardState, grid: Grid) {
  const origin = originOf(grid);
  const mine = board.margins[grid.id];
  const read = (side: 'rows' | 'columns', length: number, start: number) =>
    Array.from({ length }, (_, i) => mine?.[side][String(i - start)] ?? '');
  return {
    rows: read('rows', grid.rows, origin.row),
    columns: read('columns', grid.columns, origin.column),
  };
}

export const rowTarget = (grid: Grid, row: number): RuleTarget => ({
  kind: 'row',
  gridId: grid.id,
  row: row - originOf(grid).row,
});
export const columnTarget = (grid: Grid, column: number): RuleTarget => ({
  kind: 'column',
  gridId: grid.id,
  column: column - originOf(grid).column,
});

/**
 * Marked squares that a board edit covers or removes, as they were before it. The marks themselves are kept, so undoing the
 * edit shows them again.
 */
export function hiddenByEdit(before: Puzzle, after: Puzzle, board: BoardState): GridSquares[] {
  const hidden: GridSquares[] = [];
  for (const grid of before.grids) {
    const now = after.grids.find((g) => g.id === grid.id);
    if (now === grid) continue;
    const wasOpen = openSquares(grid);
    const isOpen = now ? openSquares(now) : new Set<string>();
    const keys = new Set([
      ...Object.keys(board.marks[grid.id] ?? {}),
      ...Object.values(board.placements)
        .filter((place) => place.gridId === grid.id)
        .map((place) => place.square),
    ]);
    const squares = [...keys]
      .filter((key) => !(now && isOpen.has(gridSquare(now, key))))
      .map((key) => gridSquare(grid, key))
      .filter((square) => wasOpen.has(square));
    if (squares.length) hidden.push({ grid, squares });
  }
  return hidden;
}

// --- Clues ----------------------------------------------------------------------------------------

/** Rooms, objects, people and grids whose name appears in a clue. It compares words and understands nothing. */
export function namedInClue(puzzle: Puzzle, clue: string) {
  const segments = clueSegments(puzzle, clue);
  return {
    rooms: [...new Set(segments.flatMap(({ rooms }) => rooms))],
    objects: [...new Set(segments.flatMap(({ objects }) => objects))],
    people: [...new Set(segments.flatMap(({ people }) => people))],
    grids: [...new Set(segments.flatMap(({ grids }) => grids))],
  };
}
