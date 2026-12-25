import { describe, expect, it } from 'vitest';
import { readSettings } from '../src/lib/settings.ts';
import type { Measured } from '../src/model/assemble.ts';
import { readableName } from '../src/model/assemble.ts';
import { commitPuzzle, commit, createDraft, redo, undo, type Draft } from '../src/model/draft.ts';
import { edgeKey, squareKey } from '../src/model/geometry.ts';
import { addObject, isOccupiable, moveObject } from '../src/model/objects.ts';
import {
  currentJob,
  isUsable,
  putOnBoard,
  questionsFor,
  withPlaced,
  wouldReplace,
  type ReadingJob,
} from '../src/model/pageReading.ts';
import { puzzleSchema, type Puzzle } from '../src/model/puzzle.ts';
import { setVictim } from '../src/model/people.ts';
import { readRooms, readText } from '../src/model/reading.ts';
import { renameRoom, resizeBoard, roomAt } from '../src/model/rooms.ts';
import { acceptBoard, checkItem, needsReview, openItems } from '../src/model/review.ts';
import { measureBusy } from '../src/model/walls.ts';

const CORNERS = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const GRID = 'grid-1';

/** A 6 × 6 board with a page: a left room of three columns and a right one. */
function board(): Draft {
  const draft = createDraft(6, 6);
  const photo = { pictureId: 'page-1', corners: CORNERS, rows: 6, columns: 6 };
  return {
    ...draft,
    puzzle: {
      ...draft.puzzle,
      photos: ['page-1'],
      grids: [
        { ...draft.puzzle.grids[0]!, id: GRID, photo: { ...photo, at: { row: 0, column: 0 } } },
      ],
    },
  };
}
function measured(
  busy: Record<string, number> = {},
  change: Record<string, number> = {},
): Measured {
  const lines = new Map<string, number>();
  for (let row = 0; row < 6; row++) {
    for (let column = 0; column < 6; column++) {
      if (row > 0) lines.set(edgeKey(row, column, 'top'), 0);
      if (column > 0) lines.set(edgeKey(row, column, 'left'), column === 3 ? 1 : 0);
    }
  }
  for (const [edge, share] of Object.entries(change)) lines.set(edge, share);
  return { lines, busy };
}
const rooms = {
  roomMap: Array.from({ length: 6 }, () => ['A', 'A', 'A', 'B', 'B', 'B']),
  rooms: [
    { key: 'A', name: 'KITCHEN', floor: 'tile', confidence: 'high', labelSquares: ['1,2'] },
    { key: 'B', name: 'Dining Room', floor: 'plain', confidence: 'high' },
  ],
  otherFloors: [],
  openings: [{ kind: 'door', square: '2,3', side: 'right', confidence: 'high' }],
};
const thing = (type: string, name: string, ...squares: string[]) => ({
  type,
  name,
  squares,
  confidence: 'high',
});
const text = {
  title: 'THE LAST SUPPER',
  caseNumber: '12',
  difficulty: 'hard',
  people: [
    { name: 'Ann', clue: 'She was beside a [?].', isVictim: false, group: '', confidence: 'high' },
    { name: 'Bo', clue: '', isVictim: true, group: '', confidence: 'high' },
  ],
  generalClues: ['The killer left a glove.'],
  specialRules: [],
  legend: [
    { name: 'Table', type: 'table', canBeOccupied: true },
    { name: 'Chairs', type: 'chair', canBeOccupied: true },
    { name: 'Gong', type: 'other', canBeOccupied: false },
  ],
};
const job = (answers: Record<string, unknown>, used: string[] = []): ReadingJob => ({
  puzzleId: 'p',
  about: {},
  answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, JSON.stringify(v)])),
  problems: {},
  used,
});
const ROOMS = `rooms:${GRID}`;
const OBJECTS = `objects:${GRID}:0`;
const whys = (puzzle: Puzzle, kind: string) =>
  puzzle.review!.filter((item) => item.kind === kind).map((item) => item.why);

describe('putting a page on the board', () => {
  const all = {
    text,
    [ROOMS]: rooms,
    [OBJECTS]: {
      objects: [
        thing('chair', 'chair', '1,1'),
        thing('table', 'table', '2,2', '2,3'),
        thing('other', 'gong', '5,5'),
        thing('other', 'Gong', '6,6'),
        thing('lamp', 'lamp', '3,1'),
        thing('bed', 'bed', '4,4', '4,5'),
      ],
    },
  };
  const busy: Record<string, number> = Object.fromEntries(
    ['0,0', '1,1', '1,2', '4,4', '5,5', '3,3', '3,4', '4,0'].map((square) => [square, 0.5]),
  );
  busy['2,0'] = 0;
  const read = () => putOnBoard(board().puzzle, job(all), { [GRID]: measured(busy) }, []);

  it('draws rooms, floors, doors, objects and people, and saves', () => {
    const { puzzle, created, used } = read();
    expect(puzzleSchema.safeParse(puzzle).error).toBeUndefined();
    const [grid] = puzzle.grids;
    expect(grid!.rooms.map((room) => [room.name, room.squares.length])).toEqual([
      ['Kitchen', 18],
      ['Dining Room', 18],
    ]);
    expect(grid!.floors['0,0']).toBe('tile');
    expect(grid!.floors['0,5']).toBeUndefined();
    expect(grid!.edges['v:1:3']).toBe('door');
    expect(puzzle).toMatchObject({ title: 'The Last Supper', difficulty: 'Hard' });
    expect(puzzle.source.caseNumber).toBe('12');
    expect(puzzle.people.map((p) => [p.name, p.isVictim])).toEqual([
      ['Ann', false],
      ['Bo', true],
    ]);
    expect(used.sort()).toEqual([`drawn:${GRID}`, OBJECTS, ROOMS, 'text'].sort());
    // Both gongs share one new object, named as it was read first.
    expect(created.map((c) => c.object.name)).toEqual(['gong']);
    expect(grid!.objects.filter((o) => o.type === created[0]!.object.id)).toHaveLength(2);
  });

  it('follows the printed legend and turns what lies the other way', () => {
    const { objects } = read().puzzle.grids[0]!;
    expect(isOccupiable(objects.find((o) => o.type === 'table')!)).toBe(true);
    expect(objects.find((o) => o.type === 'chair')!.canBeOccupied).toBeUndefined();
    expect(objects.find((o) => o.type === 'bed')!.rotation).toBe(90);
  });

  it('asks about what our own checks doubt, however sure the answer is', () => {
    const { puzzle } = read();
    const about = (type: string) => {
      const object = puzzle.grids[0]!.objects.find((o) => o.type === type)!;
      return puzzle.review!.find((item) => item.targetId === object.id)?.why;
    };
    expect(about('chair')).toBeUndefined();
    expect(about('table')).toMatch(/how many squares/);
    expect(about('lamp')).toMatch(/nothing is drawn.*legend/);
    expect(whys(puzzle, 'opening')).toHaveLength(1);
    expect(whys(puzzle, 'person')).toEqual([expect.stringContaining('[?]')]);
    expect(puzzle.review!.filter((item) => item.kind === 'square').map((i) => i.squares)).toEqual([
      ['4,0'],
    ]);
  });

  it('marks a doubtful wall once, with all its pieces', () => {
    const lines = measured({}, { 'v:2:3': 0.1, 'v:3:3': 0.1, 'h:1:0': 0.9 });
    const { puzzle } = putOnBoard(board().puzzle, job({ [ROOMS]: rooms }), { [GRID]: lines }, []);
    const walls = puzzle.review!.filter((item) => item.kind === 'wall').map((i) => i.edges);
    expect(walls).toHaveLength(2);
    expect(walls).toContainEqual(['v:2:3', 'v:3:3']);
    expect(walls).toContainEqual(['h:1:0']);
  });

  it('leaves out squares that are cut away at the edge, and asks about them', () => {
    const map = rooms.roomMap.map((row, r) => row.map((k, c) => (r === 0 && c === 5 ? '.' : k)));
    map[3]![1] = '.';
    const { puzzle } = putOnBoard(
      board().puzzle,
      job({ [ROOMS]: { ...rooms, roomMap: map } }),
      { [GRID]: measured() },
      [],
    );
    expect(puzzle.grids[0]!.missing).toEqual(['0,5']);
    expect(whys(puzzle, 'cut')).toHaveLength(1);
  });

  it('adds the missing parts later without touching what was done since', () => {
    const first = putOnBoard(
      board().puzzle,
      job({ [OBJECTS]: { objects: [thing('table', 'table', '2,2')] } }),
      { [GRID]: measured() },
      [],
    );
    const { id } = roomAt(first.puzzle.grids[0]!, '0,0')!;
    const named = {
      ...first.puzzle,
      grids: [renameRoom(first.puzzle.grids[0]!, id, 'My name')],
    };
    const later = putOnBoard(
      named,
      job({ ...all, [OBJECTS]: { objects: [thing('table', 'table', '2,2')] } }, first.used),
      { [GRID]: measured() },
      [],
    );
    const [grid] = later.puzzle.grids;
    expect(grid!.rooms.map((room) => room.name)).toEqual(['My name', 'Dining Room']);
    expect(grid!.objects).toHaveLength(1);
    expect(isOccupiable(grid!.objects[0]!)).toBe(true);
    expect(later.puzzle.people).toHaveLength(2);
  });

  it('keeps people who are already there, with their ids and colors', () => {
    const before = read().puzzle;
    const again = putOnBoard(before, job({ text }), {}, []).puzzle;
    expect(again.people.map(({ id, color }) => [id, color])).toEqual(
      before.people.map(({ id, color }) => [id, color]),
    );
    expect(again.generalClues).toEqual(before.generalClues);
  });

  it('asks whether an unknown object can be occupied when there is no legend', () => {
    const answers = { [OBJECTS]: { objects: [thing('other', 'gong', '5,5')] } };
    const busy = { [GRID]: measured({ '4,4': 0.5 }) };
    const { puzzle, used } = putOnBoard(board().puzzle, job(answers), busy, []);
    expect(whys(puzzle, 'object')).toEqual(['Check whether it can be occupied.']);
    // The legend that comes later still decides.
    const [gong] = puzzle.grids[0]!.objects;
    const own = [{ ...gong!, id: gong!.type, name: 'gong', width: 1, height: 1 }].map((o) => ({
      id: o.id,
      name: o.name,
      width: o.width,
      height: o.height,
      canBeOccupied: true,
      hidden: false,
      createdAt: '2026-12-24T00:00:00.000Z',
    }));
    const later = putOnBoard(puzzle, job({ ...answers, text }, used), busy, own).puzzle;
    expect(later.grids[0]!.objects[0]!.canBeOccupied).toBe(false);
  });

  it('puts parts that come later where their squares are now', () => {
    const context = { newId: () => crypto.randomUUID(), remembered: [] };
    const answers = { [ROOMS]: rooms, [OBJECTS]: { objects: [thing('other', 'gong', '5,5')] } };
    const busy = { [GRID]: measured({ '4,4': 0.5, '2,1': 0.9 }) };
    const drawn = putOnBoard(board().puzzle, job({ [OBJECTS]: { objects: [] } }), busy, []);
    const taller = resizeBoard(drawn.puzzle.grids[0]!, 'top', 1, context);
    const moved = { ...drawn.puzzle, grids: [resizeBoard(taller, 'left', 2, context)] };
    const { puzzle, created } = putOnBoard(moved, job(answers, [`drawn:${GRID}`]), busy, []);
    const [grid] = puzzle.grids;
    expect(puzzleSchema.safeParse(puzzle).error).toBeUndefined();
    expect(grid!.objects.map((o) => o.squares)).toEqual([['5,6']]);
    // The picture is cut from the photo, so there the square keeps its number.
    expect(created[0]!.squares).toEqual(['4,4']);
    expect(roomAt(grid!, '1,2')!.name).toBe('Kitchen');
    expect(grid!.floors['1,2']).toBe('tile');
    expect(grid!.edges['v:2:5']).toBe('door');
    expect(puzzle.review!.filter((i) => i.kind === 'square').map((i) => i.squares)).toContainEqual([
      '3,3',
    ]);
  });

  it('drops doors that were on rows taken away since', () => {
    const context = { newId: () => crypto.randomUUID(), remembered: [] };
    const drawn = putOnBoard(
      board().puzzle,
      job({ [OBJECTS]: { objects: [] } }),
      { [GRID]: measured() },
      [],
    );
    const smaller = resizeBoard(drawn.puzzle.grids[0]!, 'top', -2, context);
    const { puzzle } = putOnBoard(
      { ...drawn.puzzle, grids: [smaller] },
      job({ [ROOMS]: rooms }, drawn.used),
      { [GRID]: measured() },
      [],
    );
    expect(puzzleSchema.safeParse(puzzle).error).toBeUndefined();
    expect(Object.values(puzzle.grids[0]!.edges)).not.toContain('door');
    expect(puzzle.grids[0]!.rooms.map((room) => room.name)).toEqual(['Kitchen', 'Dining Room']);
  });

  it('keeps the questions about rooms on other grids', () => {
    const start = board().puzzle;
    const first = putOnBoard(
      start,
      job({ [OBJECTS]: { objects: [] } }),
      { [GRID]: measured() },
      [],
    );
    const other = {
      id: 'q',
      kind: 'room' as const,
      gridId: 'grid-2',
      targetId: 'room-2',
      why: 'Check the name and the shape of this room.',
    };
    const second = { ...first.puzzle.grids[0]!, id: 'grid-2', rooms: [], edges: {} };
    const { puzzle } = putOnBoard(
      { ...first.puzzle, grids: [first.puzzle.grids[0]!, second], review: [other] },
      job({ [ROOMS]: rooms }, first.used),
      { [GRID]: measured() },
      [],
    );
    expect(puzzle.review).toContainEqual(other);
  });

  it('has printed squares and player marks in the same place after the board was moved', () => {
    const start = board();
    const context = { newId: () => crypto.randomUUID(), remembered: [] };
    const moved = resizeBoard(start.puzzle.grids[0]!, 'top', 1, context);
    const { puzzle } = putOnBoard(
      { ...start.puzzle, grids: [moved] },
      job({ [ROOMS]: rooms }),
      { [GRID]: measured() },
      [],
    );
    expect(puzzle.grids[0]).toMatchObject({ rows: 6, columns: 6 });
    expect(puzzle.grids[0]!.origin ?? { row: 0, column: 0 }).toEqual({ row: 0, column: 0 });
  });
});

describe('the answers that are kept', () => {
  it('forgets answers about other corners and knows when undo took the board away', () => {
    const { puzzle } = board();
    const id = puzzle.id;
    const fresh = { ...currentJob(puzzle, undefined), answers: { [ROOMS]: '{}', text: '{}' } };
    expect(currentJob(puzzle, fresh).answers).toEqual(fresh.answers);
    const [grid] = puzzle.grids;
    const photo = { ...grid!.photo!, rows: 7 };
    const changed = { ...puzzle, grids: [{ ...grid!, photo }] };
    expect(Object.keys(currentJob(changed, fresh).answers)).toEqual(['text']);
    expect(currentJob(puzzle, { ...fresh, used: [`drawn:${GRID}`, 'text'] }).used).toEqual([]);
    expect(currentJob({ ...puzzle, id: 'other' }, fresh).answers).toEqual({});
    expect(id).toBe(fresh.puzzleId);
  });

  /** Puts the answers on a board, the way `useReading` does. */
  const put = (draft: Draft, before: ReadingJob) => {
    const now = currentJob(draft.puzzle, before, draft.history);
    const { puzzle, used } = putOnBoard(draft.puzzle, now, { [GRID]: measured() }, []);
    const next = commitPuzzle(draft, puzzle);
    return { draft: next, job: withPlaced(now, used, next.history.current) };
  };
  const usedOn = ({ puzzle, history }: Draft, now: ReadingJob) =>
    currentJob(puzzle, now, history).used.sort();
  const answered = (draft: Draft, answers: Record<string, unknown>): ReadingJob => ({
    ...currentJob(draft.puzzle, undefined),
    answers: job(answers).answers,
  });

  it('counts a page with only a title as used, until undo', () => {
    const start = board();
    const read = put(start, answered(start, { text: { ...text, people: [] } }));
    expect(read.draft.puzzle.people).toEqual([]);
    expect(usedOn(read.draft, read.job)).toContain('text');
    expect(usedOn(undo(read.draft), read.job)).toEqual([]);
  });

  it('gives the answers back when undo brings an older drawing back, and redo uses them', () => {
    const start = board();
    const drawn = commit(start, addObject(start.puzzle.grids[0]!, 'chair', ['0,0'], 'a'));
    const read = put(drawn, answered(drawn, { [ROOMS]: rooms }));
    const all = [`drawn:${GRID}`, ROOMS];
    expect(usedOn(read.draft, read.job)).toEqual(all);
    const back = undo(read.draft);
    expect(back.puzzle.grids[0]!.objects).toHaveLength(1);
    expect(usedOn(back, read.job)).toEqual([]);
    expect(usedOn(redo(back), read.job)).toEqual(all);
    const again = put(back, read.job);
    expect(again.draft.puzzle.grids[0]!.rooms.map((room) => room.name)).toContain('Kitchen');
    expect(usedOn(again.draft, again.job)).toEqual(all);
  });

  it('goes by the board itself for answers from before the steps were kept', () => {
    const start = board();
    const read = put(start, answered(start, { [ROOMS]: rooms }));
    const { placed: _, ...old } = read.job;
    expect(usedOn(read.draft, old)).toEqual([`drawn:${GRID}`, ROOMS]);
    expect(usedOn(undo(read.draft), old)).toEqual([]);
  });

  it('leaves a cleared name of a grid alone when its rooms are drawn again', () => {
    const start = board();
    const second = { ...createDraft(5, 5).puzzle.grids[0]!, id: 'grid-2' };
    const two = { ...start, puzzle: { ...start.puzzle, grids: [start.puzzle.grids[0]!, second] } };
    const read = put(two, answered(two, { [ROOMS]: { ...rooms, heading: 'PADDOCK' } }));
    expect(read.draft.puzzle.grids[0]!.name).toBe('Paddock');
    // Wiped by hand, not with undo.
    const { photo, id } = two.puzzle.grids[0]!;
    const wiped = commit(read.draft, { ...createDraft(6, 6).puzzle.grids[0]!, id, photo });
    expect(usedOn(wiped, read.job)).toEqual([]);
    const again = put(wiped, read.job).draft.puzzle.grids[0]!;
    expect(again.rooms).toHaveLength(2);
    expect(again.name).toBe('');
    // Undo goes back to before it was named at all, so then it is named.
    expect(put(undo(read.draft), read.job).draft.puzzle.grids[0]!.name).toBe('Paddock');
  });

  it('asks three questions about a small board, and more about a large one', () => {
    const { puzzle } = board();
    expect(questionsFor(puzzle)).toHaveLength(3);
    const [grid] = puzzle.grids;
    const large = { ...grid!, photo: { ...grid!.photo!, rows: 16, columns: 16 } };
    expect(questionsFor({ ...puzzle, grids: [large] })).toHaveLength(6);
  });

  it('says when something drawn would be replaced', () => {
    const { puzzle } = board();
    expect(wouldReplace(puzzle, job({}))).toBe(false);
    const drawn = { ...puzzle, grids: [addObject(puzzle.grids[0]!, 'chair', ['0,0'], 'a')] };
    expect(wouldReplace(drawn, job({}))).toBe(true);
    expect(wouldReplace(drawn, job({}, [`drawn:${GRID}`]))).toBe(false);
  });

  it('refuses answers with nothing in them', () => {
    const { puzzle } = board();
    expect(isUsable(puzzle, { about: 'text' }, 'Sorry, I can’t.')).toBe(false);
    expect(isUsable(puzzle, { about: 'rooms', gridId: GRID }, '{"roomMap":[]}')).toBe(false);
    expect(isUsable(puzzle, { about: 'text' }, JSON.stringify(text))).toBe(true);
  });
});

describe('looking the board over', () => {
  const start = (): Draft => {
    const draft = board();
    const answers = {
      text,
      [ROOMS]: rooms,
      [OBJECTS]: { objects: [thing('sofa', 'sofa', '2,2', '2,3'), thing('lamp', 'lamp', '3,1')] },
    };
    const result = putOnBoard(draft.puzzle, job(answers), { [GRID]: measured() }, []);
    return commitPuzzle(draft, result.puzzle);
  };

  it('is one undo step', () => {
    const draft = start();
    expect(draft.history.steps).toHaveLength(1);
    expect(needsReview(draft.puzzle)).toBe(true);
    const back = undo(draft).puzzle;
    expect(needsReview(back)).toBe(false);
    expect(back.people).toEqual([]);
  });

  it('counts a changed thing as looked at, and undo brings the question back', () => {
    const draft = start();
    const [sofa] = draft.puzzle.grids[0]!.objects;
    const count = openItems(draft.puzzle).length;
    const moved = commit(draft, moveObject(draft.puzzle.grids[0]!, sofa!.id, 3, 1));
    expect(openItems(moved.puzzle)).toHaveLength(count - 1);
    expect(openItems(moved.puzzle).some((item) => item.targetId === sofa!.id)).toBe(false);
    expect(openItems(undo(moved).puzzle)).toHaveLength(count);
  });

  it('keeps the questions in place when rows are added at the top', () => {
    const draft = start();
    const count = openItems(draft.puzzle).length;
    const context = { newId: () => crypto.randomUUID(), remembered: [] };
    const next = commit(draft, resizeBoard(draft.puzzle.grids[0]!, 'top', 1, context));
    expect(openItems(next.puzzle)).toHaveLength(count);
    expect(next.puzzle.review!.find((item) => item.kind === 'opening')!.edges).toEqual(['v:2:3']);
  });

  it('mentions a missing victim and unreadable rules until they are fixed', () => {
    const answers = {
      text: {
        ...text,
        people: [text.people[0]],
        generalClues: ['The killer left a [?].'],
        specialRules: ['Nobody [?] alone.'],
      },
    };
    const before = board();
    const draft = commitPuzzle(before, putOnBoard(before.puzzle, job(answers), {}, []).puzzle);
    const about = (d: Draft) => openItems(d.puzzle).filter((i) => i.kind === 'case');
    expect(about(draft)).toHaveLength(2);
    const [ann] = draft.puzzle.people;
    const found = commitPuzzle(draft, setVictim(draft.puzzle, ann!.id));
    expect(about(found).map((i) => i.why)).toEqual([expect.stringContaining('[?]')]);
    const half = commitPuzzle(found, { ...found.puzzle, generalClues: ['A glove.'] });
    expect(about(half)).toHaveLength(1);
    const all = commitPuzzle(half, { ...half.puzzle, specialRules: ['Nobody was alone.'] });
    expect(about(all)).toEqual([]);
    expect(about(undo(all))).toHaveLength(1);
  });

  it('lets go of lines that are off the board after it got smaller', () => {
    const draft = start();
    const [grid] = draft.puzzle.grids;
    const edges = ['v:0:5', 'h:5:0'];
    const item = { id: 'w', kind: 'wall' as const, gridId: GRID, edges, why: 'x' };
    const context = { newId: () => crypto.randomUUID(), remembered: [] };
    const asked = { ...draft, puzzle: { ...draft.puzzle, review: [item] } };
    const next = commit(asked, resizeBoard(grid!, 'left', 1, context));
    expect(next.puzzle.review![0]!.edges).toEqual(['v:0:6', 'h:5:1']);
    const small = commit(asked, resizeBoard(grid!, 'bottom', -5, context));
    expect(small.puzzle.review![0]!.edges).toEqual(['v:0:5']);
    // Row 6 is a line below the last row, but no square has a left side there.
    const side = { ...item, edges: ['v:5:3'] };
    const shorter = commit(
      { ...asked, puzzle: { ...asked.puzzle, review: [side] } },
      resizeBoard(grid!, 'bottom', -1, context),
    );
    expect(shorter.puzzle.review).toEqual([]);
  });

  it('opens for playing once it is accepted', () => {
    const draft = start();
    const [first] = draft.puzzle.review!;
    const checked = checkItem(draft.puzzle, first!.id);
    expect(checked.review).toHaveLength(draft.puzzle.review!.length - 1);
    const accepted = acceptBoard(checked);
    expect(needsReview(accepted)).toBe(false);
    expect(puzzleSchema.safeParse(accepted).success).toBe(true);
  });
});

describe('what is taken from answers', () => {
  it('gives a name to the room it is printed in, even when the squares are wrong', () => {
    const map = rooms.roomMap.map((row) => row.map(() => 'B'));
    const answer = { ...rooms, roomMap: map };
    const { puzzle } = putOnBoard(
      board().puzzle,
      job({ [ROOMS]: answer }),
      { [GRID]: measured() },
      [],
    );
    expect(roomAt(puzzle.grids[0]!, '0,0')!.name).toBe('Kitchen');
    expect(readRooms(JSON.stringify(answer), 6, 6)!.rooms[0]!.label).toEqual(['0,1']);
  });

  it('writes capitals in a readable way', () => {
    expect(readableName('SANTA’S LODGE')).toBe('Santa’s Lodge');
    expect(readableName('BAR')).toBe('BAR');
    expect(readableName('McDuff')).toBe('McDuff');
  });

  it('keeps portraits that look like the others and drops odd ones', () => {
    const person = (name: string, portraitBox: number[]) => ({
      name,
      clue: 'x',
      isVictim: false,
      group: '',
      confidence: 'high',
      portraitPage: 1,
      portraitBox,
    });
    const people = [
      person('A', [100, 100, 200, 170]),
      person('B', [100, 300, 200, 370]),
      person('C', [100, 500, 205, 575]),
      person('D', [100, 100, 450, 480]),
      person('E', [0, 0, 1200, 10]),
    ];
    const found = readText(JSON.stringify({ ...text, people }))!.people;
    expect(found.map((p) => p.portrait !== undefined)).toEqual([true, true, true, false, false]);
    expect(found[0]!.portrait).toMatchObject({ page: 0, x: 0.1, y: 0.1 });
  });

  it('tells a drawn square from an empty one, also in dim light', () => {
    for (const paper of [250, 130]) {
      const [size, side] = [40, 4 * 40 + 40];
      const data = new Uint8ClampedArray(side * side * 4).fill(paper);
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          const [column, row] = [Math.floor(x / size - 0.5), Math.floor(y / size - 0.5)];
          const drawn = row === 1 && column === 2 && (x + y) % 6 < 3;
          if (drawn) data.fill(paper * 0.3, (y * side + x) * 4, (y * side + x) * 4 + 3);
        }
      }
      const busy = measureBusy({ data, width: side, height: side }, 4, 4, 0.5);
      expect(busy[squareKey(1, 2)]).toBeGreaterThan(0.2);
      expect(busy[squareKey(2, 2)]).toBeLessThan(0.05);
    }
  });
});

describe('settings', () => {
  it('ignores what makes no sense and keeps the rest', () => {
    const read = readSettings({
      theme: 'purple',
      volume: 900,
      timer: true,
      wallSize: 10,
      extra: 1,
    });
    expect(read).toMatchObject({ theme: 'device', volume: 50, timer: true, wallSize: 10 });
    expect(read).not.toHaveProperty('extra');
    expect(readSettings(undefined).model).toBe('gemini-3.5-flash-lite');
  });
});

describe('the name printed at a board', () => {
  const several = (name = '') => {
    const { puzzle } = board();
    const [grid] = puzzle.grids;
    return { ...puzzle, grids: [{ ...grid!, name }, { ...createDraft(6, 6).puzzle.grids[0]! }] };
  };
  const nameAfter = (puzzle: Puzzle, heading: string, used: string[] = [], more = {}) =>
    putOnBoard(
      puzzle,
      job({ [ROOMS]: { ...rooms, heading }, ...more }, used),
      { [GRID]: measured() },
      [],
    ).puzzle.grids[0]!.name;

  it('names a grid that has no name, when there are several', () => {
    expect(nameAfter(several(), 'PIT LANE')).toBe('Pit Lane');
    expect(nameAfter(several('Garage'), 'PIT LANE')).toBe('Garage');
    expect(nameAfter(board().puzzle, 'PIT LANE')).toBe('');
    expect(nameAfter(several(), '')).toBe('');
  });

  it('is left out when it is the title, a room or another grid', () => {
    expect(nameAfter(several(), 'Kitchen')).toBe('');
    expect(nameAfter(several(), 'The Last Supper', [], { text })).toBe('');
    const puzzle = several();
    const grids = [puzzle.grids[0]!, { ...puzzle.grids[1]!, name: 'Pit lane' }];
    expect(nameAfter({ ...puzzle, grids }, 'PIT LANE')).toBe('');
  });

  it('doesn’t come back after the player cleared it', () => {
    expect(nameAfter(several(), 'Pit Lane', [ROOMS, `drawn:${GRID}`])).toBe('');
  });

  it('keeps portraits for pre-existing people whose punctuation or apostrophe differs', () => {
    const base = board().puzzle;
    const pre = {
      ...base,
      people: [
        {
          id: 'p-doc',
          name: 'Dr. O’Brien',
          initial: 'D',
          color: '#2f6fb3',
          clue: '',
          isVictim: false,
          traits: [],
        },
      ],
    };
    const answer = {
      ...text,
      people: [
        {
          name: "Dr O'Brien",
          clue: 'He was in the Kitchen.',
          isVictim: false,
          group: '',
          confidence: 'high',
          portraitPage: 1,
          portraitBox: [100, 100, 200, 170],
        },
      ],
    };
    const result = putOnBoard(pre, job({ text: answer }), {}, []);
    expect(result.portraits).toHaveLength(1);
    expect(result.portraits[0]!.personId).toBe('p-doc');
  });
});
