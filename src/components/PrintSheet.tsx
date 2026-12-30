import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { Attempt, BoardState } from '../model/attempt.ts';
import { gridTitle, roomTitle } from '../model/grids.ts';
import { roomLabels } from '../model/labels.ts';
import { puzzleTitle } from '../model/library.ts';
import { stackedObjects } from '../model/objects.ts';
import {
  BESIDE,
  EDGE,
  GAP,
  gridLines,
  hasNotes,
  PAPER,
  PHONE_PAPER,
  PLAIN_SPACES,
  planPage,
  printedFacts,
  printedSize,
  SPACES,
  type PagePlan,
  type TextHeights,
} from '../model/printLayout.ts';
import type { Grid, Puzzle } from '../model/puzzle.ts';
import { BoardDefs, Floor, LineNumbers, NameBox, Walls } from './BoardArt.tsx';
import { PlacedArt } from './ObjectArt.tsx';
import { BoardMarks } from './play/BoardMarks.tsx';
import { Initial } from './Portrait.tsx';
import { Sheet } from './Sheet.tsx';

interface Choices {
  marks: boolean;
  color: boolean;
  clues: boolean;
  notes: boolean;
  /** Each room with blank lines to write on. */
  rooms: boolean;
  /** Lines of the grid that run on past it, for notes about a row or column. */
  strips: boolean;
  floors: 'textures' | 'solid';
}

/** What is printed unless the player chooses something else. */
const USUAL: Choices = {
  marks: false,
  color: true,
  clues: true,
  notes: true,
  rooms: true,
  strips: true,
  floors: 'textures',
};

type Notes = Attempt['notes'];

/** Asks what to print. The page itself is only visible to the printer. */
export function PrintSheet(props: {
  puzzle: Puzzle;
  board?: BoardState;
  notes?: Notes;
  onClose: () => void;
}) {
  const { puzzle, board } = props;
  const hasMarks =
    board !== undefined &&
    Object.keys(board.marks).length + Object.keys(board.placements).length > 0;
  const [choices, setChoices] = useState(USUAL);
  const noted = props.notes !== undefined && hasNotes(puzzle, props.notes);
  const check = (name: Exclude<keyof Choices, 'floors'>, label: string, disabled = false) => (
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
        {check('strips', 'With note space for each row and column')}
        {check('rooms', 'With note space for each room')}
        {check('notes', noted ? 'With my notes' : 'With my notes (there are none)', !noted)}
        <label className="setting">
          <span>Floors</span>
          <select
            className="field"
            value={choices.floors}
            onChange={(event) =>
              setChoices({ ...choices, floors: event.target.value as Choices['floors'] })
            }
          >
            <option value="textures">Textures</option>
            <option value="solid">Solid colors</option>
          </select>
        </label>
      </div>
      <button className="button primary px-4" onClick={() => window.print()}>
        Print…
      </button>
      {createPortal(
        <PrintedCase
          puzzle={puzzle}
          board={choices.marks && hasMarks ? board : undefined}
          notes={choices.notes && noted ? props.notes : undefined}
          choices={choices}
        />,
        document.body,
      )}
    </Sheet>
  );
}

/** The same page when the browser's own Print is used, which would print the app's screen. */
export function PrintAnyway(props: { puzzle: Puzzle; board?: BoardState; notes?: Notes }) {
  const { puzzle, board, notes } = props;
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
  return (
    isPrinting &&
    createPortal(
      <PrintedCase puzzle={puzzle} board={board} notes={notes} choices={USUAL} />,
      document.body,
    )
  );
}

/** Ways to set the text, the nicest first. */
const TEXTS = [11, 10, 9].flatMap((points) => [2, 3].map((columns) => ({ points, columns })));
const MM = 96 / 25.4;

function PrintedCase(props: {
  puzzle: Puzzle;
  board?: BoardState;
  notes?: Notes;
  choices: Choices;
}) {
  const { puzzle, board, notes, choices } = props;
  const page = useRef<HTMLDivElement>(null);
  const [plan, setPlan] = useState<PagePlan<TextHeights>>();
  const onPhone = window.matchMedia('(pointer: coarse)').matches;
  const paper = onPhone ? PHONE_PAPER : PAPER;
  // The text is measured in each size, and the board gets what is left of the page.
  useLayoutEffect(() => {
    const root = page.current!;
    // Only set here, never by React, which wouldn't know that it was changed.
    const setText = ({ points, columns }: { points: number; columns: number }) => {
      root.style.fontSize = `${points}pt`;
      root.style.setProperty('--columns', `${columns}`);
    };
    const height = (part: string) =>
      (root.querySelector<HTMLElement>(part)?.offsetHeight ?? 0) / MM;
    const rooms = root.querySelector<HTMLElement>('.print-rooms');
    // Wherever the lines for rooms are now, both of their shapes are measured.
    const roomsHeight = (width: number, columns: string) => {
      if (!rooms) return 0;
      const { apart = '' } = rooms.dataset;
      // On a page of their own the lines are higher, which says nothing about the other places.
      rooms.dataset.apart = '';
      rooms.style.cssText = `display: flow-root; width: ${width}mm; columns: ${columns}`;
      const found = rooms.offsetHeight / MM;
      rooms.style.cssText = '';
      rooms.dataset.apart = apart;
      return found;
    };
    const texts = TEXTS.map((text) => {
      setText(text);
      return {
        ...text,
        heading: height('.print-heading'),
        clues: height('.print-clues') + height('.print-notes'),
        rooms: roomsHeight(paper.width, `${text.columns}`),
        roomsBeside: roomsHeight(BESIDE, '1'),
      };
    });
    const next = planPage(puzzle.grids, texts, paper, choices.strips ? SPACES : PLAIN_SPACES);
    setText(next.text);
    setPlan(next);
  }, [puzzle, notes, choices, paper]);

  const rooms = puzzle.grids.flatMap((grid) => grid.rooms);
  const namedRooms = rooms.filter(({ name }) => name.trim());
  const note = (text: string | undefined, name?: string) =>
    text?.trim() && (
      <p className="print-note">
        {name && <b>{name}: </b>}
        {text.trim()}
      </p>
    );
  const { source } = puzzle;
  const about = [
    source.book,
    source.caseNumber && `Case ${source.caseNumber}`,
    source.page && `Page ${source.page}`,
    puzzle.difficulty,
  ].filter(Boolean);
  const square = plan?.square ?? 10;
  // Grids that are too large together go below each other.
  const { strip, blank } = plan?.space ?? SPACES[0]!;
  const isBeside = plan?.rooms === 'beside';
  const width = paper.width - (isBeside ? BESIDE + GAP : 0);
  const lines =
    gridLines(puzzle.grids, square, strip, width)?.lines ?? puzzle.grids.map((grid) => [grid]);
  const roomLines = choices.rooms && namedRooms.length > 0 && (
    <ul className="print-rooms" data-beside={isBeside} data-apart={plan?.rooms === 'apart'}>
      {namedRooms.map((room) => (
        <li key={room.id}>
          <b>{roomTitle(puzzle, room)}:</b> {notes?.rooms[room.id]?.trim()}
        </li>
      ))}
    </ul>
  );
  return (
    <div
      ref={page}
      className={`print-page ${choices.color ? '' : 'plain'}`}
      style={{ width: `${paper.width}mm` }}
    >
      <div className="print-heading">
        <h1>{puzzleTitle(puzzle)}</h1>
        {about.length > 0 && <p>{about.join(' · ')}</p>}
      </div>
      <div className="print-top" style={{ gap: `${GAP}mm`, paddingBottom: `${blank}mm` }}>
        <div>
          {lines.map((line) => (
            <div key={line[0]!.id} className="print-grids" style={{ gap: `${GAP}mm` }}>
              {line.map((grid) => (
                <figure
                  key={grid.id}
                  style={{ width: `${printedSize(grid, square, strip).width}mm` }}
                >
                  {puzzle.grids.length > 1 && (
                    <figcaption>{gridTitle(grid, puzzle.grids.indexOf(grid))}</figcaption>
                  )}
                  <StillBoard
                    puzzle={puzzle}
                    grid={grid}
                    board={board}
                    choices={choices}
                    strip={strip / square}
                    square={square}
                  />
                </figure>
              ))}
            </div>
          ))}
        </div>
        {isBeside && roomLines}
      </div>
      {choices.clues && (
        <div className="print-clues" data-apart={plan?.cluesApart}>
          {[...puzzle.generalClues, ...puzzle.specialRules].map((text, i) => (
            <p key={i} className="print-line">
              {text}
            </p>
          ))}
          <ul>
            {puzzle.people.map((person) => (
              <li key={person.id}>
                <Initial person={person} />
                <span>
                  <b>{person.name}</b>
                  {printedFacts(puzzle, person)}
                  {person.clue && `: ${person.clue}`}
                  {note(notes?.people[person.id])}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes && (
        <div className="print-notes">
          {note(notes.general, 'Notes')}
          {!choices.clues &&
            puzzle.people.map(({ id, name }) => (
              <Fragment key={id}>{note(notes.people[id], name || 'No name')}</Fragment>
            ))}
          {rooms
            .filter((room) => !choices.rooms || !namedRooms.includes(room))
            .map((room) => (
              <Fragment key={room.id}>
                {note(notes.rooms[room.id], roomTitle(puzzle, room))}
              </Fragment>
            ))}
        </div>
      )}
      {!isBeside && roomLines}
    </div>
  );
}

function StillBoard(props: {
  puzzle: Puzzle;
  grid: Grid;
  board?: BoardState;
  choices: Choices;
  /** How far rows and columns run on past the grid, in squares. */
  strip: number;
  /** In mm. */
  square: number;
}) {
  const { puzzle, grid, board, choices, strip } = props;
  const { rows, columns } = grid;
  const id = useId();
  const { width, height } = printedSize(grid, 1, strip);
  // The end stays inside the picture, so the outermost lines are drawn whole.
  const end = strip - 0.03;
  const runOn = [
    ...Array.from({ length: rows + 1 }, (_, row) => `M${columns} ${row}h${end}`),
    ...Array.from({ length: columns + 1 }, (_, column) => `M${column} ${rows}v${end}`),
  ].join('');
  return (
    <svg viewBox={`${-EDGE} ${-EDGE} ${width} ${height}`}>
      <BoardDefs id={id} />
      {choices.strips && (
        <path d={runOn} fill="none" stroke="#8a8a8a" strokeWidth={0.3 / props.square} />
      )}
      <Floor
        grid={grid}
        defs={id}
        tints={choices.color}
        solid={choices.floors === 'solid'}
        onPaper
      />
      {stackedObjects(grid).map((object) => (
        <PlacedArt key={object.id} object={object} />
      ))}
      <Walls grid={grid} />
      {roomLabels(grid).map((label) => label.named && <NameBox key={label.roomId} label={label} />)}
      {board && <BoardMarks puzzle={puzzle} grid={grid} board={board} />}
      <LineNumbers grid={grid} scale={40} />
    </svg>
  );
}
