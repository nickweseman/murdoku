import type { BoardState, CustomRow, Entries, Entry, Lists } from './attempt.ts';
import type { Puzzle, Room } from './puzzle.ts';

/** The solving lists beside the board. Nothing here reads the board or a clue. */

export type RowRef =
  | { list: 'people'; id: string }
  | { list: 'counts'; id: string }
  | { list: 'custom'; id: string; side: 'rooms' | 'people' };

export const ROW_SYMBOLS = ['◆', '●', '▲', '■', '★', '✚', '♥', '♣'];
export const ROW_COLORS = [
  '#37474f',
  '#ad1457',
  '#00695c',
  '#5d4037',
  '#4527a0',
  '#9e6a00',
  '#2e7d32',
  '#c0392b',
];
export const DEFAULT_COUNTS = ['0', '1', '2', '3', '4', '5', '6'];

export function rowEntries(lists: Lists, ref: RowRef): Entries {
  if (ref.list === 'people') return lists.people[ref.id]?.rooms ?? {};
  if (ref.list === 'counts') return lists.counts[ref.id] ?? {};
  return lists.custom.find((row) => row.id === ref.id)?.[ref.side] ?? {};
}

export function setEntries(lists: Lists, ref: RowRef, entries: Entries): Lists {
  if (rowEntries(lists, ref) === entries) return lists;
  if (ref.list === 'people') {
    const row = { hint: lists.people[ref.id]?.hint ?? '', rooms: entries };
    return { ...lists, people: { ...lists.people, [ref.id]: row } };
  }
  if (ref.list === 'counts') return { ...lists, counts: { ...lists.counts, [ref.id]: entries } };
  return changeCustomRow(lists, ref.id, { [ref.side]: entries });
}

const NEXT: Record<Entry['state'], Entry['state']> = {
  open: 'crossed',
  crossed: 'circled',
  circled: 'open',
};

/** Adds a choice, or moves it on: open, crossed out, circled, open again. */
export function cycleEntry(entries: Entries, key: string): Entries {
  const entry = entries[key];
  return {
    ...entries,
    [key]: entry
      ? { ...entry, state: NEXT[entry.state] }
      : { state: 'open' as const, highlighted: false },
  };
}

export function highlightEntry(entries: Entries, key: string): Entries {
  const entry = entries[key];
  return entry ? { ...entries, [key]: { ...entry, highlighted: !entry.highlighted } } : entries;
}

export function removeEntry(entries: Entries, key: string): Entries {
  if (!(key in entries)) return entries;
  const { [key]: _, ...rest } = entries;
  return rest;
}

/** Adds every choice that isn't in the row yet. */
export function fillEntries(entries: Entries, keys: string[]): Entries {
  const missing = keys.filter((key) => !(key in entries));
  if (missing.length === 0) return entries;
  return {
    ...entries,
    ...Object.fromEntries(
      missing.map((key) => [key, { state: 'open' as const, highlighted: false }]),
    ),
  };
}

export function setHint(lists: Lists, personId: string, hint: string): Lists {
  const row = lists.people[personId] ?? { hint: '', rooms: {} };
  if (row.hint === hint) return lists;
  return { ...lists, people: { ...lists.people, [personId]: { ...row, hint } } };
}

export function addCustomRow(lists: Lists, name: string, id: string): Lists {
  const used = lists.custom.length;
  const free = <T extends string>(options: T[], taken: string[]) =>
    options.find((option) => !taken.includes(option)) ?? options[used % options.length]!;
  const row: CustomRow = {
    id,
    name,
    color: free(
      ROW_COLORS,
      lists.custom.map((r) => r.color),
    ),
    symbol: free(
      ROW_SYMBOLS,
      lists.custom.map((r) => r.symbol),
    ),
    rooms: {},
    people: {},
  };
  return { ...lists, custom: [...lists.custom, row] };
}

export const changeCustomRow = (lists: Lists, id: string, fields: Partial<CustomRow>): Lists => ({
  ...lists,
  custom: lists.custom.map((row) => (row.id === id ? { ...row, ...fields } : row)),
});

/** Takes the row away together with its marks on the board. */
export function removeCustomRow(board: BoardState, id: string): BoardState {
  const marks = Object.fromEntries(
    Object.entries(board.marks).map(([gridId, squares]) => [
      gridId,
      Object.fromEntries(
        Object.entries(squares).flatMap(([square, marked]) => {
          if (!(id in marked.owners)) return [[square, marked]];
          const { [id]: _, ...owners } = marked.owners;
          const blank =
            !marked.x && marked.symbols.length === 0 && Object.keys(owners).length === 0;
          return blank ? [] : [[square, { ...marked, owners }]];
        }),
      ),
    ]),
  );
  const custom = board.lists.custom.filter((row) => row.id !== id);
  return { ...board, marks, lists: { ...board.lists, custom } };
}

// --- Room codes -----------------------------------------------------------------------------------

/** Two words or more give their first letters; one word gives its first letter, or more if taken. */
export function suggestCode(name: string, taken: ReadonlySet<string>): string {
  const words = name.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.join('');
  const tries = [
    words.length > 1
      ? words
          .map((word) => word[0])
          .join('')
          .slice(0, 3)
      : letters[0],
    letters.slice(0, 2),
    ...[...letters.slice(1)].map((letter) => letters[0]! + letter),
    letters.slice(0, 3),
  ];
  const free = tries.find((code) => code && !taken.has(code));
  if (free) return free;
  const base = letters[0] ?? '?';
  let number = 1;
  while (taken.has(`${base}${number}`)) number++;
  return `${base}${number}`;
}

/** A different code for every room: the player's own first, then suggestions. */
export function roomCodes(puzzle: Puzzle, own: Record<string, string>): Map<string, string> {
  const rooms: Room[] = puzzle.grids.flatMap((grid) => grid.rooms);
  const codes = new Map<string, string>();
  for (const room of rooms) if (own[room.id]) codes.set(room.id, own[room.id]!);
  const taken = new Set([...codes.values()].map((code) => code.toUpperCase()));
  for (const room of rooms) {
    if (codes.has(room.id)) continue;
    const code = suggestCode(room.name, taken);
    taken.add(code);
    codes.set(room.id, code);
  }
  return codes;
}
