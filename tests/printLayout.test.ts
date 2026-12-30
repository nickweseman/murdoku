import { describe, expect, it } from 'vitest';
import { createPerson } from '../src/model/people.ts';
import {
  gridLines,
  largestSquare,
  PAPER,
  planPage,
  printedFacts,
} from '../src/model/printLayout.ts';
import { createGrid, createPuzzle, type Person } from '../src/model/puzzle.ts';

const text = (clues: number, rooms = 0) => ({ points: 10, columns: 2, heading: 14, clues, rooms });

describe('the printed page', () => {
  it('leaves a blank square beside and below the grid, and never blows up a small one', () => {
    const grid = createGrid(9, 9);
    const square = largestSquare([grid], PAPER.width, 1000);
    expect(square * 10).toBeLessThanOrEqual(PAPER.width);
    expect(square).toBeGreaterThan(18);
    expect(largestSquare([createGrid(3, 3)], PAPER.width, 1000)).toBe(20);
  });

  it('puts grids of different sizes beside each other, with squares of one size', () => {
    const grids = [createGrid(3, 2), createGrid(8, 8)];
    const plan = planPage(grids, [text(60)], PAPER);
    expect(plan.cluesApart).toBe(false);
    expect(gridLines(grids, plan.square, PAPER.width)!.lines).toHaveLength(1);
  });

  it('keeps two large grids on one page', () => {
    const grids = [createGrid(12, 12), createGrid(12, 12)];
    const { square } = planPage(grids, [text(150)], PAPER);
    expect(gridLines(grids, square, PAPER.width)!.height).toBeLessThan(PAPER.height);
  });

  it('moves the lines for rooms to the next page first, and then the clues', () => {
    const grids = [createGrid(12, 12)];
    const plan = (clues: number, rooms: number) => {
      const { cluesApart, roomsApart } = planPage(grids, [text(clues, rooms)], PAPER);
      return { cluesApart, roomsApart };
    };
    expect(plan(60, 40)).toEqual({ cluesApart: false, roomsApart: false });
    expect(plan(100, 60)).toEqual({ cluesApart: false, roomsApart: true });
    expect(plan(200, 60)).toEqual({ cluesApart: true, roomsApart: false });
  });
});

describe('what stands behind a printed name', () => {
  const facts = (fields: Partial<Person>, rule = '') => {
    const person = {
      ...createPerson({ name: 'Ada', clue: 'She was in the Hall.' }, []),
      ...fields,
    };
    return printedFacts({ ...createPuzzle(), people: [person], specialRules: [rule] }, person);
  };

  it('is their group', () => {
    expect(facts({ group: 'Knight' })).toBe(' (Knight)');
    expect(facts({ isVictim: true, group: 'Noble', traits: ['Beard'] })).toBe(
      ' (victim, Noble, Beard)',
    );
    expect(facts({})).toBe('');
  });

  it('is also what the missing face showed, if a clue asks for it', () => {
    const portrait = { kind: 'parts' as const, parts: { glasses: 'round', beard: 'none' } };
    expect(facts({ portrait })).toBe('');
    expect(facts({ portrait }, 'Everyone there wore glasses.')).toBe(' (glasses)');
    expect(facts({ portrait }, 'Everyone there had a beard.')).toBe('');
    expect(facts({ clue: 'Alone.', gender: 'woman' }, 'One man was alone.')).toBe(' (woman)');
  });
});
