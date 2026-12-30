import { describe, expect, it } from 'vitest';
import { createPerson } from '../src/model/people.ts';
import {
  gridLines,
  largestSquare,
  PAPER,
  PLAIN_SPACES,
  planPage,
  printedFacts,
  SPACES,
  type Space,
} from '../src/model/printLayout.ts';
import { createGrid, createPuzzle, type Person } from '../src/model/puzzle.ts';

const text = (clues: number, rooms = 0) => ({
  points: 10,
  columns: 2,
  heading: 14,
  clues,
  rooms,
  roomsBeside: rooms * 2,
});
const [full] = SPACES as [Space];

describe('the printed page', () => {
  it('runs rows and columns on for 1.5 inches, with an inch of blank paper below', () => {
    const grids = [createGrid(9, 9)];
    const plan = planPage(grids, [text(75, 28)], PAPER);
    expect(plan).toMatchObject({ space: full, rooms: 'beside', cluesApart: false });
    expect(full.strip).toBeCloseTo(1.5 * 25.4, 0);
    expect(full.blank).toBeCloseTo(25.4, 0);
    const { height } = gridLines(grids, plan.square, full.strip, PAPER.width)!;
    expect(14 + 75 + height + full.blank).toBeLessThanOrEqual(PAPER.height);
  });

  it('gives the squares that room when rows and columns do not run on', () => {
    const plan = (spaces?: Space[]) => planPage([createGrid(9, 9)], [text(75, 28)], PAPER, spaces);
    expect(plan(PLAIN_SPACES).square).toBeGreaterThan(plan().square);
    expect(plan(PLAIN_SPACES).space.blank).toBe(full.blank);
  });

  it('never blows up a small grid', () => {
    expect(largestSquare([createGrid(3, 3)], full.strip, PAPER.width, 1000)).toBe(20);
  });

  it('puts grids of different sizes beside each other, with squares of one size', () => {
    const grids = [createGrid(3, 2), createGrid(8, 8)];
    const { square, space, cluesApart } = planPage(grids, [text(60)], PAPER);
    expect(cluesApart).toBe(false);
    expect(gridLines(grids, square, space.strip, PAPER.width)!.lines).toHaveLength(1);
  });

  it('keeps two large grids on one page', () => {
    const grids = [createGrid(12, 12), createGrid(12, 12)];
    const { square, space } = planPage(grids, [text(150)], PAPER);
    const { height } = gridLines(grids, square, space.strip, PAPER.width)!;
    expect(height).toBeLessThan(PAPER.height);
  });

  it('gives up some note space before another page, and then moves rooms before clues', () => {
    const plan = (clues: number, rooms: number) =>
      planPage([createGrid(12, 12)], [text(clues, rooms)], PAPER);
    const snug = plan(85, 28);
    expect(snug).toMatchObject({ rooms: 'beside', cluesApart: false });
    expect(snug.space.strip).toBeLessThan(full.strip);
    expect(plan(85, 90)).toMatchObject({ rooms: 'apart', cluesApart: false });
    expect(plan(200, 60)).toMatchObject({ cluesApart: true, space: full });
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
