import { describe, expect, it } from 'vitest';
import { roomLabels } from '../src/model/labels.ts';
import { addObject, setObjectSquares, stretchedSquares } from '../src/model/objects.ts';
import { createGrid, gridSchema, type Grid } from '../src/model/puzzle.ts';
import { changeRoom, paintFloor, paintRoom, roomAt } from '../src/model/rooms.ts';
import {
  copySelection,
  flipSelection,
  moveSelection,
  presentSelection,
  removeSelection,
  selectInBox,
  selectRoom,
  toggleObject,
  type Selection,
} from '../src/model/selection.ts';

let ids = 0;
const context = () => ({ newId: () => `new-${ids++}`, remembered: [] });
const valid = (grid: Grid) => {
  expect(gridSchema.safeParse(grid).error).toBeUndefined();
  return grid;
};
const furnished = () => {
  let grid = paintRoom(createGrid(8, 8), ['0,0', '0,1', '1,0', '1,1'], context());
  grid = changeRoom(grid, roomAt(grid, '0,0')!.id, { name: 'Den' });
  grid = paintFloor(grid, ['0,1'], 'tile');
  grid = addObject(grid, 'chair', ['0,0'], 'chair');
  return addObject(grid, 'table', ['5,5'], 'table');
};
const both: Selection = { objectIds: ['chair', 'table'] };

describe('several objects', () => {
  it('move together and stop at the edge together', () => {
    const grid = moveSelection(furnished(), both, 5, 1, context());
    expect(grid.objects.map((o) => o.squares[0])).toEqual(['2,1', '7,6']);
  });

  it('flip inside their shared box, copy to free squares, and go together', () => {
    const grid = furnished();
    expect(flipSelection(grid, both, context()).objects.map((o) => o.squares[0])).toEqual([
      '0,5',
      '5,0',
    ]);
    const copy = copySelection(grid, both, context())!;
    expect(valid(copy.grid).objects).toHaveLength(4);
    expect(copy.selection.objectIds).toHaveLength(2);
    expect(removeSelection(grid, both).objects).toEqual([]);
  });

  it('are picked by box or by toggling', () => {
    const grid = furnished();
    const box = { x0: 0.5, y0: 0.5, x1: 5.2, y1: 5.2 };
    expect(selectInBox(grid, { objectIds: [] }, box).objectIds).toEqual(['chair', 'table']);
    expect(toggleObject(both, 'chair').objectIds).toEqual(['table']);
    expect(presentSelection(grid, { objectIds: ['gone', 'chair'] }).objectIds).toEqual(['chair']);
  });
});

describe('a room with its contents', () => {
  it('moves whole, taking squares from nothing it leaves behind', () => {
    const grid = furnished();
    const selection = selectRoom(grid, roomAt(grid, '0,0')!.id);
    expect(selection.objectIds).toEqual(['chair']);
    const moved = valid(moveSelection(grid, selection, 3, 4, context()));
    expect(roomAt(moved, '3,4')!.name).toBe('Den');
    expect(moved.rooms).toHaveLength(1);
    expect(moved.floors).toEqual({ '3,5': 'tile' });
    expect(moved.objects[0]!.squares).toEqual(['3,4']);
  });

  it('copies onto blank paper only', () => {
    const grid = furnished();
    const copy = copySelection(grid, selectRoom(grid, grid.rooms[0]!.id), context())!;
    expect(valid(copy.grid).rooms.map((r) => r.name)).toEqual(['Den', 'Den']);
    const full = paintRoom(createGrid(4, 4), ['0,0', '0,1', '1,0', '1,1', '2,2', '3,3'], context());
    expect(
      copySelection(full, selectRoom(full, roomAt(full, '0,0')!.id), context()),
    ).toBeUndefined();
  });
});

describe('stretching', () => {
  const grid = addObject(createGrid(6, 6), 'table', ['2,2'], 'table');
  const table = grid.objects[0]!;

  it('pulls a side out and pushes it back in, never to nothing', () => {
    const wide = stretchedSquares(table, { kind: 'side', side: 'right' }, 2, 0, grid);
    expect(wide).toEqual(['2,2', '2,3', '2,4']);
    const object = { ...table, squares: wide };
    expect(stretchedSquares(object, { kind: 'side', side: 'left' }, 9, 0, grid)).toEqual(['2,4']);
    expect(stretchedSquares(table, { kind: 'side', side: 'bottom' }, 0, 9, grid)).toHaveLength(4);
  });

  it('makes an L from a corner', () => {
    const wide = { ...table, squares: ['2,2', '2,3', '2,4'] };
    const corner = { kind: 'corner', vertical: 'bottom', horizontal: 'right' } as const;
    const bent = stretchedSquares(wide, corner, 0, 2, grid);
    expect(bent).toEqual(['2,2', '2,3', '2,4', '3,4', '4,4']);
    expect(valid(setObjectSquares(grid, 'table', bent)).objects[0]!.squares).toEqual(bent);
  });
});

describe('room names', () => {
  it('stay on their own room when dragged away', () => {
    let grid = furnished();
    grid = changeRoom(grid, grid.rooms[0]!.id, { label: { x: 7, y: 7 } });
    const [label] = roomLabels(grid);
    expect(label!.x).toBeLessThan(2);
    expect(label!.y).toBeLessThan(2);
  });
});
