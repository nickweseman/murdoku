/**
 * Rows of a list of plain texts while it is edited. Every row keeps its own key, so a second change
 * that was meant for a row that is gone can never reach the one that moved into its place.
 */
export interface LineRow {
  key: number;
  text: string;
}

/** The rows for these lines. The same rows come back when nothing changed. */
export function rowsFor(rows: LineRow[], lines: string[]): LineRow[] {
  if (rows.length === lines.length && rows.every(({ text }, i) => text === lines[i])) return rows;
  const next = Math.max(-1, ...rows.map(({ key }) => key)) + 1;
  return lines.map((text, i) => ({ key: rows[i]?.key ?? next + i, text }));
}

export const removeRow = (rows: LineRow[], key: number): LineRow[] =>
  rows.filter((row) => row.key !== key);

/** An emptied row goes away. */
export const saveRow = (rows: LineRow[], key: number, text: string): LineRow[] =>
  text ? rows.map((row) => (row.key === key ? { key, text } : row)) : removeRow(rows, key);
