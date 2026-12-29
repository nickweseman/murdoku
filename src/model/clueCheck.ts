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
      on.map(
        (object) => [object.id, { gridId, squares: object.squares, type: object.type }] as const,
      ),
    ),
  );
  const SEAT_TYPES = new Set([
    'chair',
    'armchair',
    'deckchair',
    'throne',
    'sofa',
    'bench',
    'stool',
  ]);
  const UNSURE_SEAT_TYPES = new Set([
    'horse',
    'car',
    'bluecar',
    'whitecar',
    'racecar',
    'greenracecar',
    'bus',
    'jeep',
    'golfcart',
  ]);
  const isSitting: Test = (me) => {
    const { grid } = grids.get(me.gridId)!;
    const onHere = grid.objects.filter((o) => o.squares.includes(me.square));
    if (onHere.some((o) => SEAT_TYPES.has(o.type))) return true;
    if (onHere.some((o) => UNSURE_SEAT_TYPES.has(o.type))) return 'unclear';
    return false;
  };
  const floorNumber = (gridId: string): number | undefined => {
    const name = grids.get(gridId)?.grid.name ?? '';
    const m = /\b(\d+)(?:st|nd|rd|th)?\s*floor\b/i.exec(name);
    return m ? Number(m[1]) : undefined;
  };
  const roomNumber = (roomId?: string): number | undefined => {
    if (!roomId) return undefined;
    for (const g of puzzle.grids) {
      const r = g.rooms.find((x) => x.id === roomId);
      if (r) {
        const m = /\b(\d+)\b/.exec(r.name);
        return m ? Number(m[1]) : undefined;
      }
    }
    return undefined;
  };
  const roomNameOf = (roomId?: string): string | undefined => {
    if (!roomId) return undefined;
    for (const g of puzzle.grids) {
      const r = g.rooms.find((x) => x.id === roomId);
      if (r) return r.name;
    }
    return undefined;
  };
  const ownRoomsOf = (person: Person, kind?: string): string[] => {
    const prefix = `${person.name.toLowerCase()}'s`;
    return puzzle.grids.flatMap((g) =>
      g.rooms
        .filter((r) => {
          const rn = r.name.toLowerCase().replace(/[’`]/g, "'");
          if (!rn.startsWith(prefix)) return false;
          if (!kind) return true;
          return rn.includes(kind.toLowerCase());
        })
        .map((r) => r.id),
    );
  };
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

  /** Rooms orthogonally touching a square across a wall (excluding the square's own room). */
  const adjRoomsOfSquare = ({ gridId, square, room }: Spot): string[] => {
    const { onBoard, roomOf } = grids.get(gridId)!;
    const found = new Set<string>();
    for (const { square: other } of neighbors(square, onBoard)) {
      if (!other) continue;
      const otherRoom = roomOf.get(other);
      if (otherRoom && otherRoom !== room) found.add(otherRoom);
    }
    return [...found];
  };
  /** Rooms sharing an orthogonal edge with a room (excluding itself). */
  const adjRoomsOfRoom = (gridId: string, roomId: string): string[] => {
    const { grid, onBoard, roomOf } = grids.get(gridId)!;
    const room = grid.rooms.find((r) => r.id === roomId);
    if (!room) return [];
    const found = new Set<string>();
    for (const sq of room.squares) {
      for (const { square: other } of neighbors(sq, onBoard)) {
        if (!other) continue;
        const otherRoom = roomOf.get(other);
        if (otherRoom && otherRoom !== roomId) found.add(otherRoom);
      }
    }
    return [...found];
  };
  const roomIsEmpty = (roomId: string, spots: Spots): Truth => {
    for (const s of spots.values()) if (s.room === roomId) return false;
    return everybody(spots) || 'waiting';
  };
  const roomIsOccupied = (roomId: string, spots: Spots): Truth => not(roomIsEmpty(roomId, spots));

  // Sea vs land rooms (for pirate / island cases).
  const seaRooms = new Set(
    puzzle.grids.flatMap((g) =>
      g.rooms
        .filter((r) => /^(?:water|sea)$/i.test(r.name) || /^ship$/i.test(r.type ?? ''))
        .map((r) => r.id),
    ),
  );
  // Outside vs inside rooms when a case rule explicitly names which rooms are outside.
  const outsideRule = [...puzzle.generalClues, ...puzzle.specialRules]
    .flatMap((r) => r.split(/(?<=[.!?])\s+/))
    .map((r) => /^the (.+) (?:is|are) outside\.?$/i.exec(r.trim()))
    .find(Boolean);
  const outsideRooms = new Set<string>();
  if (outsideRule) {
    const parts = outsideRule[1]!
      .toLowerCase()
      .split(/, and |, | and /)
      .map((s) => s.trim());
    for (const g of puzzle.grids) {
      for (const r of g.rooms) {
        if (parts.includes(r.name.toLowerCase())) outsideRooms.add(r.id);
      }
    }
  }
  const atSea: Test = (me) => (seaRooms.size && me.room ? seaRooms.has(me.room) : 'unclear');
  const isOutside: Test = (me) =>
    outsideRooms.size && me.room ? outsideRooms.has(me.room) : 'unclear';

  // Room families by standalone capitalized word (e.g. "Bedroom" -> Bedroom 1/2/3, "Fort" -> Fort Laramie/Kearny).
  const roomFamilies = new Map<string, string[]>();
  const addFamily = (key: string, id: string) => {
    const k = key.toLowerCase();
    if (k.length < 3) return;
    const list = roomFamilies.get(k) ?? [];
    if (!list.includes(id)) list.push(id);
    roomFamilies.set(k, list);
  };
  for (const g of puzzle.grids) {
    for (const r of g.rooms) {
      const words = r.name.match(/\p{L}+/gu) ?? [];
      for (const w of words) {
        addFamily(w, r.id);
        addFamily(`${w}s`, r.id);
        addFamily(`${w}es`, r.id);
        if (w.endsWith('y')) addFamily(`${w.slice(0, -1)}ies`, r.id);
      }
      if (r.type) {
        addFamily(r.type, r.id);
        addFamily(`${r.type}s`, r.id);
        addFamily(`${r.type}es`, r.id);
        addFamily(`${r.name} ${r.type}`, r.id);
      }
      if (/^restroom \(m\)$/i.test(r.name)) addFamily("men's restroom", r.id);
      if (/^restroom \(w\)$/i.test(r.name)) addFamily("women's restroom", r.id);
      if (/^sand$/i.test(r.name)) addFamily('sand', r.id);
    }
  }
  // Drop generic words that shouldn't act as room families unless they are actual room names.
  for (const generic of [
    'the',
    'and',
    'north',
    'south',
    'east',
    'west',
    'main',
    'area',
    'areas',
    'section',
  ]) {
    roomFamilies.delete(generic);
  }

  const sameRoom = (a: Spot, b: Spot) => !!a.room && a.room === b.room;
  const mates = (me: Spot, spots: Spots) => others(me, spots).filter((o) => sameRoom(me, o));

  // --- The words of a clue, with every name replaced by its number between marks ---------------

  const roomNames = new Set(puzzle.grids.flatMap((grid) => grid.rooms.map((room) => room.name)));
  /** Expands “Room 1, 2, or 3” and “West or East Cave” only when every expanded name is a real room. */
  const expandRooms = (text: string): string =>
    text
      .replace(/\bMen['’]s Restroom\b/g, (whole) =>
        roomNames.has('Restroom (M)') ? 'Restroom (M)' : whole,
      )
      .replace(/\bWomen['’]s Restroom\b/g, (whole) =>
        roomNames.has('Restroom (W)') ? 'Restroom (W)' : whole,
      )
      .replace(
        /\b(\p{Lu}\p{L}*(?: \p{Lu}\p{L}*)*) ([A-Z]|\d{1,2})((?:, (?:[A-Z]|\d{1,2}))*),? or ([A-Z]|\d{1,2})\b/gu,
        (whole, prefix: string, first: string, mid: string, last: string) => {
          const tags = [first, ...mid.split(', ').filter(Boolean), last];
          const names = tags.map((tag) => `${prefix} ${tag}`);
          return names.every((name) => roomNames.has(name))
            ? names.length > 2
              ? `${names.slice(0, -1).join(', ')}, or ${names.at(-1)}`
              : `${names[0]} or ${names[1]}`
            : whole;
        },
      )
      .replace(/\b(\p{Lu}\p{L}+) or (\p{Lu}\p{L}+) (\p{Lu}\p{L}+)\b/gu, (whole, a, b, suffix) =>
        roomNames.has(`${a} ${suffix}`) && roomNames.has(`${b} ${suffix}`)
          ? `${a} ${suffix} or ${b} ${suffix}`
          : whole,
      )
      .replace(
        /\bone of the (\p{Lu}\p{L}+?)s \((West|East|North|South) or (West|East|North|South)\)/gu,
        (whole, base: string, a: string, b: string) =>
          roomNames.has(`${base} (${a})`) && roomNames.has(`${base} (${b})`)
            ? `${base} (${a}) or ${base} (${b})`
            : whole,
      );

  let names: ClueSegment[] = [];
  /** Lowercase text in which a name is «0», so that words inside names can't be misread. */
  const spoken = (sentence: string): string => {
    names = [];
    const expanded = expandRooms(
      sentence
        .replace(/[’`]/g, "'")
        .replace(TWO_LINES, '$1 $4 or $2$3 $4')
        .replace(TWO_NUM_LINES, '$1 $2 or $1 $3'),
    );
    // Keep “top/bottom/leftmost/rightmost row/column of …” out of lineAt so room-relative lines work.
    const guarded = expanded.replace(
      /\b(top|bottom|leftmost|rightmost) (row|column)(?= of (?:his|her|their|a|an|the|\p{Lu}))|\bin its (top|bottom|leftmost|rightmost) (row|column)\b/giu,
      (m) => m.replace(/ (row|column)$/i, ' 0$1'),
    );
    const segs = clueSegments(puzzle, guarded);
    const out: string[] = [];
    for (let i = 0; i < segs.length; i++) {
      const segment = segs[i]!;
      const { rooms, objects: things, people: namedPeople, grids: boards, term, line } = segment;
      if (line) {
        out.push(`<${line.kind} ${line.number}>`);
        continue;
      }
      const isCapital = /^\p{Lu}/u.test(segment.text);
      if (boards.length && !rooms.length && !things.length && !namedPeople.length) {
        names.push(segment);
        out.push(`«${names.length - 1}»`);
        continue;
      }
      if (term && !(isCapital && (rooms.length || boards.length))) {
        // Capitalized “Room” / “Rooms” only when the board actually has rooms named “Room …”.
        if (
          isCapital &&
          /^rooms?$/i.test(segment.text) &&
          [...roomNames].some((n) => /^Room\b/.test(n)) &&
          roomFamilies.has(segment.text.toLowerCase())
        ) {
          const fam = roomFamilies.get(segment.text.toLowerCase())!;
          names.push({ text: segment.text, rooms: fam, objects: [], people: [], grids: [] });
          out.push(`«${names.length - 1}»`);
          continue;
        }
        out.push(segment.text.toLowerCase());
        continue;
      }
      if (!rooms.length && !things.length && !namedPeople.length && !boards.length) {
        // Check for capitalized room-family names inside plain text (never swallowing leading articles).
        let text = segment.text;
        text = text.replace(/\b\p{Lu}[\p{L}'’]+\b/gu, (m) => {
          const fam = roomFamilies.get(m.toLowerCase());
          if (!fam?.length) return m;
          names.push({ text: m, rooms: fam, objects: [], people: [], grids: [] });
          return `«${names.length - 1}»`;
        });
        out.push(text.toLowerCase());
        continue;
      }
      names.push(segment);
      // Consume a dangling ")" left after a room name with parentheses like "Forest (West)".
      if (
        segment.text.includes('(') &&
        !segment.text.includes(')') &&
        segs[i + 1]?.text.startsWith(')')
      ) {
        segs[i + 1] = { ...segs[i + 1]!, text: segs[i + 1]!.text.slice(1) };
      }
      out.push(`«${names.length - 1}»`);
    }
    return out
      .join('')
      .replace(/ 0(row|column)\b/g, ' $1')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  };
  const NAME =
    /^(?:(?:the|a|an|some|any|another|either|one of the(?: (?:two|three|four|five))?|either of the) )?«(\d+)»$/;
  const named = (words: string): ClueSegment | undefined => {
    const cleaned = words
      .replace(/(?<=») (?:room|area|areas|section|square|rack|tile|aisle|kiosk)$/, '')
      .replace(/^((?:the|a|an) )?(?:framed|mud) (?=«)/, '$1');
    const twoSegs = /^(?:the )?«(\d+)» «(\d+)»$/.exec(cleaned);
    if (twoSegs) {
      const a = names[Number(twoSegs[1])];
      const b = names[Number(twoSegs[2])];
      if (a?.rooms.length && b?.rooms.length) {
        const both = a.rooms.filter((id) => b.rooms.includes(id));
        if (both.length) return { ...a, rooms: both };
      }
    }
    const at = NAME.exec(cleaned)?.[1];
    return at === undefined ? undefined : names[Number(at)];
  };
  /** True when a token is literally one of the words or a «n» whose original text is one of them. */
  const isWord = (token: string, pattern: RegExp): boolean => {
    if (pattern.test(token)) return true;
    const m = /^«(\d+)»$/.exec(token);
    return !!m && pattern.test(names[Number(m[1])]?.text ?? '');
  };
  const isUpper = (segment: ClueSegment) => /^\p{Lu}/u.test(segment.text);
  const roomsIn = (words: string): string[] | undefined => {
    const found = named(words);
    if (!found?.rooms.length || found.people.length) return undefined;
    // “The boat” can be an object and “the Boat” a room of the same case.
    return found.objects.length && !isUpper(found) ? undefined : found.rooms;
  };
  const gridsIn = (words: string): string[] | undefined => {
    const found = named(words);
    if (!found?.grids.length || found.people.length) return undefined;
    return found.grids;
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
    // “a noble woman”, “a noble man”
    const groupGender = /^(?:a|another) («\d+») (man|woman)$/.exec(words);
    if (groupGender) {
      const gFits = kindFilter(groupGender[1]!);
      const sFits = kindFilter(groupGender[2]!);
      if (gFits && sFits) {
        const candidates = people.filter(({ id }) => id !== selfId);
        if (!candidates.some((p) => gFits(p) === undefined || sFits(p) === undefined)) {
          const ids = candidates.filter((p) => gFits(p) && sFits(p)).map(({ id }) => id);
          return ids.length ? { ids, exact: false } : undefined;
        }
      }
    }
    // “the person at the Summit”
    const thePerson = /^the (person|man|woman|suspect) (.+)$/.exec(words);
    if (thePerson) {
      const fits = kindFilter(thePerson[1]!);
      const pred = readAtom(thePerson[2]!, undefined, selfId ?? ownerId);
      if (fits && pred && !people.some((p) => fits(p) === undefined)) {
        const ids = people.filter((p) => p.id !== selfId && fits(p)).map(({ id }) => id);
        return ids.length
          ? { ids, exact: false, match: (other, _me, spots) => pred(other, spots) }
          : undefined;
      }
    }
    // “someone who was beside a statue”, “a woman who was south of him”, “someone else in his room who was not beside a table or a shelf”
    const rel = /^(.+?) who (?:was|is) (not )?(.+)$/.exec(words);
    if (rel) {
      const base = whoIn(rel[1]!, selfId, ownerId);
      if (!base || base.exact) return undefined;
      const pred = readPhrase(rel[3]!, undefined, selfId ?? ownerId);
      if (!pred) return undefined;
      const test: Test = rel[2] ? (spot, spots) => not(pred(spot, spots)) : pred;
      const prevMatch = base.match;
      return {
        ...base,
        match: (other, me, spots) =>
          prevMatch ? all([prevMatch(other, me, spots), test(other, spots)]) : test(other, spots),
      };
    }
    // “someone sitting in a chair”, “someone on a carpet”, “a man inside a car”, “someone one row north of her”
    const part =
      /^(.+?) ((?:(?:sitting|standing|lying) (?:on|in|inside)|on|in|inside|beside|next to|in front of|alone|(?:exactly )?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:rows?|columns?) (?:north|south|east|west)|(?:north|south)? ?(?:east|west)|north|south) .+)$/.exec(
        words,
      );
    if (part) {
      const base = baseWho(part[1]!, selfId, ownerId);
      if (!base || base.exact) return undefined;
      const pred = readPhrase(part[2]!, undefined, selfId ?? ownerId);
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
  const beltPlatesBeside = [...puzzle.generalClues, ...puzzle.specialRules].some((r) =>
    /considered to be beside that plate/i.test(r),
  );
  const PLATE_TYPES = new Set(['temaki', 'makiplate', 'nigiriplate']);
  const besideObject =
    (ids: string[]): Test =>
    (me) => {
      const near = nextTo(me);
      const allAdj = beltPlatesBeside
        ? neighbors(me.square, grids.get(me.gridId)!.onBoard)
            .map(({ square }) => square)
            .filter((s): s is string => !!s)
        : near;
      // Something that fills a walled area of its own has nobody beside it in the usual sense.
      let isUnsure = ids.some((id) => closedIn.has(id));
      for (const id of ids) {
        const { gridId, squares, type } = objects.get(id)!;
        const reach = beltPlatesBeside && PLATE_TYPES.has(type) ? allAdj : near;
        if (gridId !== me.gridId || !squares.some((square) => reach.includes(square))) continue;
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
  const inGrid =
    (ids: string[]): Test =>
    (me) =>
      ids.includes(me.gridId);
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

  /** One statement, such as “beside a table”. */
  const readAtom = (words: string, selfId?: string, ownerId?: string): Test | undefined => {
    const selfPerson = selfId ? people.find((p) => p.id === selfId) : undefined;
    if (/^sitting$/.test(words)) return isSitting;
    if (/^standing$/.test(words)) return (me, spots) => not(isSitting(me, spots));
    // “in his own hut”, “in one of his own rooms”, “in his Living Room”
    if (selfPerson) {
      const ownRoom =
        /^(?:in|on) (?:one of )?(?:his|her|their) (?:own )?(rooms?|areas?|huts?|units?|apartments?|«\d+»)$/.exec(
          words,
        );
      if (ownRoom) {
        const w = ownRoom[1]!;
        const isGeneric = /^(?:rooms?|areas?|huts?|units?|apartments?)$/.test(w);
        const kind = isGeneric ? undefined : named(w)?.text;
        const ids = ownRoomsOf(selfPerson, kind);
        if (ids.length) return inRoom(ids);
      }
    }
    const possRooms =
      /^(?:in|on) (?:one of )?(«\d+»)'s (?:rooms?|areas?|huts?|units?|apartments?|«\d+»)$/.exec(
        words,
      );
    if (possRooms) {
      const who = whoIn(possRooms[1]!, undefined);
      if (who?.exact && who.ids.length === 1) {
        const target = people.find((p) => p.id === who.ids[0]);
        if (target) {
          const tail = words.split("'s ")[1]!;
          const isGeneric = /^(?:rooms?|areas?|huts?|units?|apartments?)$/.test(tail);
          const kind = isGeneric ? undefined : named(tail)?.text;
          const ids = ownRoomsOf(target, kind);
          if (ids.length) return inRoom(ids);
        }
      }
    }
    if (ownerId && /^in (?:his|her|their|the same) (?:room|area|hole)$/.test(words)) {
      return (me, spots) => {
        const owner = spots.get(ownerId);
        return !owner ? 'waiting' : !me.room || !owner.room ? 'unclear' : sameRoom(me, owner);
      };
    }
    if (ownerId && /^in (?:another|a different) (?:room|area|hole)$/.test(words)) {
      return (me, spots) => {
        const owner = spots.get(ownerId);
        return !owner ? 'waiting' : !me.room || !owner.room ? 'unclear' : !sameRoom(me, owner);
      };
    }
    const compassLine = /^(?:in )?(?:the )?(north|south|east|west)(?:ern)?most (row|column)$/.exec(
      words,
    );
    if (compassLine) {
      const w = compassLine[1] as Way;
      const axis = compassLine[2] as 'row' | 'column';
      if ((axis === 'row') === (w === 'north' || w === 'south')) {
        return (me) => {
          const { grid } = grids.get(me.gridId)!;
          const want =
            w === 'north' || w === 'west' ? 0 : (axis === 'row' ? grid.rows : grid.columns) - 1;
          return me[axis] === want;
        };
      }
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
        const gids = isOwnRoom || rooms ? undefined : gridsIn(target);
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
        if (gids) {
          return (me) => {
            if (!gids.includes(me.gridId)) return false;
            const { grid } = grids.get(me.gridId)!;
            const want = {
              top: 0,
              bottom: grid.rows - 1,
              leftmost: 0,
              rightmost: grid.columns - 1,
            }[edge as 'top' | 'bottom' | 'leftmost' | 'rightmost'];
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

    if (/^at sea$/.test(words)) return atSea;
    if (/^on land$/.test(words)) return (me, spots) => not(atSea(me, spots));
    if (/^outside$/.test(words)) {
      if (outsideRooms.size) return isOutside;
    }
    if (/^inside$/.test(words)) {
      if (outsideRooms.size) return (me, spots) => not(isOutside(me, spots));
    }
    // Bare room names without preposition: “Outside”, “Upstairs”.
    if (/^«\d+»$/.test(words)) {
      const bareRooms = roomsIn(words);
      if (bareRooms && /^(?:outside|upstairs)$/i.test(named(words)!.text)) {
        return inRoom(bareRooms);
      }
    }
    // “sitting in a chair that was beside a trashcan”
    const chairBeside = /^sitting (?:in|on) (.+?) that was (?:directly )?beside (.+)$/.exec(words);
    if (chairBeside) {
      const a = objectsIn(chairBeside[1]!);
      const b = objectsIn(chairBeside[2]!);
      if (a && b) return (me, spots) => all([onObject(a)(me, spots), besideObject(b)(me, spots)]);
    }
    // “occupied the golf tee on either the Hole 6, 7 or 8” / “on the flag for either Hole 3, 4 or 5”
    const occObj = /^(?:occupied|to occupy) (.+)$/.exec(words);
    if (occObj) {
      const things = objectsIn(occObj[1]!);
      if (things) return onObject(things);
      const onRoom = /^(.+?) (?:in|on|for) (.+)$/.exec(occObj[1]!);
      if (onRoom) {
        const objIds = objectsIn(onRoom[1]!);
        const evenOdd = /^an (even|odd)-numbered (hole|«\d+»)$/.exec(onRoom[2]!);
        if (objIds && evenOdd && isWord(evenOdd[2]!, /^hole$/i)) {
          const wantEven = evenOdd[1] === 'even';
          return (me, spots) => {
            const num = roomNumber(me.room);
            if (num === undefined) return 'unclear';
            return all([onObject(objIds)(me, spots), (num % 2 === 0) === wantEven]);
          };
        }
        const roomTest = readPhrase(
          `in ${onRoom[2]!.replace(/^either the /, 'either ')}`,
          selfId,
          ownerId,
        );
        if (objIds && roomTest) {
          return (me, spots) => all([onObject(objIds)(me, spots), roomTest(me, spots)]);
        }
      }
    }
    const objForRoom = /^(?:on|in) (.+?) for (.+)$/.exec(words);
    if (objForRoom) {
      const objIds = objectsIn(objForRoom[1]!);
      const roomTest = readPhrase(
        `in ${objForRoom[2]!.replace(/^either the /, 'either ')}`,
        selfId,
        ownerId,
      );
      if (objIds && roomTest) {
        return (me, spots) => all([onObject(objIds)(me, spots), roomTest(me, spots)]);
      }
    }
    const place = /^(?:(?:sitting|standing|lying) )?(?:on|in|inside|within|at) (.+)$/.exec(
      words,
    )?.[1];
    if (place) {
      const rooms = roomsIn(place);
      if (rooms) {
        if (/^sitting /.test(words)) {
          // Only allow “sitting in any <Room>” (when sitting is checked via SEATS), leaving “sitting in the Kitchen” unread if ambiguous.
          return /^sitting (?:in|on) any /.test(words)
            ? (me, spots) => all([inRoom(rooms)(me, spots), isSitting(me, spots)])
            : undefined;
        }
        return /^(?:standing|lying)/.test(words) ? undefined : inRoom(rooms);
      }
      const gids = gridsIn(place);
      if (gids) return /^(?:sitting|standing|lying)/.test(words) ? undefined : inGrid(gids);
      const things = /(?:^| )at /.test(words) ? undefined : objectsIn(place);
      if (things) return onObject(things);
      if (/^sitting at /.test(words)) {
        const atThings = objectsIn(place);
        if (atThings)
          return (me, spots) => all([isSitting(me, spots), besideObject(atThings)(me, spots)]);
      }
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
    if (
      /^(?:beside|next to|against) (?:(?:a|any) wall|the border of (?:his|her|their) (?:room|area))$/.test(
        words,
      )
    ) {
      return (me) => {
        const { grid, onBoard } = grids.get(me.gridId)!;
        return neighbors(me.square, onBoard).some(
          ({ square, edge }) => !square || isWallEdge(edge, grid, onBoard),
        );
      };
    }
    if (
      /^(?:directly )?beside an empty (?:room|area)$/.test(words) ||
      /^beside a wall, there was an empty (?:room|area) on the other side$/.test(words)
    ) {
      return (me, spots) => {
        const adj = adjRoomsOfSquare(me);
        if (!adj.length) return false;
        return any(adj.map((r) => roomIsEmpty(r, spots)));
      };
    }
    const besidePersonsRoom = /^(?:directly )?beside («\d+»)'s (?:room|area)$/.exec(words);
    if (besidePersonsRoom) {
      const who = whoIn(besidePersonsRoom[1]!, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            if (o.gridId !== me.gridId || !o.room) return false;
            return adjRoomsOfSquare(me).includes(o.room);
          });
      }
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
    // “beside exactly two cacti” / “beside at least one animal (horse, pig, or cow)” / “beside an empty boat”
    const besideCount = new RegExp(
      `^(?:directly )?beside (exactly|at least) (${COUNT}) (.+?)(?: \\([^)]+\\))?$`,
    ).exec(words);
    if (besideCount) {
      const mode = besideCount[1]!;
      const n = numberOf(besideCount[2]!)!;
      const target = besideCount[3]!;
      if (
        target === 'of the same object or animal' ||
        (/^of the same object or («\d+»)$/.test(target) &&
          isWord(target.slice('of the same object or '.length), /^animal$/i))
      ) {
        return (me) => {
          const near = nextTo(me);
          const byType = new Map<string, number>();
          for (const { gridId, squares, type } of objects.values()) {
            if (gridId !== me.gridId || squares.includes(me.square)) continue;
            if (squares.some((sq) => near.includes(sq))) {
              byType.set(type, (byType.get(type) ?? 0) + 1);
            }
          }
          const counts = [...byType.values()];
          return mode === 'exactly' ? counts.includes(n) : counts.some((c) => c >= n);
        };
      }
      const things = objectsIn(target);
      if (things) {
        return (me) => {
          const near = nextTo(me);
          let count = 0;
          for (const id of things) {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== me.gridId || squares.includes(me.square)) continue;
            if (squares.some((sq) => near.includes(sq))) count++;
          }
          return mode === 'exactly' ? count === n : count >= n;
        };
      }
    }
    const besideEmptyObj = /^(?:directly )?beside an empty (.+)$/.exec(words);
    if (besideEmptyObj) {
      const things = objectsIn(besideEmptyObj[1]!);
      if (things) {
        return (me, spots) => {
          const near = nextTo(me);
          const adj = things.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            return (
              gridId === me.gridId &&
              !squares.includes(me.square) &&
              squares.some((sq) => near.includes(sq))
            );
          });
          if (!adj.length) return false;
          return any(
            adj.map((id) => {
              const { gridId, squares } = objects.get(id)!;
              const occ = [...spots.values()].some(
                (s) => s.gridId === gridId && squares.includes(s.square),
              );
              return occ ? false : everybody(spots) || 'waiting';
            }),
          );
        };
      }
    }
    const besideSameType = /^beside the same object type as (.+)$/.exec(words);
    if (besideSameType) {
      const who = whoIn(besideSameType[1]!, selfId, ownerId);
      if (who) {
        const adjTypes = (spot: Spot) => {
          const near = nextTo(spot);
          const types = new Set<string>();
          for (const { gridId, squares, type } of objects.values()) {
            if (gridId !== spot.gridId || squares.includes(spot.square)) continue;
            if (squares.some((sq) => near.includes(sq))) types.add(type);
          }
          return types;
        };
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            const a = adjTypes(me);
            const b = adjTypes(o);
            return [...a].some((t) => b.has(t));
          });
      }
    }
    const near =
      /^(?:directly )?(?:beside|next to|adjacent to) (.+?)(?:, in another (?:room|area))?$/.exec(
        words,
      )?.[1];
    if (near) {
      const things = objectsIn(near);
      if (things) return besideObject(things);
      const adjRooms = roomsIn(near);
      if (adjRooms) {
        return (me) => adjRoomsOfSquare(me).some((r) => adjRooms.includes(r));
      }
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
    const sameRoomWord = /^in the same (room|area|hole|island|«\d+») as (.+)$/.exec(words);
    const company =
      /^with (.+)$/.exec(words)?.[1] ??
      (sameRoomWord && isWord(sameRoomWord[1]!, /^(?:room|area|hole|island)$/i)
        ? sameRoomWord[2]
        : undefined) ??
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
    // “on the same grid/car/House/city/floor as A (and B)”
    const sameGrid =
      /^(?:in|on) the same (grid|city|car|train car|house|floor|«\d+») as (.+)$/.exec(words);
    if (
      sameGrid &&
      puzzle.grids.length > 1 &&
      isWord(sameGrid[1]!, /^(?:grid|city|car|train car|house|floor)$/i)
    ) {
      const parts = sameGrid[2]!.split(/ and /).map((p) => whoIn(p, selfId, ownerId));
      if (!parts.some((w) => !w)) {
        return (me, spots) =>
          all(parts.map((who) => anyOf(who!, me, spots, (o) => me.gridId === o.gridId)));
      }
    }
    // “in the same position as Fatima, on another floor” / “in the same position as Jules”
    const samePos =
      /^in the same position as (.+?)(?:, (?:on|in) (another|a different|the same) (?:grid|floor|city|house|train car))?$/.exec(
        words,
      );
    if (samePos && puzzle.grids.length > 1) {
      const who = whoIn(samePos[1]!, selfId, ownerId);
      if (who) {
        const diffGrid = samePos[2] === 'another' || samePos[2] === 'a different';
        return (me, spots) =>
          anyOf(
            who,
            me,
            spots,
            (o) =>
              me.row === o.row && me.column === o.column && (!diffGrid || me.gridId !== o.gridId),
          );
      }
    }
    // “on a lower/higher floor than Bushra(, in the same position)”
    const floorCmp = /^on a (higher|lower) floor than (.+?)(, in the same position)?$/.exec(words);
    if (floorCmp && puzzle.grids.length > 1) {
      const who = whoIn(floorCmp[2]!, selfId, ownerId);
      if (who) {
        const higher = floorCmp[1] === 'higher';
        const sameSq = !!floorCmp[3];
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            const a = floorNumber(me.gridId);
            const b = floorNumber(o.gridId);
            if (a === undefined || b === undefined) return 'unclear';
            const ok = higher ? a > b : a < b;
            return ok && (!sameSq || (me.row === o.row && me.column === o.column));
          });
      }
    }
    // “in the same row/column as Ishani, on another train car”
    const sameLineOtherGrid =
      /^in the same (row|column) as (.+?), (?:on|in) (another|a different) (?:grid|floor|city|house|train car)$/.exec(
        words,
      );
    if (sameLineOtherGrid && puzzle.grids.length > 1) {
      const axis = sameLineOtherGrid[1] as 'row' | 'column';
      const who = whoIn(sameLineOtherGrid[2]!, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => me.gridId !== o.gridId && me[axis] === o[axis]);
      }
    }
    // “more than two columns away from Gark”
    const moreAway = new RegExp(`^more than (${COUNT}) (rows?|columns?) away from (.+)$`).exec(
      words,
    );
    if (moreAway) {
      const n = numberOf(moreAway[1]!)!;
      const axis = moreAway[2]!.startsWith('row') ? 'row' : 'column';
      const who = whoIn(moreAway[3]!, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) =>
            me.gridId !== o.gridId ? 'unclear' : Math.abs(me[axis] - o[axis]) > n,
          );
      }
    }
    // “at least five rows north of a bear and in the same column”
    const atLeastDirObj = new RegExp(
      `^at least (${COUNT}) (rows?|columns?) (${WAY}) of (.+?) and in the same (row|column)$`,
    ).exec(words);
    if (atLeastDirObj) {
      const n = numberOf(atLeastDirObj[1]!)!;
      const way = atLeastDirObj[3] as Way;
      const things = objectsIn(atLeastDirObj[4]!);
      const sameAxis = atLeastDirObj[5] as 'row' | 'column';
      if (things && atLeastDirObj[2]!.startsWith('row') === (way === 'north' || way === 'south')) {
        return (me) =>
          things.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== me.gridId) return false;
            return squares.some((sq) => {
              const c = parseSquare(sq);
              return (
                c[sameAxis] === me[sameAxis] &&
                distance(way, me, { ...me, row: c.row, column: c.column }) >= n
              );
            });
          });
      }
    }
    // “in a catapult's column”
    const objPossLine = /^in (?:a |the )?(.+?)'s (row|column)$/.exec(words);
    if (objPossLine) {
      const things = objectsIn(objPossLine[1]!);
      const axis = objPossLine[2] as 'row' | 'column';
      if (things) {
        return (me) =>
          things.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            return gridId === me.gridId && squares.some((sq) => parseSquare(sq)[axis] === me[axis]);
          });
      }
    }
    // “west of the Nile” / “east of the River” (direction of a room)
    const dirRoom = new RegExp(`^(${WAY}) of (.+)$`).exec(words);
    if (dirRoom) {
      const rids = roomsIn(dirRoom[2]!);
      if (rids && rids.length === 1) {
        const b = roomBounds.get(rids[0]!);
        const way = dirRoom[1] as Way;
        if (b) {
          return (me) => {
            if (way === 'west') return me.column < b.minC;
            if (way === 'east') return me.column > b.maxC;
            if (way === 'north') return me.row < b.minR;
            return me.row > b.maxR;
          };
        }
      }
    }
    // “one of exactly two people on a glyph square”
    const oneOfCount = new RegExp(`^one of exactly (${COUNT}) people (.+)$`).exec(words);
    if (oneOfCount) {
      const n = numberOf(oneOfCount[1]!)!;
      const pred = readAtom(oneOfCount[2]!, undefined);
      if (pred) {
        return (me, spots) => {
          const mine = pred(me, spots);
          if (mine !== true) return mine;
          const truths = [...spots.values()].map((s) => pred(s, spots));
          if (truths.includes('unclear')) return 'unclear';
          const count = truths.filter((t) => t === true).length;
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    // “higher on the mountain than every other man/woman”
    const higherMtn = /^higher on the mountain than every other (man|woman|person|suspect)$/.exec(
      words,
    );
    if (higherMtn) {
      const fits = kindFilter(higherMtn[1]!);
      if (fits && !people.some((p) => fits(p) === undefined)) {
        return (me, spots) => {
          if (!fits(me.person)) return false;
          const peers = others(me, spots).filter((o) => fits(o.person));
          if (peers.some((o) => o.gridId === me.gridId && o.row <= me.row)) return false;
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “in a four people island of exactly three women” -> “beside a tree on a four people island of exactly three women”
    const islandCounts = new RegExp(
      `^(?:in|on) a (${COUNT}) people (room|area|island|«\\d+») of (?:exactly )?(${COUNT}) (men|women)$`,
    ).exec(words);
    if (islandCounts && isWord(islandCounts[2]!, /^(?:room|area|island)$/i)) {
      const total = numberOf(islandCounts[1]!)!;
      const want = numberOf(islandCounts[3]!)!;
      const fits = kindFilter(islandCounts[4]!)!;
      if (!people.some((p) => fits(p) === undefined)) {
        return (me, spots) => {
          if (!me.room) return 'unclear';
          const inHere = [me, ...mates(me, spots)];
          if (inHere.length > total) return false;
          const matching = inHere.filter((s) => fits(s.person)).length;
          if (matching > want) return false;
          return everybody(spots) ? inHere.length === total && matching === want : 'waiting';
        };
      }
    }
    // “had a higher hole number than Harry” / “did not occupy the hole immediately before Naomi's hole”
    const holeCmp = /^had a (higher|lower) (hole|«\d+») number than (.+)$/.exec(words);
    if (holeCmp && isWord(holeCmp[2]!, /^hole$/i)) {
      const who = whoIn(holeCmp[3]!, selfId, ownerId);
      if (who) {
        const higher = holeCmp[1] === 'higher';
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            const a = roomNumber(me.room);
            const b = roomNumber(o.room);
            if (a === undefined || b === undefined) return 'unclear';
            return higher ? a > b : a < b;
          });
      }
    }
    const holeBefore =
      /^did not occupy the (hole|«\d+») immediately before (.+?)'s (hole|«\d+»)$/.exec(words);
    if (holeBefore && isWord(holeBefore[1]!, /^hole$/i) && isWord(holeBefore[3]!, /^hole$/i)) {
      const who = whoIn(holeBefore[2]!, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            const a = roomNumber(me.room);
            const b = roomNumber(o.room);
            if (a === undefined || b === undefined) return 'unclear';
            return a !== b - 1;
          });
      }
    }
    // “northwest/southeast of everyone else in that area”
    const dirAllInRoom = /^(north|south) ?(east|west) of everyone else in that (?:room|area)$/.exec(
      words,
    );
    if (dirAllInRoom) {
      const steps = [{ way: dirAllInRoom[1] as Way }, { way: dirAllInRoom[2] as Way }];
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const peers = mates(me, spots);
        const bad = peers.some((o) => !steps.every(({ way }) => distance(way, me, o) > 0));
        if (bad) return false;
        return everybody(spots) || 'waiting';
      };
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
    if (only) {
      // “the only person beside a pumpkin in her room” / “the only person sitting in a chair in any Sauna”
      const inOwn = /^(.+?) in (?:his|her|their) (?:room|area)$/.exec(only[2]!);
      if (inOwn) {
        const pred = readAtom(inOwn[1]!);
        const fits = kindFilter(only[1]!);
        if (pred && fits && !people.some((p) => fits(p) === undefined)) {
          return (me, spots) => {
            if (!me.room) return 'unclear';
            return all([
              pred(me, spots),
              !!fits(me.person),
              not(
                any(
                  mates(me, spots)
                    .filter((o) => fits(o.person))
                    .map((o) => pred(o, spots)),
                ),
              ),
              everybody(spots) || 'waiting',
            ]);
          };
        }
      }
      // “the only person on a bed in the house” / “the only person on a bed in either House”
      const inScope = /^(.+?) in (?:the house|either (?:house|«\d+»)|any («\d+»))$/.exec(only[2]!);
      if (inScope) {
        const pred = readAtom(inScope[1]!);
        const fits = kindFilter(only[1]!);
        const scopeRooms = inScope[2] ? roomsIn(inScope[2]) : undefined;
        if (pred && fits && !people.some((p) => fits(p) === undefined)) {
          const combined: Test = scopeRooms
            ? (s, sp) => all([pred(s, sp), inRoom(scopeRooms)(s, sp)])
            : pred;
          return (me, spots) =>
            all([
              combined(me, spots),
              !!fits(me.person),
              not(
                any(
                  others(me, spots)
                    .filter((o) => fits(o.person))
                    .map((o) => combined(o, spots)),
                ),
              ),
              everybody(spots) || 'waiting',
            ]);
        }
      }
      // “the only person in a corner of any area”
      if (only[2] === 'in a corner of any area') return onlyTest(only[1]!, 'in a corner');
      return onlyTest(only[1]!, only[2]!);
    }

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
    // “She was sitting, either in a chair or on a horse.”
    const sittingEither = /^sitting, (either .+)$/.exec(words);
    if (sittingEither) return readPhrase(sittingEither[1]!, selfId, ownerId);

    // “He was exactly two rows north of Heidi, and he was west of her.”
    const repeatedSameTarget =
      /^(.+? of («\d+»))(?:, and | and )(?:he|she) was (.+? of) (?:him|her)$/.exec(words);
    if (repeatedSameTarget) {
      return join(
        [repeatedSameTarget[1]!, `${repeatedSameTarget[3]!} ${repeatedSameTarget[2]!}`],
        all,
      );
    }

    // “She was beside a cat and she was alone.” / “She was on a carpet and was directly beside an empty room.”
    const repeated = /^(.+?)(?:, and | and )(?:(?:he|she|they) )?(?:was|were|is) (.+)$/.exec(words);
    if (repeated) return join([repeated[1]!, repeated[2]!], all);

    // “She was in the North Stands, and not sitting in a chair.”
    const andNot = /^(.+?),? and not (.+)$/.exec(words);
    if (andNot) {
      const a = readPhrase(andNot[1]!, selfId, ownerId);
      const b = readPhrase(andNot[2]!, selfId, ownerId);
      if (a && b) return (me, spots) => all([a(me, spots), not(b(me, spots))]);
    }

    // “He was beside a camera, he was directly left of it.”
    const besideAndDir =
      /^beside (.+?), (?:he|she) was (?:directly )?(left|right|above|below|north|south|east|west) of it$/.exec(
        words,
      );
    if (besideAndDir) {
      const dirMap: Record<string, string> = {
        left: 'to its left',
        right: 'to its right',
        above: 'north',
        below: 'south',
        north: 'north',
        south: 'south',
        east: 'east',
        west: 'west',
      };
      return readAtom(
        `beside ${besideAndDir[1]!}, directly ${dirMap[besideAndDir[2]!]}`,
        selfId,
        ownerId,
      );
    }

    // “West of Fely and in the same area”, “south of Giselle, in a different room”, “south of Gauri and on the same train car”,
    // “six rows south of Joseph, who was on the same island”, “west of Kyler, on the same grid”.
    const withRoom =
      /^(.+?)(?:, and | and |, (?:who was )?)(?:in|on) (the same|a different|another) (room|area|hole|island|grid|train car|car|city|house|floor|«\d+»)$/.exec(
        words,
      );
    if (
      withRoom &&
      isWord(withRoom[3]!, /^(?:room|area|hole|island|grid|train car|car|city|house|floor)$/i)
    ) {
      const dir = readDirection(withRoom[1]!, selfId, ownerId);
      const target = / of (.+)$/.exec(withRoom[1]!)?.[1];
      const who = target && whoIn(target, selfId, ownerId);
      const isGridScope = isWord(withRoom[3]!, /^(?:grid|train car|car|city|house|floor)$/i);
      if (dir && who && who.exact && who.ids.length === 1) {
        const wantSame = withRoom[2] === 'the same';
        return (me, spots) => {
          const other = spots.get(who.ids[0]!);
          const scopeMatch: Truth = !other
            ? 'waiting'
            : isGridScope
              ? (me.gridId === other.gridId) === wantSame
              : !me.room || !other.room
                ? 'unclear'
                : sameRoom(me, other) === wantSame;
          return all([dir(me, spots), scopeMatch]);
        };
      }
      const things = target && objectsIn(target);
      if (things && withRoom[2] === 'the same' && !isGridScope) {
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

    // “He was north of every knight and every other noble.”
    const dirTwoEvery = new RegExp(`^(${WAY}) of (every .+?) and (every .+)$`).exec(words);
    if (dirTwoEvery) {
      return join(
        [`${dirTwoEvery[1]} of ${dirTwoEvery[2]}`, `${dirTwoEvery[1]} of ${dirTwoEvery[3]}`],
        all,
      );
    }

    // “She was alone in either Al's or Beth's Dining Room.”
    const eitherPoss = /^(alone )?(?:in|on) either («\d+»)'s or («\d+»)$/.exec(words);
    if (eitherPoss) {
      const who = whoIn(eitherPoss[2]!, undefined);
      const secondRooms = roomsIn(eitherPoss[3]!);
      const secondText = named(eitherPoss[3]!)?.text ?? '';
      const kind = secondText.replace(/^.+?['’]s /, '');
      if (who?.exact && who.ids.length === 1 && secondRooms && kind && kind !== secondText) {
        const firstPerson = people.find((p) => p.id === who.ids[0]);
        const firstRooms = firstPerson ? ownRoomsOf(firstPerson, kind) : [];
        if (firstRooms.length) {
          const allIds = [...new Set([...firstRooms, ...secondRooms])];
          const test = inRoom(allIds);
          return eitherPoss[1] ? (me, spots) => all([alone(me, spots), test(me, spots)]) : test;
        }
      }
    }
    // “She was sitting in a chair in one of Beth's rooms.”
    const insidePoss = /^(.+») (in one of «\d+»'s (?:rooms|areas))$/.exec(words);
    if (insidePoss) return join([insidePoss[1]!, insidePoss[2]!], all);
    // “She was alone in her Living Room.”
    const aloneOwn = /^alone (in (?:his|her|their) (?:own )?(?:«\d+»|huts?|rooms?|areas?))$/.exec(
      words,
    );
    if (aloneOwn) return join(['alone', aloneOwn[1]!], all);

    // “He was in the Kitchen with Aylin or Jolly, who was sitting in a chair.”
    const withEitherRel = /^((?:in|on|at) .+?) with («\d+») or («\d+»), who (?:was|is) (.+)$/.exec(
      words,
    );
    if (withEitherRel) {
      const loc = readAtom(withEitherRel[1]!, selfId, ownerId);
      const a = whoIn(withEitherRel[2]!, selfId, ownerId);
      const b = whoIn(withEitherRel[3]!, selfId, ownerId);
      const pred = readAtom(withEitherRel[4]!);
      if (loc && a?.exact && b?.exact && pred) {
        const checkOne =
          (id: string): Test =>
          (me, spots) => {
            const o = spots.get(id);
            if (!o) return 'waiting';
            return all([sameRoom(me, o), pred(o, spots)]);
          };
        return (me, spots) =>
          all([
            loc(me, spots),
            any([checkOne(a.ids[0]!)(me, spots), checkOne(b.ids[0]!)(me, spots)]),
          ]);
      }
    }

    // “She was on the Plaza alone with a man and another woman.” / “He was at the Barber with a man who was sitting in a chair.”
    const atWith = /^((?:in|on|at) .+?») ((?:alone )?with .+|beside .+)$/.exec(words);
    if (atWith) {
      const joined = join([atWith[1]!, atWith[2]!], all);
      if (joined) return joined;
    }

    // “She was beside a tree on a four people island of exactly three women.”
    const besideOnIsland =
      /^(.+?) ((?:in|on) a (?:\d{1,2}|[a-z]+) people (?:room|area|island|«\d+») of .+)$/.exec(
        words,
      );
    if (besideOnIsland) return join([besideOnIsland[1]!, besideOnIsland[2]!], all);

    // “He was alone with three men in one of the Plains.”
    const aloneCountIn = /^(alone with .+?) ((?:in|on) .+)$/.exec(words);
    if (aloneCountIn && isRoomPhrase(aloneCountIn[2]!)) {
      const joined = join([aloneCountIn[1]!, aloneCountIn[2]!], all);
      if (joined) return joined;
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
    // “Beside a table in the Kitchen”, “sitting in a chair in the top row”, “beside a tree in London”.
    const inside =
      /^(.+») ((?:in|on) (?:the |a |an |one of the )?(?:«\d+»(?: room| area)?|<(?:row|column) \d+>))$/.exec(
        words,
      );
    if (inside) {
      const second = readAtom(inside[2]!, selfId, ownerId);
      const isLine = /<(?:row|column) \d+>$/.test(inside[2]!);
      const target = inside[2]!.replace(/^(?:in|on) /, '');
      if (second && (isLine || roomsIn(target) || gridsIn(target))) {
        const first = readAtom(inside[1]!, selfId, ownerId);
        return first && ((me, spots) => all([first(me, spots), second(me, spots)]));
      }
    }
    const gridCorner = /^in a corner of the (?:grid|board) in («\d+»)$/.exec(words);
    if (gridCorner) {
      const gids = gridsIn(gridCorner[1]!);
      if (gids) return join(['in a corner of the grid', `in ${gridCorner[1]!}`], all);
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

  const readSentence = (sentence: string, me: Person, prevSentence?: string): Test | undefined => {
    const words = spoken(sentence).replace(/[.!*,]+$/, '');
    const myGender = genderOf(me);
    const leadPronoun = /^(he|she|they|it) (?:was|is|were) /.exec(words)?.[1];
    // Cross-sentence references (uses `prevSentence` when present; standalone pronouns stay unread).
    if (prevSentence) {
      // 1. “He was in the Lounge. Someone else was in the room.”
      if (/^someone else was in the room$/.test(words))
        return (spot, spots) => not(alone(spot, spots));
      // 2. “She was on the Rampart. Everyone there was beside a barrel.”
      const everyoneThere = /^everyone there was (.+)$/.exec(words);
      if (everyoneThere) {
        const pred = readAtom(everyoneThere[1]!);
        if (pred) {
          return (spot, spots) => {
            if (!spot.room) return 'unclear';
            const truths = [spot, ...mates(spot, spots)].map((p) => pred(p, spots));
            if (truths.includes(false)) return false;
            if (truths.includes('unclear')) return 'unclear';
            return everybody(spots) ? all(truths) : 'waiting';
          };
        }
      }
      // 3. “He was in a room with three women. He was in its rightmost column.”
      const itsLine = /^(?:he|she) was in its (top|bottom|leftmost|rightmost) (row|column)$/.exec(
        words,
      );
      if (itsLine) {
        return readAtom(`in the ${itsLine[1]} ${itsLine[2]} of his room`, me.id);
      }
      // 4. “He was beside a wall. The room/area on the other side was the Kitchen / empty.”
      const otherSide = /^the (?:room|area) on the other side was (.+)$/.exec(words);
      if (otherSide && /\bbeside a wall\b/i.test(prevSentence)) {
        if (otherSide[1] === 'empty') {
          return (spot, spots) => {
            const adj = adjRoomsOfSquare(spot);
            if (!adj.length) return false;
            return any(adj.map((r) => roomIsEmpty(r, spots)));
          };
        }
        const rids = roomsIn(otherSide[1]!);
        if (rids) return (spot) => adjRoomsOfSquare(spot).some((r) => rids.includes(r));
      }
      // 5. “She was in an Elevator. There was a woman in the other Elevator.”
      const inOtherRoom = /^there was (.+?) in the other («\d+»)$/.exec(words);
      if (inOtherRoom) {
        const who = whoIn(inOtherRoom[1]!, me.id);
        const rids = roomsIn(inOtherRoom[2]!);
        if (who && rids && rids.length > 1) {
          return (spot, spots) =>
            anyOf(
              who,
              spot,
              spots,
              (o) => !!o.room && rids.includes(o.room) && o.room !== spot.room,
            );
        }
      }
      // 6. “He was on a Terrace. The Terrace one number lower was empty.”
      const oneLower = /^the («\d+») one number lower was empty$/.exec(words);
      if (oneLower) {
        const rids = roomsIn(oneLower[1]!);
        if (rids) {
          return (spot, spots) => {
            const num = roomNumber(spot.room);
            if (num === undefined) return 'unclear';
            const lower = rids.find((id) => roomNumber(id) === num - 1);
            if (!lower) return false;
            return roomIsEmpty(lower, spots);
          };
        }
      }
      // 7. “She was in either the first or last column. The other column / The one she wasn't in was empty.”
      //    “She was in either the top or bottom row. The other row was empty.”
      if (
        /^the other (row|column) was empty$/.test(words) ||
        /^the one (?:he|she) wasn't in was empty$/.test(words)
      ) {
        const prevLow = prevSentence.toLowerCase();
        const isCol =
          words.includes('column') ||
          /\b(?:first|leftmost) or (?:the )?(?:last|rightmost) column\b/.test(prevLow);
        const isRow =
          words.includes('row') ||
          /\b(?:first|top) or (?:the )?(?:last|bottom) row\b/.test(prevLow);
        if (isCol || isRow) {
          const axis = isCol ? 'column' : 'row';
          return (spot, spots) => {
            const { grid } = grids.get(spot.gridId)!;
            const lastIdx = (axis === 'row' ? grid.rows : grid.columns) - 1;
            if (spot[axis] !== 0 && spot[axis] !== lastIdx) return false;
            const otherIdx = spot[axis] === 0 ? lastIdx : 0;
            const occ = [...spots.values()].some(
              (s) => s.gridId === spot.gridId && s[axis] === otherIdx,
            );
            return occ ? false : everybody(spots) || 'waiting';
          };
        }
      }
      // 8. “She was in the first or last column. The adjacent column was empty.”
      if (
        /^the adjacent (row|column) was empty$/.test(words) &&
        /\b(?:first|top|leftmost) or (?:the )?(?:last|bottom|rightmost)\b/i.test(prevSentence)
      ) {
        const axis = words.includes('row') ? 'row' : 'column';
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const lastIdx = (axis === 'row' ? grid.rows : grid.columns) - 1;
          if (spot[axis] !== 0 && spot[axis] !== lastIdx) return false;
          const adjIdx = spot[axis] === 0 ? 1 : lastIdx - 1;
          const occ = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && s[axis] === adjIdx,
          );
          return occ ? false : everybody(spots) || 'waiting';
        };
      }
      // 9. “Someone else (north of him) was beside the same TV/plant/tree/table.” / “A man was beside the same table.”
      const sameObj = /^(.+?) was beside the same («\d+»)$/.exec(words);
      if (sameObj) {
        const objs = objectsIn(sameObj[2]!);
        let whoPart = sameObj[1]!;
        let extraPred: Test | undefined;
        const dirInWho = new RegExp(`^(.+?) ((?:${WAY}) of (?:him|her|them))$`).exec(whoPart);
        if (dirInWho) {
          whoPart = dirInWho[1]!;
          extraPred = readDirection(dirInWho[2]!, undefined, me.id);
        }
        const who = whoIn(whoPart, me.id, me.id);
        if (objs && who && (!dirInWho || extraPred)) {
          return (spot, spots) =>
            any(
              objs.map((id) => {
                const mine = besideObject([id])(spot, spots);
                if (mine !== true) return mine;
                return anyOf(who, spot, spots, (o) =>
                  extraPred
                    ? all([extraPred(o, spots), besideObject([id])(o, spots)])
                    : besideObject([id])(o, spots),
                );
              }),
            );
        }
      }
      // 10. “He was in a bed. The other bed was in an empty row.” / “There was a cannon in his row. The other cannon was in an empty row.”
      const otherObjEmpty = /^the other («\d+») was in an empty (row|column)$/.exec(words);
      if (otherObjEmpty) {
        const objs = objectsIn(otherObjEmpty[1]!);
        const axis = otherObjEmpty[2] as 'row' | 'column';
        if (objs && objs.length >= 2) {
          const prevLow = prevSentence.toLowerCase();
          const byLine = /\bin (?:his|her|their) (?:row|column)\b/.test(prevLow);
          return (spot, spots) => {
            const othersObjs = objs.filter((id) => {
              const { gridId, squares } = objects.get(id)!;
              if (gridId !== spot.gridId) return true;
              return byLine
                ? !squares.some((sq) => parseSquare(sq)[axis] === spot[axis])
                : !squares.includes(spot.square);
            });
            if (!othersObjs.length) return false;
            return any(
              othersObjs.map((id) => {
                const { gridId, squares } = objects.get(id)!;
                const lines = new Set(squares.map((sq) => parseSquare(sq)[axis]));
                const occ = [...spots.values()].some(
                  (s) => s.gridId === gridId && lines.has(s[axis]),
                );
                return occ ? false : everybody(spots) || 'waiting';
              }),
            );
          };
        }
      }
      // 11. “There was a catapult in his row. He was not beside it.” / “There was a carpet in her area. No one was on it.”
      if (/^(?:he|she) was not beside it$/.test(words) || /^no one was on it$/.test(words)) {
        const savedNames = names;
        const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
        const prevObjMatch =
          /^there was (?:a|an) («\d+») (?:somewhere )?in (?:his|her|their) (row|column|room|area)$/.exec(
            prevWords,
          );
        const prevObjs = prevObjMatch ? objectsIn(prevObjMatch[1]!) : undefined;
        names = savedNames;
        if (prevObjs && prevObjMatch) {
          const scope = prevObjMatch[2]!;
          if (/^no one was on it$/.test(words)) {
            return (spot, spots) => {
              const { roomOf } = grids.get(spot.gridId)!;
              const scoped = prevObjs.filter((id) => {
                const { gridId, squares } = objects.get(id)!;
                if (gridId !== spot.gridId) return false;
                return scope === 'row' || scope === 'column'
                  ? squares.some((sq) => parseSquare(sq)[scope] === spot[scope])
                  : squares.some((sq) => roomOf.get(sq) === spot.room);
              });
              if (!scoped.length) return false;
              const check = onObject(scoped);
              const hits = [...spots.values()].map((s) => check(s, spots));
              if (hits.includes(true)) return false;
              return everybody(spots) || 'waiting';
            };
          }
          return (spot, spots) => not(besideObject(prevObjs)(spot, spots));
        }
      }
      // 12. Pronoun referring to a person named in `prevSentence`:
      //     “She was with Gogg. She was south of him.” / “She was north of Hope. They were in the same room.”
      //     “She was alone with a man. Both were sitting in a chair.” / “She was on a Sidewalk with someone. They were both beside a lamppost.”
      //     “He was with Denise. Both were not beside a tree or cactus.”
      //     “There was a woman one row north of him. She was on a ship.”
      if (/^(?:both|they) were (?:both )?/.test(words)) {
        const body = words.replace(/^(?:both|they) were (?:both )?/, '');
        const neg = /^not (.+)$/.exec(body);
        const savedNames = names;
        const pred = neg ? readPhrase(neg[1]!) : readPhrase(body);
        const finalPred: Test | undefined = pred && (neg ? (s, sp) => not(pred(s, sp)) : pred);
        const isSameRoom = /^in the same (?:room|area)$/.test(body);
        const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
        const prevNamed = [...prevWords.matchAll(/«(\d+)»/g)]
          .map((m) => names[Number(m[1]!)])
          .filter(
            (seg): seg is ClueSegment =>
              !!seg && seg.people.length === 1 && !seg.rooms.length && !seg.objects.length,
          );
        const prevRoomMate = /\b(?:alone )?with (a man|a woman|someone|somebody)\b/.exec(prevWords);
        names = savedNames;
        if (prevNamed.length === 1) {
          const otherId = prevNamed[0]!.people[0]!;
          if (isSameRoom) {
            return (spot, spots) => {
              const o = spots.get(otherId);
              return !o ? 'waiting' : !spot.room || !o.room ? 'unclear' : sameRoom(spot, o);
            };
          }
          if (finalPred) {
            return (spot, spots) => {
              const o = spots.get(otherId);
              if (!o) return 'waiting';
              return all([finalPred(spot, spots), finalPred(o, spots)]);
            };
          }
        }
        if (prevRoomMate && finalPred) {
          const mateWho = whoIn(prevRoomMate[1]!, me.id);
          if (mateWho) {
            return (spot, spots) =>
              all([
                finalPred(spot, spots),
                !spot.room
                  ? 'unclear'
                  : anyOf(mateWho, spot, spots, (o) =>
                      all([sameRoom(spot, o), finalPred(o, spots)]),
                    ),
              ]);
          }
        }
      }
      // “She was with Gogg. She was south of him.” / “He was alone with Iliana. He was north of her.”
      const dirRefPrev = /^(?:he|she) was (.+? of) (him|her)$/.exec(words);
      if (dirRefPrev) {
        const savedNames = names;
        const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
        const prevNamed = [...prevWords.matchAll(/«(\d+)»/g)]
          .map((m) => names[Number(m[1]!)])
          .filter(
            (seg): seg is ClueSegment =>
              !!seg && seg.people.length === 1 && !seg.rooms.length && !seg.objects.length,
          );
        names = savedNames;
        if (prevNamed.length === 1) {
          const targetId = prevNamed[0]!.people[0]!;
          const targetPerson = people.find((p) => p.id === targetId);
          if (targetPerson) {
            const fake = readSentence(
              sentence.replace(/\b(him|her)\b(?=[.!]?$)/i, targetPerson.name),
              me,
            );
            if (fake) return fake;
          }
        }
      }
      // “There was a woman one row north of him. She was on a ship.”
      if (
        (leadPronoun === 'she' && myGender === 'man') ||
        (leadPronoun === 'he' && myGender === 'woman')
      ) {
        const body = words.replace(/^(?:he|she) (?:was|is) /, '');
        const pred = readPhrase(body);
        if (pred) {
          const savedNames = names;
          const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
          const prevThere = /^there was (a (?:man|woman)) (.+)$/.exec(prevWords);
          const prevWho = prevThere && whoIn(prevThere[1]!, me.id, me.id);
          const prevPred = prevThere && readPhrase(prevThere[2]!, undefined, me.id);
          names = savedNames;
          if (prevWho && prevPred) {
            return (spot, spots) =>
              anyOf(prevWho, spot, spots, (o) => all([prevPred(o, spots), pred(o, spots)]));
          }
        }
      }
    }
    // “There was a woman one row north of him. She was on a ship.” — “She” is not him.
    if (
      (leadPronoun === 'she' && myGender === 'man') ||
      (leadPronoun === 'he' && myGender === 'woman') ||
      leadPronoun === 'they'
    ) {
      return undefined;
    }
    const own =
      /^(?:(?:he|she|they|it) (?:was|is|were) |(?:his|her|their) square was )?(not )?(.+)$/.exec(
        words,
      )!;
    const test = readPhrase(own[2]!, me.id);
    if (test) {
      if (!own[1]) return test;
      // “Not in the Kitchen, beside a table” can be meant in two ways.
      const isList = / or /.test(own[2]!) || !/, | and |» (?:in|on|with) /.test(own[2]!);
      return isList ? (spot, spots) => not(test(spot, spots)) : undefined;
    }
    // “There was an empty Cell beside his.”
    const emptyAdjRoom = /^there was an empty («\d+») beside (?:his|her|their)s?$/.exec(words);
    if (emptyAdjRoom) {
      const fam = roomsIn(emptyAdjRoom[1]!);
      if (fam) {
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const adj = adjRoomsOfRoom(spot.gridId, spot.room).filter((r) => fam.includes(r));
          if (!adj.length) return false;
          return any(adj.map((r) => roomIsEmpty(r, spots)));
        };
      }
    }
    // “The room directly south of his was occupied.” / “The area directly north of him was empty.”
    const dirAdjRoom =
      /^the (?:room|area) directly (north|south|east|west) of (him|her|them|his|her|their) was (empty|occupied)$/.exec(
        words,
      );
    if (dirAdjRoom) {
      const way = dirAdjRoom[1] as Way;
      const byRoom = ['his', 'her', 'their'].includes(dirAdjRoom[2]!);
      const wantEmpty = dirAdjRoom[3] === 'empty';
      const dr = way === 'north' ? -1 : way === 'south' ? 1 : 0;
      const dc = way === 'west' ? -1 : way === 'east' ? 1 : 0;
      return (spot, spots) => {
        if (!spot.room) return 'unclear';
        const { grid, roomOf } = grids.get(spot.gridId)!;
        const found = new Set<string>();
        if (byRoom) {
          const sources = grid.rooms.find((r) => r.id === spot.room)?.squares ?? [];
          for (const sq of sources) {
            const { row, column } = parseSquare(sq);
            const otherRoom = roomOf.get(`${row + dr},${column + dc}`);
            if (otherRoom && otherRoom !== spot.room) found.add(otherRoom);
          }
        } else {
          // Walk in direction (dr, dc) from spot until entering another room.
          let r = spot.row + dr;
          let c = spot.column + dc;
          while (r >= 0 && r < grid.rows && c >= 0 && c < grid.columns) {
            const otherRoom = roomOf.get(`${r},${c}`);
            if (otherRoom && otherRoom !== spot.room) {
              found.add(otherRoom);
              break;
            }
            r += dr;
            c += dc;
          }
        }
        if (!found.size) return false;
        const check = wantEmpty ? roomIsEmpty : roomIsOccupied;
        return any([...found].map((r) => check(r, spots)));
      };
    }
    // “Either she or Basil was at sea; the other was on land.” / “Either he or Frek was at sea.”
    const eitherSea = /^either (?:he|she) or («\d+») was at sea(; the other was on land)?$/.exec(
      words,
    );
    if (eitherSea) {
      const who = whoIn(eitherSea[1]!, me.id);
      if (who?.exact && who.ids.length === 1) {
        const xor = !!eitherSea[2];
        return (spot, spots) => {
          const other = spots.get(who.ids[0]!);
          if (!other) return 'waiting';
          const a = atSea(spot, spots);
          const b = atSea(other, spots);
          if (a === 'unclear' || b === 'unclear') return 'unclear';
          return xor ? a !== b : any([a, b]);
        };
      }
    }
    // “He and Dalika were either both at sea or both on land.”
    const bothSea = /^(?:he|she) and («\d+») were either both at sea or both on land$/.exec(words);
    if (bothSea) {
      const who = whoIn(bothSea[1]!, me.id);
      if (who?.exact && who.ids.length === 1) {
        return (spot, spots) => {
          const other = spots.get(who.ids[0]!);
          if (!other) return 'waiting';
          const a = atSea(spot, spots);
          const b = atSea(other, spots);
          if (a === 'unclear' || b === 'unclear') return 'unclear';
          return a === b;
        };
      }
    }
    // “She and Kim were neither both inside nor both outside.”
    const xorInside = /^(?:he|she) and («\d+») were neither both inside nor both outside$/.exec(
      words,
    );
    if (xorInside) {
      const who = whoIn(xorInside[1]!, me.id);
      if (who?.exact && who.ids.length === 1) {
        return (spot, spots) => {
          const other = spots.get(who.ids[0]!);
          if (!other) return 'waiting';
          const a = isOutside(spot, spots);
          const b = isOutside(other, spots);
          if (a === 'unclear' || b === 'unclear') return 'unclear';
          return a !== b;
        };
      }
    }
    // “Either he or Betsy was on a bed.”
    const eitherWho = /^either (?:he|she) or («\d+») was (.+)$/.exec(words);
    if (eitherWho) {
      const who = whoIn(eitherWho[1]!, me.id);
      const pred = readPhrase(eitherWho[2]!);
      if (who?.exact && who.ids.length === 1 && pred) {
        return (spot, spots) => {
          const other = spots.get(who.ids[0]!);
          if (!other) return 'waiting';
          const a = pred(spot, spots);
          const b = pred(other, spots);
          return any([a, b]);
        };
      }
    }
    // “He was not in water, but he was beside water.” / “He was not beside a plant, ..., nor was he on a carpet.”
    const notBut = /^(?:he|she) was not (.+?), but (?:he|she) was (.+)$/.exec(words);
    if (notBut) {
      const a = readPhrase(notBut[1]!, me.id);
      const b = readPhrase(notBut[2]!, me.id);
      if (a && b) return (spot, spots) => all([not(a(spot, spots)), b(spot, spots)]);
    }
    const notNor = /^(?:he|she) was not (.+?), nor was (?:he|she) (.+)$/.exec(words);
    if (notNor) {
      const a = readPhrase(notNor[1]!, me.id);
      const b = readPhrase(notNor[2]!, me.id);
      if (a && b) return (spot, spots) => all([not(a(spot, spots)), not(b(spot, spots))]);
    }
    // “He was not beside a table, but someone else in his area was.” / “He was not on a horse but at least one person was.”
    const notButSomeone =
      /^(?:he|she) was not (.+?),? but (someone else in (?:his|her|their) (?:room|area)|at least one person) was$/.exec(
        words,
      );
    if (notButSomeone) {
      const pred = readAtom(notButSomeone[1]!);
      if (pred) {
        const inMyRoom = notButSomeone[2]!.includes('in ');
        return (spot, spots) => {
          const mine = not(pred(spot, spots));
          const pool = inMyRoom ? mates(spot, spots) : others(spot, spots);
          const anyOther = any(pool.map((o) => pred(o, spots)));
          const otherRes: Truth =
            anyOther === true ? true : everybody(spots) ? anyOther : 'waiting';
          return all([mine, otherRes]);
        };
      }
    }
    // “He was in a chair and so was a woman in another room.” / “He was beside a window, as was a woman.”
    const andSoWas =
      /^(?:he|she) was (.+?)(?: and so was |, as was )(.+?)( in another (?:room|area))?$/.exec(
        words,
      );
    if (andSoWas) {
      const pred = readAtom(andSoWas[1]!);
      const who = whoIn(andSoWas[2]!, me.id);
      const diffRoom = !!andSoWas[3];
      if (pred && who) {
        return (spot, spots) =>
          all([
            pred(spot, spots),
            anyOf(who, spot, spots, (o) =>
              diffRoom ? all([not(sameRoom(spot, o)), pred(o, spots)]) : pred(o, spots),
            ),
          ]);
      }
    }
    // “In total, four people were on a carpet, but he was not one of them.”
    const inTotalNotMe = new RegExp(
      `^in total, (${COUNT}) people were (.+?), but (?:he|she) was not one of them$`,
    ).exec(words);
    if (inTotalNotMe) {
      const n = numberOf(inTotalNotMe[1]!)!;
      const pred = readAtom(inTotalNotMe[2]!);
      if (pred) {
        return (spot, spots) => {
          const mine = not(pred(spot, spots));
          const truths = [...spots.values()].map((s) => pred(s, spots));
          if (truths.includes('unclear')) return 'unclear';
          const count = truths.filter((t) => t === true).length;
          const totalOk: Truth = count > n ? false : everybody(spots) ? count === n : 'waiting';
          return all([mine, totalOk]);
        };
      }
    }
    // “She was not with Igor, but their areas had the same name.”
    const notWithSameName =
      /^(?:he|she) was not with («\d+»), but their (?:rooms|areas) had the same name$/.exec(words);
    if (notWithSameName) {
      const who = whoIn(notWithSameName[1]!, me.id);
      if (who?.exact && who.ids.length === 1) {
        return (spot, spots) => {
          const o = spots.get(who.ids[0]!);
          if (!o) return 'waiting';
          if (!spot.room || !o.room) return 'unclear';
          return !sameRoom(spot, o) && roomNameOf(spot.room) === roomNameOf(o.room);
        };
      }
    }
    // “He and Amina were on different grids, in the same position.” / “He and Vincent were in the same city.”
    // “She and Claire were both in a Vineyard, but not the same one.” / “He and a woman were each on a towel.”
    // “He and the only person sitting in a chair were in the same area.”
    const meAndWho = /^(?:he|she) and (.+?) were (.+)$/.exec(words);
    if (meAndWho) {
      const who = whoIn(meAndWho[1]!, me.id);
      const rest = meAndWho[2]!;
      if (who) {
        const diffGridPos =
          /^(?:on|in) (different|the same) (?:grids?|cit(?:y|ies)|houses?|floors?|train cars?)(, in the same position)?$/.exec(
            rest,
          );
        if (diffGridPos && puzzle.grids.length > 1) {
          const wantSame = diffGridPos[1] === 'the same';
          const sameSq = !!diffGridPos[2];
          return (spot, spots) =>
            anyOf(
              who,
              spot,
              spots,
              (o) =>
                (spot.gridId === o.gridId) === wantSame &&
                (!sameSq || (spot.row === o.row && spot.column === o.column)),
            );
        }
        if (/^in the same (?:room|area)$/.test(rest)) {
          return (spot, spots) =>
            !spot.room ? 'unclear' : anyOf(who, spot, spots, (o) => sameRoom(spot, o));
        }
        const bothNotSame = /^both (?:in|on) (.+?), but not the same one$/.exec(rest);
        if (bothNotSame) {
          const rids = roomsIn(bothNotSame[1]!);
          if (rids) {
            return (spot, spots) =>
              all([
                inRoom(rids)(spot, spots),
                anyOf(who, spot, spots, (o) =>
                  all([inRoom(rids)(o, spots), not(sameRoom(spot, o))]),
                ),
              ]);
          }
        }
        const eachPred = /^(?:both|each) (.+)$/.exec(rest);
        if (eachPred) {
          const pred = readAtom(eachPred[1]!);
          if (pred) {
            return (spot, spots) =>
              all([pred(spot, spots), anyOf(who, spot, spots, (o) => pred(o, spots))]);
          }
        }
      }
    }
    // “Her floor number was higher than Eyad's.” / “His hole number is greater than Naomi's hole number.”
    const numCmp =
      /^(?:his|her|their) (floor|hole|«\d+») number (?:was|is) (higher|greater|lower|less) than («\d+»)'s(?: (?:floor|hole|«\d+») number)?$/.exec(
        words,
      );
    if (numCmp && isWord(numCmp[1]!, /^(?:floor|hole)$/i)) {
      const isFloor = isWord(numCmp[1]!, /^floor$/i);
      const higher = numCmp[2] === 'higher' || numCmp[2] === 'greater';
      const who = whoIn(numCmp[3]!, me.id);
      if (who) {
        return (spot, spots) =>
          anyOf(who, spot, spots, (o) => {
            const a = isFloor ? floorNumber(spot.gridId) : roomNumber(spot.room);
            const b = isFloor ? floorNumber(o.gridId) : roomNumber(o.room);
            if (a === undefined || b === undefined) return 'unclear';
            return higher ? a > b : a < b;
          });
      }
    }
    // “His column was not adjacent to Dillard's column.”
    const notAdjLine =
      /^(?:his|her|their) (row|column) was not adjacent to («\d+»)'s (row|column)$/.exec(words);
    if (notAdjLine && notAdjLine[1] === notAdjLine[3]) {
      const axis = notAdjLine[1] as 'row' | 'column';
      const who = whoIn(notAdjLine[2]!, me.id);
      if (who) {
        return (spot, spots) =>
          anyOf(who, spot, spots, (o) =>
            spot.gridId !== o.gridId ? 'unclear' : Math.abs(spot[axis] - o[axis]) > 1,
          );
      }
    }
    // “No one was in the same position in the other city.” / “The square at the same position in the other House was not occupied.”
    if (
      puzzle.grids.length > 1 &&
      (/^no one was in the same position in the other (?:city|house|grid|floor)$/.test(words) ||
        /^the square at the same position in the other (?:city|house|grid|floor) was not occupied$/.test(
          words,
        ))
    ) {
      return (spot, spots) => {
        const occ = [...spots.values()].some(
          (s) => s.gridId !== spot.gridId && s.row === spot.row && s.column === spot.column,
        );
        return occ ? false : everybody(spots) || 'waiting';
      };
    }
    // “At most two people were sitting in chairs in his city.”
    const countInMyGrid = new RegExp(
      `^(at most|at least|exactly) (${COUNT}) people were (.+?) in (?:his|her|their) (?:city|grid|house|floor|train car)$`,
    ).exec(words);
    if (countInMyGrid && puzzle.grids.length > 1) {
      const mode = countInMyGrid[1]!;
      const n = numberOf(countInMyGrid[2]!)!;
      const pred = readAtom(countInMyGrid[3]!);
      if (pred) {
        return (spot, spots) => {
          const inHere = [...spots.values()].filter((s) => s.gridId === spot.gridId);
          const truths = inHere.map((s) => pred(s, spots));
          if (truths.includes('unclear')) return 'unclear';
          const count = truths.filter((t) => t === true).length;
          if (mode === 'at most') return count > n ? false : everybody(spots) || 'waiting';
          if (mode === 'at least') return count >= n ? true : everybody(spots) ? false : 'waiting';
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    // “The top and bottom rows of his grid were empty.” / “The two bottom rows of her grid were empty.”
    if (/^the top and bottom rows of (?:his|her|their) grid were empty$/.test(words)) {
      return (spot, spots) => {
        const { grid } = grids.get(spot.gridId)!;
        const occ = [...spots.values()].some(
          (s) => s.gridId === spot.gridId && (s.row === 0 || s.row === grid.rows - 1),
        );
        return occ ? false : everybody(spots) || 'waiting';
      };
    }
    const twoBottom = /^the two (top|bottom) rows of (?:his|her|their) grid were empty$/.exec(
      words,
    );
    if (twoBottom) {
      return (spot, spots) => {
        const { grid } = grids.get(spot.gridId)!;
        const rows = twoBottom[1] === 'top' ? [0, 1] : [grid.rows - 2, grid.rows - 1];
        const occ = [...spots.values()].some(
          (s) => s.gridId === spot.gridId && rows.includes(s.row),
        );
        return occ ? false : everybody(spots) || 'waiting';
      };
    }
    // “To her west, the next two columns were empty.”
    const nextNEmpty = new RegExp(
      `^to (?:his|her|their) (${WAY}), the next (${COUNT}) (rows?|columns?) were empty$`,
    ).exec(words);
    if (nextNEmpty) {
      const way = nextNEmpty[1] as Way;
      const n = numberOf(nextNEmpty[2]!)!;
      const axis = nextNEmpty[3]!.startsWith('row') ? 'row' : 'column';
      if ((axis === 'row') === (way === 'north' || way === 'south')) {
        const step = way === 'north' || way === 'west' ? -1 : 1;
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const size = axis === 'row' ? grid.rows : grid.columns;
          const targets: number[] = [];
          for (let k = 1; k <= n; k++) {
            const t = spot[axis] + step * k;
            if (t < 0 || t >= size) return false;
            targets.push(t);
          }
          const occ = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && targets.includes(s[axis]),
          );
          return occ ? false : everybody(spots) || 'waiting';
        };
      }
    }
    // “Everyone else (on the plane) was sitting in a chair (, including Vincent / (including the victim)).”
    const everyoneElse =
      /^everyone else(?: on the plane)? was (.+?)(?:, including .+| \(including .+\))?$/.exec(
        words,
      );
    if (everyoneElse) {
      const pred = readAtom(everyoneElse[1]!);
      if (pred) {
        return (spot, spots) => {
          const truths = others(spot, spots).map((o) => pred(o, spots));
          if (truths.includes(false)) return false;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) ? all(truths) : 'waiting';
        };
      }
    }
    // “There was a monkey on his square.” / “There was a framed painting on his square.”
    const onMySquare = /^there was (?:a|an) (.+?) on (?:his|her|their) square$/.exec(words);
    if (onMySquare) {
      const objs = objectsIn(onMySquare[1]!);
      if (objs) return onObject(objs);
    }
    // “There was a bear in his column, exactly 4 rows north of him.” / “There was a windmill exactly one row south of her and in the same column.”
    const objAtOffset = new RegExp(
      `^there was (?:a|an) (.+?) (?:in (?:his|her|their) (row|column), )?(?:exactly )?(${COUNT}) (rows?|columns?) (${WAY}) of (?:him|her|them)(?: and in the same (row|column))?$`,
    ).exec(words);
    if (objAtOffset) {
      const objs = objectsIn(objAtOffset[1]!);
      const lineAxis = (objAtOffset[2] ?? objAtOffset[6]) as 'row' | 'column' | undefined;
      const n = numberOf(objAtOffset[3]!)!;
      const way = objAtOffset[5] as Way;
      if (objs && objAtOffset[4]!.startsWith('row') === (way === 'north' || way === 'south')) {
        // Object is `n` rows/cols `way` of me -> me is `n` rows/cols opposite of object.
        const opp: Record<Way, Way> = {
          north: 'south',
          south: 'north',
          east: 'west',
          west: 'east',
        };
        return (spot) =>
          objs.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== spot.gridId) return false;
            return squares.some((sq) => {
              const c = parseSquare(sq);
              if (lineAxis && c[lineAxis] !== spot[lineAxis]) return false;
              return distance(opp[way], spot, { ...spot, row: c.row, column: c.column }) === n;
            });
          });
      }
    }
    // “There was a tree directly to her left and another tree directly to her right.”
    const leftAndRight =
      /^there was (?:a|an) («\d+») directly to (?:his|her|their) left and another («\d+») directly to (?:his|her|their) right$/.exec(
        words,
      );
    if (leftAndRight) {
      const leftObjs = objectsIn(leftAndRight[1]!);
      const rightObjs = objectsIn(leftAndRight[2]!);
      if (leftObjs && rightObjs) {
        const hasAt =
          (objs: string[], dc: number): Test =>
          (spot) =>
            objs.some((id) => {
              const { gridId, squares } = objects.get(id)!;
              const target = `${spot.row},${spot.column + dc}`;
              return gridId === spot.gridId && squares.includes(target);
            });
        return (spot, spots) =>
          all([hasAt(leftObjs, -1)(spot, spots), hasAt(rightObjs, 1)(spot, spots)]);
      }
    }
    // “There was a shelf somewhere in his row, and another shelf in his column.”
    const rowAndColObj =
      /^there was (?:a|an) («\d+») (?:somewhere )?in (?:his|her|their) row, and another («\d+») (?:somewhere )?in (?:his|her|their) column$/.exec(
        words,
      );
    if (rowAndColObj) {
      const rowObjs = objectsIn(rowAndColObj[1]!);
      const colObjs = objectsIn(rowAndColObj[2]!);
      if (rowObjs && colObjs) {
        return (spot) => {
          const hasIn = (objs: string[], axis: 'row' | 'column') =>
            objs.some((id) => {
              const { gridId, squares } = objects.get(id)!;
              return (
                gridId === spot.gridId && squares.some((sq) => parseSquare(sq)[axis] === spot[axis])
              );
            });
          return hasIn(rowObjs, 'row') && hasIn(colObjs, 'column');
        };
      }
    }
    // “A barrel was in his column somewhere.”
    const objSomewhere = /^(?:a|an) («\d+») was in (?:his|her|their) (row|column) somewhere$/.exec(
      words,
    );
    if (objSomewhere) {
      const objs = objectsIn(objSomewhere[1]!);
      const axis = objSomewhere[2] as 'row' | 'column';
      if (objs) {
        return (spot) =>
          objs.some((id) => {
            const { gridId, squares } = objects.get(id)!;
            return (
              gridId === spot.gridId && squares.some((sq) => parseSquare(sq)[axis] === spot[axis])
            );
          });
      }
    }
    // “All other columns with a barrel were empty.”
    const allOtherObjLines = /^all other (row|column)s with (?:a|an) («\d+») were empty$/.exec(
      words,
    );
    if (allOtherObjLines) {
      const axis = allOtherObjLines[1] as 'row' | 'column';
      const objs = objectsIn(allOtherObjLines[2]!);
      if (objs) {
        return (spot, spots) => {
          const objLines = new Set<number>();
          for (const id of objs) {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== spot.gridId) continue;
            for (const sq of squares) objLines.add(parseSquare(sq)[axis]);
          }
          objLines.delete(spot[axis]);
          const occ = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && objLines.has(s[axis]),
          );
          return occ ? false : everybody(spots) || 'waiting';
        };
      }
    }
    // “No one was beside the crate in his area.”
    const noOneBesideInMyArea =
      /^no one was beside (?:the|a|an) («\d+») in (?:his|her|their) (?:room|area)$/.exec(words);
    if (noOneBesideInMyArea) {
      const objs = objectsIn(noOneBesideInMyArea[1]!);
      if (objs) {
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const { roomOf } = grids.get(spot.gridId)!;
          const inMyRoom = objs.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            return gridId === spot.gridId && squares.some((sq) => roomOf.get(sq) === spot.room);
          });
          if (!inMyRoom.length) return false;
          const check = besideObject(inMyRoom);
          const hits = [spot, ...mates(spot, spots)].map((s) => check(s, spots));
          if (hits.includes(true)) return false;
          if (hits.includes('unclear')) return 'unclear';
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “In his room, he was the person standing farthest east.”
    const farthest = new RegExp(
      `^in (?:his|her|their) (?:room|area), (?:he|she) was the person (?:standing )?farthest (${WAY})$`,
    ).exec(words);
    if (farthest) {
      const way = farthest[1] as Way;
      return (spot, spots) => {
        if (!spot.room) return 'unclear';
        const beaten = mates(spot, spots).some((o) => distance(way, spot, o) <= 0);
        if (beaten) return false;
        return everybody(spots) || 'waiting';
      };
    }
    // “In her area, someone was northwest of her.” / “In his hole, there was a woman in a cart.”
    const inMyRoomSomeone =
      /^in (?:his|her|their) (room|area|hole|«\d+»), (?:there was )?(.+)$/.exec(words);
    if (inMyRoomSomeone && isWord(inMyRoomSomeone[1]!, /^(?:room|area|hole)$/i)) {
      const rest = inMyRoomSomeone[2]!;
      const wasMatch = /^(.+?) was (.+)$/.exec(rest);
      if (wasMatch) {
        const who = whoIn(wasMatch[1]!, me.id, me.id);
        const pred = readPhrase(wasMatch[2]!, undefined, me.id);
        if (who && pred) {
          return (spot, spots) =>
            !spot.room
              ? 'unclear'
              : anyOf(who, spot, spots, (o) => all([sameRoom(spot, o), pred(o, spots)]));
        }
      } else {
        const who = whoIn(rest, me.id, me.id);
        if (who) {
          return (spot, spots) =>
            !spot.room ? 'unclear' : anyOf(who, spot, spots, (o) => sameRoom(spot, o));
        }
      }
    }
    // “Exactly two people were south of her.”
    const countDirOfMe = new RegExp(
      `^(exactly|at least|at most) (${COUNT}) people were (${WAY}) of (?:him|her|them)$`,
    ).exec(words);
    if (countDirOfMe) {
      const mode = countDirOfMe[1]!;
      const n = numberOf(countDirOfMe[2]!)!;
      const way = countDirOfMe[3] as Way;
      return (spot, spots) => {
        const matches = others(spot, spots).filter(
          (o) => o.gridId === spot.gridId && distance(way, o, spot) > 0,
        ).length;
        if (mode === 'at most') return matches > n ? false : everybody(spots) || 'waiting';
        if (mode === 'at least') return matches >= n ? true : everybody(spots) ? false : 'waiting';
        return matches > n ? false : everybody(spots) ? matches === n : 'waiting';
      };
    }
    // “There were nobles one row north of her and one row south of her.”
    const twoDirGroup =
      /^there were («\d+») (.+? of (?:him|her|them)) and (.+? of (?:him|her|them))$/.exec(words);
    if (twoDirGroup) {
      const who = whoIn(`a ${twoDirGroup[1]!}`, me.id, me.id);
      const d1 = readDirection(twoDirGroup[2]!, undefined, me.id);
      const d2 = readDirection(twoDirGroup[3]!, undefined, me.id);
      if (who && d1 && d2) {
        return (spot, spots) =>
          all([
            anyOf(who, spot, spots, (o) => d1(o, spots)),
            anyOf(who, spot, spots, (o) => d2(o, spots)),
          ]);
      }
    }
    // “There were two men in her room who were beside a shelf.”
    const countWhoInRoom = new RegExp(
      `^there were (${COUNT}) (men|women|people|suspects) in (?:his|her|their) (?:room|area) who were (.+)$`,
    ).exec(words);
    if (countWhoInRoom) {
      const n = numberOf(countWhoInRoom[1]!)!;
      const fits = kindFilter(countWhoInRoom[2]!)!;
      const pred = readAtom(countWhoInRoom[3]!);
      if (pred && !people.some((p) => fits(p) === undefined)) {
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const peers = mates(spot, spots).filter((o) => fits(o.person));
          const truths = peers.map((o) => pred(o, spots));
          if (truths.includes('unclear')) return 'unclear';
          const count = truths.filter((t) => t === true).length;
          return count >= n ? true : everybody(spots) ? false : 'waiting';
        };
      }
    }
    // “There was another man and woman in his room.”
    if (
      /^there was (?:another|a) man and (?:a )?woman in (?:his|her|their) (?:room|area)$/.test(
        words,
      )
    ) {
      const man = whoIn('a man', me.id);
      const woman = whoIn('a woman', me.id);
      if (man && woman) {
        return (spot, spots) =>
          !spot.room
            ? 'unclear'
            : all([
                anyOf(man, spot, spots, (o) => sameRoom(spot, o)),
                anyOf(woman, spot, spots, (o) => sameRoom(spot, o)),
              ]);
      }
    }
    // “Exactly one person was in her Bedroom.”
    const exactInOwn = new RegExp(
      `^exactly (${COUNT}) (?:person|people) (?:was|were) in (?:his|her|their) («\\d+»)$`,
    ).exec(words);
    if (exactInOwn) {
      const n = numberOf(exactInOwn[1]!)!;
      const kind = named(exactInOwn[2]!)?.text;
      const ids = ownRoomsOf(me, kind);
      if (ids.length) {
        return (_spot, spots) => {
          const count = [...spots.values()].filter((s) => !!s.room && ids.includes(s.room)).length;
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    // “Someone else was beside the mammoth/statue/bear.” / “Someone was in Jail.”
    const someoneElse = /^someone else was (.+)$/.exec(words);
    if (someoneElse) {
      const pred = readAtom(someoneElse[1]!);
      if (pred) {
        return (spot, spots) => {
          const truths = others(spot, spots).map((o) => pred(o, spots));
          if (truths.includes(true)) return true;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) ? false : 'waiting';
        };
      }
    }
    const someoneGeneral = /^someone was (.+)$/.exec(words);
    if (someoneGeneral) {
      const pred = readAtom(someoneGeneral[1]!);
      if (pred) {
        return (_spot, spots) => {
          const truths = [...spots.values()].map((o) => pred(o, spots));
          if (truths.includes(true)) return true;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) ? false : 'waiting';
        };
      }
    }
    // “There was a man and a woman on the Altar.”
    const manAndWomanOn = /^there was a man and a woman ((?:in|on) .+)$/.exec(words);
    if (manAndWomanOn) {
      const pred = readAtom(manAndWomanOn[1]!);
      const man = whoIn('a man');
      const woman = whoIn('a woman');
      if (pred && man && woman) {
        return (spot, spots) =>
          all([
            anyOf(man, spot, spots, (o) => pred(o, spots)),
            anyOf(woman, spot, spots, (o) => pred(o, spots)),
          ]);
      }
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
    const leadWas = /^(.+?), (.+?) was (.+)$/.exec(words);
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
    // “No two people were in adjacent columns.” / “No women were in adjacent columns, and no men were in adjacent columns.”
    if (/^no two people were in adjacent (row|column)s$/.test(words)) {
      const axis = words.includes('row') ? 'row' : 'column';
      return (spots) => {
        const list = [...spots.values()];
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            if (
              list[i]!.gridId === list[j]!.gridId &&
              Math.abs(list[i]![axis] - list[j]![axis]) === 1
            ) {
              return false;
            }
          }
        }
        return everybody(spots) || 'waiting';
      };
    }
    if (/^no women were in adjacent columns, and no men were in adjacent columns$/.test(words)) {
      if (!people.some((p) => genderOf(p) === undefined)) {
        return (spots) => {
          const list = [...spots.values()];
          for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
              if (
                list[i]!.gridId === list[j]!.gridId &&
                genderOf(list[i]!.person) === genderOf(list[j]!.person) &&
                Math.abs(list[i]!.column - list[j]!.column) === 1
              ) {
                return false;
              }
            }
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Each camera had exactly one person beside it.” / “Every camera had at least one person beside it.”
    const eachObjBeside = new RegExp(
      `^(?:each|every) («\\d+») had (exactly|at least) (${COUNT}) (?:person|people) beside it$`,
    ).exec(words);
    if (eachObjBeside) {
      const objs = objectsIn(eachObjBeside[1]!);
      if (objs) {
        const mode = eachObjBeside[2]!;
        const n = numberOf(eachObjBeside[3]!)!;
        return (spots) =>
          all(
            objs.map((id) => {
              const check = besideObject([id]);
              const truths = [...spots.values()].map((s) => check(s, spots));
              if (truths.includes('unclear')) return 'unclear';
              const count = truths.filter((t) => t === true).length;
              return mode === 'at least'
                ? count >= n
                  ? true
                  : everybody(spots)
                    ? false
                    : 'waiting'
                : count > n
                  ? false
                  : everybody(spots)
                    ? count === n
                    : 'waiting';
            }),
          );
      }
    }
    // “Each empty row/column contains a bear/shark.”
    const emptyLineHas = /^each empty (row|column)s? contains (?:a|an) («\d+»)$/.exec(words);
    if (emptyLineHas) {
      const axis = emptyLineHas[1] as 'row' | 'column';
      const objs = objectsIn(emptyLineHas[2]!);
      if (objs && puzzle.grids.length === 1) {
        const objLines = new Set<number>();
        for (const id of objs) {
          for (const sq of objects.get(id)!.squares) objLines.add(parseSquare(sq)[axis]);
        }
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          const grid = puzzle.grids[0]!;
          const size = axis === 'row' ? grid.rows : grid.columns;
          const used = new Set([...spots.values()].map((s) => s[axis]));
          for (let i = 0; i < size; i++) {
            if (!used.has(i) && !objLines.has(i)) return false;
          }
          return true;
        };
      }
    }
    // “All the beds but one were occupied.”
    const allButOne = /^all (?:the )?(«\d+») but one were occupied$/.exec(words);
    if (allButOne) {
      const objs = objectsIn(allButOne[1]!);
      if (objs) {
        return (spots) => {
          const occ = objs.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            return [...spots.values()].some(
              (s) => s.gridId === gridId && squares.includes(s.square),
            );
          }).length;
          const want = objs.length - 1;
          return occ > want ? false : everybody(spots) ? occ === want : 'waiting';
        };
      }
    }
    // “The Moat is the only empty area.”
    const onlyEmpty = /^the («\d+») is the only empty (?:room|area)$/.exec(words);
    if (onlyEmpty) {
      const rids = roomsIn(onlyEmpty[1]!);
      if (rids && rids.length === 1) {
        const allIds = puzzle.grids.flatMap((g) => g.rooms.map((r) => r.id));
        return (spots) => {
          const targetEmpty = roomIsEmpty(rids[0]!, spots);
          if (targetEmpty === false) return false;
          if (!everybody(spots)) return 'waiting';
          const used = new Set([...spots.values()].map((s) => s.room));
          return allIds.every((id) => (id === rids[0] ? !used.has(id) : used.has(id)));
        };
      }
    }
    // “Only men can be in the King's Chamber.” / “Only women can be in the Queen's Chamber.”
    const onlyKindIn = /^only (men|women) can be in (?:the )?(«\d+»)$/.exec(words);
    if (onlyKindIn) {
      const fits = kindFilter(onlyKindIn[1]!)!;
      const rids = roomsIn(onlyKindIn[2]!);
      if (rids && !people.some((p) => fits(p) === undefined)) {
        return (spots) => {
          for (const s of spots.values()) {
            if (s.room && rids.includes(s.room) && !fits(s.person)) return false;
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Each noble was in a different area.”
    const eachDiffArea = /^each («\d+») was in a different (?:room|area)$/.exec(words);
    if (eachDiffArea) {
      const fits = kindFilter(eachDiffArea[1]!);
      if (fits) {
        const targets = people.filter((p) => fits(p));
        if (targets.length) {
          return (spots) => {
            const seen = new Set<string>();
            for (const p of targets) {
              const s = spots.get(p.id);
              if (!s?.room) continue;
              if (seen.has(s.room)) return false;
              seen.add(s.room);
            }
            return everybody(spots) || 'waiting';
          };
        }
      }
    }
    // “Each noble was directly to the left of an empty column.”
    const eachLeftEmpty = /^each («\d+») was directly to the left of an empty column$/.exec(words);
    if (eachLeftEmpty) {
      const fits = kindFilter(eachLeftEmpty[1]!);
      if (fits) {
        const targets = people.filter((p) => fits(p));
        const pred = readAtom('one column west of an empty column');
        if (targets.length && pred) {
          return (spots) =>
            all(
              targets.map((p) => {
                const s = spots.get(p.id);
                return s ? pred(s, spots) : 'waiting';
              }),
            );
        }
      }
    }
    // “There was a different number of people in each bedroom.” / “Every island had a unique number of people (0 is possible)”
    const uniquePerRoom =
      /^(?:there was a different number of people in each|every) («\d+»)(?: had a unique number of people(?: \(0 is possible\))?)?$/.exec(
        words,
      );
    if (uniquePerRoom) {
      const rids = roomsIn(uniquePerRoom[1]!);
      if (rids && rids.length > 1) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          const counts = rids.map((id) => [...spots.values()].filter((s) => s.room === id).length);
          return new Set(counts).size === counts.length;
        };
      }
    }
    // “There was exactly one person on a carpet in each room.”
    const exactPredPerRoom = new RegExp(
      `^there (?:was|were) exactly (${COUNT}) (?:person|people) (.+?) in each (?:room|area)$`,
    ).exec(words);
    if (exactPredPerRoom) {
      const n = numberOf(exactPredPerRoom[1]!)!;
      const pred = readAtom(exactPredPerRoom[2]!);
      if (pred) {
        const allIds = puzzle.grids.flatMap((g) => g.rooms.map((r) => r.id));
        return (spots) =>
          all(
            allIds.map((id) => {
              const inHere = [...spots.values()].filter((s) => s.room === id);
              const truths = inHere.map((s) => pred(s, spots));
              if (truths.includes('unclear')) return 'unclear';
              const count = truths.filter((t) => t === true).length;
              return count > n ? false : everybody(spots) ? count === n : 'waiting';
            }),
          );
      }
    }
    // “Six people were at sea, and six people were on land.”
    const seaAndLand = new RegExp(
      `^(${COUNT}) people were at sea, and (${COUNT}) people were on land$`,
    ).exec(words);
    if (seaAndLand && seaRooms.size) {
      const nSea = numberOf(seaAndLand[1]!)!;
      const nLand = numberOf(seaAndLand[2]!)!;
      return (spots) => {
        const list = [...spots.values()];
        const sCount = list.filter((s) => atSea(s, spots) === true).length;
        const lCount = list.filter((s) => atSea(s, spots) === false).length;
        if (sCount > nSea || lCount > nLand) return false;
        return everybody(spots) ? sCount === nSea && lCount === nLand : 'waiting';
      };
    }
    // “There were more men in House A than in House B.”
    const moreInGrid = /^there were more (men|women|people) in («\d+») than in («\d+»)$/.exec(
      words,
    );
    if (moreInGrid && puzzle.grids.length > 1) {
      const fits = kindFilter(moreInGrid[1]!);
      const gA = gridsIn(moreInGrid[2]!);
      const gB = gridsIn(moreInGrid[3]!);
      if (fits && gA && gB && !people.some((p) => fits(p) === undefined)) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          const cA = [...spots.values()].filter(
            (s) => fits(s.person) && gA.includes(s.gridId),
          ).length;
          const cB = [...spots.values()].filter(
            (s) => fits(s.person) && gB.includes(s.gridId),
          ).length;
          return cA > cB;
        };
      }
    }
    // “Alex, Brad, and Cora were in different rooms.”
    const listDiffRooms = /^(.+?) were in different (?:rooms|areas)$/.exec(words);
    if (listDiffRooms) {
      const parts = listDiffRooms[1]!.split(/, and |, | and /).map((p) => whoIn(p));
      if (parts.length > 1 && parts.every((w) => w?.exact && w.ids.length === 1)) {
        const ids = parts.map((w) => w!.ids[0]!);
        return (spots) => {
          const seen = new Set<string>();
          for (const id of ids) {
            const s = spots.get(id);
            if (!s?.room) continue;
            if (seen.has(s.room)) return false;
            seen.add(s.room);
          }
          return ids.every((id) => spots.has(id)) || 'waiting';
        };
      }
    }
    // “There were five people west of the River and five people east of the River.”
    const splitDirRoom = new RegExp(
      `^there were (${COUNT}) people (${WAY}) of (.+?) and (${COUNT}) people (${WAY}) of (.+)$`,
    ).exec(words);
    if (splitDirRoom) {
      const n1 = numberOf(splitDirRoom[1]!)!;
      const p1 = readAtom(`${splitDirRoom[2]} of ${splitDirRoom[3]}`);
      const n2 = numberOf(splitDirRoom[4]!)!;
      const p2 = readAtom(`${splitDirRoom[5]} of ${splitDirRoom[6]}`);
      if (p1 && p2) {
        return (spots) => {
          const c1 = [...spots.values()].filter((s) => p1(s, spots) === true).length;
          const c2 = [...spots.values()].filter((s) => p2(s, spots) === true).length;
          if (c1 > n1 || c2 > n2) return false;
          return everybody(spots) ? c1 === n1 && c2 === n2 : 'waiting';
        };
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
      .split(/(?<!\bSt\.)(?<=[.!?])\s+(?=[“"(\p{Lu}])/u)
      .map((sentence) => sentence.trim())
      .filter(Boolean);
  const sentences: Sentence[] = [];
  const isOpen = [...puzzle.generalClues, ...puzzle.specialRules].some((t) => TO_FIND_OUT.test(t));
  for (const person of people) {
    const parts = split(person.clue);
    let prev: string | undefined;
    for (const text of parts) {
      if (/^the victim\.?$/i.test(text)) continue;
      const test = readSentence(text, person, prev);
      prev = text;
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
