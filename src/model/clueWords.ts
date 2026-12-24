import { parseSquare, squareKey } from './geometry.ts';
import { objectType } from './objects.ts';
import type { Person, Puzzle } from './puzzle.ts';

/**
 * Finds known words in a clue and says what they mean in general. It compares names and understands
 * nothing: it can't tell what a clue says about a person.
 */

export interface ClueTerm {
  id: string;
  name: string;
  meaning: string;
  /** How it can appear in a clue. */
  words: string[];
}

export const TERMS: ClueTerm[] = [
  {
    id: 'beside',
    name: 'Beside',
    meaning:
      'Directly left, right, above or below, and in the same room. Diagonal squares and squares behind a wall don’t count.',
    words: ['beside', 'next to', 'adjacent', 'adjacent to'],
  },
  {
    id: 'on',
    name: 'On',
    meaning:
      'In the object’s own square. A large object covers several squares, and a person is in one.',
    words: ['on', 'sitting on', 'sitting in', 'standing on', 'lying on'],
  },
  {
    id: 'alone-with',
    name: 'Alone with',
    meaning: 'Only the people named are in the room, and nobody else.',
    words: ['alone with'],
  },
  {
    id: 'alone',
    name: 'Alone',
    meaning: 'Nobody else is in the room. The victim counts too.',
    words: ['alone', 'by himself', 'by herself'],
  },
  {
    id: 'empty',
    name: 'Empty',
    meaning: 'Nobody is there, not even the victim.',
    words: ['empty'],
  },
  {
    id: 'corner',
    name: 'Corner',
    meaning: 'A square where two walls of its room meet.',
    words: ['corner', 'corners'],
  },
  {
    id: 'north',
    name: 'North',
    meaning: 'Any square in a higher row, unless the clue gives a distance.',
    words: ['north', 'northern', 'above', 'higher'],
  },
  {
    id: 'south',
    name: 'South',
    meaning: 'Any square in a lower row, unless the clue gives a distance.',
    words: ['south', 'southern', 'below', 'lower'],
  },
  {
    id: 'east',
    name: 'East',
    meaning: 'Any square in a column further right, unless the clue gives a distance.',
    words: ['east', 'eastern', 'to the right of', 'right of'],
  },
  {
    id: 'west',
    name: 'West',
    meaning: 'Any square in a column further left, unless the clue gives a distance.',
    words: ['west', 'western', 'to the left of', 'left of'],
  },
  {
    id: 'diagonal',
    name: 'Diagonal',
    meaning: 'Touching only at a corner of the square. That isn’t the same as beside.',
    words: ['diagonal', 'diagonally'],
  },
  {
    id: 'someone',
    name: 'Someone, person',
    meaning: 'Anybody in the case. The victim counts too.',
    words: [
      'someone',
      'somebody',
      'anyone',
      'person',
      'people',
      'nobody',
      'no one',
      'another person',
    ],
  },
  {
    id: 'victim',
    name: 'Victim',
    meaning: 'The person who was killed. They stand on a square of their own, like everybody else.',
    words: ['victim', 'victims'],
  },
  {
    id: 'murderer',
    name: 'Murderer',
    meaning: 'The one suspect who is in the same room as the victim.',
    words: ['murderer', 'killer'],
  },
  {
    id: 'man',
    name: 'Man',
    meaning: 'Anybody marked as a man in the list, also the victim.',
    words: ['man', 'men'],
  },
  {
    id: 'woman',
    name: 'Woman',
    meaning: 'Anybody marked as a woman in the list, also the victim.',
    words: ['woman', 'women'],
  },
  {
    id: 'room',
    name: 'Room, area',
    meaning: 'Everything inside the same dark walls. A door doesn’t join two rooms.',
    words: ['room', 'rooms', 'area', 'areas'],
  },
  {
    id: 'row',
    name: 'Row',
    meaning: 'Squares from left to right across the whole board. Walls don’t end it.',
    words: ['row', 'rows'],
  },
  {
    id: 'column',
    name: 'Column',
    meaning: 'Squares from top to bottom over the whole board. Walls don’t end it.',
    words: ['column', 'columns'],
  },
  {
    id: 'door',
    name: 'Door',
    meaning: 'A door is part of a wall, not a square. The squares on both sides are at the door.',
    words: ['door', 'doors', 'doorway'],
  },
  {
    id: 'window',
    name: 'Window',
    meaning: 'A window is part of a wall, not a square. The squares touching it are at the window.',
    words: ['window', 'windows'],
  },
  {
    id: 'water',
    name: 'Water',
    meaning: 'People can be in water, unless the case says otherwise.',
    words: ['water'],
  },
];
const TERM_BY_ID = new Map(TERMS.map((term) => [term.id, term]));
export const termById = (id: string) => TERM_BY_ID.get(id);

export interface ClueSegment {
  text: string;
  /** Id of a term. */
  term?: string;
  rooms: string[];
  objects: string[];
  people: string[];
  /** Counted from 1. */
  line?: { kind: 'row' | 'column'; number: number };
}

const ORDINALS = [
  ...['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'],
  ...['tenth', 'eleventh', 'twelfth'],
];

/** Other names the books use for things that are drawn the same way here. */
const ALSO: Record<string, string[]> = {
  rug: ['carpet'],
  television: ['tv'],
  armchair: ['chair'],
  shrub: ['bush'],
};

const TOKEN = /[\p{L}\p{N}]+/gu;
const phrase = (text: string) => (text.toLowerCase().match(TOKEN) ?? []).join(' ');

interface Match {
  term?: string;
  rooms: string[];
  objects: string[];
  people: string[];
}

/** Everything a clue of this case can name, by its words. */
function dictionary(puzzle: Puzzle): { known: Map<string, Match>; longest: number } {
  const known = new Map<string, Match>();
  const at = (words: string) => {
    const match = known.get(words) ?? { rooms: [], objects: [], people: [] };
    known.set(words, match);
    return match;
  };
  const add = (name: string, kind: 'rooms' | 'objects' | 'people', id: string) => {
    const words = phrase(name);
    // A name of one letter would match far too much.
    if (words.length < 2) return;
    const forms = kind === 'people' ? [words] : [words, `${words}s`, `${words}es`];
    for (const form of forms) {
      const list = at(form)[kind];
      if (!list.includes(id)) list.push(id);
    }
  };
  for (const { id, words } of TERMS) for (const word of words) at(word).term = id;
  for (const grid of puzzle.grids) {
    for (const room of grid.rooms) add(room.name, 'rooms', room.id);
    for (const { id, type } of grid.objects) {
      for (const name of [objectType(type).name, ...(ALSO[type] ?? [])]) add(name, 'objects', id);
    }
  }
  for (const { id, name } of puzzle.people) add(name, 'people', id);
  const longest = Math.max(...[...known.keys()].map((words) => words.split(' ').length));
  return { known, longest };
}

/** Cuts a clue into plain text and words that mean something here. The longest name wins. */
export function clueSegments(puzzle: Puzzle, clue: string): ClueSegment[] {
  const { known, longest } = dictionary(puzzle);
  const tokens = [...clue.matchAll(TOKEN)].map((match) => ({
    word: match[0].toLowerCase(),
    start: match.index,
    end: match.index + match[0].length,
    capital: match[0][0] !== match[0][0]!.toLowerCase(),
  }));
  const segments: ClueSegment[] = [];
  let done = 0;
  const push = (end: number, match?: Partial<ClueSegment>) => {
    if (end > done) {
      segments.push({ rooms: [], objects: [], people: [], ...match, text: clue.slice(done, end) });
    }
    done = end;
  };
  for (let i = 0; i < tokens.length;) {
    const line = lineAt(tokens.slice(i, i + 2).map(({ word }) => word));
    if (line) {
      push(tokens[i]!.start);
      push(tokens[i + 1]!.end, { line, term: line.kind });
      i += 2;
      continue;
    }
    let taken = 0;
    for (let length = Math.min(longest, tokens.length - i); length > 0 && !taken; length--) {
      const words = tokens.slice(i, i + length);
      const match = known.get(words.map(({ word }) => word).join(' '));
      if (!match) continue;
      // Will, May and Rose are ordinary words too, but not with a small letter.
      const people = words[0]!.capital ? match.people : [];
      if (!match.term && !match.rooms.length && !match.objects.length && !people.length) continue;
      push(words[0]!.start);
      push(words.at(-1)!.end, { ...match, people });
      taken = length;
    }
    i += taken || 1;
  }
  push(clue.length);
  return segments;
}

function lineAt([first = '', second = '']: string[]): ClueSegment['line'] {
  const kindOf = (word: string) => (word === 'row' || word === 'column' ? word : undefined);
  const before = kindOf(first);
  if (before && /^\d{1,2}$/.test(second)) return { kind: before, number: Number(second) };
  const after = kindOf(second);
  const number = ORDINALS.indexOf(first) + 1 || Number(/^(\d{1,2})(st|nd|rd|th)$/.exec(first)?.[1]);
  return after && number ? { kind: after, number } : undefined;
}

/** Squares a term can be pointed out on, by grid. */
export function termSquares(puzzle: Puzzle, term: string): Map<string, Set<string>> {
  return new Map(
    puzzle.grids.map((grid) => {
      const found = new Set<string>();
      if (term === 'corner') {
        for (const { squares } of grid.rooms) {
          const own = new Set(squares);
          for (const square of squares) {
            const { row, column } = parseSquare(square);
            const wall = (r: number, c: number) => !own.has(`${r},${c}`);
            const upright = wall(row, column - 1) || wall(row, column + 1);
            if (upright && (wall(row - 1, column) || wall(row + 1, column))) found.add(square);
          }
        }
      }
      if (term === 'door' || term === 'window') {
        const missing = new Set(grid.missing);
        for (const [edge, type] of Object.entries(grid.edges)) {
          if (type !== term) continue;
          const [axis, r, c] = edge.split(':');
          const [row, column] = [Number(r), Number(c)];
          for (const [y, x] of [
            [row, column],
            axis === 'h' ? [row - 1, column] : [row, column - 1],
          ] as const) {
            const square = squareKey(y, x);
            const inside = y >= 0 && x >= 0 && y < grid.rows && x < grid.columns;
            if (inside && !missing.has(square)) found.add(square);
          }
        }
      }
      if (term === 'water') {
        for (const [square, floor] of Object.entries(grid.floors)) {
          if (floor === 'water') found.add(square);
        }
      }
      return [grid.id, found];
    }),
  );
}

/** People a word points to: those named, or everybody of a kind. */
export function pointedPeople(people: Person[], { people: named, term }: ClueSegment): string[] {
  const kinds: Record<string, (person: Person) => boolean> = {
    man: ({ gender }) => gender === 'man',
    woman: ({ gender }) => gender === 'woman',
    victim: ({ isVictim }) => isVictim,
  };
  const fits = term ? kinds[term] : undefined;
  return [...named, ...(fits ? people.filter(fits).map(({ id }) => id) : [])];
}

const DIRECTIONS: [RegExp, string][] = [
  [/\b(?:to the )?north[- ]?east of\b/gi, 'above and to the right of'],
  [/\b(?:to the )?north[- ]?west of\b/gi, 'above and to the left of'],
  [/\b(?:to the )?south[- ]?east of\b/gi, 'below and to the right of'],
  [/\b(?:to the )?south[- ]?west of\b/gi, 'below and to the left of'],
  [/\b(?:to the )?north of\b/gi, 'above'],
  [/\b(?:to the )?south of\b/gi, 'below'],
  [/\b(?:to the )?east of\b/gi, 'to the right of'],
  [/\b(?:to the )?west of\b/gi, 'to the left of'],
  [/\bnorth[- ]?eastern(most)?\b/gi, 'top right'],
  [/\bnorth[- ]?western(most)?\b/gi, 'top left'],
  [/\bsouth[- ]?eastern(most)?\b/gi, 'bottom right'],
  [/\bsouth[- ]?western(most)?\b/gi, 'bottom left'],
  [/\bnorth[- ]?east\b/gi, 'top right'],
  [/\bnorth[- ]?west\b/gi, 'top left'],
  [/\bsouth[- ]?east\b/gi, 'bottom right'],
  [/\bsouth[- ]?west\b/gi, 'bottom left'],
  [/\bnorthern(most)?\b/gi, 'top'],
  [/\bsouthern(most)?\b/gi, 'bottom'],
  [/\beastern(most)?\b/gi, 'right'],
  [/\bwestern(most)?\b/gi, 'left'],
  [/\bnorth\b/gi, 'up'],
  [/\bsouth\b/gi, 'down'],
  [/\beast\b/gi, 'right'],
  [/\bwest\b/gi, 'left'],
];

/** The clue with above, below, left and right. Only for showing: the printed words stay stored. */
export function plainDirections(puzzle: Puzzle, clue: string): string {
  // “West Wing” and “Mr. North” are names, not directions.
  return clueSegments(puzzle, clue)
    .reduce<{ text: string; name: boolean }[]>((parts, { text, rooms, people }) => {
      const name = rooms.length + people.length > 0;
      const last = parts.at(-1);
      if (last && !last.name && !name) last.text += text;
      else parts.push({ text, name });
      return parts;
    }, [])
    .map(({ text, name }) =>
      name
        ? text
        : DIRECTIONS.reduce(
            (now, [from, to]) =>
              now.replace(from, (found) =>
                found[0] === found[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to,
              ),
            text,
          ),
    )
    .join('');
}
