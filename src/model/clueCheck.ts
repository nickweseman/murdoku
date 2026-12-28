import type { BoardState } from './attempt.ts';
import { clueSegments, termSquares, type ClueSegment } from './clueWords.ts';
import { readFloor } from './floors.ts';
import { parseSquare } from './geometry.ts';
import { genderFromClue } from './people.ts';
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
const TWO_LINES = new RegExp(`\\b(${LINE}) or (?:in )?(the )?(${LINE}) (row|column)\\b`, 'gu');
const TWO_NUM_LINES = /\b(row|column) (\d{1,2}) or (\d{1,2})\b/gi;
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
    ['corner', 'door', 'window', 'water'].map((term) => [term, termSquares(puzzle, term)]),
  );
  const roomBounds = new Map(
    puzzle.grids.flatMap((grid) =>
      grid.rooms.map((room) => {
        const coords = room.squares.map(parseSquare);
        const rows = coords.map((c) => c.row);
        const cols = coords.map((c) => c.column);
        return [
          room.id,
          {
            minR: Math.min(...rows),
            maxR: Math.max(...rows),
            minC: Math.min(...cols),
            maxC: Math.max(...cols),
          },
        ] as const;
      }),
    ),
  );

  const sameRoom = (a: Spot, b: Spot) => !!a.room && a.room === b.room;
  const mates = (me: Spot, spots: Spots) => others(me, spots).filter((o) => sameRoom(me, o));

  // --- The words of a clue, with every name replaced by its number between marks ---------------

  const roomNames = new Set(puzzle.grids.flatMap((grid) => grid.rooms.map((room) => room.name)));
  /** Expands “Room 1, 2, or 3” and “West or East Cave” only when every expanded name is a real room. */
  const expandRooms = (text: string): string =>
    text
      .replace(
        /\b(\p{Lu}[\p{L} ]*?) ([A-Z]|\d{1,2})((?:, (?:[A-Z]|\d{1,2}))*),? or ([A-Z]|\d{1,2})\b/gu,
        (whole, prefix: string, first: string, mid: string, last: string) => {
          const tags = [first, ...mid.split(', ').filter(Boolean), last];
          const names = tags.map((tag) => `${prefix} ${tag}`);
          return names.every((name) => roomNames.has(name))
            ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
            : whole;
        },
      )
      .replace(/\b(\p{Lu}\p{L}+) or (\p{Lu}\p{L}+) (\p{Lu}\p{L}+)\b/gu, (whole, a, b, suffix) =>
        roomNames.has(`${a} ${suffix}`) && roomNames.has(`${b} ${suffix}`)
          ? `${a} ${suffix} or ${b} ${suffix}`
          : whole,
      );

  let names: ClueSegment[] = [];
  /** Lowercase text in which a name is «0», so that words inside names can't be misread. */
  const spoken = (sentence: string): string => {
    names = [];
    const expanded = expandRooms(
      sentence.replace(TWO_LINES, '$1 $4 or $2$3 $4').replace(TWO_NUM_LINES, '$1 $2 or $1 $3'),
    );
    // Keep “top/bottom/leftmost/rightmost row/column of …” out of lineAt so room-relative lines work.
    const guarded = expanded.replace(
      /\b(top|bottom|leftmost|rightmost) (row|column)(?= of (?:his|her|their|a|an|the|\p{Lu}))|\bin its (top|bottom|leftmost|rightmost) (row|column)\b/giu,
      (m) => m.replace(/ (row|column)$/i, ' 0$1'),
    );
    return clueSegments(puzzle, guarded)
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
      .replace(/ 0(row|column)\b/g, ' $1')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  };
  const NAME = /^(?:(?:the|a|an|some|any|another|one of the|either of the) )?«(\d+)»$/;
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
    /** True for “every …” (all candidates must fit, not just one). */
    every?: boolean;
    /** Extra condition the other person must satisfy (e.g. “who was on a bed”). */
    match?: (other: Spot, me: Spot, spots: Spots) => Truth;
  }
  const genderOf = (person: Person) => person.gender ?? genderFromClue(person.clue);
  const KINDS: [RegExp, (person: Person) => boolean | undefined][] = [
    [/^(?:someone|somebody|another person|a person|one person|anyone)(?: else)?$/, () => true],
    [
      /^(?:a|another) man$/,
      (p) => {
        const g = genderOf(p);
        return g && g === 'man';
      },
    ],
    [
      /^(?:a|another) woman$/,
      (p) => {
        const g = genderOf(p);
        return g && g === 'woman';
      },
    ],
    [/^(?:a|another) suspect$/, ({ isVictim }) => !isVictim],
    [
      /^(?:a|another) male suspect$/,
      (p) => {
        const g = genderOf(p);
        return g && g === 'man' && !p.isVictim;
      },
    ],
    [
      /^(?:a|another) female suspect$/,
      (p) => {
        const g = genderOf(p);
        return g && g === 'woman' && !p.isVictim;
      },
    ],
    [/^the victim$/, ({ isVictim }) => isVictim],
  ];
  const baseWho = (words: string, selfId?: string, ownerId?: string): Who | undefined => {
    if (ownerId && /^(?:him|her|them)$/.test(words)) return { ids: [ownerId], exact: true };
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
  const kindFilter = (kind: string): ((person: Person) => boolean | undefined) | undefined => {
    if (/^(?:person|people|one)$/.test(kind)) return () => true;
    if (/^suspects?$/.test(kind)) return ({ isVictim }) => !isVictim;
    if (/^(?:man|men)$/.test(kind))
      return (p) => {
        const g = genderOf(p);
        return g && g === 'man';
      };
    if (/^(?:woman|women)$/.test(kind))
      return (p) => {
        const g = genderOf(p);
        return g && g === 'woman';
      };
    const found = named(kind);
    if (found && !found.rooms.length && !found.objects.length && found.people.length) {
      return ({ id }) => found.people.includes(id);
    }
    return undefined;
  };
  const onlyTest = (kind: string, body: string): Test | undefined => {
    const neg = /^not (.+)$/.exec(body);
    const raw = readAtom(neg ? neg[1]! : body);
    const test: Test | undefined = raw && (neg ? (spot, spots) => not(raw(spot, spots)) : raw);
    const counts = kindFilter(kind);
    if (!test || !counts || people.some((person) => counts(person) === undefined)) return undefined;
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
  };
  const whoIn = (words: string, selfId?: string, ownerId?: string): Who | undefined => {
    const plain = baseWho(words, selfId, ownerId);
    if (plain) return plain;
    const every = /^every (?:other )?(.+)$/.exec(words);
    if (every) {
      const fits = kindFilter(every[1]!);
      if (!fits) return undefined;
      const candidates = people.filter(({ id }) => id !== selfId);
      if (candidates.some((person) => fits(person) === undefined)) return undefined;
      const ids = candidates.filter((person) => fits(person)).map(({ id }) => id);
      return ids.length ? { ids, exact: false, every: true } : undefined;
    }
    const only = /^the only (person|suspect|man|woman|«\d+») (?:who (?:was|is) )?(.+)$/.exec(words);
    if (only) {
      const test = onlyTest(only[1]!, only[2]!);
      const ids = people.filter(({ id }) => id !== selfId).map(({ id }) => id);
      return test && ids.length
        ? { ids, exact: false, match: (other, _me, spots) => test(other, spots) }
        : undefined;
    }
    // “someone who was beside a statue”, “a woman who was south of him”
    const rel = /^(.+?) who (?:was|is) (not )?(.+)$/.exec(words);
    if (rel) {
      const base = baseWho(rel[1]!, selfId, ownerId);
      if (!base || base.exact) return undefined;
      const pred = readAtom(rel[3]!, undefined, selfId ?? ownerId);
      if (!pred) return undefined;
      const test: Test = rel[2] ? (spot, spots) => not(pred(spot, spots)) : pred;
      return { ...base, match: (other, _me, spots) => test(other, spots) };
    }
    // “someone sitting in a chair”, “someone on a carpet”, “a man inside a car”
    const part =
      /^(.+?) ((?:(?:sitting|standing|lying) (?:on|in|inside)|on|in|inside|beside|next to|in front of) .+)$/.exec(
        words,
      );
    if (part) {
      const base = baseWho(part[1]!, selfId, ownerId);
      if (!base || base.exact) return undefined;
      const pred = readAtom(part[2]!, undefined, selfId ?? ownerId);
      if (!pred) return undefined;
      return { ...base, match: (other, _me, spots) => pred(other, spots) };
    }
    return undefined;
  };
  const anyOf = (who: Who, me: Spot, spots: Spots, fits: (other: Spot) => Truth): Truth => {
    const combine = who.every ? all : any;
    return combine(
      who.ids.map((id) => {
        const spot = spots.get(id);
        if (!spot) return 'waiting';
        return who.match ? all([who.match(spot, me, spots), fits(spot)]) : fits(spot);
      }),
    );
  };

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
      anyOf(who, me, spots, (other) =>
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

  const directionOfObject =
    (steps: { way: Way; count?: number }[], ids: string[], sameRoomOnly = false): Test =>
    (me) => {
      let unsure = false;
      for (const id of ids) {
        const { gridId, squares } = objects.get(id)!;
        if (gridId !== me.gridId) continue;
        const { roomOf } = grids.get(gridId)!;
        if (sameRoomOnly && !squares.some((sq) => roomOf.get(sq) === me.room)) continue;
        const coords = squares.map(parseSquare);
        const fits = steps.every(({ way, count }) => {
          const dists = coords.map((c) =>
            distance(way, me, { ...me, row: c.row, column: c.column }),
          );
          if (count !== undefined) return dists.includes(count);
          return dists.every((d) => d > 0);
        });
        if (fits) return true;
        if (
          coords.length > 1 &&
          steps.every(({ way, count }) => {
            const dists = coords.map((c) =>
              distance(way, me, { ...me, row: c.row, column: c.column }),
            );
            return count !== undefined ? dists.includes(count) : dists.some((d) => d > 0);
          })
        ) {
          unsure = true;
        }
      }
      return unsure ? 'unclear' : false;
    };

  const readDirection = (words: string, selfId?: string, ownerId?: string): Test | undefined => {
    const clean = words.replace(/^in the square located /, '');
    const diagonal = /^(north|south) ?(east|west) of (.+)$/.exec(clean);
    if (diagonal) {
      const steps = [{ way: diagonal[1] as Way }, { way: diagonal[2] as Way }];
      const who = whoIn(diagonal[3]!, selfId, ownerId);
      if (who) return direction(steps, who);
      const things = objectsIn(diagonal[3]!);
      return things && directionOfObject(steps, things);
    }
    const plain = new RegExp(`^(${WAY}|to the left|to the right) of (.+)$`).exec(clean);
    if (plain) {
      const steps = [{ way: wayOf(plain[1]!)! }];
      const who = whoIn(plain[2]!, selfId, ownerId);
      if (who) return direction(steps, who);
      const things = objectsIn(plain[2]!);
      return things && directionOfObject(steps, things);
    }
    const step = `(${COUNT}) (rows?|columns?) (${WAY}|above|below|to the left|to the right)`;
    const exact = new RegExp(`^(?:exactly )?${step}(?:(?: and|,) ${step})?(?: of)? (.+)$`).exec(
      clean,
    );
    if (!exact) return undefined;
    const steps = [exact.slice(1, 4), exact.slice(4, 7)]
      .filter(([count]) => count)
      .map(([count, unit, word]) => ({
        way: wayOf(word!)!,
        count: numberOf(count!)!,
        fits: unit!.startsWith('row') === ['north', 'south'].includes(wayOf(word!)!),
      }));
    if (!steps.every(({ fits }) => fits)) return undefined;
    const who = whoIn(exact[7]!, selfId, ownerId);
    if (who) return direction(steps, who);
    const things = objectsIn(exact[7]!);
    return things && directionOfObject(steps, things);
  };

  const ON = '(?:sitting |standing |lying )?(?:on|in|inside)';
  /** One statement, such as “beside a table”. */
  const readAtom = (words: string, selfId?: string, ownerId?: string): Test | undefined => {
    if (ownerId && /^in (?:his|her|their|the same) (?:room|area)$/.test(words)) {
      return (me, spots) => {
        const owner = spots.get(ownerId);
        return !owner ? 'waiting' : !me.room || !owner.room ? 'unclear' : sameRoom(me, owner);
      };
    }
    if (ownerId && /^in (?:another|a different) (?:room|area)$/.test(words)) {
      return (me, spots) => {
        const owner = spots.get(ownerId);
        return !owner ? 'waiting' : !me.room || !owner.room ? 'unclear' : !sameRoom(me, owner);
      };
    }
    const line =
      /^(?:in )?(?:the )?<(row|column) (\d+)>(?: of (?:his|her|their) (?:grid|board|car|train car|floor))?$/.exec(
        words,
      );
    if (line) return (me) => me[line[1] as 'row' | 'column'] === Number(line[2]) - 1;
    const gridLine =
      /^(?:in )?(?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|top|bottom|last|leftmost|rightmost) (row|column) of (?:his|her|their) (?:grid|board|car|train car|floor)$/.exec(
        words,
      );
    if (gridLine) {
      const ord = [
        'first',
        'second',
        'third',
        'fourth',
        'fifth',
        'sixth',
        'seventh',
        'eighth',
        'ninth',
        'tenth',
      ].indexOf(gridLine[1]!);
      const axis = gridLine[2] as 'row' | 'column';
      return (me) => {
        const { grid } = grids.get(me.gridId)!;
        const size = axis === 'row' ? grid.rows : grid.columns;
        const want = ord >= 0 ? ord : ['top', 'leftmost'].includes(gridLine[1]!) ? 0 : size - 1;
        return me[axis] === want;
      };
    }
    const roomLine =
      /^(?:in )?(?:the )?(top|bottom|leftmost|rightmost) (row|column) of (.+)$/.exec(words) ??
      /^(?:in|on) (.+?), in its (top|bottom|leftmost|rightmost) (row|column)$/.exec(words);
    if (roomLine) {
      const isSwapped = words.includes(', in its ');
      const edge = (isSwapped ? roomLine[2] : roomLine[1])!;
      const axis = (isSwapped ? roomLine[3] : roomLine[2]) as 'row' | 'column';
      const target = (isSwapped ? roomLine[1] : roomLine[3])!;
      const validAxis =
        (axis === 'row' && (edge === 'top' || edge === 'bottom')) ||
        (axis === 'column' && (edge === 'leftmost' || edge === 'rightmost'));
      if (validAxis) {
        const isOwnRoom = /^(?:his|her|their) (?:room|area)$/.test(target);
        const rooms = isOwnRoom ? undefined : roomsIn(target);
        if (isOwnRoom || rooms) {
          return (me) => {
            if (!me.room) return 'unclear';
            if (rooms && !rooms.includes(me.room)) return false;
            const b = roomBounds.get(me.room);
            if (!b) return 'unclear';
            const want = { top: b.minR, bottom: b.maxR, leftmost: b.minC, rightmost: b.maxC }[
              edge as 'top' | 'bottom' | 'leftmost' | 'rightmost'
            ];
            return me[axis] === want;
          };
        }
      }
    }
    if (/^on the border of (?:the|his|her|their) (?:grid|board)$/.test(words)) {
      return (me) => {
        const { onBoard } = grids.get(me.gridId)!;
        return neighbors(me.square, onBoard).some(({ square }) => !square);
      };
    }
    const specCorner = /^in the (top|bottom) (left|right) corner of (.+)$/.exec(words);
    if (specCorner) {
      const vert = specCorner[1]!;
      const horiz = specCorner[2]!;
      const target = specCorner[3]!;
      if (/^(?:the|his|her|their) (?:grid|board)$/.test(target)) {
        return (me) => {
          const { grid } = grids.get(me.gridId)!;
          if (grid.missing.length) return 'unclear';
          return (
            me.row === (vert === 'top' ? 0 : grid.rows - 1) &&
            me.column === (horiz === 'left' ? 0 : grid.columns - 1)
          );
        };
      }
      const rooms = roomsIn(target);
      if (rooms) {
        return (me) => {
          if (!me.room || !rooms.includes(me.room)) return false;
          const b = roomBounds.get(me.room);
          if (!b) return 'unclear';
          return (
            me.row === (vert === 'top' ? b.minR : b.maxR) &&
            me.column === (horiz === 'left' ? b.minC : b.maxC)
          );
        };
      }
    }
    if (/^in one of the four corners of (?:the|his|her|their) (?:grid|board)$/.test(words)) {
      return (me) => {
        const { grid } = grids.get(me.gridId)!;
        if (grid.missing.length) return 'unclear';
        return [0, grid.rows - 1].includes(me.row) && [0, grid.columns - 1].includes(me.column);
      };
    }
    const center = /^in the center square of (?:his|her|their) (room|area|grid|board|floor)$/.exec(
      words,
    );
    if (center) {
      return (me) => {
        if (center[1] === 'room' || center[1] === 'area') {
          if (!me.room) return 'unclear';
          const b = roomBounds.get(me.room);
          if (!b || (b.minR + b.maxR) % 2 !== 0 || (b.minC + b.maxC) % 2 !== 0) return 'unclear';
          return me.row === (b.minR + b.maxR) / 2 && me.column === (b.minC + b.maxC) / 2;
        }
        const { grid } = grids.get(me.gridId)!;
        if (grid.rows % 2 === 0 || grid.columns % 2 === 0) return 'unclear';
        return me.row === (grid.rows - 1) / 2 && me.column === (grid.columns - 1) / 2;
      };
    }
    if (/^(?:directly )?in (?:the )?water$/.test(words)) {
      const bare = words.startsWith('directly ');
      return (me) => {
        if (!marked.water!.get(me.gridId)!.has(me.square)) return false;
        if (!bare) return true;
        const { grid } = grids.get(me.gridId)!;
        return !grid.objects.some((o) => o.squares.includes(me.square));
      };
    }
    if (/^(?:beside|next to) (?:a )?water(?: square)?$/.test(words)) {
      return (me) => nextTo(me).some((sq) => marked.water!.get(me.gridId)!.has(sq));
    }
    const floorMatch = /^on (?:the |a )?(grass|sand)(?: square)?$/.exec(words);
    if (floorMatch) {
      return (me) => {
        const { grid } = grids.get(me.gridId)!;
        const floor = grid.floors[me.square];
        return !!floor && readFloor(floor).base === floorMatch[1];
      };
    }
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
    const opening =
      /^(?:directly )?(?:beside|in front of|next to|at) (?:a|the|any) (door|window)$/.exec(words);
    if (opening) return (me) => marked[opening[1]!]!.get(me.gridId)!.has(me.square);
    if (/^(?:beside|next to|against) (?:a|any) wall$/.test(words)) {
      return (me) => {
        const { grid, onBoard } = grids.get(me.gridId)!;
        return neighbors(me.square, onBoard).some(
          ({ square, edge }) => !square || isWallEdge(edge, grid, onBoard),
        );
      };
    }
    const besideDir =
      /^beside (.+?), (?:directly )?(north|south|east|west|to its left|to its right|north or south|east or west)(?: of it)?$/.exec(
        words,
      );
    if (besideDir) {
      const things = objectsIn(besideDir[1]!);
      if (things) {
        const ways: Way[] =
          besideDir[2] === 'north or south'
            ? ['north', 'south']
            : besideDir[2] === 'east or west'
              ? ['east', 'west']
              : [
                  besideDir[2] === 'to its left'
                    ? 'west'
                    : besideDir[2] === 'to its right'
                      ? 'east'
                      : (besideDir[2] as Way),
                ];
        return (me) => {
          const near = nextTo(me);
          for (const id of things) {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== me.gridId || squares.includes(me.square)) continue;
            const hits = squares.filter((sq) => near.includes(sq));
            if (
              hits.some((sq) => {
                const c = parseSquare(sq);
                return ways.some(
                  (w) => distance(w, me, { ...me, row: c.row, column: c.column }) === 1,
                );
              })
            ) {
              return true;
            }
          }
          return false;
        };
      }
    }
    const near = /^(?:directly )?(?:beside|next to|adjacent to) (.+)$/.exec(words)?.[1];
    if (near) {
      const things = objectsIn(near);
      if (things) return besideObject(things);
      const who = whoIn(near, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => o.gridId === me.gridId && nextTo(me).includes(o.square));
      }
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
    const aloneCount = new RegExp(
      `^(?:(alone) |in a (?:room|area) )?with (?:exactly )?(${COUNT}) (?:other )?(men|women|people|suspects)$`,
    ).exec(words);
    if (aloneCount) {
      const n = numberOf(aloneCount[2]!)!;
      const fits = kindFilter(aloneCount[3]!)!;
      const candidates = people.filter(({ id }) => id !== selfId);
      if (!candidates.some((person) => fits(person) === undefined)) {
        const isAlone = !!aloneCount[1];
        const isExact = isAlone || words.includes('exactly ');
        return (me, spots) => {
          if (!me.room) return 'unclear';
          const inHere = mates(me, spots);
          if (isAlone && inHere.some((o) => !fits(o.person))) return false;
          const matching = inHere.filter((o) => fits(o.person)).length;
          if (isExact && matching > n) return false;
          if (isAlone && inHere.length > n) return false;
          if (everybody(spots)) {
            return isAlone
              ? inHere.length === n && matching === n
              : isExact
                ? matching === n
                : matching >= n;
          }
          return !isExact && matching >= n ? true : 'waiting';
        };
      }
    }
    const roomSize = new RegExp(`^in a (${COUNT}) people (?:room|area)$`).exec(words);
    if (roomSize) {
      const n = numberOf(roomSize[1]!)!;
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const count = mates(me, spots).length + 1;
        return count > n ? false : everybody(spots) ? count === n : 'waiting';
      };
    }
    const isDisjoint = (parts: Who[]) =>
      parts.every((a, i) =>
        parts.every((b, j) => i >= j || a.ids.every((id) => !b.ids.includes(id))),
      );
    const aloneWith = /^alone (?:in a (?:room|area) )?with (.+)$/.exec(words)?.[1];
    if (aloneWith) {
      const parts = aloneWith.split(/, and |, | and /).map((part) => whoIn(part, selfId, ownerId));
      if (
        parts.some((who) => !who) ||
        (parts.length > 1 && parts.some((who) => !who!.exact) && !isDisjoint(parts as Who[]))
      ) {
        return undefined;
      }
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const count = mates(me, spots).length;
        if (count > parts.length) return false;
        const present = all(parts.map((who) => anyOf(who!, me, spots, (o) => sameRoom(me, o))));
        return all([present, everybody(spots) ? count === parts.length : 'waiting']);
      };
    }
    const company =
      /^with (.+)$/.exec(words)?.[1] ??
      /^in the same (?:room|area) as (.+)$/.exec(words)?.[1] ??
      /^in a (?:room|area) with (.+)$/.exec(words)?.[1];
    if (company) {
      const parts = company.split(/ and /).map((part) => whoIn(part, selfId, ownerId));
      if (
        !parts.some((who) => !who) &&
        !(parts.length > 1 && parts.some((who) => !who!.exact) && !isDisjoint(parts as Who[]))
      ) {
        return (me, spots) =>
          !me.room
            ? 'unclear'
            : all(parts.map((who) => anyOf(who!, me, spots, (o) => sameRoom(me, o))));
      }
    }
    const sameGrid = /^(?:in|on) the same (?:grid|city|train car|house|floor) as (.+)$/.exec(words);
    if (sameGrid && puzzle.grids.length > 1) {
      const who = whoIn(sameGrid[1]!, selfId, ownerId);
      return who && ((me, spots) => anyOf(who, me, spots, (o) => me.gridId === o.gridId));
    }
    const sameObjLine =
      /^in the same (row|column) as (.+?)(?:,? (?:and )?in (the same|his|her|their) (?:room|area))?$/.exec(
        words,
      ) ??
      /^in the same (row|column) and in (the same) (?:room|area) as (.+)$/.exec(words) ??
      /^in the same (?:room|area) as (.+?), in the same (row|column)$/.exec(words);
    if (sameObjLine) {
      let axis: 'row' | 'column';
      let target: string;
      let sameRoomOnly: boolean;
      if (words.startsWith('in the same room') || words.startsWith('in the same area')) {
        target = sameObjLine[1]!;
        axis = sameObjLine[2] as 'row' | 'column';
        sameRoomOnly = true;
      } else if (words.includes('and in the same ')) {
        axis = sameObjLine[1] as 'row' | 'column';
        sameRoomOnly = true;
        target = sameObjLine[3]!;
      } else {
        axis = sameObjLine[1] as 'row' | 'column';
        target = sameObjLine[2]!;
        sameRoomOnly = !!sameObjLine[3];
      }
      const things = objectsIn(target);
      if (things) {
        return (me) =>
          things.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== me.gridId) return false;
            const { roomOf } = grids.get(gridId)!;
            return squares.some(
              (sq) =>
                parseSquare(sq)[axis] === me[axis] && (!sameRoomOnly || roomOf.get(sq) === me.room),
            );
          });
      }
    }
    const sameObjEither = /^in the same row or column as (.+)$/.exec(words);
    if (sameObjEither) {
      const things = objectsIn(sameObjEither[1]!);
      if (things) {
        return (me) =>
          things.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            return (
              gridId === me.gridId &&
              squares.some((sq) => {
                const c = parseSquare(sq);
                return c.row === me.row || c.column === me.column;
              })
            );
          });
      }
    }
    const superlative =
      /^the (north|south|east|west)(?:ern)?most (person|man|woman|suspect|«\d+»)(?: (?:in|on) (.+))?$/.exec(
        words,
      );
    if (superlative) {
      const way = superlative[1] as Way;
      const fits = kindFilter(superlative[2]!);
      const rooms = superlative[3] ? roomsIn(superlative[3]) : undefined;
      if (fits && (!superlative[3] || rooms) && !people.some((p) => fits(p) === undefined)) {
        return (me, spots) => {
          if (!fits(me.person)) return false;
          if (rooms && (!me.room || !rooms.includes(me.room))) return false;
          const peers = others(me, spots).filter(
            (o) => fits(o.person) && (!rooms || (!!o.room && rooms.includes(o.room))),
          );
          const beaten = peers.some((o) => {
            if (o.gridId !== me.gridId) return false;
            return distance(way, me, o) <= 0;
          });
          if (beaten) return false;
          return everybody(spots) || 'waiting';
        };
      }
    }
    const adjEmpty = new RegExp(
      `^(?:exactly )?one (row|column) (${WAY}) of an empty (row|column)$`,
    ).exec(words);
    if (adjEmpty && adjEmpty[1] === adjEmpty[3]) {
      const axis = adjEmpty[1] as 'row' | 'column';
      const way = adjEmpty[2] as Way;
      if ((axis === 'row') === (way === 'north' || way === 'south')) {
        const delta = way === 'north' || way === 'west' ? 1 : -1;
        return (me, spots) => {
          const { grid } = grids.get(me.gridId)!;
          const size = axis === 'row' ? grid.rows : grid.columns;
          const target = me[axis] + delta;
          if (target < 0 || target >= size) return false;
          const occupied = [...spots.values()].some(
            (s) => s.gridId === me.gridId && s[axis] === target,
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
    }
    if (/^adjacent to both empty (row|column)s$/.test(words)) {
      const axis = words.includes('row') ? 'row' : 'column';
      return (me, spots) => {
        const { grid } = grids.get(me.gridId)!;
        const size = axis === 'row' ? grid.rows : grid.columns;
        if (me[axis] <= 0 || me[axis] >= size - 1) return false;
        const occupied = [...spots.values()].some(
          (s) => s.gridId === me.gridId && Math.abs(s[axis] - me[axis]) === 1,
        );
        return occupied ? false : everybody(spots) || 'waiting';
      };
    }
    const slant = /^(?:on|in) the same diagonal(?: line)? as (.+)$/.exec(words)?.[1];
    if (slant) {
      const who = whoIn(slant, selfId, ownerId);
      return (
        who &&
        ((me, spots) =>
          anyOf(who, me, spots, (o) =>
            me.gridId !== o.gridId
              ? 'unclear'
              : Math.abs(me.row - o.row) === Math.abs(me.column - o.column),
          ))
      );
    }
    return readDirection(words, selfId, ownerId);
  };

  /** True when a phrase after “alone with …” names a room (or rooms), never an object. */
  const isRoomPhrase = (words: string): boolean => {
    const clean = words.replace(/^(?:in|on) (?:either )?/, '');
    return clean.split(/, or |, | or /).every((part) => !!roomsIn(part.replace(/^(?:in|on) /, '')));
  };

  /** Several statements at once: “in the Kitchen, beside a table or a chair”. */
  const readPhrase = (words: string, selfId?: string, ownerId?: string): Test | undefined => {
    const whole = readAtom(words, selfId, ownerId);
    if (whole) return whole;

    const only = /^the only (person|suspect|man|woman|«\d+») (?:who (?:was|is) )?(.+)$/.exec(words);
    if (only) return onlyTest(only[1]!, only[2]!);

    /** Joins parts. A part without its own preposition takes the one before it. */
    const join = (parts: string[], how: (truths: Truth[]) => Truth): Test | undefined => {
      let lead = '';
      const tests: Test[] = [];
      for (const part of parts) {
        const test =
          readPhrase(part, selfId, ownerId) ??
          (lead && readPhrase(`${lead} ${part}`, selfId, ownerId));
        if (!test) return undefined;
        tests.push(test);
        const nextLead =
          /^(.*?) ?(?:(?:the|a|an|some|any) )?(?:[«<][^»>]*[»>]|wall|door|window)$/.exec(part)?.[1];
        if (nextLead && nextLead !== 'alone with') lead = nextLead;
      }
      return (me, spots) => how(tests.map((test) => test(me, spots)));
    };
    // “She was beside a cat and she was alone.”
    const repeated = /^(.+?) and (?:he|she|they) (?:was|were|is) (.+)$/.exec(words);
    if (repeated) return join([repeated[1]!, repeated[2]!], all);

    // “West of Fely and in the same area”, “south of Giselle, in a different room”, “southwest of the TV and in the same room”.
    const withRoom =
      /^(.+?)(?:, and | and |, )in (the same|a different|another) (?:room|area)$/.exec(words);
    if (withRoom) {
      const dir = readDirection(withRoom[1]!, selfId, ownerId);
      const target = / of (.+)$/.exec(withRoom[1]!)?.[1];
      const who = target && whoIn(target, selfId, ownerId);
      if (dir && who && who.exact && who.ids.length === 1) {
        const wantSame = withRoom[2] === 'the same';
        return (me, spots) => {
          const other = spots.get(who.ids[0]!);
          const roomMatch: Truth = !other
            ? 'waiting'
            : !me.room || !other.room
              ? 'unclear'
              : sameRoom(me, other) === wantSame;
          return all([dir(me, spots), roomMatch]);
        };
      }
      const things = target && objectsIn(target);
      if (things && withRoom[2] === 'the same') {
        const diag = /^(north|south) ?(east|west) of /.exec(withRoom[1]!);
        const plain = new RegExp(`^(${WAY}|to the left|to the right) of `).exec(withRoom[1]!);
        const steps = diag
          ? [{ way: diag[1] as Way }, { way: diag[2] as Way }]
          : plain
            ? [{ way: wayOf(plain[1]!)! }]
            : undefined;
        if (steps) return directionOfObject(steps, things, true);
      }
    }

    // Before anything is split at “and”: “alone with Ann and Bob in the Kitchen”.
    const alongside = /^alone ((?:in|on) .+?») (with .+)$/.exec(words);
    if (alongside && isRoomPhrase(alongside[1]!)) {
      return join([alongside[1]!, `alone ${alongside[2]!}`], all);
    }
    const lonely = /^alone (?:(with .+?) )?((?:in|on) .+)$/.exec(words);
    if (
      lonely &&
      (lonely[1]
        ? isRoomPhrase(lonely[2]!)
        : !/^in (?:his|her|their|the|a) (?:room|area)\b/.test(lonely[2]!))
    ) {
      return join([`alone${lonely[1] ? ` ${lonely[1]}` : ''}`, lonely[2]!], all);
    }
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
    // “Beside a table in the Kitchen”, “sitting in a chair in the top row”.
    const inside =
      /^(.+») ((?:in|on) (?:the |a |an |one of the )?(?:«\d+»(?: room| area)?|<(?:row|column) \d+>))$/.exec(
        words,
      );
    if (inside) {
      const second = readAtom(inside[2]!, selfId, ownerId);
      const isLine = /<(?:row|column) \d+>$/.test(inside[2]!);
      if (second && (isLine || roomsIn(inside[2]!.replace(/^(?:in|on) /, '')))) {
        const first = readAtom(inside[1]!, selfId, ownerId);
        return first && ((me, spots) => all([first(me, spots), second(me, spots)]));
      }
    }
    // “In the Kitchen alone with a man”, “in the Kitchen beside the table”, “sitting in a chair beside a plant”.
    const company = /^((?:in|on|sitting in|sitting on) .+?») ((?:alone )?with .+|beside .+)$/.exec(
      words,
    );
    if (company) return join([company[1]!, company[2]!], all);
    if (ownerId) {
      const myRoom =
        /^(.+?) (in (?:his|her|their|the same|another|a different) (?:room|area))$/.exec(words);
      if (myRoom) return join([myRoom[1]!, myRoom[2]!], all);
      const fromRoom =
        /^(in (?:his|her|their|the same|another|a different) (?:room|area)) (.+)$/.exec(words);
      if (fromRoom) return join([fromRoom[1]!, fromRoom[2]!], all);
      const dirTail = new RegExp(
        `^(.+?) ((?:(?:exactly )?(?:${COUNT}) (?:rows?|columns?) (?:${WAY}|above|below|to the left|to the right)|(?:north|south)? ?(?:east|west)|north|south)(?: of)? (?:him|her|them).*)$`,
      ).exec(words);
      if (dirTail) return join([dirTail[1]!, dirTail[2]!], all);
    }
    return undefined;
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
          const there = anyOf(who, spot, spots, (o) => sameRoom(spot, o));
          return mate[1] === 'no' ? not(there) : there;
        })
      );
    }
    const roomAll =
      /^(everyone|no one) in (?:his|her|their) (?:room|area) was (.+?)(?:, including (?:himself|herself|themselves))?$/.exec(
        words,
      );
    if (roomAll) {
      const pred = readAtom(roomAll[2]!);
      if (pred) {
        const negate = roomAll[1] === 'no one';
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const truths = [spot, ...mates(spot, spots)].map((p) =>
            negate ? not(pred(p, spots)) : pred(p, spots),
          );
          if (truths.includes(false)) return false;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) ? all(truths) : 'waiting';
        };
      }
    }
    const thing =
      /^there was (no|an?|some|at least one) («\d+») (?:somewhere )?in (?:his|her|their) (row|column|room|area)(?:, (?:in (the same|another|a different) (?:room|area)|but it was in (a different|another) (?:room|area)|in the same (row|column)|in the same (?:room|area) or not|but not necessarily in the same (?:room|area))| and in (the same) (?:room|area))?$/.exec(
        words,
      );
    const things = thing && objectsIn(thing[2]!);
    if (things) {
      const scope = thing[3]!;
      const roomMod = thing[4] ?? thing[5] ?? thing[7];
      const lineMod = thing[6] as 'row' | 'column' | undefined;
      return (spot) => {
        const there = things.some((id) => {
          const { gridId, squares } = objects.get(id)!;
          if (gridId !== spot.gridId) return false;
          const { roomOf } = grids.get(gridId)!;
          return squares.some((square) => {
            const c = parseSquare(square);
            const inSameRoom = roomOf.get(square) === spot.room;
            if (scope === 'row' || scope === 'column') {
              if (c[scope] !== spot[scope]) return false;
              if (roomMod === 'the same') return inSameRoom;
              if (roomMod) return !inSameRoom;
              return true;
            }
            if (!inSameRoom) return false;
            return lineMod ? c[lineMod] === spot[lineMod] : true;
          });
        });
        return thing[1] === 'no' ? !there : there;
      };
    }
    const objInLine =
      /^the («\d+») was in (?:his|her|their) (row|column), in (the same|another|a different) (?:room|area)$/.exec(
        words,
      );
    if (objInLine) {
      const objs = objectsIn(objInLine[1]!);
      if (objs) {
        const axis = objInLine[2] as 'row' | 'column';
        const wantSame = objInLine[3] === 'the same';
        return (spot) =>
          objs.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== spot.gridId) return false;
            const { roomOf } = grids.get(gridId)!;
            return squares.some(
              (sq) =>
                parseSquare(sq)[axis] === spot[axis] && (roomOf.get(sq) === spot.room) === wantSame,
            );
          });
      }
    }
    const emptyAdj =
      /^the (row|column) directly (above|below|north of|south of|east of|west of) (?:him|her|them) was empty$/.exec(
        words,
      );
    if (emptyAdj) {
      const axis = emptyAdj[1] as 'row' | 'column';
      const dir = emptyAdj[2]!;
      const delta = dir === 'above' || dir === 'north of' || dir === 'west of' ? -1 : 1;
      const valid =
        (axis === 'row' && ['above', 'below', 'north of', 'south of'].includes(dir)) ||
        (axis === 'column' && ['east of', 'west of'].includes(dir));
      if (valid) {
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const size = axis === 'row' ? grid.rows : grid.columns;
          const target = spot[axis] + delta;
          if (target < 0 || target >= size) return false;
          const occupied = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && s[axis] === target,
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
    }
    const bothEmpty = /^both (row|column)s adjacent to (?:him|her|them) were empty$/.exec(words);
    if (bothEmpty) {
      const axis = bothEmpty[1] as 'row' | 'column';
      return (spot, spots) => {
        const { grid } = grids.get(spot.gridId)!;
        const size = axis === 'row' ? grid.rows : grid.columns;
        if (spot[axis] <= 0 || spot[axis] >= size - 1) return false;
        const occupied = [...spots.values()].some(
          (s) => s.gridId === spot.gridId && Math.abs(s[axis] - spot[axis]) === 1,
        );
        return occupied ? false : everybody(spots) || 'waiting';
      };
    }
    const areaAtLeast = new RegExp(
      `^(?:his|her|their) (?:room|area) contained at least (${COUNT}) people$`,
    ).exec(words);
    if (areaAtLeast) {
      const n = numberOf(areaAtLeast[1]!)!;
      return (spot, spots) => {
        if (!spot.room) return 'unclear';
        const count = mates(spot, spots).length + 1;
        return count >= n ? true : everybody(spots) ? false : 'waiting';
      };
    }
    // Statements about another person relative to `me`:
    // “There was a woman one row north of him”, “One row above him, there was a woman on a carpet”,
    // “Someone else in her room was in a corner”, “A woman was beside a tree in his room”.
    const mentionsMe =
      /\b(?:him|her|them|his|her|their|same (?:room|area)|another (?:room|area)|different (?:room|area))\b/;
    const otherCheck = (whoText: string, predText: string): Test | undefined => {
      if (!mentionsMe.test(`${whoText} ${predText}`)) return undefined;
      const cleanWho = whoText.replace(/^at least one /, 'a ');
      const who = whoIn(cleanWho, me.id, me.id);
      const pred = readPhrase(predText, undefined, me.id);
      if (!who || !pred) return undefined;
      return (spot, spots) => anyOf(who, spot, spots, (o) => pred(o, spots));
    };
    const thereWas = /^there was (.+)$/.exec(words);
    if (thereWas) {
      const rest = thereWas[1]!.replace(/ who (?:was|is) /, ', ');
      // Split at the first predicate boundary after the subject.
      for (const match of rest.matchAll(
        / (?=(?:in |on |inside |beside |next to |at |sitting |standing |lying |who |(?:exactly )?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:rows?|columns?)|(?:north|south|east|west|northeast|northwest|southeast|southwest) of ))/g,
      )) {
        const whoPart = rest.slice(0, match.index);
        const predPart = rest.slice(match.index + 1);
        // “There was a woman one row north of her and one row south of her” is two women, not one.
        const twoDirs = /^(.+? of (?:him|her|them)) and (.+? of (?:him|her|them))$/.exec(predPart);
        if (twoDirs) {
          const first = otherCheck(whoPart, twoDirs[1]!);
          const second = otherCheck(whoPart, twoDirs[2]!);
          if (first && second)
            return (spot, spots) => all([first(spot, spots), second(spot, spots)]);
        }
        const found = otherCheck(whoPart, predPart);
        if (found) return found;
      }
    }
    const leadThere = /^(.+?), there was (.+)$/.exec(words);
    if (leadThere) {
      const found =
        otherCheck(leadThere[2]!, leadThere[1]!) ??
        (() => {
          for (const match of leadThere[2]!.matchAll(
            / (?=(?:in |on |inside |beside |next to |at |sitting |standing |lying |alone |who ))/g,
          )) {
            const sub = leadThere[2]!.slice(0, match.index);
            const tail = leadThere[2]!.slice(match.index + 1);
            const res = otherCheck(sub, `${leadThere[1]!}, ${tail}`);
            if (res) return res;
          }
          return undefined;
        })();
      if (found) return found;
    }
    const leadWas = /^(.+?),? (.+?) was (.+)$/.exec(words);
    if (leadWas) {
      const found = otherCheck(leadWas[2]!, `${leadWas[1]!}, ${leadWas[3]!}`);
      if (found) return found;
    }
    const inverted = /^(.+?) was (.+)$/.exec(words);
    if (inverted) {
      // “Someone else in her room was in a corner”, “A woman was beside a tree in his room”,
      // “Exactly one column east of her was someone beside a plant”.
      const forward = otherCheck(inverted[1]!, inverted[2]!);
      if (forward) return forward;
      const backward = otherCheck(inverted[2]!, inverted[1]!);
      if (backward) return backward;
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

    if (/^«\d+»: anyone on this square must be alone$/.test(words)) {
      const glyphs = puzzle.grids.flatMap((g) =>
        g.objects.filter((o) => o.type === 'anubissymbol').map((o) => o.id),
      );
      if (glyphs.length) {
        const onGlyph = onObject(glyphs);
        return (spots) =>
          all(
            [...spots.values()]
              .filter((spot) => onGlyph(spot, spots) === true)
              .map((spot) => alone(spot, spots)),
          );
      }
    }
    if (/^«\d+»: anyone on this square cannot be alone$/.test(words)) {
      const glyphs = puzzle.grids.flatMap((g) =>
        g.objects.filter((o) => o.type === 'rasymbol').map((o) => o.id),
      );
      if (glyphs.length) {
        const onGlyph = onObject(glyphs);
        return (spots) =>
          all(
            [...spots.values()]
              .filter((spot) => onGlyph(spot, spots) === true)
              .map((spot) => not(alone(spot, spots))),
          );
      }
    }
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
    const emptyOfKind = new RegExp(
      `^there (?:was|were|is|are) (?:exactly )?(${COUNT}) empty («\\d+»)$`,
    ).exec(words);
    if (emptyOfKind) {
      const ids = roomsIn(emptyOfKind[2]!);
      if (ids) {
        const count = numberOf(emptyOfKind[1]!)!;
        return (spots) => {
          const used = new Set([...spots.values()].map(({ room }) => room));
          const empty = ids.filter((id) => !used.has(id)).length;
          return empty < count ? false : everybody(spots) ? empty === count : 'waiting';
        };
      }
    }
    const noRoomWith = new RegExp(
      `^(?:there (?:was|were) )?no (?:room|area) (?:with|contained) exactly (${COUNT}) (?:person|people)$`,
    ).exec(words);
    if (noRoomWith) {
      const n = numberOf(noRoomWith[1]!)!;
      return (spots) => {
        if (!everybody(spots)) return 'waiting';
        const counts = new Map<string, number>();
        for (const spot of spots.values()) {
          if (spot.room) counts.set(spot.room, (counts.get(spot.room) ?? 0) + 1);
        }
        return ![...counts.values()].includes(n);
      };
    }
    const atLeastPerRoom = new RegExp(
      `^there (?:was|were) at least (${COUNT}) (?:person|people) in each («\\d+»)$`,
    ).exec(words);
    if (atLeastPerRoom) {
      const ids = roomsIn(atLeastPerRoom[2]!);
      if (ids) {
        const n = numberOf(atLeastPerRoom[1]!)!;
        return (spots) => {
          const counts = new Map<string, number>();
          for (const spot of spots.values()) {
            if (spot.room) counts.set(spot.room, (counts.get(spot.room) ?? 0) + 1);
          }
          if (ids.every((id) => (counts.get(id) ?? 0) >= n)) return true;
          return everybody(spots) ? false : 'waiting';
        };
      }
    }
    const lines = new RegExp(
      `^(?:there (?:was|were|is|are)|(?:this|each) grid has) (?:exactly )?(${COUNT}) empty (row|column)s?$`,
    ).exec(words);
    if (lines) {
      const line = lines[2] as 'row' | 'column';
      const count = numberOf(lines[1]!)!;
      const perGrid = words.startsWith('each grid');
      if (perGrid || puzzle.grids.length === 1) {
        return (spots) =>
          all(
            puzzle.grids.map((grid) => {
              const used = new Set(
                [...spots.values()].filter((s) => s.gridId === grid.id).map((s) => s[line]),
              );
              const empty = (line === 'row' ? grid.rows : grid.columns) - used.size;
              return empty < count ? false : everybody(spots) ? empty === count : 'waiting';
            }),
          );
      }
    }
    const universal =
      /^(every|all|no) (man|men|woman|women|person|people|«\d+») (?:was|were|is|are) (.+)$/.exec(
        words,
      );
    if (universal) {
      const fits = kindFilter(universal[2]!);
      const pred = readAtom(universal[3]!);
      if (fits && pred && !people.some((p) => fits(p) === undefined)) {
        const negate = universal[1] === 'no';
        const targets = people.filter((p) => fits(p));
        if (targets.length) {
          return (spots) =>
            all(
              targets.map(({ id }) => {
                const spot = spots.get(id);
                if (!spot) return 'waiting';
                const res = pred(spot, spots);
                return negate ? not(res) : res;
              }),
            );
        }
      }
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
