/**
 * Board coordinates. Rows and columns count from 0 at the top left.
 *
 * Square "r,c".
 * Edge "h:r:c" is the horizontal segment along the top of square r,c (r runs 0..rows).
 * Edge "v:r:c" is the vertical segment along the left of square r,c (c runs 0..columns).
 * Each segment therefore has exactly one key, whichever side it is reached from.
 */
export type SquareKey = `${number},${number}`;
export type EdgeKey = `${'h' | 'v'}:${number}:${number}`;
export type Side = 'top' | 'right' | 'bottom' | 'left';

/** How few and how many squares a side of a board can have. The books have boards of 2 by 2. */
export const MIN_SIDE = 2;
export const MAX_SIDE = 24;

export interface GridSize {
  rows: number;
  columns: number;
}

export function squareKey(row: number, column: number): SquareKey {
  return `${row},${column}`;
}

export function parseSquare(key: string): { row: number; column: number } {
  const [row, column] = key.split(',').map(Number);
  return { row: row!, column: column! };
}

export function edgeKey(row: number, column: number, side: Side): EdgeKey {
  switch (side) {
    case 'top':
      return `h:${row}:${column}`;
    case 'bottom':
      return `h:${row + 1}:${column}`;
    case 'left':
      return `v:${row}:${column}`;
    case 'right':
      return `v:${row}:${column + 1}`;
  }
}

export function isSquareInGrid(key: string, { rows, columns }: GridSize): boolean {
  const { row, column } = parseSquare(key);
  return row < rows && column < columns;
}

export function isEdgeInGrid(key: string, { rows, columns }: GridSize): boolean {
  const [axis, r, c] = key.split(':');
  const row = Number(r);
  const column = Number(c);
  return axis === 'h' ? row <= rows && column < columns : row < rows && column <= columns;
}
