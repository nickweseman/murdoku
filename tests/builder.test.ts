import { describe, expect, it } from 'vitest';
import {
  commit,
  createDraft,
  currentGrid,
  readDraft,
  redo,
  rememberedRooms,
  undo,
} from '../src/model/draft.ts';
import { createHistory, goTo, historySchema } from '../src/model/history.ts';
import {
  addObject,
  dropSquares,
  duplicateObject,
  flipObject,
  isOccupiable,
  moveObject,
  objectAt,
  removeObject,
  rotateObject,
  toggleOccupiable,
} from '../src/model/objects.ts';
import { createPuzzle, gridSchema, type Grid, type Room } from '../src/model/puzzle.ts';
import {
  addWalls,
  claimRegion,
  joinArea,
  openRegions,
  removeEdges,
  renameRoom,
  roomAt,
} from '../src/model/rooms.ts';
import {
  applyStroke,
  extendStroke,
  startStroke,
  type DrawTool,
  type Point,
} from '../src/model/strokes.ts';

const blank = (rows = 6, columns = 6): Grid => createPuzzle(rows, columns).grids[0]!;

function context(remembered: Room[] = []) {
  let next = 0;
  const prefix = crypto.randomUUID();
  return { newId: () => `${prefix}-${next++}`, remembered };
}

/** Drags through the points and lets go. */
function drag(grid: Grid, tool: DrawTool, points: [x: number, y: number][], remembered?: Room[]) {
  const [first, ...rest] = points.map(([x, y]): Point => ({ x, y }));
  let stroke = startStroke(tool, first!, grid);
  for (const point of rest) stroke = extendStroke(stroke, point, grid);
  const result = applyStroke(grid, stroke, context(remembered), true);
  expect(gridSchema.safeParse(result).error).toBeUndefined();
  return result;
}

const named = (grid: Grid, square: string, name: string) =>
  renameRoom(grid, roomAt(grid, square)!.id, name);
const nameAt = (grid: Grid, square: string) => roomAt(grid, square)?.name;

/** Kitchen on the left half, Hall on the right. */
function twoRooms(): Grid {
  const split = drag(blank(), 'wall', [
    [3, 0],
    [3, 6],
  ]);
  return named(named(split, '0,0', 'Kitchen'), '0,5', 'Hall');
}

describe('wall pen', () => {
  it('follows the pointer around a corner in one stroke and closes a room', () => {
    const grid = drag(blank(), 'wall', [
      [2, 0.1],
      [2.1, 2],
      [0, 2.1],
    ]);
    expect(Object.keys(grid.edges).sort()).toEqual(['h:2:0', 'h:2:1', 'v:0:2', 'v:1:2']);
    expect(grid.rooms).toHaveLength(1);
    expect(grid.rooms[0]!.squares).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });

  it('leaves the large remaining area as blank paper until it is claimed', () => {
    const grid = drag(blank(), 'rectangle', [
      [0.5, 0.5],
      [1.5, 1.5],
    ]);
    const [open] = openRegions(grid);
    expect(open).toHaveLength(32);
    expect(claimRegion(grid, open!, 'garden').rooms).toHaveLength(2);
  });

  it('shortens when dragged straight back', () => {
    const grid = drag(blank(), 'wall', [
      [1, 1],
      [4, 1],
      [2, 1],
    ]);
    expect(Object.keys(grid.edges)).toEqual(['h:1:1']);
  });

  it('adds one segment on a tap, and nothing on the outer border', () => {
    expect(drag(blank(), 'wall', [[2.5, 3.1]]).edges).toEqual({ 'h:3:2': 'wall' });
    const grid = blank();
    expect(
      drag(grid, 'wall', [
        [0, 0],
        [6, 0],
      ]),
    ).toBe(grid);
  });
});

describe('wall eraser', () => {
  it('merges two rooms through a gap, keeping the larger one’s name', () => {
    let grid = drag(blank(), 'wall', [
      [4, 0],
      [4, 6],
    ]);
    grid = claimRegion(grid, openRegions(grid)[0]!, 'large');
    grid = named(named(grid, '0,0', 'Kitchen'), '0,5', 'Hall');
    grid = drag(grid, 'erase', [[4, 2.5]]);
    expect(grid.rooms).toHaveLength(1);
    expect(nameAt(grid, '0,5')).toBe('Kitchen');
  });

  it('restores both names when the gap is closed again', () => {
    const before = twoRooms();
    const open = drag(before, 'erase', [[3, 2.5]]);
    const closed = drag(open, 'wall', [[3, 2.5]], before.rooms);
    expect(nameAt(closed, '0,0')).toBe('Kitchen');
    expect(nameAt(closed, '0,5')).toBe('Hall');
  });

  it('leaves a side wall alone when passing the junction', () => {
    const cross = addWalls(blank(), ['h:3:1', 'h:3:2', 'v:2:2', 'v:3:2'], context());
    const grid = drag(cross, 'erase', [
      [1.3, 3.1],
      [2.7, 3.1],
    ]);
    expect(Object.keys(grid.edges).sort()).toEqual(['v:2:2', 'v:3:2']);
  });

  it('turns a room back into blank paper when it opens onto it', () => {
    const grid = drag(blank(), 'rectangle', [
      [0.5, 0.5],
      [1.5, 1.5],
    ]);
    expect(removeEdges(grid, ['v:0:2'], context()).rooms).toEqual([]);
  });
});

describe('painting rooms', () => {
  it('draws walls around a painted shape', () => {
    const grid = drag(blank(), 'brush', [
      [0.5, 0.5],
      [0.5, 2.5],
      [1.5, 2.5],
    ]);
    expect(grid.rooms[0]!.squares).toEqual(['0,0', '1,0', '2,0', '2,1']);
    expect(Object.keys(grid.edges).sort()).toEqual([
      'h:2:1',
      'h:3:0',
      'h:3:1',
      'v:0:1',
      'v:1:1',
      'v:2:2',
    ]);
  });

  it('stays in one piece when a fast drag cuts a corner', () => {
    const grid = drag(blank(), 'brush', [
      [0.5, 0.5],
      [3.5, 3.5],
    ]);
    expect(grid.rooms).toHaveLength(1);
  });

  it('grows a room when the stroke leaves it, taking squares from the neighbor', () => {
    const grid = drag(twoRooms(), 'brush', [
      [2.5, 0.5],
      [3.5, 0.5],
    ]);
    expect(nameAt(grid, '0,3')).toBe('Kitchen');
    expect(roomAt(grid, '0,3')!.squares).toHaveLength(19);
    expect(nameAt(grid, '1,3')).toBe('Hall');
  });

  it('carves a new room when the stroke stays inside', () => {
    const grid = drag(twoRooms(), 'brush', [
      [0.5, 0.5],
      [1.5, 0.5],
    ]);
    expect(grid.rooms).toHaveLength(3);
    expect(nameAt(grid, '0,0')).toBe('');
    expect(nameAt(grid, '3,0')).toBe('Kitchen');
  });

  it('gives touching rooms different colors', () => {
    const [a, b] = twoRooms().rooms;
    expect(a!.tint).not.toBe(b!.tint);
  });

  it('keeps a room whose exact area is drawn over', () => {
    const grid = twoRooms();
    expect(
      drag(grid, 'rectangle', [
        [0.5, 0.5],
        [2.5, 5.5],
      ]),
    ).toBe(grid);
  });

  it('never paints a cut-away square', () => {
    const grid = drag({ ...blank(), missing: ['0,0'] }, 'rectangle', [
      [0.5, 0.5],
      [1.5, 1.5],
    ]);
    expect(grid.rooms[0]!.squares).toEqual(['0,1', '1,0', '1,1']);
  });
});

describe('objects', () => {
  const withBed = (squares = ['0,0', '1,0']) => addObject(blank(), 'bed', squares, 'bed');

  it('snaps to squares, stays on the board, and ignores a drop outside', () => {
    expect(dropSquares('bed', { x: 2.4, y: 3.1 }, blank())).toEqual(['2,2', '3,2']);
    expect(dropSquares('bed', { x: 5.9, y: 5.9 }, blank())).toEqual(['4,5', '5,5']);
    expect(dropSquares('bed', { x: 7, y: 3 }, blank())).toBeUndefined();
  });

  it('comes back to its place after four turns', () => {
    let grid = withBed();
    grid = rotateObject(grid, 'bed');
    expect(grid.objects[0]).toMatchObject({ rotation: 90 });
    expect([...grid.objects[0]!.squares].sort()).toEqual(['0,0', '0,1']);
    for (let i = 0; i < 3; i++) grid = rotateObject(grid, 'bed');
    expect(grid.objects[0]!.rotation).toBe(0);
    expect([...grid.objects[0]!.squares].sort()).toEqual(['0,0', '1,0']);
  });

  it('stays on the board when turned or moved at the edge', () => {
    const turned = rotateObject(withBed(['4,5', '5,5']), 'bed');
    expect(gridSchema.safeParse(turned).success).toBe(true);
    const moved = moveObject(withBed(), 'bed', 40, -3);
    expect(moved.objects[0]!.squares).toEqual(['4,0', '5,0']);
  });

  it('mirrors a turned object across the board, not along itself', () => {
    const grid = flipObject(rotateObject(withBed(), 'bed'), 'bed');
    expect(grid.objects[0]).toMatchObject({ rotation: 270, flipped: true });
  });

  it('copies to the nearest free spot', () => {
    const grid = duplicateObject(withBed(), 'bed', 'copy');
    expect(grid.objects[1]).toMatchObject({ id: 'copy', squares: ['0,1', '1,1'] });
  });

  it('doesn’t stack the same stamp twice, and picks what is on top', () => {
    const grid = withBed();
    expect(addObject(grid, 'bed', ['0,0', '1,0'], 'again')).toBe(grid);
    const chair = addObject(grid, 'chair', ['0,0'], 'chair');
    const rug = addObject(chair, 'rug', ['0,0', '0,1', '1,0', '1,1'], 'rug');
    expect(objectAt(rug, '0,0')!.id).toBe('chair');
  });

  it('lets a chair be occupied and a table not, until changed', () => {
    let grid = addObject(blank(), 'chair', ['0,0'], 'chair');
    grid = addObject(grid, 'table', ['0,1'], 'table');
    expect(grid.objects.map(isOccupiable)).toEqual([true, false]);
    expect(isOccupiable(toggleOccupiable(grid, 'table').objects[1]!)).toBe(true);
  });
});

describe('draft', () => {
  const step = (draft: ReturnType<typeof createDraft>, square: string) =>
    commit(
      draft,
      addObject(currentGrid(draft), 'box', [square], `box-${square.replace(',', '-')}`),
    );

  it('undoes and redoes', () => {
    const start = createDraft();
    const two = step(step(start, '0,0'), '0,1');
    const back = undo(two);
    expect(currentGrid(back).objects).toHaveLength(1);
    expect(currentGrid(redo(back))).toEqual(currentGrid(two));
    expect(undo(start)).toBe(start);
    expect(redo(two)).toBe(two);
  });

  it('keeps undone steps as a branch after a different change', () => {
    const left = step(step(createDraft(), '0,0'), '0,1');
    const other = step(undo(left), '3,3');
    expect(redo(other)).toBe(other);
    const reopened = goTo(other.history, other.puzzle, left.history.current);
    expect(reopened.state.grids).toEqual(left.puzzle.grids);
    expect(historySchema.safeParse(reopened.history).success).toBe(true);
  });

  it('returns to every earlier board exactly, across all kinds of edit', () => {
    let draft = createDraft();
    const boards = [currentGrid(draft)];
    const edit = (grid: Grid) => {
      draft = commit(draft, grid);
      boards.push(currentGrid(draft));
    };
    const grid = () => currentGrid(draft);
    edit(
      drag(grid(), 'wall', [
        [3, 0],
        [3, 6],
      ]),
    );
    edit(named(grid(), '0,0', 'Kitchen'));
    edit(
      drag(grid(), 'brush', [
        [2.5, 0.5],
        [3.5, 0.5],
      ]),
    );
    edit(addObject(grid(), 'bed', ['0,0', '1,0'], 'bed'));
    edit(addObject(grid(), 'chair', ['3,3'], 'chair'));
    edit(rotateObject(grid(), 'bed'));
    edit(removeObject(grid(), 'bed'));
    edit(drag(grid(), 'erase', [[3, 4.5]]));
    edit(blank(9, 9));
    for (const board of [...boards].reverse().slice(1)) {
      draft = undo(draft);
      expect(currentGrid(draft)).toEqual(board);
    }
    for (const board of boards.slice(1)) {
      draft = redo(draft);
      expect(currentGrid(draft)).toEqual(board);
    }
  });

  it('ignores an edit that changed nothing', () => {
    const draft = createDraft();
    expect(commit(draft, currentGrid(draft))).toBe(draft);
  });

  it('survives saving, with its undo steps', () => {
    const draft = undo(step(step(createDraft(), '0,0'), '0,1'));
    expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
  });

  it('keeps the board when only the history is damaged, and refuses a damaged board', () => {
    const draft = step(createDraft(), '0,0');
    expect(readDraft({ ...draft, history: 'junk' })).toEqual({
      ...draft,
      history: createHistory(),
    });
    expect(readDraft({ ...draft, puzzle: {} })).toBeUndefined();
    expect(readDraft(undefined)).toBeUndefined();
  });

  it('remembers a merged room’s id, so its note comes back with it', () => {
    let draft = commit(createDraft(), twoRooms());
    const { id } = roomAt(currentGrid(draft), '0,5')!;
    draft = commit(draft, drag(currentGrid(draft), 'erase', [[3, 2.5]]));
    draft = commit(draft, drag(currentGrid(draft), 'wall', [[3, 2.5]], rememberedRooms(draft)));
    expect(roomAt(currentGrid(draft), '0,5')).toMatchObject({ id, name: 'Hall' });
  });

  it('doesn’t remember rooms from a board that was replaced', () => {
    const draft = commit(createDraft(), twoRooms());
    expect(rememberedRooms(commit(draft, blank()))).toEqual([]);
  });

  it('keeps a joined room when merging its areas across a smaller blank gap', () => {
    // 6x6 board: two 6-sq areas joined as Gallery (12 sq), a 16-sq bottom room, and 8 blank squares
    // in the middle (rows 0..3, cols 2..3). Merging Gallery across the 8 blank squares makes a
    // 20-sq region (> 18) where Gallery owns 12 > 8 blank, even though each piece alone is 6 < 8.
    let grid = drag(blank(6, 6), 'rectangle', [
      [0.5, 0.5],
      [1.5, 2.5],
    ]);
    grid = drag(grid, 'rectangle', [
      [4.5, 0.5],
      [5.5, 2.5],
    ]);
    grid = drag(grid, 'rectangle', [
      [0.5, 4.5],
      [5.5, 5.5],
    ]);
    grid = drag(grid, 'rectangle', [
      [0.5, 3.5],
      [1.5, 3.5],
    ]);
    grid = drag(grid, 'rectangle', [
      [4.5, 3.5],
      [5.5, 3.5],
    ]);
    const leftRoom = roomAt(grid, '0,0')!;
    grid = renameRoom(grid, leftRoom.id, 'Gallery');
    grid = joinArea(grid, leftRoom.id, '0,4');
    // Leave the 8-sq middle strip as blank paper.
    const middle = roomAt(grid, '0,2')!;
    grid = { ...grid, rooms: grid.rooms.filter((r) => r.id !== middle.id) };
    expect(roomAt(grid, '0,2')).toBeUndefined();
    grid = removeEdges(grid, ['v:0:2', 'v:1:2', 'v:2:2', 'v:0:4', 'v:1:4', 'v:2:4'], context());
    expect(roomAt(grid, '0,0')).toMatchObject({ id: leftRoom.id, name: 'Gallery' });
    expect(roomAt(grid, '0,2')).toMatchObject({ id: leftRoom.id, name: 'Gallery' });
    expect(roomAt(grid, '0,4')).toMatchObject({ id: leftRoom.id, name: 'Gallery' });
  });
});
