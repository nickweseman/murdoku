import type { BoardState } from './attempt.ts';
import { clueSegments, termSquares, type ClueSegment } from './clueWords.ts';
import { parseSquare } from './geometry.ts';
import { gridSquare, openSquares } from './play.ts';
import type { Person, Puzzle } from './puzzle.ts';
import { boardSquares, isWallEdge, neighbors } from './rooms.ts';

/**
 * Compares placed people with the clues whose wording is known here. A sentence is read as a whole
 * or not at all: whatever is left over makes it "unread", and it is never guessed at. This judges what
 * the player placed. It must not be used to find or suggest places.
 */

/** Whether something is so. `waiting` needs somebody who isn't placed, `unclear` can't be judged. */
type Truth = boolean | 'waiting' | 'unclear';

interface Spot {
  person: Person;
  gridId: string;
  square: string;
  row: number;
  column: number;
  room?: string;
}
type Spots = Map<string, Spot>;
type Test = (me: Spot, spots: Spots) => Truth;

const not = (truth: Truth): Truth => (typeof truth === 'boolean' ? !truth : truth);
const all = (truths: Truth[]): Truth =>
  truths.includes(false)
    ? false
    : truths.includes('unclear')
      ? 'unclear'
      : !truths.includes('waiting') || 'waiting';
const any = (truths: Truth[]): Truth => not(all(truths.map(not)));

const NUMBERS = [
  ...['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
  ...['eleven', 'twelve'],
];
const numberOf = (word: string): number | undefined => {
  if (/^\d{1,2}$/.test(word)) return Number(word);
  const at = NUMBERS.indexOf(word);
  return at < 0 ? undefined : at;
};
/** “The first or last column” is two lines, of which only one is written out. */
const LINE = '\\p{L}+(?:st|nd|rd|th)|top|bottom|last|leftmost|rightmost';
const TWO_LINES = new RegExp(`\\b(${LINE}) or (the )?(${LINE}) (row|column)\\b`, 'gu');
/** The board isn't the whole truth in a case where the player has to find out what is where. */
const TO_FIND_OUT = /\b(?:(?:find|figure) out|determine|exact (?:position|location))\b/i;
const COUNT = `\\d{1,2}|${NUMBERS.slice(1).join('|')}`;

type Way = 'north' | 'south' | 'east' | 'west';
/** How far one spot is from another in a direction. Below zero is the other way. */
const distance = (way: Way, from: Spot, to: Spot) =>
  ({
    north: to.row - from.row,
    south: from.row - to.row,
    east: from.column - to.column,
    west: to.column - from.column,
  })[way];

export interface ClueReader {
  /** One for each sentence that says something about places. */
  sentences: Sentence[];
}
export interface Sentence {
  /** Missing for a clue about the whole case. */
  person?: Person;
  text: string;
  /** Missing when the wording isn't known. */
  test?: (spots: Spots) => Truth;
}

/** Where everybody stands who is on the board. */
export function spotsOf(puzzle: Puzzle, board: Pick<BoardState, 'placements'>): Spots {
  const open = new Map(puzzle.grids.map((grid) => [grid.id, openSquares(grid)]));
  const spots: Spots = new Map();
  for (const person of puzzle.people) {
    const place = board.placements[person.id];
    const grid = puzzle.grids.find(({ id }) => id === place?.gridId);
    if (!place || !grid) continue;
    const square = gridSquare(grid, place.square);
    if (!open.get(grid.id)!.has(square)) continue;
    const room = grid.rooms.find(({ squares }) => squares.includes(square))?.id;
    spots.set(person.id, { person, gridId: grid.id, square, ...parseSquare(square), room });
  }
  return spots;
}

/** Reads all clues of a case once, so they can be tested on a board. */
export function readClues(puzzle: Puzzle): ClueReader {
  const { people } = puzzle;
  const everybody = (spots: Spots) => spots.size === people.length;
  const others = (me: Spot, spots: Spots) =>
    [...spots.values()].filter(({ person }) => person.id !== me.person.id);

  const grids = new Map(
    puzzle.grids.map((grid) => {
      const onBoard = new Set(boardSquares(grid));
      const roomOf = new Map(
        grid.rooms.flatMap(({ id, squares }) => squares.map((square) => [square, id] as const)),
      );
      return [grid.id, { grid, onBoard, roomOf }];
    }),
  );
  const nextTo = ({ gridId, square, room }: Spot): string[] => {
    const { onBoard, roomOf } = grids.get(gridId)!;
    return neighbors(square, onBoard)
      .map(({ square: other }) => other)
      .filter((other): other is string => !!other && !!room && roomOf.get(other) === room);
  };
  const objects = new Map(
    puzzle.grids.flatMap(({ id: gridId, objects: on }) =>
      on.map((object) => [object.id, { gridId, squares: object.squares }] as const),
    ),
  );
  const closedIn = new Set(
    puzzle.grids.flatMap((grid) =>
      grid.objects
        .filter(({ squares }) =>
          grid.rooms.some(
            (room) =>
              room.squares.length === squares.length &&
              squares.every((square) => room.squares.includes(square)),
          ),
        )
        .map(({ id }) => id),
    ),
  );
  const marked = Object.fromEntries(
    ['corner', 'door', 'window'].map((term) => [term, termSquares(puzzle, term)]),
  );

  const sameRoom = (a: Spot, b: Spot) => !!a.room && a.room === b.room;
  const mates = (me: Spot, spots: Spots) => others(me, spots).filter((o) => sameRoom(me, o));

  // --- The words of a clue, with every name replaced by its number between marks ---------------

  let names: ClueSegment[] = [];
  /** Lowercase text in which a name is «0», so that words inside names can't be misread. */
  const spoken = (sentence: string): string => {
    names = [];
    return clueSegments(puzzle, sentence.replace(TWO_LINES, '$1 $4 or $2$3 $4'))
      .map((segment) => {
        const { rooms, objects: things, people: named, grids: boards, term, line } = segment;
        if (line) return `<${line.kind} ${line.number}>`;
        const isCapital = /^\p{Lu}/u.test(segment.text);
        // “Window” and “row” keep their usual meaning, also when an object has that name.
        if (boards.length) return `«?»`;
        if (term && !(isCapital && rooms.length)) return segment.text.toLowerCase();
        if (!rooms.length && !things.length && !named.length) return segment.text.toLowerCase();
        names.push(segment);
        return `«${names.length - 1}»`;
      })
      .join('')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  };
  const NAME = /^(?:(?:the|a|an|some|any|one of the|either of the) )?«(\d+)»$/;
  const named = (words: string): ClueSegment | undefined => {
    const at = NAME.exec(words.replace(/(?<=») (?:room|area|section|square|rack|tile)$/, ''))?.[1];
    return at === undefined ? undefined : names[Number(at)];
  };
  const isUpper = (segment: ClueSegment) => /^\p{Lu}/u.test(segment.text);
  const roomsIn = (words: string): string[] | undefined => {
    const found = named(words);
    if (!found?.rooms.length || found.people.length) return undefined;
    // “The boat” can be an object and “the Boat” a room of the same case.
    return found.objects.length && !isUpper(found) ? undefined : found.rooms;
  };
  const objectsIn = (words: string): string[] | undefined => {
    const found = named(words);
    if (!found?.objects.length || found.people.length) return undefined;
    return found.rooms.length && isUpper(found) ? undefined : found.objects;
  };

  /** Which people are meant: those named, or anybody of a kind. */
  interface Who {
    /** Everybody who could be meant. */
    ids: string[];
    /** Named, so all of them, not any. */
    exact: boolean;
  }
  const KINDS: [RegExp, (person: Person) => boolean | undefined][] = [
    [/^(?:someone|somebody|another person|a person|one person)(?: else)?$/, () => true],
    [/^(?:a|another) man$/, ({ gender }) => gender && gender === 'man'],
    [/^(?:a|another) woman$/, ({ gender }) => gender && gender === 'woman'],
    [/^the victim$/, ({ isVictim }) => isVictim],
  ];
  const whoIn = (words: string, selfId?: string): Who | undefined => {
    const found = named(words);
    if (found) {
      if (found.rooms.length || found.objects.length || !found.people.length) return undefined;
      const isGroup = !/^«/.test(words);
      if (!isGroup && found.people.length !== 1) return undefined;
      if (/^the /.test(words) && found.people.length !== 1) return undefined;
      const ids = found.people.filter((id) => id !== selfId);
      return ids.length ? { ids, exact: !isGroup } : undefined;
    }
    for (const [pattern, fits] of KINDS) {
      if (!pattern.test(words)) continue;
      const candidates = people.filter(({ id }) => id !== selfId);
      if (candidates.some((person) => fits(person) === undefined)) return undefined;
      const ids = candidates.filter((person) => fits(person)).map(({ id }) => id);
      return ids.length ? { ids, exact: false } : undefined;
    }
    return undefined;
  };
  const anyOf = (who: Who, spots: Spots, fits: (other: Spot) => Truth): Truth =>
    any(
      who.ids.map((id) => {
        const spot = spots.get(id);
        return spot ? fits(spot) : 'waiting';
      }),
    );

  // --- Single statements about one person ------------------------------------------------------

  const onObject =
    (ids: string[]): Test =>
    (me) =>
      ids.some((id) => {
        const { gridId, squares } = objects.get(id)!;
        return gridId === me.gridId && squares.includes(me.square);
      });
  const besideObject =
    (ids: string[]): Test =>
    (me) => {
      const near = nextTo(me);
      // Something that fills a walled area of its own has nobody beside it in the usual sense.
      let isUnsure = ids.some((id) => closedIn.has(id));
      for (const id of ids) {
        const { gridId, squares } = objects.get(id)!;
        if (gridId !== me.gridId || !squares.some((square) => near.includes(square))) continue;
        if (!squares.includes(me.square)) return true;
        isUnsure = true;
      }
      // On one half of a bed, beside the other half: the books don't say.
      return isUnsure ? 'unclear' : false;
    };
  const inRoom =
    (ids: string[]): Test =>
    (me) =>
      !!me.room && ids.includes(me.room);
  const alone: Test = (me, spots) =>
    !me.room ? 'unclear' : mates(me, spots).length ? false : everybody(spots) || 'waiting';

  const direction =
    (steps: { way: Way; count?: number }[], who: Who): Test =>
    (me, spots) =>
      anyOf(who, spots, (other) =>
        all(
          steps.map(({ way, count }) => {
            const run = puzzle.multiGridShading;
            const upright = way === 'north' || way === 'south';
            const runs = run === 'continuous' || run === (upright ? 'rows' : 'columns');
            if (me.gridId !== other.gridId && !runs) return 'unclear';
            const far = distance(way, me, other);
            return count === undefined ? far > 0 : far === count;
          }),
        ),
      );

  const WAY = 'north|south|east|west';
  const wayOf = (word: string): Way | undefined =>
    ({
      above: 'north',
      below: 'south',
      'to the left': 'west',
      'to the right': 'east',
      north: 'north',
      south: 'south',
      east: 'east',
      west: 'west',
    })[word] as Way | undefined;

  const readDirection = (words: string, selfId?: string): Test | undefined => {
    const diagonal = /^(north|south) ?(east|west) of (.+)$/.exec(words);
    if (diagonal) {
      const who = whoIn(diagonal[3]!, selfId);
      return who && direction([{ way: diagonal[1] as Way }, { way: diagonal[2] as Way }], who);
    }
    const plain = new RegExp(`^(${WAY}|to the left|to the right) of (.+)$`).exec(words);
    if (plain) {
      const who = whoIn(plain[2]!, selfId);
      return who && direction([{ way: wayOf(plain[1]!)! }], who);
    }
    const step = `(${COUNT}) (rows?|columns?) (${WAY}|above|below|to the left|to the right)`;
    const exact = new RegExp(`^(?:exactly )?${step}(?:(?: and|,) ${step})?(?: of)? (.+)$`).exec(
      words,
    );
    if (!exact) return undefined;
    const who = whoIn(exact[7]!, selfId);
    const steps = [exact.slice(1, 4), exact.slice(4, 7)]
      .filter(([count]) => count)
      .map(([count, unit, word]) => ({
        way: wayOf(word!)!,
        count: numberOf(count!)!,
        fits: unit!.startsWith('row') === ['north', 'south'].includes(wayOf(word!)!),
      }));
    return who && steps.every(({ fits }) => fits) ? direction(steps, who) : undefined;
  };

  const ON = '(?:sitting |standing |lying )?(?:on|in|inside)';
  /** One statement, such as “beside a table”. */
  const readAtom = (words: string, selfId?: string): Test | undefined => {
    const line = /^(?:in )?(?:the )?<(row|column) (\d+)>$/.exec(words);
    if (line) return (me) => me[line[1] as 'row' | 'column'] === Number(line[2]) - 1;
    if (/^in the last remaining (?:square|position|space)$/.test(words)) return () => true;
    if (/^alone(?: in (?:his|her|their|the) (?:room|area))?$/.test(words)) return alone;
    if (/^the only person in (?:his|her|their) (?:room|area)$/.test(words)) return alone;

    const place = new RegExp(`^(?:${ON}|at) (.+)$`).exec(words)?.[1];
    if (place) {
      const rooms = roomsIn(place);
      // “Sitting in a Shop” is about sitting too, and on what isn't said.
      if (rooms) return /^(?:sitting|standing|lying)/.test(words) ? undefined : inRoom(rooms);
      const things = /^at /.test(words) ? undefined : objectsIn(place);
      if (things) return onObject(things);
    }
    if (/^in (?:a|the) corner(?: of (?:his|her|their|a|the) (?:room|area))?$/.test(words)) {
      return (me) => (me.room ? marked.corner!.get(me.gridId)!.has(me.square) : 'unclear');
    }
    const corner = /^in (?:a|the) corner of (.+)$/.exec(words)?.[1];
    if (corner && /^(?:the|his|her|their) (?:grid|board)$/.test(corner)) {
      return (me) => {
        const { grid } = grids.get(me.gridId)!;
        // What counts as a corner of a board with parts cut away isn't certain.
        if (grid.missing.length) return 'unclear';
        return [0, grid.rows - 1].includes(me.row) && [0, grid.columns - 1].includes(me.column);
      };
    }
    const cornerRooms = corner && roomsIn(corner);
    if (cornerRooms) {
      return (me) =>
        inRoom(cornerRooms)(me, new Map()) && marked.corner!.get(me.gridId)!.has(me.square);
    }
    const opening = /^(?:beside|in front of|next to|at) (?:a|the|any) (door|window)$/.exec(words);
    if (opening) return (me) => marked[opening[1]!]!.get(me.gridId)!.has(me.square);
    if (/^(?:beside|next to|against) (?:a|any) wall$/.test(words)) {
      return (me) => {
        const { grid, onBoard } = grids.get(me.gridId)!;
        return neighbors(me.square, onBoard).some(
          ({ square, edge }) => !square || isWallEdge(edge, grid, onBoard),
        );
      };
    }
    const near = /^(?:directly )?(?:beside|next to|adjacent to) (.+)$/.exec(words)?.[1];
    if (near) {
      const things = objectsIn(near);
      if (things) return besideObject(things);
      const who = whoIn(near, selfId);
      return (
        who &&
        ((me, spots) =>
          anyOf(who, spots, (o) => o.gridId === me.gridId && nextTo(me).includes(o.square)))
      );
    }

    if (words === 'alone with the murderer') {
      return (me, spots) => {
        const count = mates(me, spots).length;
        return !me.room
          ? 'unclear'
          : count > 1
            ? false
            : everybody(spots)
              ? count === 1
              : 'waiting';
      };
    }
    const aloneWith = /^alone with (.+)$/.exec(words)?.[1];
    if (aloneWith) {
      const parts = aloneWith.split(/, and |, | and /).map((part) => whoIn(part, selfId));
      if (parts.some((who) => !who) || (parts.length > 1 && parts.some((who) => !who!.exact))) {
        return undefined;
      }
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const count = mates(me, spots).length;
        if (count > parts.length) return false;
        const present = all(parts.map((who) => anyOf(who!, spots, (o) => sameRoom(me, o))));
        return all([present, everybody(spots) ? count === parts.length : 'waiting']);
      };
    }
    const company =
      /^with (.+)$/.exec(words)?.[1] ?? /^in the same (?:room|area) as (.+)$/.exec(words)?.[1];
    if (company) {
      const parts = company.split(/ and /).map((part) => whoIn(part, selfId));
      if (parts.some((who) => !who) || (parts.length > 1 && parts.some((who) => !who!.exact))) {
        return undefined;
      }
      return (me, spots) =>
        !me.room ? 'unclear' : all(parts.map((who) => anyOf(who!, spots, (o) => sameRoom(me, o))));
    }
    const slant = /^on the same diagonal as (.+)$/.exec(words)?.[1];
    if (slant) {
      const who = whoIn(slant, selfId);
      return (
        who &&
        ((me, spots) =>
          anyOf(who, spots, (o) =>
            me.gridId !== o.gridId
              ? 'unclear'
              : Math.abs(me.row - o.row) === Math.abs(me.column - o.column),
          ))
      );
    }
    return readDirection(words, selfId);
  };

  /** Several statements at once: “in the Kitchen, beside a table or a chair”. */
  const readPhrase = (words: string, selfId?: string): Test | undefined => {
    const whole = readAtom(words, selfId);
    if (whole) return whole;

    const only = /^the only (person|suspect|man|woman) (?:who was )?(.+)$/.exec(words);
    if (only) {
      // “In a chair in the Kitchen” could count only the Kitchen, so just one statement is read.
      const test = readAtom(only[2]!);
      const counts = (person: Person): boolean | undefined =>
        only[1] === 'person' ||
        (only[1] === 'suspect' ? !person.isVictim : person.gender && person.gender === only[1]);
      if (!test || people.some((person) => counts(person) === undefined)) return undefined;
      return (me, spots) =>
        all([
          test(me, spots),
          !!counts(me.person),
          not(
            any(
              others(me, spots)
                .filter((o) => counts(o.person))
                .map((o) => test(o, spots)),
            ),
          ),
          everybody(spots) || 'waiting',
        ]);
    }

    /** Joins parts. A part without its own preposition takes the one before it. */
    const join = (parts: string[], how: (truths: Truth[]) => Truth): Test | undefined => {
      let lead = '';
      const tests: Test[] = [];
      for (const part of parts) {
        const test = readPhrase(part, selfId) ?? (lead && readPhrase(`${lead} ${part}`, selfId));
        if (!test) return undefined;
        tests.push(test);
        lead = /^(.*?) ?(?:(?:the|a|an|some|any) )?[«<][^»>]*[»>]$/.exec(part)?.[1] || lead;
      }
      return (me, spots) => how(tests.map((test) => test(me, spots)));
    };
    // Before anything is split at “and”: “alone with Ann and Bob in the Kitchen”.
    const alongside = /^alone ((?:in|on) .+?») (with .+)$/.exec(words);
    if (alongside) return join([alongside[1]!, `alone ${alongside[2]!}`], all);
    const lonely = /^alone (?:(with .+?) )?((?:in|on) .+)$/.exec(words);
    if (lonely) return join([`alone${lonely[1] ? ` ${lonely[1]}` : ''}`, lonely[2]!], all);
    const either = words.replace(/\b(?:either|both) /, '');
    for (const [word, how] of [
      ['or', any],
      ['and', all],
    ] as const) {
      if (new RegExp(`, ${word} `).test(either)) {
        return join(either.split(new RegExp(`, (?:${word} )?`)), how);
      }
    }
    if (either.includes(', ')) return join(either.split(', '), all);
    if (/ or /.test(either) && / and /.test(either)) return undefined;
    if (/ or /.test(either)) return join(either.split(' or '), any);
    if (/ and /.test(either)) return join(either.split(' and '), all);
    // “Beside a table in the Kitchen”.
    const inside = /^(.+») ((?:in|on) (?:the |a |an |one of the )?«\d+»(?: room| area)?)$/.exec(
      words,
    );
    const room = inside && readAtom(inside[2]!, selfId);
    if (inside && room && roomsIn(inside[2]!.replace(/^(?:in|on) /, ''))) {
      const first = readAtom(inside[1]!, selfId);
      return first && ((me, spots) => all([first(me, spots), room(me, spots)]));
    }
    const company = /^((?:in|on) .+?») (with .+)$/.exec(words);
    return company ? join([company[1]!, company[2]!], all) : undefined;
  };

  const readSentence = (sentence: string, me: Person): Test | undefined => {
    const words = spoken(sentence).replace(/[.!]$/, '');
    const own = /^(?:(?:he|she|they) (?:was|is|were) )?(not )?(.+)$/.exec(words)!;
    const test = readPhrase(own[2]!, me.id);
    if (test) {
      if (!own[1]) return test;
      // “Not in the Kitchen, beside a table” can be meant in two ways.
      const isList = / or /.test(own[2]!) || !/, | and |» (?:in|on|with) /.test(own[2]!);
      return isList ? (spot, spots) => not(test(spot, spots)) : undefined;
    }
    const mate =
      /^there was (no|a|another) (man|woman|one else) in (?:his|her|their) (?:room|area)$/.exec(
        words,
      );
    if (mate) {
      const who = whoIn(mate[2] === 'one else' ? 'someone' : `a ${mate[2]}`, me.id);
      return (
        who &&
        ((spot, spots) => {
          const there = anyOf(who, spots, (o) => sameRoom(spot, o));
          return mate[1] === 'no' ? not(there) : there;
        })
      );
    }
    const thing =
      /^there was (no|an?|some) («\d+») in (?:his|her|their) (row|column|room|area)$/.exec(words);
    const things = thing && objectsIn(thing[2]!);
    if (things) {
      return (spot) => {
        const there = things.some((id) => {
          const { gridId, squares } = objects.get(id)!;
          return (
            gridId === spot.gridId &&
            squares.some((square) => {
              if (thing[3] === 'row') return parseSquare(square).row === spot.row;
              if (thing[3] === 'column') return parseSquare(square).column === spot.column;
              return grids.get(gridId)!.roomOf.get(square) === spot.room;
            })
          );
        });
        return thing[1] === 'no' ? !there : there;
      };
    }
    return undefined;
  };

  // --- Clues about the whole case --------------------------------------------------------------

  const readGeneral = (sentence: string): ((spots: Spots) => Truth) | undefined => {
    const words = spoken(sentence).replace(/[.!]$/, '');
    const counted = (now: number, spots: Spots, from: number, to: number): Truth =>
      now > to
        ? false
        : everybody(spots)
          ? now >= from
          : now >= from && to === Infinity
            ? true
            : 'waiting';

    const rooms = new RegExp(
      `^there (?:was|were|is|are) (no|exactly (?:${COUNT})) empty (?:rooms?|areas?)$`,
    ).exec(words);
    if (rooms) {
      const count = rooms[1] === 'no' ? 0 : numberOf(rooms[1]!.slice(8))!;
      const ids = puzzle.grids.flatMap((grid) => grid.rooms.map(({ id }) => id));
      return (spots) => {
        const used = new Set([...spots.values()].map(({ room }) => room));
        const empty = ids.filter((id) => !used.has(id)).length;
        return empty < count ? false : everybody(spots) ? empty === count : 'waiting';
      };
    }
    const lines = new RegExp(
      `^there (?:was|were|is|are) (?:exactly )?(${COUNT}) empty (row|column)s?$`,
    ).exec(words);
    if (lines && puzzle.grids.length === 1) {
      const [grid] = puzzle.grids;
      const line = lines[2] as 'row' | 'column';
      return (spots) => {
        const used = new Set([...spots.values()].map((spot) => spot[line]));
        const empty = (line === 'row' ? grid!.rows : grid!.columns) - used.size;
        const count = numberOf(lines[1]!)!;
        return empty < count ? false : everybody(spots) ? empty === count : 'waiting';
      };
    }
    const crowd = new RegExp(
      `^(?:there (?:was|were) )?(exactly|at least|at most) (${COUNT}) (?:person|people) (?:was |were )?(.+)$`,
    ).exec(words);
    const few = crowd ?? /^(someone|no one|nobody)()(?: was)? (.+)$/.exec(words);
    const test = few && readAtom(few[3]!);
    if (!few || !test) return undefined;
    const count = few[2] ? numberOf(few[2])! : few[1] === 'someone' ? 1 : 0;
    const from = few[1] === 'at most' ? 0 : count;
    const to = few[1] === 'at least' || few[1] === 'someone' ? Infinity : count;
    return (spots) => {
      const truths = [...spots.values()].map((spot) => test(spot, spots));
      if (truths.includes('unclear')) return 'unclear';
      return counted(truths.filter((truth) => truth === true).length, spots, from, to);
    };
  };

  // --- All sentences ---------------------------------------------------------------------------

  const split = (text: string) =>
    text
      .split(/(?<=[.!?])\s+(?=[“"(\p{Lu}])/u)
      .map((sentence) => sentence.trim())
      .filter(Boolean);
  const sentences: Sentence[] = [];
  const isOpen = [...puzzle.generalClues, ...puzzle.specialRules].some((t) => TO_FIND_OUT.test(t));
  for (const person of people) {
    for (const text of split(person.clue)) {
      if (/^the victim\.?$/i.test(text)) continue;
      const test = readSentence(text, person);
      sentences.push({
        person,
        text,
        test:
          test &&
          ((spots) => {
            const me = spots.get(person.id);
            return me ? test(me, spots) : 'waiting';
          }),
      });
    }
  }
  for (const clue of [...puzzle.generalClues, ...puzzle.specialRules]) {
    for (const text of split(clue)) sentences.push({ text, test: readGeneral(text) });
  }
  // The books' own rule where areas have a crown: nobles are only there, villagers never, knights anywhere.
  const crowned = puzzle.grids.flatMap(({ rooms }) =>
    rooms.filter(({ type }) => /^(?:royal|noble)$/i.test(type ?? '')).map(({ id }) => id),
  );
  for (const person of crowned.length ? people : []) {
    const kind = /^(noble|villager)s?$/i.exec(person.group ?? '')?.[1]?.toLowerCase();
    if (!kind) continue;
    sentences.push({
      person,
      text: kind === 'noble' ? 'Nobles are in a royal area.' : 'Villagers aren’t in a royal area.',
      test: (spots) => {
        const me = spots.get(person.id);
        if (!me) return 'waiting';
        // Whether it holds for the victim too isn't known, so a victim is never called wrong by it.
        const fits = inRoom(crowned)(me, spots) === (kind === 'noble');
        return fits || (person.isVictim ? 'unclear' : false);
      },
    });
  }
  if (isOpen) {
    for (const sentence of sentences) {
      const { test } = sentence;
      if (test) sentence.test = (spots) => test(spots) || 'unclear';
    }
  }
  return { sentences };
}

export interface ClueCheck {
  /** Clues that don't agree with where people are now. */
  broken: Sentence[];
  /** How many agree. */
  fits: number;
  /** Clues that need somebody who isn't placed yet. */
  waiting: Sentence[];
  /** Clues in words that aren't known here, or that can't be judged on this board. */
  unread: Sentence[];
}

export function checkClues(puzzle: Puzzle, board: Pick<BoardState, 'placements'>): ClueCheck {
  const spots = spotsOf(puzzle, board);
  const check: ClueCheck = { broken: [], fits: 0, waiting: [], unread: [] };
  for (const sentence of readClues(puzzle).sentences) {
    const truth = sentence.test ? sentence.test(spots) : 'unclear';
    if (truth === true) check.fits++;
    else if (truth === false) check.broken.push(sentence);
    else (truth === 'waiting' ? check.waiting : check.unread).push(sentence);
  }
  return check;
}
