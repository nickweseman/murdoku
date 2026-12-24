import { useMemo } from 'react';
import type { BoardState } from '../../model/attempt.ts';
import { gridSquare, marksAt, openSquares, withoutAbsent } from '../../model/play.ts';
import type { Grid, Puzzle } from '../../model/puzzle.ts';
import { Letter, Marks, ownersOf } from './PlayBoard.tsx';

/** Marks and placed people on a still board: a thumbnail or a printed page. */
export function BoardMarks(props: { puzzle: Puzzle; grid: Grid; board: BoardState }) {
  const { puzzle, grid } = props;
  const board = useMemo(() => withoutAbsent(puzzle, props.board), [puzzle, props.board]);
  const owners = useMemo(
    () => ownersOf(puzzle.people, board.lists.custom),
    [puzzle.people, board.lists.custom],
  );
  const open = openSquares(grid);
  const placed = Object.entries(board.placements).flatMap(([id, place]) => {
    const square = gridSquare(grid, place.square);
    const owner = owners.get(id);
    return place.gridId === grid.id && open.has(square) && owner ? [{ square, owner }] : [];
  });
  const taken = new Set(placed.map(({ square }) => square));
  return (
    <>
      {[...open].map((square) => {
        const marks = taken.has(square) ? undefined : marksAt(board, grid, square);
        return marks && <Marks key={square} square={square} marks={marks} owners={owners} />;
      })}
      {placed.map(({ square, owner }) => (
        <Letter key={square} square={square} owner={owner} />
      ))}
    </>
  );
}
