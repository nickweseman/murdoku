import { describe, expect, it } from 'vitest';
import { phoneBoardHeight, printedFacts, printLayout } from '../src/model/printLayout.ts';
import type { Grid, Person } from '../src/model/puzzle.ts';

const grids = (...rows: number[]) => rows.map((n, i) => ({ id: `g${i}`, rows: n }) as Grid);
const people = (count: number) => Array.from({ length: count }, () => ({}) as Person);

describe('the printed page', () => {
  it('is only tightened when there are many people', () => {
    expect(printLayout({ grids: grids(8), people: people(8) }).tight).toBe(false);
    expect(printLayout({ grids: grids(9), people: people(9) }).tight).toBe(true);
  });

  it('keeps the clues under the board unless there are too many', () => {
    expect(printLayout({ grids: grids(12), people: people(12) }).cluesApart).toBe(false);
    expect(printLayout({ grids: grids(16), people: people(16) }).cluesApart).toBe(true);
  });

  it('starts the clues on a new page after pairs of small boards', () => {
    expect(printLayout({ grids: grids(4, 4), people: people(8) }).cluesApart).toBe(true);
    // The third leaves half a page.
    expect(printLayout({ grids: grids(4, 4, 4), people: people(12) }).cluesApart).toBe(false);
    expect(printLayout({ grids: grids(12, 4), people: people(16) })).toMatchObject({
      cluesApart: false,
      halves: ['g1'],
    });
  });

  it('makes room for long clues on a phone', () => {
    const height = (count: number, clue: string, ...rows: number[]) =>
      phoneBoardHeight({
        grids: grids(...rows),
        people: Array.from({ length: count }, () => ({ clue }) as Person),
        generalClues: [],
        specialRules: [],
      });
    expect(height(6, 'He was alone.', 6)).toBe(135);
    const long = height(12, 'She was in the only room with a chair and a table.', 12)!;
    expect(long).toBeLessThan(122);
    expect(long).toBeGreaterThanOrEqual(90);
    expect(height(16, 'He was alone.', 16)).toBeUndefined();
    expect(height(8, 'He was alone.', 4, 4)).toBeUndefined();
  });

  it('says which group somebody is in', () => {
    expect(printedFacts({ isVictim: false, group: 'Knight', traits: [] })).toBe(' (Knight)');
    expect(printedFacts({ isVictim: true, group: 'Noble', traits: ['Beard'] })).toBe(
      ' (victim, Noble, Beard)',
    );
    expect(printedFacts({ isVictim: false, traits: [] })).toBe('');
  });
});
