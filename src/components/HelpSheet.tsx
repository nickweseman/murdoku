import { useState, type ReactNode } from 'react';
import { TERMS } from '../model/clueWords.ts';
import { Sheet } from './Sheet.tsx';

const PARTS = ['The case', 'Clue words', 'Building', 'Marking'] as const;

const List = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="help-list">
    {items.map(([name, text]) => (
      <div key={name}>
        <dt>{name}</dt>
        <dd>{text}</dd>
      </div>
    ))}
  </dl>
);

const RULES: [string, ReactNode][] = [
  ['Goal', 'Work out where everybody was, and who was in the room with the victim.'],
  ['One square each', 'Every suspect and the victim stood on a square of their own.'],
  [
    'Rows and columns',
    'As a rule, two people are never in the same row or column. A case can say otherwise, and a line can be empty.',
  ],
  ['The murderer', 'The one suspect in the same room as the victim.'],
  [
    'Objects',
    'People can be on some objects, such as chairs and beds. Others, such as tables, keep their squares empty. The case decides.',
  ],
  [
    'What the app does',
    'It keeps your board tidy and shades the lines of people you placed. It never solves, hints, warns or says whether you’re right.',
  ],
];
const BUILDING: [string, ReactNode][] = [
  [
    'From a photo',
    'Most cases are in Boards already. Search there by title or “case 8”, or tap Find by photo and take a picture of the page with its names. If yours isn’t there, choose Use a photo anyway. Put the corners on the printed board, check rows and columns, then tap Read the page.',
  ],
  [
    'Looking it over',
    'Things with an amber outline are uncertain. Go through them with Next, change what is wrong, then tap Accept board.',
  ],
  ['Walls', 'Drag along the grid lines. Doors and windows go on a wall in the same way.'],
  [
    'Rooms',
    'A closed area becomes a room. Brush and Room box draw a room with its walls. Tap a name to change it.',
  ],
  [
    'Objects',
    'Drag one onto the board, or tap it and then tap squares. Select it to turn, stretch or delete it.',
  ],
  [
    'People',
    'Tap People, or the title on a phone. A whole list can be pasted, such as “Andy: He was in the Pigsty”.',
  ],
  ['Zoom', 'Pinch with two fingers, or turn the mouse wheel.'],
  [
    'Keys',
    'V select, W wall, E eraser, B brush, R room box, P page photo, N next uncertain item, arrows move an object, [ and ] switch grids, Ctrl+Z undo.',
  ],
];
const MARKING: [string, ReactNode][] = [
  ['Mark', 'Choose a person, then tap or drag over squares where they might be.'],
  [
    'Style a letter',
    'With nobody chosen, tap a letter on a square to make it bold, italic, underlined, larger, smaller, or another color.',
  ],
  ['Strike', 'Drag over their initials to cross them out, and again to bring them back.'],
  [
    'X',
    'Nobody else can be there. It can go on furniture too, where it is lighter. Initials come back when the X goes. The right mouse button does the same.',
  ],
  [
    'Place',
    'Hold a square still, or use Place. Their row and column are shaded. Settings can also X those squares for you, always or after asking.',
  ],
  ['Squares', 'Choose squares first, then tap people to add or remove them.'],
  [
    'Clues',
    'Point at an underlined word, or tap it, to see what it means. Hold a person to strike them off the list.',
  ],
  [
    'Check',
    'Check, above the clues, looks at rows and columns and at every clue whose wording it knows. It lists the others for you to look at. It never says where somebody belongs. In Settings you can have it say only whether something is wrong.',
  ],
  ['Rules and notes', 'Write your own under Rules and Notes. The app doesn’t check them.'],
  [
    'History',
    'Label an important moment. Later you can look at it or go back, and the path you left stays available.',
  ],
  ['Try it both ways', 'Under History, try two ideas side by side.'],
  [
    'Print',
    'Use the printer at the top, or tap the title and then Print. Boards, clues and blank lines for each room share one page when they fit. Keep the paper upright.',
  ],
  [
    'Keys',
    'A person’s letter chooses them, X the X tool, arrows move, Space marks, Enter places, Delete clears, [ and ] switch grids, Ctrl+Z undoes.',
  ],
];

/** Short help, in the app's own words. */
export function HelpSheet({ onClose }: { onClose: () => void }) {
  const [part, setPart] = useState<(typeof PARTS)[number]>(PARTS[0]);
  return (
    <Sheet title="Help" size="medium" onClose={onClose}>
      <div className="chips" role="group" aria-label="Part of the help">
        {PARTS.map((name) => (
          <button
            key={name}
            className="chip"
            aria-pressed={part === name}
            onClick={() => setPart(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {part === 'The case' && <List items={RULES} />}
      {part === 'Clue words' && <List items={TERMS.map(({ name, meaning }) => [name, meaning])} />}
      {part === 'Building' && <List items={BUILDING} />}
      {part === 'Marking' && <List items={MARKING} />}
    </Sheet>
  );
}
