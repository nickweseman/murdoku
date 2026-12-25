import { describe, expect, it } from 'vitest';
import { isOutside } from '../src/lib/outside.ts';
import { removeRow, rowsFor, saveRow } from '../src/model/lineRows.ts';

const texts = (rows: { text: string }[]) => rows.map(({ text }) => text);

describe('rows of clues', () => {
  const rows = rowsFor([], ['Alpha', 'Bravo', 'Charlie']);

  it('emptying a clue and then pressing its trash button removes only that clue', () => {
    const emptied = saveRow(rows, rows[0]!.key, '');
    expect(texts(emptied)).toEqual(['Bravo', 'Charlie']);
    const shown = rowsFor(emptied, texts(emptied));
    expect(texts(removeRow(shown, rows[0]!.key))).toEqual(['Bravo', 'Charlie']);
  });

  it('works for two clues with the same words', () => {
    const same = rowsFor([], ['Alpha', 'Alpha']);
    const emptied = saveRow(same, same[0]!.key, '');
    expect(removeRow(emptied, same[0]!.key)).toHaveLength(1);
  });

  it('changing a clue and then pressing its trash button still removes it', () => {
    const changed = saveRow(rows, rows[1]!.key, 'Other');
    expect(texts(changed)).toEqual(['Alpha', 'Other', 'Charlie']);
    expect(texts(removeRow(changed, rows[1]!.key))).toEqual(['Alpha', 'Charlie']);
  });

  it('gives a new line a key of its own and keeps the others', () => {
    const left = removeRow(rows, rows[0]!.key);
    const more = rowsFor(left, ['Bravo', 'Charlie', 'Delta']);
    expect(more.slice(0, 2)).toEqual(left);
    expect(new Set(more.map(({ key }) => key)).size).toBe(3);
    expect(rowsFor(more, texts(more))).toBe(more);
  });
});

describe('closing a box by pressing beside it', () => {
  const box = { left: 100, top: 50, right: 500, bottom: 450 };
  it('ignores its scroll bar, edge and empty space', () => {
    for (const [clientX, clientY] of [
      [495, 200],
      [300, 440],
      [100, 50],
    ] as const) {
      expect(isOutside({ clientX, clientY }, box)).toBe(false);
    }
  });
  it('closes on every side of it', () => {
    for (const [clientX, clientY] of [
      [99, 200],
      [501, 200],
      [300, 49],
      [300, 451],
    ] as const) {
      expect(isOutside({ clientX, clientY }, box)).toBe(true);
    }
  });
});
