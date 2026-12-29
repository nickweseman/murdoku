import { readFloor } from './floors.ts';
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
    id: 'between',
    name: 'Northeast, southwest and so on',
    meaning:
      'Both directions at once. Northeast is any higher row together with any column further right.',
    words: ['northeast', 'northwest', 'southeast', 'southwest'].flatMap((word) => [
      word,
      `${word.slice(0, 5)} ${word.slice(5)}`,
      `${word}ern`,
    ]),
  },
  {
    id: 'furthest',
    name: 'Northernmost, southernmost and so on',
    meaning: 'Further in that direction than anybody or anything else that the clue is about.',
    words: ['north', 'south', 'east', 'west'].flatMap((word) => [`${word}ernmost`, `${word}most`]),
  },
  {
    id: 'diagonal',
    name: 'Diagonal',
    meaning: 'Touching only at a corner of the square. That isn’t the same as beside.',
    words: ['diagonal', 'diagonally'],
  },
  {
    id: 'front',
    name: 'In front of',
    meaning:
      'In a square that touches it. For a door or a window, that is the square on either side.',
    words: ['in front of'],
  },
  {
    id: 'only',
    name: 'Only',
    meaning: 'Nobody else fits the words that follow. The victim counts too.',
    words: ['only'],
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
    id: 'wall',
    name: 'Wall',
    meaning: 'A thick dark line around a room, or the edge of the board. It isn’t a square.',
    words: ['wall', 'walls'],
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
  /** Grids of a case with several, by their own name. */
  grids: string[];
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
  shelf: ['shelves', 'bookshelf', 'bookshelves'],
  trashcan: ['trashcan', 'garbage can', 'garbage bin', 'bin'],
  register: ['register'],
  oldregister: ['register', 'cash register'],
  streetlight: ['lamppost', 'street light', 'street lamp'],
  rock: ['boulder'],
  haybale: ['hay', 'bale of hay'],
  coal: ['coal pile'],
  bones: ['pile of bones'],
  papyrus: ['papyrus stack'],
  plant: ['potted plant'],
  cone: ['cone'],
  golfcart: ['cart'],
  car: ['vehicle'],
  campfire: ['fire'],
  pyrofire: ['fire'],
  weapons: ['weapons', 'weapon'],
  flowerpot: ['flower'],
  deckchair: ['chair'],
  cardtable: ['table'],
  teddybear: ['teddy'],
  present: ['gift'],
  casket: ['coffin'],
  clock: ['clock'],
  sign: ['signpost'],
  mud: ['puddle', 'mud', 'mud puddle'],
  waterpuddle: ['puddle'],
  jeep: ['truck'],
  cooler: ['cool box'],
  floatfront: ['float'],
  flowerbush: ['flower', 'flowers'],
  jetrear: ['jet', 'plane'],
  jetfront: ['jet', 'plane'],
  grandpiano: ['piano'],
  moviescreen: ['screen'],
  ricesheaf: ['rice', 'stack of rice'],
  paperlantern: ['lantern'],
  dragoncostume: ['dragon', 'costume'],
  mahjongtable: ['table'],
  temaki: ['temaki', 'plate', 'sushi'],
  makiplate: ['maki', 'plate', 'sushi'],
  nigiriplate: ['nigiri', 'shrimp roll', 'plate', 'sushi'],
  winespill: ['spill', 'wine', 'puddle'],
  robotarm: ['robot', 'arm'],
  bluecar: ['car'],
  whitecar: ['car'],
  greenracecar: ['race car', 'green car', 'car'],
  racecar: ['car'],
  gondola: ['boat'],
  dragonboat: ['boat'],
  redbook: ['book', 'book square', 'red square'],
  yellowbook: ['book', 'book square', 'yellow square'],
  bluebook: ['book', 'book square', 'blue square'],
  tomatosplat: ['splatter', 'tomato'],
  crumbs: ['crumb', 'cookie crumbs'],
  redcontainer: ['container'],
  bluecontainer: ['container'],
  sandpatch: ['bunker', 'sand pit'],
  deepwater: ['water'],
  path: ['stepping stone'],
  oilslick: ['oil', 'oil spill', 'oil puddle'],
  paintspill: ['paint'],
  hole: ['hole', 'flag', 'golf flag'],
  lilypad: ['lilypad'],
  berries: ['berry'],
  // "Task" on its own means any of them.
  hunttask: ['hunter', 'task'],
  fishtask: ['fisher', 'task'],
  tooltask: ['toolmaker', 'task'],
  gathertask: ['gatherer', 'task'],
  wolftask: ['wolf tamer', 'task'],
  tools: ['tool'],
  minecart: ['minecart', 'mine cart'],
  bus: ['buses', 'vehicle'],
  hydrant: ['fire hydrant'],
  boat: ['ship', 'rowboat'],
  statue: ['sculpture'],
  anubis: ['statue', 'statue of anubis'],
  anubissymbol: ['glyph', 'glyph square', 'glyph of anubis'],
  rasymbol: ['glyph', 'glyph square', 'glyph of ra'],
  waterwheel: ['water wheel'],
  traintrack: ['track', 'railway tracks'],
  blood: ['pool of blood'],
  stoneblock: ['block'],
  goldvein: ['gold ore', 'gold'],
  treasure: ['chest'],
  throne: ['chair'],
  column: ['pillar'],
  tombstone: ['gravestone', 'grave'],
  sphinx: ['statue'],
  canopicjar: ['jar'],
  cactus: ['cacti'],
  tee: ['golf tee'],
  painting: ['framed painting'],
  ...Object.fromEntries(['palm', 'cherrytree', 'deadtree'].map((id) => [id, ['tree']])),
  bonsai: ['tree', 'penjing'],
  ...Object.fromEntries(['rowboat', 'motorboat', 'yacht'].map((id) => [id, ['boat']])),
  ...Object.fromEntries(
    ['sloop', 'brig', 'frigate', 'galleon'].map((id) => [id, ['boat', 'ship']]),
  ),
  ...Object.fromEntries(
    [
      ...[
        'elephant',
        'giraffe',
        'lion',
        'bear',
        'monkey',
        'penguin',
        'shark',
        'crocodile',
        'snake',
      ],
      ...['parrot', 'cow', 'pig', 'sheep', 'horse', 'chicken', 'mammoth', 'cat', 'fish', 'boar'],
      ...['deer', 'buffalo', 'camel', 'zebra', 'sabertooth', 'kangaroo', 'babygorilla'],
    ].map((id) => [id, ['animal']]),
  ),
  blackcat: ['cat', 'animal'],
  crocodile: ['alligator', 'animal'],
  wolf: ['wolves', 'animal'],
  ox: ['oxen', 'animal'],
};

const TOKEN = /[\p{L}\p{N}]+/gu;
const phrase = (text: string) => (text.toLowerCase().match(TOKEN) ?? []).join(' ');

interface Match {
  term?: string;
  rooms: string[];
  objects: string[];
  people: string[];
  grids: string[];
}

/** Everything a clue of this case can name, by its words. */
function dictionary(puzzle: Puzzle) {
  const known = new Map<string, Match>();
  const at = (words: string) => {
    const match = known.get(words) ?? { rooms: [], objects: [], people: [], grids: [] };
    known.set(words, match);
    return match;
  };
  const add = (name: string, kind: 'rooms' | 'objects' | 'people' | 'grids', id: string) => {
    const words = phrase(name);
    // A name of one letter would match far too much.
    if (words.length < 2) return;
    const hasTag = /(?:^| )(?:[a-z]|\d+)$/.test(words);
    const forms =
      kind === 'people' || hasTag
        ? [words]
        : [
            words,
            `${words}s`,
            `${words}es`,
            ...(words.endsWith('y') ? [`${words.slice(0, -1)}ies`] : []),
          ];
    for (const form of forms) {
      const list = at(form)[kind];
      if (!list.includes(id)) list.push(id);
    }
  };
  for (const { id, words } of TERMS) for (const word of words) at(word).term = id;
  for (const grid of puzzle.grids) {
    if (puzzle.grids.length > 1) add(grid.name, 'grids', grid.id);
    for (const room of grid.rooms) {
      add(room.name, 'rooms', room.id);
      // Clues speak of kinds too: "on a ship", "every knight".
      if (room.type) add(room.type, 'rooms', room.id);
    }
    for (const { id, type } of grid.objects) {
      for (const name of [objectType(type).name, ...(ALSO[type] ?? [])]) add(name, 'objects', id);
    }
  }
  // Headings of cards, such as "Knight", are ordinary words in a clue: "every knight".
  const groups = new Map<string, string[]>();
  for (const { id, name, group } of puzzle.people) {
    add(name, 'people', id);
    const words = phrase(group ?? '');
    if (words.length < 2) continue;
    for (const form of [words, `${words}s`]) {
      at(form);
      groups.set(form, [...(groups.get(form) ?? []), id]);
    }
  }
  const longest = Math.max(...[...known.keys()].map((words) => words.split(' ').length));
  return { known, groups, longest };
}

/** Cuts a clue into plain text and words that mean something here. The longest name wins. */
export function clueSegments(puzzle: Puzzle, clue: string): ClueSegment[] {
  const { known, groups, longest } = dictionary(puzzle);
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
      const none = { rooms: [], objects: [], people: [], grids: [] };
      segments.push({ ...none, ...match, text: clue.slice(done, end) });
    }
    done = end;
  };
  // The last row has a number only when it is the same one on every grid.
  const same = (sizes: number[]) => (new Set(sizes).size === 1 ? sizes[0] : undefined);
  const last = {
    row: same(puzzle.grids.map((grid) => grid.rows)),
    column: same(puzzle.grids.map((grid) => grid.columns)),
  };
  for (let i = 0; i < tokens.length;) {
    const line = lineAt(
      tokens.slice(i, i + 2).map(({ word }) => word),
      last,
    );
    if (line) {
      push(tokens[i]!.start);
      push(tokens[i + 1]!.end, { line, term: line.kind });
      i += 2;
      continue;
    }
    let taken = 0;
    for (let length = Math.min(longest, tokens.length - i); length > 0 && !taken; length--) {
      const words = tokens.slice(i, i + length);
      const spoken = words.map(({ word }) => word).join(' ');
      const match = known.get(spoken);
      if (!match) continue;
      // Will, May and Rose are ordinary words too, but not with a small letter.
      const people = groups.get(spoken) ?? (words[0]!.capital ? match.people : []);
      const { term, rooms, objects, grids } = match;
      if (!term && !(rooms.length + objects.length + grids.length + people.length)) continue;
      let end = words.at(-1)!.end;
      if (clue.slice(words[0]!.start, end).includes('(') && clue[end] === ')') end++;
      push(words[0]!.start);
      push(end, { ...match, people });
      taken = length;
    }
    i += taken || 1;
  }
  push(clue.length);
  return segments;
}

const FIRST = {
  row: ['top', 'northmost', 'northernmost'],
  column: ['leftmost', 'westmost', 'westernmost'],
};
const LAST = {
  row: ['last', 'bottom', 'southmost', 'southernmost'],
  column: ['last', 'rightmost', 'eastmost', 'easternmost'],
};

function lineAt(
  [first = '', second = '']: string[],
  last: { row?: number; column?: number },
): ClueSegment['line'] {
  const kindOf = (word: string) => (word === 'row' || word === 'column' ? word : undefined);
  const before = kindOf(first);
  if (before && /^\d{1,2}$/.test(second)) return { kind: before, number: Number(second) };
  const after = kindOf(second);
  const number =
    ORDINALS.indexOf(first) + 1 ||
    Number(/^(\d{1,2})(st|nd|rd|th)$/.exec(first)?.[1]) ||
    (after && FIRST[after].includes(first) && 1) ||
    (after && LAST[after].includes(first) && last[after]);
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
          if (['water', 'waves'].includes(readFloor(floor).base)) found.add(square);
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

const SIDES: Record<string, { side: string; from: string }> = {
  'north[- ]?east': { side: 'top right', from: 'above and to the right' },
  'north[- ]?west': { side: 'top left', from: 'above and to the left' },
  'south[- ]?east': { side: 'bottom right', from: 'below and to the right' },
  'south[- ]?west': { side: 'bottom left', from: 'below and to the left' },
  north: { side: 'top', from: 'above' },
  south: { side: 'bottom', from: 'below' },
  east: { side: 'right', from: 'to the right' },
  west: { side: 'left', from: 'to the left' },
};
const UPRIGHT: Record<string, string> = { north: 'up', south: 'down' };

/** The first one that fits a place counts. */
const DIRECTIONS: [RegExp, string][] = Object.entries(SIDES).flatMap(
  ([word, { side, from }]): [RegExp, string][] => [
    // A part of something: “in the north of the garden”, “the north wall”.
    [new RegExp(`(?<=\\b(?:in|on|at|along) the )${word}\\b`, 'gi'), side],
    [
      new RegExp(
        `\\b${word}(?=[- ](?:side|wall|end|half|part|corner|edge|door|window)s?\\b)`,
        'gi',
      ),
      side,
    ],
    [new RegExp(`\\b${word}(?:ern|most|ernmost)\\b`, 'gi'), side],
    [
      new RegExp(`\\b(?:to the )?${word} of\\b`, 'gi'),
      from === 'above' || from === 'below' ? from : `${from} of`,
    ],
    [new RegExp(`\\bto the ${word}\\b`, 'gi'), from],
    [new RegExp(`\\b${word}\\b`, 'gi'), UPRIGHT[word] ?? side],
  ],
);

/**
 * The words of a clue with above, below, left and right in place of the compass. Only for showing: the
 * printed words stay stored. What a word means still comes from the printed one.
 */
export function plainSegments(puzzle: Puzzle, clue: string): ClueSegment[] {
  let end = 0;
  const printed = clueSegments(puzzle, clue).map((segment) => {
    const start = end;
    end += segment.text.length;
    // “West Wing”, “Mr. North” and an object with such a name aren't directions.
    const { rooms, people, objects, grids } = segment;
    const isName = rooms.length + people.length + objects.length + grids.length > 0;
    return { segment, start, end, isName };
  });
  const changes: { start: number; end: number; text: string }[] = [];
  for (const [from, to] of DIRECTIONS) {
    for (const found of clue.matchAll(from)) {
      const start = found.index;
      const stop = start + found[0].length;
      const overlaps = (other: { start: number; end: number }) =>
        other.start < stop && other.end > start;
      if (changes.some(overlaps) || printed.some((part) => part.isName && overlaps(part))) continue;
      const isCapital = found[0][0] !== found[0][0]!.toLowerCase();
      const text = isCapital ? to[0]!.toUpperCase() + to.slice(1) : to;
      changes.push({ start, end: stop, text });
    }
  }
  changes.sort((a, b) => a.start - b.start);

  const shown: ClueSegment[] = [];
  const copy = (from: number, to: number) => {
    for (const part of printed) {
      const [start, stop] = [Math.max(from, part.start), Math.min(to, part.end)];
      if (start < stop) shown.push({ ...part.segment, text: clue.slice(start, stop) });
    }
  };
  let done = 0;
  for (const change of changes) {
    copy(done, change.start);
    const known = printed.find(
      ({ segment, start, end: stop }) => segment.term && start < change.end && stop > change.start,
    );
    shown.push({
      ...(known?.segment ?? { rooms: [], objects: [], people: [], grids: [] }),
      text: change.text,
    });
    done = change.end;
  }
  copy(done, clue.length);
  return shown;
}

export const plainDirections = (puzzle: Puzzle, clue: string): string =>
  plainSegments(puzzle, clue)
    .map(({ text }) => text)
    .join('');
