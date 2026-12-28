import { describe, expect, it } from 'vitest';
import {
  addObject,
  dropSquares,
  flipObject,
  rotateObject,
  stretchedSquares,
} from '../src/model/objects.ts';
import { createPuzzle, gridSchema, type Grid } from '../src/model/puzzle.ts';
import {
  addOpenings,
  addWalls,
  areasOfRoom,
  changeRoom,
  clampResize,
  cutSquares,
  joinArea,
  liftRoom,
  paintFloor,
  paintRoom,
  pickUpRoom,
  placeRoom,
  removeEdges,
  resizeBoard,
  roomAt,
  separateAreas,
} from '../src/model/rooms.ts';
import {
  applyStroke,
  extendStroke,
  startStroke,
  type DrawOptions,
  type DrawTool,
} from '../src/model/strokes.ts';

let ids = 0;
const context = () => ({ newId: () => `new-${ids++}`, remembered: [] });
const blank = (rows = 6, columns = 6): Grid => createPuzzle(rows, columns).grids[0]!;
const box = (top: number, left: number, rows: number, columns: number) =>
  Array.from(
    { length: rows * columns },
    (_, i) => `${top + Math.floor(i / columns)},${left + (i % columns)}`,
  );
const valid = (grid: Grid) => {
  expect(gridSchema.safeParse(grid).error).toBeUndefined();
  return grid;
};
const room = (grid: Grid, squares: string[], name: string) => {
  const next = paintRoom(grid, squares, context());
  return valid(changeRoom(next, roomAt(next, squares[0]!)!.id, { name }));
};
const names = (grid: Grid) => grid.rooms.map((r) => r.name).sort();
/** Kitchen top left, Hall top right, each 2 × 3. */
const house = () => room(room(blank(), box(0, 0, 2, 3), 'Kitchen'), box(0, 3, 2, 3), 'Hall');

function drag(
  grid: Grid,
  tool: DrawTool,
  options: Partial<DrawOptions>,
  points: [number, number][],
) {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
  let stroke = startStroke(tool, first!, grid, {
    line: 'wall',
    fill: 'room',
    floor: '',
    ...options,
  });
  for (const point of rest) stroke = extendStroke(stroke, point, grid);
  return valid(applyStroke(grid, stroke, context(), true));
}

describe('doors, windows and light boundaries', () => {
  it('puts a door on an inner wall and a window on the border, and nothing on open floor', () => {
    const grid = drag(house(), 'wall', { line: 'door' }, [[3, 0.5]]);
    expect(grid.edges['v:0:3']).toBe('door');
    expect(names(grid)).toEqual(['Hall', 'Kitchen']);
    expect(drag(grid, 'wall', { line: 'window' }, [[0.5, 0.05]]).edges['h:0:0']).toBe('window');
    expect(drag(grid, 'wall', { line: 'door' }, [[1, 0.5]])).toBe(grid);
  });

  it('erases a door first and its wall second', () => {
    let grid = addOpenings(house(), ['v:0:3', 'h:0:0'], 'door');
    grid = removeEdges(grid, ['v:0:3', 'h:0:0'], context());
    expect(grid.edges['v:0:3']).toBe('wall');
    expect('h:0:0' in grid.edges).toBe(false);
    expect(removeEdges(grid, ['v:0:3'], context()).rooms).toHaveLength(1);
  });

  it('separates rooms with a light boundary, and leaves doors when drawing along a wall', () => {
    const light = drag(blank(), 'wall', { line: 'light' }, [
      [3, 0],
      [3, 6],
    ]);
    expect(light.rooms).toHaveLength(2);
    const door = addOpenings(house(), ['v:0:3'], 'door');
    expect(addWalls(door, ['v:0:3', 'v:1:3'], context(), 'light').edges).toMatchObject({
      'v:0:3': 'door',
      'v:1:3': 'light',
    });
  });
});

describe('floors', () => {
  it('paints and clears single squares', () => {
    const grid = drag(blank(), 'brush', { fill: 'floor', floor: 'grass' }, [
      [0.5, 0.5],
      [1.5, 0.5],
    ]);
    expect(grid.floors).toEqual({ '0,0': 'grass', '0,1': 'grass' });
    expect(grid.rooms).toEqual([]);
    expect(paintFloor(grid, ['0,0'], undefined).floors).toEqual({ '0,1': 'grass' });
    expect(paintFloor(grid, ['0,0'], 'grass')).toBe(grid);
  });
});

describe('cut-away squares', () => {
  it('cuts, and puts back when started on a cut square', () => {
    let grid = drag(house(), 'brush', { fill: 'cut' }, [
      [0.5, 0.5],
      [1.5, 0.5],
    ]);
    expect(grid.missing).toEqual(['0,0', '0,1']);
    expect(names(grid)).toEqual(['Hall', 'Kitchen']);
    expect(roomAt(grid, '1,0')!.name).toBe('Kitchen');
    grid = drag(grid, 'brush', { fill: 'cut' }, [[0.5, 0.5]]);
    expect(grid.missing).toEqual(['0,1']);
    // The room had a wall there, so the returned square doesn't merge into it.
    expect(grid.edges['h:1:0']).toBe('wall');
  });

  it('drops objects, floors and walls that lost their place, and never cuts everything', () => {
    let grid = addObject(house(), 'bed', ['0,0', '1,0'], 'bed');
    grid = paintFloor(grid, ['0,0'], 'grass');
    grid = valid(cutSquares(grid, ['0,0'], true, context()));
    expect(grid.objects).toEqual([]);
    expect(grid.floors).toEqual({});
    expect(addObject(grid, 'chair', ['0,0'], 'chair')).toBe(grid);
    expect(cutSquares(grid, box(0, 0, 6, 6), true, context())).toBe(grid);
  });
});

describe('resizing by an edge', () => {
  it('adds a row at the top without disturbing anything, and takes it away again', () => {
    let grid = addObject(house(), 'chair', ['0,0'], 'chair');
    grid = changeRoom(grid, roomAt(grid, '0,0')!.id, { label: { x: 1, y: 1 } });
    const taller = valid(resizeBoard(grid, 'top', 1, context()));
    expect(taller.rows).toBe(7);
    expect(taller.objects[0]!.squares).toEqual(['1,0']);
    expect(roomAt(taller, '1,0')).toMatchObject({ name: 'Kitchen', label: { x: 1, y: 2 } });
    expect(roomAt(taller, '0,0')).toBeUndefined();
    expect(taller.origin).toEqual({ row: 1, column: 0 });
    const back = resizeBoard(taller, 'top', -1, context());
    expect(back.objects).toEqual(grid.objects);
    expect(back.edges).toEqual(grid.edges);
    expect(names(back)).toEqual(names(grid));
  });

  it('stays between 2 and 24', () => {
    expect(resizeBoard(blank(), 'right', 40, context()).columns).toBe(24);
    expect(resizeBoard(blank(), 'bottom', -40, context()).rows).toBe(2);
  });
});

describe('joined areas', () => {
  const joined = () => {
    let grid = room(house(), box(4, 0, 2, 2), 'Shed');
    grid = valid(joinArea(grid, roomAt(grid, '0,0')!.id, '4,0'));
    return { grid, id: roomAt(grid, '0,0')!.id };
  };

  it('keeps two areas as one room through other changes', () => {
    const { grid, id } = joined();
    expect(names(grid)).toEqual(['Hall', 'Kitchen']);
    const merged = removeEdges(grid, ['v:0:3'], context());
    expect(merged.rooms).toHaveLength(1);
    const walled = addWalls(grid, ['v:3:3'], context());
    expect(areasOfRoom(walled, id)).toHaveLength(2);
  });

  it('still splits an area that gets a wall across it', () => {
    const { grid, id } = joined();
    const split = valid(addWalls(grid, ['v:0:1', 'v:1:1'], context()));
    expect(split.rooms).toHaveLength(3);
    expect(areasOfRoom(split, id)).toHaveLength(2);
  });

  it('separates them again under the same name', () => {
    const { grid, id } = joined();
    expect(names(valid(separateAreas(grid, id, context().newId)))).toEqual([
      'Hall',
      'Kitchen',
      'Kitchen',
    ]);
  });
});

describe('moving a room', () => {
  it('takes its floor and door along and leaves blank paper behind', () => {
    let grid = room(blank(8, 8), box(0, 0, 2, 2), 'Shed');
    grid = addOpenings(paintFloor(grid, ['0,0'], 'tile'), ['v:0:2'], 'door');
    const shed = roomAt(grid, '0,0')!;
    const down = (square: string) => `${Number(square.split(',')[0]) + 4},${square.split(',')[1]}`;
    const piece = pickUpRoom(grid, shed, down);
    const moved = valid(placeRoom(liftRoom(grid, shed.id), piece, context()));
    expect(moved.rooms).toHaveLength(1);
    expect(roomAt(moved, '4,0')).toMatchObject({ id: shed.id, name: 'Shed' });
    expect(moved.floors).toEqual({ '4,0': 'tile' });
    expect(moved.edges['v:4:2']).toBe('door');
    expect(moved.edges['h:2:0']).toBeUndefined();
  });
});

describe('objects that don’t fit', () => {
  it('can’t be dropped on a board smaller than they are', () => {
    const grid = blank(1, 6);
    expect(dropSquares('rug', { x: 1, y: 0.5 }, grid)).toBeUndefined();
    expect(dropSquares('rug', { x: 1, y: 1 }, blank())).toHaveLength(4);
  });

  it('can’t be dropped on a cut-away square', () => {
    const cut = cutSquares(blank(), ['2,2'], true, context());
    expect(dropSquares('chair', { x: 2.5, y: 2.5 }, cut)).toBeUndefined();
    expect(dropSquares('rug', { x: 1, y: 1 }, cut)).toHaveLength(4);
    expect(dropSquares('rug', { x: 3, y: 3 }, cut)).toBeUndefined();
  });

  it('don’t go on behind a gap when they are stretched', () => {
    const cut = cutSquares(blank(), ['0,2'], true, context());
    const grid = addObject(cut, 'table', ['0,0', '1,0'], 't');
    const [table] = grid.objects;
    const corner = { kind: 'corner', vertical: 'top', horizontal: 'right' } as const;
    expect(stretchedSquares(table!, corner, 4, 0, grid).sort()).toEqual(['0,0', '0,1', '1,0']);
    // Around the gap is fine, because the squares still touch.
    const side = { kind: 'side', side: 'right' } as const;
    expect(stretchedSquares(table!, side, 3, 0, grid).sort()).toEqual(
      ['0,0', '0,1', '0,3', '1,0', '1,1', '1,2', '1,3'].sort(),
    );
    const single = addObject(cut, 'table', ['0,0'], 't').objects[0]!;
    expect(stretchedSquares(single, side, 4, 0, grid).sort()).toEqual(['0,0', '0,1']);
  });

  it('don’t turn off the board or onto a cut-away square', () => {
    const narrow = addObject(blank(1, 6), 'sofa', ['0,0', '0,1'], 's');
    expect(rotateObject(narrow, 's')).toBe(narrow);
    const cut = cutSquares(blank(), ['1,0', '1,1'], true, context());
    const grid = addObject(cut, 'sofa', ['0,0', '0,1'], 's');
    expect(grid.objects).toHaveLength(1);
    expect(rotateObject(grid, 's')).toBe(grid);
    valid(rotateObject(addObject(blank(), 'sofa', ['5,4', '5,5'], 's'), 's'));
  });

  it('don’t flip onto a cut-away square', () => {
    const cut = cutSquares(blank(), ['1,1'], true, context());
    const grid = addObject(cut, 'table', ['0,0', '0,1', '1,0'], 't');
    expect(flipObject(grid, 't')).toBe(grid);
  });

  it('stop at a gap when they are drawn as a box', () => {
    const cut = cutSquares(blank(), ['0,3'], true, context());
    const grid = addObject(cut, 'sofa', ['0,0', '0,1'], 's');
    const side = { kind: 'side', side: 'right' } as const;
    expect(stretchedSquares(grid.objects[0]!, side, 4, 0, grid).sort()).toEqual([
      '0,0',
      '0,1',
      '0,2',
    ]);
  });
});

describe('very small boards', () => {
  it('can be made, saved and resized down to 2 by 2', () => {
    const grid = createPuzzle(2, 3).grids[0]!;
    expect(gridSchema.parse(grid)).toEqual(grid);
    expect(gridSchema.safeParse({ ...grid, rows: 1 }).success).toBe(false);
    expect(clampResize(grid, 'top', -3)).toBe(0);
    expect(clampResize(grid, 'left', -3)).toBe(-1);
  });
});
