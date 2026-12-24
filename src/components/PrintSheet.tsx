import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BoardState } from '../model/attempt.ts';
import { gridTitle } from '../model/grids.ts';
import { roomLabels } from '../model/labels.ts';
import { puzzleTitle } from '../model/library.ts';
import { stackedObjects } from '../model/objects.ts';
import type { Grid, Puzzle } from '../model/puzzle.ts';
import { boardSquares } from '../model/rooms.ts';
import { BoardDefs, Floor, NameBox, squaresPath, Walls } from './BoardArt.tsx';
import { PlacedArt } from './ObjectArt.tsx';
import { BoardMarks } from './play/BoardMarks.tsx';
import { Initial, Portrait } from './Portrait.tsx';
import { Sheet } from './Sheet.tsx';

interface Choices {
  marks: boolean;
  color: boolean;
  clues: boolean;
}

/** Asks what to print. The page itself is only visible to the printer. */
export function PrintSheet(props: { puzzle: Puzzle; board?: BoardState; onClose: () => void }) {
  const { puzzle, board } = props;
  const hasMarks =
    board !== undefined &&
    Object.keys(board.marks).length + Object.keys(board.placements).length > 0;
  const [choices, setChoices] = useState<Choices>({ marks: false, color: true, clues: true });
  const check = (name: keyof Choices, label: string, disabled = false) => (
    <label className={`setting ${disabled ? 'opacity-50' : ''}`}>
      <span>{label}</span>
      <input
        type="checkbox"
        checked={choices[name] && !disabled}
        disabled={disabled}
        onChange={(event) => setChoices({ ...choices, [name]: event.target.checked })}
      />
    </label>
  );
  return (
    <Sheet title="Print" onClose={props.onClose}>
      <div>
        {check('marks', hasMarks ? 'With my marks' : 'With my marks (there are none)', !hasMarks)}
        {check('color', 'In color')}
        {check('clues', 'With people and clues')}
      </div>
      <button className="button primary px-4" onClick={() => window.print()}>
        Print…
      </button>
      {createPortal(
        <PrintedCase
          puzzle={puzzle}
          board={choices.marks && hasMarks ? board : undefined}
          choices={choices}
        />,
        document.body,
      )}
    </Sheet>
  );
}

function PrintedCase(props: { puzzle: Puzzle; board?: BoardState; choices: Choices }) {
  const { puzzle, board, choices } = props;
  const { source } = puzzle;
  const about = [
    source.book,
    source.caseNumber && `Case ${source.caseNumber}`,
    source.page && `Page ${source.page}`,
    puzzle.difficulty,
  ].filter(Boolean);
  return (
    <div className={`print-page ${choices.color ? '' : 'plain'}`} data-clues={choices.clues}>
      <h1>{puzzleTitle(puzzle)}</h1>
      {about.length > 0 && <p>{about.join(' · ')}</p>}
      {puzzle.grids.map((grid, i) => (
        <figure key={grid.id} data-half={puzzle.grids.length > 1 && grid.rows <= 9}>
          {puzzle.grids.length > 1 && <figcaption>{gridTitle(grid, i)}</figcaption>}
          <StillBoard puzzle={puzzle} grid={grid} board={board} plain={!choices.color} />
        </figure>
      ))}
      {choices.clues && (
        <>
          {[...puzzle.generalClues, ...puzzle.specialRules].map((text, i) => (
            <p key={i} className="print-line">
              {text}
            </p>
          ))}
          <ul>
            {puzzle.people.map((person) => (
              <li key={person.id}>
                <Portrait person={person} />
                <Initial person={person} />
                <span>
                  <b>{person.name}</b>
                  {person.isVictim && ' (victim)'}
                  <br />
                  {person.clue}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function StillBoard(props: { puzzle: Puzzle; grid: Grid; board?: BoardState; plain: boolean }) {
  const { puzzle, grid, board } = props;
  const id = useId();
  return (
    <svg viewBox={`-0.15 -0.15 ${grid.columns + 0.3} ${grid.rows + 0.3}`}>
      <BoardDefs id={id} />
      {props.plain ? (
        <path d={squaresPath(boardSquares(grid))} fill="#fff" stroke="#777" strokeWidth=".02" />
      ) : (
        <Floor grid={grid} defs={id} />
      )}
      {stackedObjects(grid).map((object) => (
        <PlacedArt key={object.id} object={object} />
      ))}
      <Walls grid={grid} />
      {roomLabels(grid).map((label) => label.named && <NameBox key={label.roomId} label={label} />)}
      {board && <BoardMarks puzzle={puzzle} grid={grid} board={board} />}
    </svg>
  );
}
