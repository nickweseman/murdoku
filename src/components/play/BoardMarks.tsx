import { useId, useMemo } from 'react';
import type { BoardState } from '../../model/attempt.ts';
import {
  furnishedSquares,
  gridSquare,
  openSquares,
  shownMarks,
  withoutAbsent,
} from '../../model/play.ts';
import type { Grid, Puzzle } from '../../model/puzzle.ts';
import { Face, FaceClip, Letter, Marks, ownersOf } from './PlayBoard.tsx';

/** Marks and placed people on a still board: a thumbnail or a printed page. */
export function BoardMarks(props: {
  puzzle: Puzzle;
  grid: Grid;
  board: BoardState;
  /** People as portraits. On a thumbnail those would be too small to tell apart. */
  faces?: boolean;
}) {
  const { puzzle, grid } = props;
  const clip = useId();
  const board = useMemo(() => withoutAbsent(puzzle, props.board), [puzzle, props.board]);
  const owners = useMemo(
    () => ownersOf(puzzle.people, board.lists.custom),
    [puzzle.people, board.lists.custom],
  );
  const open = openSquares(grid);
  const furnished = furnishedSquares(grid);
  const placed = Object.entries(board.placements).flatMap(([id, place]) => {
    const square = gridSquare(grid, place.square);
    const owner = owners.get(id);
    return place.gridId === grid.id && open.has(square) && owner ? [{ square, owner }] : [];
  });
  const taken = new Set(placed.map(({ square }) => square));
  return (
    <>
      {shownMarks(board, grid).map(({ square, marks }) =>
        taken.has(square) ? null : (
          <Marks
            key={square}
            square={square}
            marks={marks}
            owners={owners}
            lightX={furnished.has(square)}
          />
        ),
      )}
      {props.faces && <FaceClip id={clip} />}
      {placed.map(({ square, owner }) =>
        props.faces ? (
          <Face key={square} square={square} owner={owner} clip={clip} />
        ) : (
          <Letter key={square} square={square} owner={owner} />
        ),
      )}
    </>
  );
}
