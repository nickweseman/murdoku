import { describe, expect, it } from 'vitest';
import { exportText, planImport } from '../src/model/library.ts';
import { blockedSquares } from '../src/model/play.ts';
import { areasOfRoom } from '../src/model/rooms.ts';
import {
  boardId,
  differsFromMap,
  findSlips,
  toPuzzle,
  transcriptSchema,
} from '../src/model/transcript.ts';

/** An invented page. A river in two pieces runs past a camp, and one corner is cut away. */
const page = (changes: object = {}) => ({
  photo: '0001',
  kind: 'case',
  pages: [10, 11],
  caseNumber: '7',
  title: 'The Invented Camp',
  grids: [
    {
      corners: [
        [0, 0],
        [500, 0],
        [500, 500],
        [0, 500],
      ],
      rows: 5,
      columns: 5,
      map: ['RCCC.', 'RCCCC', 'CCCCC', 'CCRTT', 'CCRTT'],
      rooms: {
        R: { name: 'River', floor: 'water' },
        C: { name: 'Camp', floor: 'grass' },
        T: { name: 'Tent', type: 'Royal', floor: 'plain' },
      },
      openings: [{ kind: 'door', square: '4,4', side: 'top' }],
      objects: [
        { type: 'rug', name: 'Carpet', squares: ['2,2', '2,3', '3,2'], canBeOccupied: true },
        { type: 'bed', name: 'Bed', squares: ['4,4', '4,5'], canBeOccupied: true },
        { type: 'barrel', name: 'Barrel', squares: ['2,2'], canBeOccupied: false },
      ],
      squareMarks: [{ mark: 'wolftamer', squares: ['3,4', '3,5'] }],
    },
  ],
  people: [
    { name: 'Ada', clue: 'She was in the Tent.', isVictim: false, group: 'Knight' },
    { name: 'Ben', clue: 'He had a beard.', isVictim: false, look: { beard: 'full' } },
    { name: 'Vera', clue: 'The victim.', isVictim: true },
  ],
  ...changes,
});
const now = new Date('2026-01-01T00:00:00Z');
const read = (changes?: object) => transcriptSchema.parse(page(changes));
const grid = (changes: object) => read({ grids: [{ ...page().grids[0], ...changes }] });

describe('a page written out as data', () => {
  it('can have a grid of 2 by 2 squares', () => {
    const small = {
      rows: 2,
      columns: 2,
      map: ['TT', 'RT'],
      rooms: { T: { name: 'Tent', floor: 'plain' }, R: { name: 'River', floor: 'water' } },
      openings: [],
      objects: [],
      squareMarks: [],
    };
    const [made] = toPuzzle(grid(small), 'Invented', now).grids;
    expect(made!.rooms.map(({ name, squares }) => [name, squares.length])).toEqual([
      ['Tent', 3],
      ['River', 1],
    ]);
  });

  it('may have no victim only when it says so', () => {
    const people = page().people.filter((person) => !person.isVictim);
    expect(findSlips(read({ people }))).toEqual(['There are 0 victims.']);
    expect(findSlips(read({ people, victimless: true }))).toEqual([]);
    expect(findSlips(read({ victimless: true }))).toEqual(['There are 1 victims.']);
  });

  it('can mirror an object', () => {
    const horse = { type: 'horse', name: 'Horse', squares: ['3,3'], canBeOccupied: true };
    const objects = [horse, { ...horse, squares: ['2,3'], flipped: true }];
    const [board] = toPuzzle(grid({ objects, squareMarks: [] }), 'Test Book', now).grids;
    expect(board!.objects.map((object) => object.flipped)).toEqual([false, true]);
  });

  const puzzle = toPuzzle(read(), 'Test Book', now);
  const [board] = puzzle.grids;

  it('can turn an object of one square', () => {
    const jet = { type: 'jetfront', name: 'Jet', squares: ['3,3'], canBeOccupied: true };
    const objects = [jet, { ...jet, squares: ['3,4'], rotation: 90 }];
    const [made] = toPuzzle(grid({ objects }), 'Invented', now).grids;
    expect(made!.objects.slice(0, 2).map((object) => object.rotation)).toEqual([0, 90]);
  });

  it('lets a tower stand over free squares, but not a bed', () => {
    const legs = ['1,1', '1,2', '1,3', '1,4', '2,1', '2,4'];
    const slips = (type: string) =>
      findSlips(grid({ objects: [{ type, name: '', squares: legs, canBeOccupied: false }] }));
    expect(slips('eiffeltower')).toEqual([]);
    expect(slips('bed')).toHaveLength(1);
  });

  it('can have a wall inside an area, which stays one area', () => {
    const plain = toPuzzle(grid({}), 'Invented', now).grids[0]!;
    const [made] = toPuzzle(
      grid({ innerWalls: [{ square: '2,3', side: 'top' }] }),
      'Invented',
      now,
    ).grids;
    expect(made!.edges).toEqual({ ...plain.edges, 'h:1:2': 'wall' });
    expect(made!.rooms).toEqual(plain.rooms);
  });

  it('becomes the board on the map', () => {
    expect(differsFromMap(read(), puzzle)).toEqual([]);
    expect(board!.missing).toEqual(['0,4']);
    expect(board!.rooms.map((room) => room.name).sort()).toEqual(['Camp', 'River', 'Tent']);
    const river = board!.rooms.find((room) => room.name === 'River')!;
    expect(areasOfRoom(board!, river.id)).toHaveLength(2);
    expect(board!.edges['h:3:3']).toBe('door');
    expect(board!.edges['h:3:4']).toBe('wall');
    expect(board!.floors['0,0']).toBe('water');
    expect(board!.floors['3,3']).toBeUndefined();
  });

  it('keeps objects, marked squares and people', () => {
    const types = board!.objects.map((object) => object.type).sort();
    expect(types).toEqual(['barrel', 'bed', 'rug', 'wolftask', 'wolftask']);
    expect(board!.objects.find((object) => object.type === 'bed')!.rotation).toBe(90);
    expect([...blockedSquares(board!).keys()]).toEqual(['1,1']);
    expect(puzzle.people.map((person) => person.group)).toEqual(['Knight', undefined, undefined]);
    expect(puzzle.people[1]!.portrait).toEqual({ kind: 'parts', parts: { beard: 'full' } });
    expect(puzzle.status).toBe('ready');
    expect(puzzle.source).toEqual({ book: 'Test Book', caseNumber: '7', page: '10–11' });
  });

  it('is recognized when it is imported again', () => {
    const again = toPuzzle(read(), 'Test Book', new Date('2026-02-02T00:00:00Z'));
    expect(again.id).toBe(boardId('Test Book', '7'));
    const file = exportText([again], { customObjects: [], pictures: {} });
    expect(planImport(file, [puzzle])!.same).toHaveLength(1);
    const corrected = toPuzzle(read({ title: 'Another title' }), 'Test Book', now);
    const other = exportText([corrected], { customObjects: [], pictures: {} });
    expect(planImport(other, [puzzle])!.different).toHaveLength(1);
  });

  it('waits for a look when words are hidden', () => {
    const people = [...page().people, { name: 'Cleo', clue: 'She was [?].', isVictim: false }];
    const waiting = toPuzzle(read({ people }), 'Test Book', now);
    expect(waiting.status).toBe('draft');
    expect(waiting.review).toHaveLength(1);
  });

  it('is refused with a slip in it', () => {
    expect(transcriptSchema.safeParse(page({ solution: 'x' })).success).toBe(false);
    expect(findSlips(read())).toEqual([]);
    expect(findSlips(read({ people: [] }))).toEqual(['There are 0 victims.']);
    expect(findSlips(grid({ rows: 6 }))[0]).toContain("isn't 6 by 5");
    const off = [{ type: 'barrel', name: 'Barrel', squares: ['1,5'], canBeOccupied: false }];
    expect(findSlips(grid({ objects: off }))[0]).toContain('off the board');
    const bent = [
      { type: 'bed', name: 'Bed', squares: ['1,1', '1,2', '2,1'], canBeOccupied: true },
    ];
    expect(findSlips(grid({ objects: bent }))[0]).toContain("isn't a rectangle");
    expect(() => toPuzzle(read({ kind: 'rules', people: [] }), 'Test Book', now)).toThrow();
  });
});
