import { describe, expect, it } from 'vitest';
import {
  attemptSchema,
  createAttempt,
  emptyBoard,
  type Attempt,
  type BoardState,
} from '../src/model/attempt.ts';
import { addObject, toggleOccupiable } from '../src/model/objects.ts';
import {
  changePresent,
  checkBasics,
  clearBoard,
  crossLines,
  fillSquares,
  hiddenByEdit,
  marginTexts,
  markAtPoint,
  marksAt,
  markSquares,
  namedInClue,
  placePerson,
  rowTarget,
  setMargin,
  setMarkColor,
  setMarkStyle,
  shadedSquares,
  shownMarks,
  squaresBetween,
  startAction,
  strikeElsewhere,
  targetSquares,
  withoutAbsent,
  type MarkTool,
} from '../src/model/play.ts';
import { createGrid, createPuzzle, type Grid, type Puzzle } from '../src/model/puzzle.ts';
import { changeRoom, cutSquares, paintRoom, resizeBoard, roomAt } from '../src/model/rooms.ts';
import { ruleFits, ruleSentence, toggleTarget } from '../src/model/rules.ts';
import {
  addTry,
  annotate,
  boardOfTry,
  cleanCopy,
  jumpTo,
  labelPoint,
  otherBranches,
  play,
  redoPlay,
  removeTry,
  renameLabel,
  restart,
  switchTry,
  tryBothWays,
  undoPlay,
} from '../src/model/session.ts';
import { typedInitial } from '../src/model/initials.ts';
import { addPeople, parsePeople } from '../src/model/people.ts';

let ids = 0;
const context = () => ({ newId: () => `r${ids++}`, remembered: [] });

describe('marks on a still or open board', () => {
  it('shows only the X on an object', () => {
    const grid = addObject(createGrid(6, 6), 'lamp', ['1,1'], 'lamp');
    const marks = { owners: { ann: 'possible' as const }, x: true, symbols: ['star' as const] };
    const board = { marks: { [grid.id]: { '1,1': marks, '2,2': marks } } };
    expect(shownMarks(board, grid)).toEqual([
      { square: '2,2', marks },
      { square: '1,1', marks: { ...marks, symbols: [] } },
    ]);
  });
});

/** A 6 by 6 board: a Bedroom top left with a chair and a table, a Bathroom top right. */
function setup(): { puzzle: Puzzle; grid: Grid; andy: string; irene: string } {
  let grid = paintRoom(createGrid(6, 6), ['0,0', '0,1', '1,0', '1,1'], context());
  grid = changeRoom(grid, roomAt(grid, '0,0')!.id, { name: 'Bedroom' });
  grid = paintRoom(grid, ['0,4', '0,5', '1,4', '1,5'], context());
  grid = changeRoom(grid, roomAt(grid, '0,4')!.id, { name: 'Bathroom' });
  grid = addObject(grid, 'chair', ['0,0'], 'chair');
  grid = addObject(grid, 'table', ['1,1'], 'table');
  const base = { ...createPuzzle(), grids: [grid] };
  const puzzle = addPeople(
    base,
    parsePeople('Andy: He sat on a chair in the Bedroom.\nIrene: She'),
  );
  return { puzzle, grid, andy: puzzle.people[0]!.id, irene: puzzle.people[1]!.id };
}

const stroke = (
  board: BoardState,
  grid: Grid,
  squares: string[],
  tool: MarkTool,
  options: Parameters<typeof startAction>[4] = {},
) => {
  const action = startAction(board, grid, squares[0]!, tool, options);
  return action ? markSquares(board, grid, squares, action).board : board;
};
const row = (n: number) => Array.from({ length: 6 }, (_, c) => `${n},${c}`);

describe('X marks on the lines of a placed person', () => {
  it('covers furniture and keeps initials, and leaves other people alone', () => {
    const { puzzle, grid, andy, irene } = setup();
    let board = stroke(emptyBoard(), grid, ['1,3'], 'mark', { ownerId: andy });
    board = placePerson(board, grid, irene, '4,0').board;
    board = placePerson(board, grid, andy, '1,0').board;
    const { board: crossed, count } = crossLines(board, puzzle, andy);
    // Five more in the row, one of them a table, and five in the column less the one that is taken.
    expect(count).toBe(9);
    expect(marksAt(crossed, grid, '1,1')!.x).toBe(true);
    expect(marksAt(crossed, grid, '1,3')).toMatchObject({
      x: true,
      owners: { [andy]: 'possible' },
    });
    expect(marksAt(crossed, grid, '1,0')).toBeUndefined();
    expect(marksAt(crossed, grid, '4,0')).toBeUndefined();
    expect(crossed.placements).toEqual(board.placements);
    expect(crossLines(crossed, puzzle, andy)).toEqual({ board: crossed, count: 0 });
  });

  it('does nothing for somebody who isn’t placed, and follows lines onto other grids', () => {
    const { puzzle, grid, andy } = setup();
    expect(crossLines(emptyBoard(), puzzle, andy).count).toBe(0);
    const second = createGrid(6, 6);
    const both = { ...puzzle, grids: [grid, second] };
    const { board } = placePerson(emptyBoard(), grid, andy, '3,3');
    expect(crossLines(board, both, andy).count).toBe(10);
    expect(crossLines(board, { ...both, multiGridShading: 'rows' }, andy).count).toBe(16);
  });
});

describe('checking the basics', () => {
  const people = addPeople(createPuzzle(4, 4), parsePeople('Ann\nBob\nCid')).people;
  const [ann, bob, cid] = people.map(({ id }) => id) as [string, string, string];
  const grid = createGrid(4, 4);
  const puzzle: Puzzle = { ...createPuzzle(4, 4), grids: [grid], people };
  const placed = (...places: [string, string, Grid?][]) =>
    places.reduce(
      (board, [id, square, on]) => placePerson(board, on ?? grid, id, square).board,
      emptyBoard(),
    );
  const names = (list: { name: string }[]) => list.map(({ name }) => name);

  it('is content when everybody has a row and column, also with empty lines left', () => {
    const board = placed([ann, '0,0'], [bob, '1,1'], [cid, '3,2']);
    expect(checkBasics(puzzle, board)).toEqual({ missing: [], shared: [] });
  });

  it('names who is missing and who shares a line, counting from 1', () => {
    const { missing, shared } = checkBasics(puzzle, placed([ann, '2,0'], [bob, '2,3']));
    expect(names(missing)).toEqual(['Cid']);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ line: 'row', number: 3, gridId: grid.id });
    expect(names(shared[0]!.people)).toEqual(['Ann', 'Bob']);
    const three = checkBasics(puzzle, placed([ann, '0,1'], [bob, '2,1'], [cid, '3,1']));
    expect(three.shared.map(({ line, number, people }) => [line, number, people.length])).toEqual([
      ['column', 2, 3],
    ]);
  });

  it('counts somebody whose square was cut away as missing', () => {
    const board = placed([ann, '0,0'], [bob, '1,1'], [cid, '3,2']);
    const cut = { ...puzzle, grids: [cutSquares(grid, ['3,2'], true, context())] };
    expect(names(checkBasics(cut, board).missing)).toEqual(['Cid']);
  });

  it('looks across grids only along lines that run on', () => {
    const second = createGrid(4, 4);
    const both: Puzzle = { ...puzzle, grids: [grid, second] };
    const board = placed([ann, '0,0'], [bob, '0,0', second], [cid, '1,1']);
    const lines = (multiGridShading: Puzzle['multiGridShading']) =>
      checkBasics({ ...both, multiGridShading }, board).shared.map(({ line }) => line);
    expect(lines('separate')).toEqual([]);
    expect(lines('rows')).toEqual(['row']);
    expect(lines('columns')).toEqual(['column']);
    expect(lines('continuous')).toEqual(['row', 'column']);
  });
});

describe('marking', () => {
  it('adds ten marks in one drag, and one undo removes them all', () => {
    const { puzzle, grid, andy } = setup();
    const ten = [...row(3), ...row(4).slice(0, 4)];
    const start = createAttempt(puzzle);
    const marked = play(start, stroke(start.board, grid, ten, 'mark', { ownerId: andy }), 'x');
    expect(Object.keys(marked.board.marks[grid.id]!)).toHaveLength(10);
    expect(marked.board.placements).toEqual({});
    expect(undoPlay(marked).board).toEqual(emptyBoard());
    expect(attemptSchema.safeParse(marked).error).toBeUndefined();
  });

  it('strikes one person without touching the others, and restores them', () => {
    const { grid, andy, irene } = setup();
    let board = stroke(emptyBoard(), grid, row(3), 'mark', { ownerId: andy });
    board = stroke(board, grid, row(3), 'mark', { ownerId: irene });
    board = stroke(board, grid, ['3,0', '3,1'], 'strike', { ownerId: andy });
    expect(marksAt(board, grid, '3,0')!.owners).toEqual({
      [andy]: 'eliminated',
      [irene]: 'possible',
    });
    expect(marksAt(board, grid, '3,2')!.owners[andy]).toBe('possible');
    // A drag that adds doesn't bring struck initials back; starting on one does.
    const added = stroke(board, grid, ['4,0', '3,0'], 'mark', { ownerId: andy });
    expect(marksAt(added, grid, '3,0')!.owners[andy]).toBe('eliminated');
    const restored = stroke(board, grid, ['3,0'], 'strike', { ownerId: andy });
    expect(marksAt(restored, grid, '3,0')!.owners[andy]).toBe('possible');
  });

  it('keeps initials under an X, and lets only an X onto blocking objects', () => {
    const { grid, andy } = setup();
    let board = stroke(emptyBoard(), grid, row(1), 'mark', { ownerId: andy });
    expect(marksAt(board, grid, '1,1')).toBeUndefined();
    const before = board;
    board = stroke(board, grid, row(1), 'x');
    expect(marksAt(board, grid, '1,0')).toEqual({
      owners: { [andy]: 'possible' },
      x: true,
      symbols: [],
    });
    expect(marksAt(board, grid, '1,1')).toEqual({ owners: {}, x: true, symbols: [] });
    expect(stroke(board, grid, row(1), 'x')).toEqual(before);
  });

  it('lets a chair hold a person, and a table only once it can be occupied', () => {
    const { grid, andy } = setup();
    expect(placePerson(emptyBoard(), grid, andy, '0,0').result).toBe('placed');
    expect(placePerson(emptyBoard(), grid, andy, '1,1').result).toBe('blocked');
    const changed = toggleOccupiable(grid, 'table');
    expect(placePerson(emptyBoard(), changed, andy, '1,1').result).toBe('placed');
  });

  it('erases one owner, or everything including the person', () => {
    const { grid, andy, irene } = setup();
    let board = stroke(emptyBoard(), grid, ['3,3'], 'mark', { ownerId: andy });
    board = stroke(board, grid, ['3,3'], 'mark', { ownerId: irene });
    board = stroke(board, grid, ['3,3'], 'symbol', { symbol: 'star' });
    board = placePerson(board, grid, irene, '3,3').board;
    const one = stroke(board, grid, ['3,3'], 'erase', { ownerId: andy });
    expect(marksAt(one, grid, '3,3')!.owners).toEqual({ [irene]: 'possible' });
    expect(one.placements[irene]).toBeDefined();
    expect(stroke(board, grid, ['3,3'], 'erase')).toEqual(emptyBoard());
  });

  it('joins squares passed over quickly', () => {
    expect(squaresBetween('0,0', '0,3')).toEqual(['0,0', '0,1', '0,2', '0,3']);
    expect(squaresBetween('2,2', '2,2')).toEqual(['2,2']);
  });
});

describe('initials on the keyboard', () => {
  const owners = ['A', 'Al', 'X', 'Bo'].map((mark) => ({ id: mark, mark }));
  it('select a person, two keys included, and X is the tool', () => {
    expect(typedInitial(owners, '', 'a', false).id).toBe('A');
    expect(typedInitial(owners, 'a', 'l', false).id).toBe('Al');
    expect(typedInitial(owners, 'b', 'o', false).id).toBe('Bo');
    expect(typedInitial(owners, '', 'b', false)).toEqual({ text: 'b', id: undefined });
    expect(typedInitial(owners, '', 'x', false).x).toBe(true);
    expect(typedInitial(owners, '', 'X', true).id).toBe('X');
  });
});

describe('placing', () => {
  it('leaves the hidden marks under a person alone', () => {
    const { grid, andy } = setup();
    const { board } = placePerson(emptyBoard(), grid, andy, '3,3');
    const crossed = stroke(board, grid, ['3,3', '3,4'], 'x');
    expect(crossed).toBe(board);
    expect(Object.keys(stroke(board, grid, row(3), 'x').marks[grid.id]!)).toHaveLength(5);
  });

  it('moves a person placed twice, allows two in a row, and never shares a square', () => {
    const { grid, andy, irene } = setup();
    let { board } = placePerson(emptyBoard(), grid, andy, '3,3');
    board = placePerson(board, grid, andy, '4,4').board;
    expect(board.placements).toEqual({ [andy]: { gridId: grid.id, square: '4,4' } });
    expect(placePerson(board, grid, irene, '4,0').result).toBe('placed');
    expect(placePerson(board, grid, irene, '4,4').result).toBe('taken');
    expect(placePerson(board, grid, andy, '4,4')).toEqual({
      board: emptyBoard(),
      result: 'removed',
    });
  });

  it('shades the row and column without adding a mark, and leaves X marks when removed', () => {
    const { puzzle, grid, andy } = setup();
    const crossed = stroke(emptyBoard(), grid, row(3), 'x');
    const { board } = placePerson(crossed, grid, andy, '4,2');
    expect(board.marks).toBe(crossed.marks);
    const shaded = shadedSquares(puzzle, board).get(grid.id)!;
    expect(shaded.size).toBe(10);
    expect(shaded.has('4,2')).toBe(false);
    const erased = stroke(board, grid, ['4,2'], 'erase');
    expect(shadedSquares(puzzle, erased).get(grid.id)!.size).toBe(0);
    expect(erased.marks).toEqual(crossed.marks);
  });

  it('shades one grid or all of them', () => {
    const { puzzle, grid, andy } = setup();
    const second = createGrid(5, 5);
    const two: Puzzle = { ...puzzle, grids: [grid, second] };
    const { board } = placePerson(emptyBoard(), grid, andy, '4,2');
    expect(shadedSquares(two, board).get(second.id)!.size).toBe(0);
    const joined = shadedSquares({ ...two, multiGridShading: 'continuous' }, board);
    expect(joined.get(second.id)!.size).toBe(9);
    expect(joined.get(second.id)!.has('4,2')).toBe(true);
  });
});

describe('marks and board edits', () => {
  it('stay on their squares when the board grows at the top and left', () => {
    const { grid, andy } = setup();
    let board = stroke(emptyBoard(), grid, ['3,3'], 'mark', { ownerId: andy });
    board = setMargin(board, grid, 'rows', 3, 'A');
    const taller = resizeBoard(resizeBoard(grid, 'top', 2, context()), 'left', 1, context());
    expect(marksAt(board, taller, '5,4')!.owners).toEqual({ [andy]: 'possible' });
    expect(marksAt(board, taller, '3,3')).toBeUndefined();
    expect(marginTexts(board, taller).rows[5]).toBe('A');
    const added = stroke(board, taller, ['0,0'], 'x');
    expect(
      attemptSchema.safeParse({ ...createAttempt(createPuzzle()), board: added }).success,
    ).toBe(true);
  });

  it('are counted when an edit covers them, and kept', () => {
    const { puzzle, grid, andy } = setup();
    let board = stroke(emptyBoard(), grid, ['3,3', '3,4'], 'mark', { ownerId: andy });
    board = placePerson(board, grid, andy, '5,5').board;
    const edited = cutSquares(addObject(grid, 'box', ['3,3'], 'b'), ['5,5'], true, context());
    expect(hiddenByEdit(puzzle, { ...puzzle, grids: [edited] }, board)[0]!.squares).toEqual([
      '3,3',
      '5,5',
    ]);
    expect(hiddenByEdit(puzzle, puzzle, board)).toEqual([]);
    expect(
      hiddenByEdit(puzzle, { ...puzzle, grids: [createGrid(4, 4)] }, board)[0]!.squares,
    ).toHaveLength(3);
  });
});

describe('several squares at once', () => {
  it('fills a room only where nothing is, and strikes everywhere else', () => {
    const { puzzle, grid, andy } = setup();
    const places = targetSquares(puzzle, { kind: 'room', roomId: grid.rooms[0]!.id });
    expect(places[0]!.squares).toEqual(['0,0', '0,1', '1,0']);
    const filled = fillSquares(emptyBoard(), places, andy);
    expect(filled.count).toBe(3);
    const line = targetSquares(puzzle, rowTarget(grid, 3));
    const both = fillSquares(filled.board, line, andy).board;
    const struck = strikeElsewhere(both, puzzle, places, andy);
    expect(struck.count).toBe(6);
    expect(marksAt(struck.board, grid, '0,1')!.owners[andy]).toBe('possible');
    expect(marksAt(struck.board, grid, '3,0')!.owners[andy]).toBe('eliminated');
    expect(clearBoard(struck.board)).toEqual(emptyBoard());
  });
});

describe('rules', () => {
  it('read as sentences and change no marks', () => {
    const { puzzle, grid, andy, irene } = setup();
    const rooms = grid.rooms.map((room) => ({ kind: 'room' as const, roomId: room.id }));
    const person = (personId: string) => ({ kind: 'person' as const, personId });
    const say = (type: Parameters<typeof ruleFits>[0], targets: Parameters<typeof ruleFits>[1]) =>
      ruleSentence(puzzle, { type, targets });
    expect(say('in-one-of', [...rooms, person(irene)])).toBe(
      'Irene is in the Bedroom or the Bathroom',
    );
    expect(say('not-in-any', [person(irene), rowTarget(grid, 2)])).toBe('Irene is not in row 3');
    expect(say('together', [person(andy), person(irene)])).toBe('Andy and Irene are together');
    expect(say('alone', [person(andy)])).toBe('Andy is alone');
    expect(say('in-one-of', [person('gone'), { kind: 'room', roomId: 'gone' }])).toBe(
      'someone removed is in a removed room',
    );
    expect(ruleFits('in-one-of', rooms)).toBe(false);
    expect(ruleFits('together', [person(andy)])).toBe(false);
    expect(toggleTarget(rooms, { ...rooms[0]! })).toEqual([rooms[1]]);
  });

  it('find rooms and objects named in a clue', () => {
    const { puzzle, grid } = setup();
    expect(namedInClue(puzzle, puzzle.people[0]!.clue)).toEqual({
      rooms: [grid.rooms[0]!.id],
      objects: ['chair'],
      people: [],
      grids: [],
    });
    expect(namedInClue(puzzle, 'He was charitable')).toEqual({
      rooms: [],
      objects: [],
      people: [],
      grids: [],
    });
  });
});

describe('history', () => {
  const step = (attempt: Attempt, grid: Grid, square: string) =>
    play(attempt, stroke(attempt.board, grid, [square], 'x'), `X on ${square}`);

  it('returns to a labeled point, keeps notes, and keeps the path left behind', () => {
    const { puzzle, grid } = setup();
    let attempt = step(createAttempt(puzzle), grid, '3,0');
    attempt = labelPoint(attempt, 'Guessed Irene');
    const label = attempt.history.labels[0]!;
    const there = attempt.board;
    attempt = step(step(attempt, grid, '3,1'), grid, '3,2');
    const left = attempt.board;
    attempt = annotate(attempt, { notes: { ...attempt.notes, general: 'Wrong guess' } });
    attempt = jumpTo(attempt, label.stepId);
    expect(attempt.board).toEqual(there);
    expect(attempt.notes.general).toBe('Wrong guess');
    expect(redoPlay(attempt).board).not.toEqual(there);
    attempt = step(attempt, grid, '4,4');
    const [branch, ...more] = otherBranches(attempt.history);
    expect(more).toEqual([]);
    expect(branch!.steps).toHaveLength(2);
    expect(jumpTo(attempt, branch!.tip).board).toEqual(left);
    expect(renameLabel(attempt, label.id, 'New').history.labels[0]!.text).toBe('New');
    expect(renameLabel(attempt, label.id, '').history.labels).toEqual([]);
    expect(attemptSchema.safeParse(attempt).error).toBeUndefined();
  });

  it('keeps two tries apart, with their own undo and shared notes', () => {
    const { puzzle, grid } = setup();
    const start = step(createAttempt(puzzle), grid, '3,0');
    let attempt = tryBothWays(start, 'Two ways');
    const [a, b] = attempt.tries.map((t) => t.id) as [string, string];
    expect(attempt.tries.map((t) => t.name)).toEqual(['Try A', 'Try B']);
    attempt = undoPlay(step(step(attempt, grid, '4,0'), grid, '4,1'));
    const inA = attempt.board;
    attempt = switchTry(attempt, b);
    expect(attempt.board).toEqual(start.board);
    attempt = annotate(attempt, { notes: { ...attempt.notes, general: 'Shared' } });
    attempt = step(attempt, grid, '5,5');
    expect(boardOfTry(attempt, a)).toEqual(inA);
    expect(attemptSchema.safeParse(attempt).error).toBeUndefined();
    const back = switchTry(attempt, a);
    expect(back.board).toEqual(inA);
    expect(back.notes.general).toBe('Shared');
    // The step undone in A before leaving can still be redone.
    expect(marksAt(redoPlay(back).board, grid, '4,1')!.x).toBe(true);
    expect(addTry(back).tries.map((t) => t.name)).toEqual(['Try A', 'Try B', 'Try C']);
    expect(removeTry(back, a).board).toEqual(inA);
    expect(attemptSchema.safeParse(removeTry(back, a)).error).toBeUndefined();
  });

  it('starts a clean copy with placed people and their margin labels only', () => {
    const { puzzle, grid, andy } = setup();
    let board = stroke(emptyBoard(), grid, row(3), 'x');
    board = placePerson(board, grid, andy, '4,2').board;
    board = setMargin(board, grid, 'rows', 4, 'A, I');
    board = setMargin(board, grid, 'columns', 0, 'I');
    const attempt = play(createAttempt(puzzle), board, 'Set up');
    const clean = cleanCopy(attempt, puzzle);
    expect(clean.board.marks).toEqual({});
    expect(clean.board.placements).toEqual(board.placements);
    expect(marginTexts(clean.board, grid).rows[4]).toBe('A');
    expect(marginTexts(clean.board, grid).columns[0]).toBe('');
    const before = clean.tries.find((t) => t.id !== clean.openTry)!;
    expect(switchTry(clean, before.id).board).toEqual(board);
    expect(attemptSchema.safeParse(clean).error).toBeUndefined();
  });

  it('restarts with a blank board and keeps the old attempt', () => {
    const { puzzle, grid } = setup();
    const attempt = step(createAttempt(puzzle), grid, '3,0');
    const { old, fresh } = restart(attempt);
    expect(old.status).toBe('abandoned');
    expect(old.board).toEqual(attempt.board);
    expect(fresh.board).toEqual(emptyBoard());
    expect(fresh.puzzleId).toBe(puzzle.id);
  });
});

describe('people who were deleted from the case', () => {
  const deleted = () => {
    const { puzzle, grid, andy, irene } = setup();
    const { board } = placePerson(emptyBoard(), grid, andy, '3,3');
    const without = { ...puzzle, people: puzzle.people.filter((p) => p.id !== andy) };
    return { puzzle, without, grid, andy, irene, board };
  };

  it('hold no square and shade no line', () => {
    const { puzzle, without, grid, irene, board } = deleted();
    expect(shadedSquares(puzzle, board).get(grid.id)!.size).toBeGreaterThan(0);
    expect(shadedSquares(without, board).get(grid.id)!.size).toBe(0);
    expect(placePerson(board, grid, irene, '3,3').result).toBe('taken');
    expect(placePerson(withoutAbsent(without, board), grid, irene, '3,3').result).toBe('placed');
    expect(withoutAbsent(puzzle, board)).toBe(board);
  });

  it('keep their place while the board changes, for when undo brings them back', () => {
    const { without, grid, andy, irene, board } = deleted();
    const next = changePresent(without, board, (b) => placePerson(b, grid, irene, '4,4').board);
    expect(Object.keys(next.placements).sort()).toEqual([andy, irene].sort());
    expect(changePresent(without, board, (b) => b)).toBe(board);
  });
});

describe('initials under an X', () => {
  it('don’t decide what a stroke does', () => {
    const { grid, andy } = setup();
    const marked = markSquares(emptyBoard(), grid, ['3,3'], {
      tool: 'mark',
      ownerId: andy,
      on: true,
      restore: false,
    }).board;
    const crossed = markSquares(marked, grid, ['3,3'], { tool: 'x', on: true }).board;
    const options = { ownerId: andy, symbol: 'star' as const };
    expect(startAction(crossed, grid, '3,3', 'mark', options)).toBeUndefined();
    expect(startAction(crossed, grid, '3,4', 'mark', options)).toMatchObject({ on: true });
  });
});

describe('per-letter color on a square', () => {
  it('sets, resets, survives strike, clears on remove, and validates in attemptSchema', () => {
    const { puzzle, grid, andy, irene } = setup();
    let board = stroke(emptyBoard(), grid, ['3,3'], 'mark', { ownerId: andy });
    board = stroke(board, grid, ['3,3'], 'mark', { ownerId: irene });

    const colored = setMarkColor(board, grid, '3,3', andy, '#12ab34');
    expect(marksAt(colored, grid, '3,3')?.colors).toEqual({ [andy]: '#12ab34' });
    // Setting the same color is a no-op so undo doesn't record empty steps.
    expect(setMarkColor(colored, grid, '3,3', andy, '#12ab34')).toBe(colored);
    // Attempt with per-letter color validates and supports undo/redo.
    const a0 = createAttempt(puzzle);
    const a1 = play(a0, colored, 'Colored letter');
    expect(attemptSchema.safeParse(a1).success).toBe(true);
    expect(marksAt(undoPlay(a1).board, grid, '3,3')).toBeUndefined();
    expect(marksAt(redoPlay(undoPlay(a1)).board, grid, '3,3')?.colors).toEqual({
      [andy]: '#12ab34',
    });

    // Striking and restoring keeps the custom color.
    const struck = stroke(colored, grid, ['3,3'], 'strike', { ownerId: andy });
    expect(marksAt(struck, grid, '3,3')?.colors).toEqual({ [andy]: '#12ab34' });
    const restored = stroke(struck, grid, ['3,3'], 'strike', { ownerId: andy });
    expect(marksAt(restored, grid, '3,3')?.colors).toEqual({ [andy]: '#12ab34' });

    // Removing the mark drops its custom color and removes the empty colors map.
    const removed = stroke(colored, grid, ['3,3'], 'mark', { ownerId: andy });
    expect(marksAt(removed, grid, '3,3')?.colors).toBeUndefined();

    // Resetting to default removes only that owner's override.
    const both = setMarkColor(colored, grid, '3,3', irene, '#ff00aa');
    const resetOne = setMarkColor(both, grid, '3,3', andy, undefined);
    expect(marksAt(resetOne, grid, '3,3')?.colors).toEqual({ [irene]: '#ff00aa' });
    const resetAll = setMarkColor(resetOne, grid, '3,3', irene, undefined);
    expect(marksAt(resetAll, grid, '3,3')?.colors).toBeUndefined();
    expect(setMarkColor(resetAll, grid, '3,3', irene, undefined)).toBe(resetAll);

    // Ignored under an X or when the owner has no mark on that square.
    const crossed = markSquares(colored, grid, ['3,3'], { tool: 'x', on: true }).board;
    expect(setMarkColor(crossed, grid, '3,3', andy, '#000000')).toBe(crossed);
    expect(setMarkColor(colored, grid, '4,4', andy, '#000000')).toBe(colored);
  });

  it('picks the nearest letter when multiple letters share a square', () => {
    expect(markAtPoint([], false, { x: 0.5, y: 0.5 })).toBeUndefined();
    expect(markAtPoint(['a'], false, { x: 0.1, y: 0.1 })).toBe('a');
    // 4 letters lay out in a 2x2 grid: a top-left, b top-right, c bottom-left, d bottom-right.
    expect(markAtPoint(['a', 'b', 'c', 'd'], false, { x: 0.25, y: 0.25 })).toBe('a');
    expect(markAtPoint(['a', 'b', 'c', 'd'], false, { x: 0.75, y: 0.25 })).toBe('b');
    expect(markAtPoint(['a', 'b', 'c', 'd'], false, { x: 0.25, y: 0.75 })).toBe('c');
    expect(markAtPoint(['a', 'b', 'c', 'd'], false, { x: 0.75, y: 0.75 })).toBe('d');
  });

  it('sets, combines, resets, survives strike, clears on remove/erase, and validates per-letter styles', () => {
    const { puzzle, grid, andy, irene } = setup();
    let board = stroke(emptyBoard(), grid, ['3,3'], 'mark', { ownerId: andy });
    board = stroke(board, grid, ['3,3'], 'mark', { ownerId: irene });

    const styled = setMarkStyle(board, grid, '3,3', andy, {
      bold: true,
      italic: true,
      underline: true,
      size: 'large',
    });
    expect(marksAt(styled, grid, '3,3')?.styles).toEqual({
      [andy]: { bold: true, italic: true, underline: true, size: 'large' },
    });
    // Equivalent style is a no-op so undo doesn't record empty steps.
    expect(
      setMarkStyle(styled, grid, '3,3', andy, {
        bold: true,
        italic: true,
        underline: true,
        size: 'large',
      }),
    ).toBe(styled);
    // Setting all-false / default on an unstyled mark is a no-op.
    expect(setMarkStyle(board, grid, '3,3', andy, { bold: false, italic: false })).toBe(board);

    // Validates in attemptSchema and participates in undo/redo alongside color.
    const bothLook = setMarkColor(styled, grid, '3,3', andy, '#12ab34');
    const a1 = play(createAttempt(puzzle), bothLook, 'Styled letter');
    expect(attemptSchema.safeParse(a1).success).toBe(true);
    expect(marksAt(undoPlay(a1).board, grid, '3,3')).toBeUndefined();
    expect(marksAt(redoPlay(undoPlay(a1)).board, grid, '3,3')?.styles).toEqual({
      [andy]: { bold: true, italic: true, underline: true, size: 'large' },
    });

    // Striking and restoring keeps the style.
    const struck = stroke(styled, grid, ['3,3'], 'strike', { ownerId: andy });
    expect(marksAt(struck, grid, '3,3')?.styles).toEqual({
      [andy]: { bold: true, italic: true, underline: true, size: 'large' },
    });
    const restored = stroke(struck, grid, ['3,3'], 'strike', { ownerId: andy });
    expect(marksAt(restored, grid, '3,3')?.styles).toEqual({
      [andy]: { bold: true, italic: true, underline: true, size: 'large' },
    });

    // Removing the mark or erasing that owner drops its style and cleans up the empty map.
    const removed = stroke(styled, grid, ['3,3'], 'mark', { ownerId: andy });
    expect(marksAt(removed, grid, '3,3')?.styles).toBeUndefined();
    const erased = markSquares(styled, grid, ['3,3'], { tool: 'erase', ownerId: andy }).board;
    expect(marksAt(erased, grid, '3,3')?.styles).toBeUndefined();

    // Toggling off individual flags keeps remaining ones; clearing all removes the entry.
    const twoOwners = setMarkStyle(styled, grid, '3,3', irene, { size: 'small' });
    const onlySmall = setMarkStyle(twoOwners, grid, '3,3', andy, {
      bold: false,
      italic: false,
      underline: false,
      size: undefined,
    });
    expect(marksAt(onlySmall, grid, '3,3')?.styles).toEqual({ [irene]: { size: 'small' } });
    const cleared = setMarkStyle(onlySmall, grid, '3,3', irene, undefined);
    expect(marksAt(cleared, grid, '3,3')?.styles).toBeUndefined();
    expect(setMarkStyle(cleared, grid, '3,3', irene, undefined)).toBe(cleared);

    // Ignored under an X, on an unmarked square, or on a square with a placed person.
    const crossed = markSquares(styled, grid, ['3,3'], { tool: 'x', on: true }).board;
    expect(setMarkStyle(crossed, grid, '3,3', andy, { bold: true })).toBe(crossed);
    expect(setMarkStyle(styled, grid, '4,4', andy, { bold: true })).toBe(styled);
    const placed = placePerson(styled, grid, andy, '3,3').board;
    expect(setMarkStyle(placed, grid, '3,3', irene, { italic: true })).toBe(placed);
  });
});
