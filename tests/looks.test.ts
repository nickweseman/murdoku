import { describe, expect, it } from 'vitest';
import { readSettings } from '../src/lib/settings.ts';
import { createAttempt } from '../src/model/attempt.ts';
import { termSquares } from '../src/model/clueWords.ts';
import { FLOORS, floorId, floorTransform, floorType, readFloor } from '../src/model/floors.ts';
import { roomLabels } from '../src/model/labels.ts';
import { hasNotes } from '../src/model/printLayout.ts';
import { createGrid, createPuzzle, puzzleSchema } from '../src/model/puzzle.ts';
import { changeRoom, paintFloor, paintRoom } from '../src/model/rooms.ts';

const room = () =>
  paintRoom(createGrid(6, 6), ['0,0', '0,1', '0,2'], { newId: () => 'r', remembered: [] });

describe('floors that differ a little', () => {
  it('are one text, and the usual look keeps the old one', () => {
    const grass = readFloor('grass');
    expect(floorId(grass)).toBe('grass');
    expect(floorId({ ...grass, tone: 'd', turn: '1' })).toBe('grass~dm1');
    expect(readFloor('grass~dm1')).toEqual({ base: 'grass', tone: 'd', size: 'm', turn: '1' });
    expect(readFloor('grass~??')).toEqual(grass);
  });

  it('change the color and the pattern, and are still water in a clue', () => {
    expect(floorType('grass').color).toBe(FLOORS.find(({ id }) => id === 'grass')!.color);
    expect(floorType('grass~dm0').color).toMatch(/^#[0-9a-f]{6}$/);
    expect(floorType('grass~dm0').color).not.toBe(floorType('grass').color);
    expect(floorTransform('grass~dm0')).toBe('');
    expect(floorTransform('grass~ns1')).toBe('rotate(45) scale(0.5)');
    const grid = paintFloor(createGrid(6, 6), ['2,2'], 'water~lb1');
    const puzzle = { ...createPuzzle(), grids: [grid] };
    expect(puzzleSchema.safeParse(puzzle).success).toBe(true);
    expect([...termSquares(puzzle, 'water').get(grid.id)!]).toEqual(['2,2']);
  });
});

describe('the name of a room', () => {
  it('can be larger and have other letters, and go back', () => {
    const usual = changeRoom(room(), 'r', { name: 'Observatory' });
    const grid = changeRoom(usual, 'r', { labelLook: { font: 'hand', size: 1.6 } });
    const [before] = roomLabels(usual);
    const [after] = roomLabels(grid);
    expect(after!.fontSize).toBeCloseTo(before!.fontSize * 1.6);
    expect(after!.font).toBe('hand');
    expect(puzzleSchema.safeParse({ ...createPuzzle(), grids: [grid] }).success).toBe(true);
    expect(changeRoom(grid, 'r', { labelLook: {} }).rooms).toEqual(usual.rooms);
  });
});

it('starts with capitals for placed people, also for who had portraits before', () => {
  expect(readSettings({ placedAs: 'portrait' }).placedLook).toBe('letter');
  expect(readSettings({ markColor: '#12ab34', placedColor: 'red' })).toMatchObject({
    markColor: '#12ab34',
    placedColor: 'own',
  });
  expect(readSettings({ markFont: 'hand', placedFont: 'nope' })).toMatchObject({
    markFont: 'hand',
    placedFont: 'sans',
  });
});

it('prints notes only when there are some for what is there', () => {
  const puzzle = { ...createPuzzle(), grids: [room()] };
  const { notes } = createAttempt(puzzle);
  expect(hasNotes(puzzle, notes)).toBe(false);
  expect(hasNotes(puzzle, { ...notes, people: { gone: 'He left' }, general: ' ' })).toBe(false);
  expect(hasNotes(puzzle, { ...notes, rooms: { r: 'Not here' } })).toBe(true);
});

describe('where the name of a room goes', () => {
  const nameIn = (squares: string[], name: string) => {
    const painted = paintRoom(createGrid(6, 6), squares, { newId: () => 'r', remembered: [] });
    const { x, y } = roomLabels(changeRoom(painted, 'r', { name }))[0]!;
    return `${Math.floor(y)},${Math.floor(x)}`;
  };

  it('is the bottom of the room', () => {
    expect(nameIn(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2'], 'Study')).toBe('1,1');
  });

  it('is the lowest part that holds it, never a single square below that', () => {
    expect(nameIn(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2', '2,0', '3,0'], 'Hall')).toBe('1,1');
    expect(nameIn(['0,0', '0,1', '0,2', '0,3', '1,0', '1,1'], 'The Conference Center')).toBe('0,2');
  });

  it('stays readable when the name is far too long, and then crosses the walls', () => {
    const painted = paintRoom(createGrid(6, 6), ['0,2', '0,3'], {
      newId: () => 'r',
      remembered: [],
    });
    const name = 'Trees between Trails B and C';
    const label = roomLabels(changeRoom(painted, 'r', { name }))[0]!;
    expect(label.fontSize).toBeCloseTo(0.14);
    expect(label.width).toBeGreaterThan(name.length * 0.14 * 0.56);
  });

  it('is the lowest square of a room that is one square wide', () => {
    expect(nameIn(['0,2', '1,2', '2,2'], 'Hall')).toBe('2,2');
  });
});
