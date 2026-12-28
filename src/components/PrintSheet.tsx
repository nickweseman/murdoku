import { useEffect, useId, useState, type CSSProperties } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useSettings } from '../lib/settings.ts';
import type { BoardState } from '../model/attempt.ts';
import { gridTitle } from '../model/grids.ts';
import { roomLabels } from '../model/labels.ts';
import { puzzleTitle } from '../model/library.ts';
import { stackedObjects } from '../model/objects.ts';
import { phoneBoardHeight, printedFacts, printLayout } from '../model/printLayout.ts';
import type { Grid, Puzzle } from '../model/puzzle.ts';
import { BoardDefs, Floor, LineNumbers, NameBox, Walls } from './BoardArt.tsx';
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

/** The same page when the browser's own Print is used, which would print the app's screen. */
export function PrintAnyway({ puzzle, board }: { puzzle: Puzzle; board?: BoardState }) {
  const [isPrinting, setPrinting] = useState(false);
  useEffect(() => {
    // It has to be there when this returns.
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const choices = { marks: board !== undefined, color: true, clues: true };
  return (
    isPrinting &&
    createPortal(<PrintedCase puzzle={puzzle} board={board} choices={choices} />, document.body)
  );
}

function PrintedCase(props: { puzzle: Puzzle; board?: BoardState; choices: Choices }) {
  const { puzzle, board, choices } = props;
  const { source } = puzzle;
  const { tight, cluesApart, halves } = printLayout(puzzle);
  const onPhone = window.matchMedia('(pointer: coarse)').matches;
  const boardHeight = onPhone && choices.clues ? phoneBoardHeight(puzzle) : undefined;
  const about = [
    source.book,
    source.caseNumber && `Case ${source.caseNumber}`,
    source.page && `Page ${source.page}`,
    puzzle.difficulty,
  ].filter(Boolean);
  return (
    <div
      className={`print-page ${choices.color ? '' : 'plain'}`}
      data-clues={choices.clues && !cluesApart}
      data-tight={tight}
      data-phone={onPhone}
      style={boardHeight ? ({ '--print-board': `${boardHeight}mm` } as CSSProperties) : undefined}
    >
      <h1>{puzzleTitle(puzzle)}</h1>
      {about.length > 0 && <p>{about.join(' · ')}</p>}
      {puzzle.grids.map((grid, i) => (
        <figure key={grid.id} data-half={halves.includes(grid.id)}>
          {puzzle.grids.length > 1 && <figcaption>{gridTitle(grid, i)}</figcaption>}
          <StillBoard puzzle={puzzle} grid={grid} board={board} plain={!choices.color} />
        </figure>
      ))}
      {choices.clues && (
        <div className={cluesApart ? 'print-apart' : undefined}>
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
                  {printedFacts(person)}
                  <br />
                  {person.clue}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StillBoard(props: { puzzle: Puzzle; grid: Grid; board?: BoardState; plain: boolean }) {
  const { puzzle, grid, board } = props;
  const id = useId();
  const { lineNumbers, placedAs } = useSettings();
  // Room for the numbers on the right and below.
  const around = lineNumbers ? 0.8 : 0.3;
  return (
    <svg viewBox={`-0.15 -0.15 ${grid.columns + around} ${grid.rows + around}`}>
      <BoardDefs id={id} />
      <Floor grid={grid} defs={id} tints={!props.plain} onPaper />
      {stackedObjects(grid).map((object) => (
        <PlacedArt key={object.id} object={object} />
      ))}
      <Walls grid={grid} />
      {roomLabels(grid).map((label) => label.named && <NameBox key={label.roomId} label={label} />)}
      {board && (
        <BoardMarks puzzle={puzzle} grid={grid} board={board} faces={placedAs === 'portrait'} />
      )}
      <LineNumbers grid={grid} scale={40} />
    </svg>
  );
}
