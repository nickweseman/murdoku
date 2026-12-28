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
  /** Other rooms bordering `spot`'s square across a wall edge. */
  const roomsTouching = ({ gridId, square, room }: Spot): string[] => {
    const { onBoard, roomOf } = grids.get(gridId)!;
    const found = new Set<string>();
    for (const { square: other } of neighbors(square, onBoard)) {
      const otherRoom = other ? roomOf.get(other) : undefined;
      if (otherRoom && otherRoom !== room) found.add(otherRoom);
    }
    return [...found];
  };
  /** For each room id, the other rooms sharing a wall edge with it. */
  const adjacentRooms = new Map<string, Set<string>>();
  /** For each room id and compass side, the other rooms directly on that side of it. */
  const roomsBySide = new Map<string, Record<Way, Set<string>>>();
  const SIDE_TO_WAY: Record<string, Way> = {
    top: 'north',
    bottom: 'south',
    left: 'west',
    right: 'east',
  };
  for (const { grid, onBoard, roomOf } of grids.values()) {
    for (const room of grid.rooms) {
      const adj = new Set<string>();
      const bySide: Record<Way, Set<string>> = {
        north: new Set(),
        south: new Set(),
        east: new Set(),
        west: new Set(),
      };
      for (const square of room.squares) {
        for (const { side, square: other } of neighbors(square, onBoard)) {
          const otherRoom = other ? roomOf.get(other) : undefined;
          if (otherRoom && otherRoom !== room.id) {
            adj.add(otherRoom);
            bySide[SIDE_TO_WAY[side]!].add(otherRoom);
          }
        }
      }
      adjacentRooms.set(room.id, adj);
      roomsBySide.set(room.id, bySide);
    }
  }
  const roomIsEmpty = (roomId: string, spots: Spots): Truth => {
    const occupied = [...spots.values()].some((s) => s.room === roomId);
    return occupied ? false : everybody(spots) || 'waiting';
  };

  // --- The words of a clue, with every name replaced by its number between marks ---------------

  const allRooms = puzzle.grids.flatMap((grid) => grid.rooms);
  const roomNames = new Set(allRooms.map((room) => room.name));
  const objectWords = new Set(
    puzzle.grids.flatMap((grid) => grid.objects.map((o) => o.type.toLowerCase())),
  );
  // Implicit room families from repeated naming patterns (e.g. "Tent 1..4", "Car (West/East)", "Annie's/Ben's Bedroom").
  const roomFamilies = new Map<string, string[]>();
  {
    const addFamily = (key: string, id: string) => {
      const k = key.toLowerCase().trim();
      if (k.length < 2) return;
      const list = roomFamilies.get(k) ?? [];
      if (!list.includes(id)) list.push(id);
      roomFamilies.set(k, list);
    };
    const GENERIC_TAIL = new Set([
      'room',
      'area',
      'hall',
      'floor',
      'square',
      'corner',
      'center',
      'level',
      'side',
      'end',
      'part',
      'section',
      'wing',
      'zone',
      'lot',
      'ground',
      'field',
      'court',
      'yard',
      'street',
      'road',
      'camp',
      'ridge',
    ]);
    for (const room of allRooms) {
      const name = room.name.trim();
      const numbered = /^(.+?)\s+(?:[A-Z]|\d{1,2}|\((?:North|South|East|West|M|W)\))$/.exec(name);
      if (numbered) addFamily(numbered[1]!, room.id);
      const poss = /^.+?[’']s\s+(.+)$/.exec(name);
      if (poss) addFamily(poss[1]!, room.id);
      const tail = /^.+?\s+(\p{Lu}\p{L}+)$/u.exec(name);
      if (tail && !GENERIC_TAIL.has(tail[1]!.toLowerCase())) addFamily(tail[1]!, room.id);
    }
    for (const [k, ids] of [...roomFamilies]) {
      if (ids.length < 2 || allRooms.some((r) => r.name.toLowerCase() === k)) {
        roomFamilies.delete(k);
      }
    }
  }
  const familyKeys = [...roomFamilies.keys()].sort((a, b) => b.length - a.length);
  const familyEntry = (word: string, isCapital: boolean): string[] | undefined => {
    const low = word.toLowerCase();
    const forms = [low];
    if (low.endsWith('ies')) forms.push(`${low.slice(0, -3)}y`);
    if (low.endsWith('es')) forms.push(low.slice(0, -2));
    if (low.endsWith('s')) forms.push(low.slice(0, -1));
    for (const key of forms) {
      const ids = roomFamilies.get(key);
      if (!ids) continue;
      // Words that are also common terms or object names need a capital letter to mean the room family.
      const needsCapital =
        ['room', 'area', 'car', 'tent', 'house', 'boat', 'bridge', 'shop', 'store'].includes(key) ||
        objectWords.has(key);
      if (!needsCapital || isCapital) return ids;
    }
    return undefined;
  };

  /** Expands “Room 1, 2, or 3”, “West or East Cave”, and “Al’s or Beth’s Dining Room” when every name is a real room. */
  const expandRooms = (text: string): string => {
    let out = text
      .replace(
        /\b(\p{Lu}\p{L}*(?: \p{Lu}\p{L}*)*) ([A-Z]|\d{1,2})((?:, (?:[A-Z]|\d{1,2}))*),? or ([A-Z]|\d{1,2})\b/gu,
        (whole, prefix: string, first: string, mid: string, last: string) => {
          const tags = [first, ...mid.split(', ').filter(Boolean), last];
          const names = tags.map((tag) => `${prefix} ${tag}`);
          return names.every((name) => roomNames.has(name))
            ? names.length === 2
              ? `${names[0]} or ${names[1]}`
              : `${names.slice(0, -1).join(', ')}, or ${names.at(-1)}`
            : whole;
        },
      )
      .replace(/\b(\p{Lu}\p{L}+) or (\p{Lu}\p{L}+) (\p{Lu}\p{L}+)\b/gu, (whole, a, b, suffix) =>
        roomNames.has(`${a} ${suffix}`) && roomNames.has(`${b} ${suffix}`)
          ? `${a} ${suffix} or ${b} ${suffix}`
          : whole,
      )
      .replace(
        /\b(\p{Lu}\p{L}*[’']s) or (\p{Lu}\p{L}*[’']s) (\p{Lu}\p{L}*(?: \p{Lu}\p{L}*)*)\b/gu,
        (whole, a, b, suffix) =>
          roomNames.has(`${a} ${suffix}`) && roomNames.has(`${b} ${suffix}`)
            ? `${a} ${suffix} or ${b} ${suffix}`
            : whole,
      );
    if (roomNames.has('Restroom (M)')) out = out.replace(/\bMen[’']s Restroom\b/g, 'Restroom (M)');
    if (roomNames.has('Restroom (W)'))
      out = out.replace(/\bWomen[’']s Restroom\b/g, 'Restroom (W)');
    return out;
  };

  let names: ClueSegment[] = [];
  const familyRegex = familyKeys.length
    ? new RegExp(
        `\\b(${familyKeys
          .map((k) => {
            const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return k.endsWith('y') ? `(?:${esc}|${esc.slice(0, -1)}ies)` : `${esc}(?:e?s)?`;
          })
          .join('|')})\\b`,
        'giu',
      )
    : undefined;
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
    const raw = clueSegments(puzzle, guarded)
      .map((segment) => {
        const { rooms, objects: things, people: named, grids: boards, term, line } = segment;
        if (line) return `<${line.kind} ${line.number}>`;
        const isCapital = /^\p{Lu}/u.test(segment.text);
        if (boards.length && !rooms.length && !things.length && !named.length) {
          names.push(segment);
          return `«${names.length - 1}»`;
        }
        // Capitalized room-family word (e.g. "Rooms", "Car") overrides a generic term/object.
        if (isCapital && !rooms.length && !named.length && !boards.length) {
          const fam = familyEntry(segment.text, true);
          if (fam) {
            names.push({ ...segment, rooms: fam });
            return `«${names.length - 1}»`;
          }
        }
        // “Window” and “row” keep their usual meaning, also when an object has that name.
        if (term && !(isCapital && rooms.length)) return segment.text.toLowerCase();
        if (!rooms.length && !things.length && !named.length && !boards.length) {
          if (!familyRegex) return segment.text.toLowerCase();
          return segment.text
            .replace(familyRegex, (match) => {
              const fam = familyEntry(match, /^\p{Lu}/u.test(match));
              if (!fam) return match.toLowerCase();
              names.push({ text: match, rooms: fam, objects: [], people: [], grids: [] });
              return `«${names.length - 1}»`;
            })
            .toLowerCase();
        }
        names.push(segment);
        return `«${names.length - 1}»`;
      })
      .join('')
      .replace(/ 0(row|column)\b/g, ' $1')
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    // Collapse "<Room> <RoomType>" such as "Zero a Oito Kiosk" where the second segment is a room superset.
    return raw.replace(/«(\d+)» «(\d+)»/g, (whole, a: string, b: string) => {
      const sa = names[Number(a)]!;
      const sb = names[Number(b)]!;
      if (
        sa.rooms.length > 0 &&
        sb.rooms.length > sa.rooms.length &&
        !sa.people.length &&
        !sb.people.length &&
        sa.rooms.every((id) => sb.rooms.includes(id))
      ) {
        return `«${a}»`;
      }
      return whole;
    });
  };
  const NAME = new RegExp(
    `^(?:(?:the|a|an|some|any|another|either|either of the|(?:one|any) of the(?: (${COUNT}))?) )?«(\\d+)»$`,
  );
  const named = (words: string): ClueSegment | undefined => {
    const clean = words.replace(
      /(?<=») (?:rooms?|areas?|sections?|squares?|racks?|tiles?|aisles?)$/,
      '',
    );
    const m = NAME.exec(clean);
    if (!m) return undefined;
    const seg = names[Number(m[2])];
    if (!seg) return undefined;
    if (m[1]) {
      const expected = numberOf(m[1]);
      if (
        expected !== undefined &&
        seg.rooms.length !== expected &&
        seg.grids.length !== expected
      ) {
        return undefined;
      }
    }
    return seg;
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
      if (
        found.rooms.length ||
        found.objects.length ||
        found.grids.length ||
        !found.people.length
      ) {
        return undefined;
      }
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
    const counts = kindFilter(kind);
    if (!counts || people.some((person) => counts(person) === undefined)) return undefined;
    // “the only person beside a pumpkin in her room”
    const ownScope = /^(.+?) in (?:his|her|their) (?:room|area)$/.exec(body);
    if (ownScope) {
      const neg = /^not (.+)$/.exec(ownScope[1]!);
      const raw = readAtom(neg ? neg[1]! : ownScope[1]!);
      const test: Test | undefined = raw && (neg ? (spot, spots) => not(raw(spot, spots)) : raw);
      if (!test) return undefined;
      return (me, spots) =>
        !me.room
          ? 'unclear'
          : all([
              test(me, spots),
              !!counts(me.person),
              not(
                any(
                  mates(me, spots)
                    .filter((o) => counts(o.person))
                    .map((o) => test(o, spots)),
                ),
              ),
              everybody(spots) || 'waiting',
            ]);
    }
    let cleanBody = body;
    if (
      / in (?:either|the) house$/.test(cleanBody) &&
      (puzzle.grids.length === 1 || puzzle.grids.every((g) => /\bhouse\b/i.test(g.name)))
    ) {
      cleanBody = cleanBody.replace(/ in (?:either|the) house$/, '');
    }
    const neg = /^not (.+)$/.exec(cleanBody);
    const core = neg ? neg[1]! : cleanBody;
    let raw = readAtom(core);
    // “the only person sitting in a chair in any Sauna”
    if (!raw && !neg) {
      const scopedRoom = /^(.+?) (in (?:any |either |a |an |the )?«\d+»)$/.exec(core);
      if (scopedRoom) {
        const a = readAtom(scopedRoom[1]!);
        const r = roomsIn(scopedRoom[2]!.slice(3));
        if (a && r) raw = (spot, spots) => all([a(spot, spots), inRoom(r)(spot, spots)]);
      }
    }
    const test: Test | undefined = raw && (neg ? (spot, spots) => not(raw(spot, spots)) : raw);
    if (!test) return undefined;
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
    // “someone sitting in a chair”, “someone on a carpet”, “a man inside a car”, “someone one row north of her”
    const part = new RegExp(
      `^(.+?) ((?:(?:sitting|standing|lying) (?:on|in|inside)|on|in|inside|beside|next to|in front of|(?:exactly )?(?:${COUNT}) (?:rows?|columns?) (?:${WAY}|above|below|to the left|to the right)|(?:north|south)? ?(?:east|west)|north|south) .+)$`,
    ).exec(words);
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
  const beltCrossWall = [...puzzle.generalClues, ...puzzle.specialRules].some((t) =>
    /adjacent to a plate on the belt is considered to be beside/i.test(t),
  );
  const beltRoomIds = new Set(
    allRooms.filter((r) => /conveyor belt/i.test(r.name)).map((r) => r.id),
  );
  const ownRoomsOf = (personId: string): string[] => {
    const person = people.find((p) => p.id === personId);
    if (!person?.name) return [];
    const prefix = `${person.name.toLowerCase()}'s `;
    return allRooms
      .filter((r) => r.name.replace(/[’`]/g, "'").toLowerCase().startsWith(prefix))
      .map((r) => r.id);
  };
  const roomById = new Map(allRooms.map((r) => [r.id, r]));
  const roomNumberOf = (roomId: string): { prefix: string; num: number } | undefined => {
    const r = roomById.get(roomId);
    const m = r && /^(.+?)\s+(\d{1,2})$/.exec(r.name.trim());
    return m ? { prefix: m[1]!.toLowerCase(), num: Number(m[2]) } : undefined;
  };
  const besideObject =
    (ids: string[]): Test =>
    (me) => {
      const near = nextTo(me);
      const { onBoard, roomOf } = grids.get(me.gridId)!;
      const ortho = beltCrossWall
        ? neighbors(me.square, onBoard)
            .map(({ square }) => square)
            .filter((sq): sq is string => !!sq)
        : near;
      // Something that fills a walled area of its own has nobody beside it in the usual sense.
      let isUnsure = ids.some((id) => closedIn.has(id));
      for (const id of ids) {
        const { gridId, squares } = objects.get(id)!;
        if (gridId !== me.gridId) continue;
        const allowed =
          beltCrossWall && squares.some((sq) => beltRoomIds.has(roomOf.get(sq) ?? ''))
            ? ortho
            : near;
        if (!squares.some((square) => allowed.includes(square))) continue;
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

  const SEAT_TYPES = new Set([
    'chair',
    'armchair',
    'deckchair',
    'bench',
    'sofa',
    'throne',
    'toilet',
    'portabletoilet',
    'horse',
    'car',
    'bluecar',
    'whitecar',
    'racecar',
    'greenracecar',
    'truck',
    'jeep',
    'bus',
    'golfcart',
    'chairlift',
  ]);
  const LIE_TYPES = new Set(['bed', 'hammock', 'towel']);
  const AMBIGUOUS_SIT_TYPES = new Set([
    'bicycle',
    'motorcycle',
    'scooter',
    'tractor',
    'carriage',
    'wagon',
    'boat',
    'rowboat',
    'motorboat',
    'yacht',
    'gondola',
    'dragonboat',
    'bathtub',
  ]);
  const isSitting: Test = (me) => {
    const { grid } = grids.get(me.gridId)!;
    const on = grid.objects.filter((o) => o.squares.includes(me.square));
    if (on.some((o) => SEAT_TYPES.has(o.type))) return true;
    if (on.some((o) => AMBIGUOUS_SIT_TYPES.has(o.type))) return 'unclear';
    return false;
  };
  const isStanding: Test = (me) => {
    const { grid } = grids.get(me.gridId)!;
    const on = grid.objects.filter((o) => o.squares.includes(me.square));
    if (on.some((o) => SEAT_TYPES.has(o.type))) return false;
    if (on.some((o) => LIE_TYPES.has(o.type) || AMBIGUOUS_SIT_TYPES.has(o.type))) return 'unclear';
    return true;
  };

  // Sea vs land rooms (pirate cases): Water/Sea rooms and Ship-typed rooms are at sea.
  const seaRoomIds = new Set(
    allRooms
      .filter((r) => /^ship$/i.test(r.type ?? '') || /^(?:water|sea)$/i.test(r.name))
      .map((r) => r.id),
  );
  const hasSeaAndLand = seaRoomIds.size > 0 && seaRoomIds.size < allRooms.length;

  // Inside vs outside rooms (e.g. "The pasture, farmyard, and garden are outside. The other rooms are inside.").
  const outsideRoomIds = new Set<string>();
  const insideRoomIds = new Set<string>();
  {
    let otherSide: 'inside' | 'outside' | undefined;
    for (const text of [...puzzle.generalClues, ...puzzle.specialRules]) {
      for (const s of text.split(/(?<=[.!?])\s+/)) {
        const w = spoken(s).replace(/[.!*]+$/, '');
        const def = /^(.+?) (?:is|are) (outside|inside)$/.exec(w);
        if (def && !/^the other rooms?$/.test(def[1]!)) {
          const parts = def[1]!.split(/, and |, | and /);
          const resolved = parts.map((p) => roomsIn(p.trim()));
          if (resolved.every((r) => r)) {
            const target = def[2] === 'outside' ? outsideRoomIds : insideRoomIds;
            for (const ids of resolved) for (const id of ids!) target.add(id);
          }
        }
        const other = /^the other (?:rooms|areas) are (inside|outside)$/.exec(w);
        if (other) otherSide = other[1] as 'inside' | 'outside';
      }
    }
    if (otherSide === 'inside' && outsideRoomIds.size > 0) {
      for (const r of allRooms) if (!outsideRoomIds.has(r.id)) insideRoomIds.add(r.id);
    } else if (otherSide === 'outside' && insideRoomIds.size > 0) {
      for (const r of allRooms) if (!insideRoomIds.has(r.id)) outsideRoomIds.add(r.id);
    } else if (!outsideRoomIds.size && !insideRoomIds.size) {
      const explicitOut = allRooms.filter((r) => /^outside$/i.test(r.name));
      if (explicitOut.length) {
        for (const r of explicitOut) outsideRoomIds.add(r.id);
        for (const r of allRooms) if (!outsideRoomIds.has(r.id)) insideRoomIds.add(r.id);
      }
    }
  }
  const hasInsideOutside = insideRoomIds.size > 0 && outsideRoomIds.size > 0;

  const dirSameGrid = [...puzzle.generalClues, ...puzzle.specialRules].some((t) =>
    /if a clue says .* then .* in the same (?:grid|city|car|floor|house)/i.test(t),
  );
  const gridFloorNumber = new Map<string, number>();
  for (const grid of puzzle.grids) {
    const m = /(\d+)(?:st|nd|rd|th)?\s+floor/i.exec(grid.name);
    if (m) gridFloorNumber.set(grid.id, Number(m[1]));
    else if (/^upper\s+floor$/i.test(grid.name)) gridFloorNumber.set(grid.id, 2);
    else if (/^lower\s+floor$/i.test(grid.name)) gridFloorNumber.set(grid.id, 1);
  }
  const hasCarGrids = puzzle.grids.length > 1 && puzzle.grids.some((g) => /\bcar\b/i.test(g.name));
  const GRID_WORD = hasCarGrids
    ? '(?:grid|city|train car|car|house|floor)'
    : '(?:grid|city|train car|house|floor)';

  const direction =
    (steps: { way: Way; count?: number }[], who: Who): Test =>
    (me, spots) =>
      anyOf(who, me, spots, (other) =>
        all(
          steps.map(({ way, count }) => {
            const run = puzzle.multiGridShading;
            const upright = way === 'north' || way === 'south';
            const runs = run === 'continuous' || run === (upright ? 'rows' : 'columns');
            if (me.gridId !== other.gridId && !runs) return dirSameGrid ? false : 'unclear';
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

  const directionOfRoom =
    (way: Way, roomIds: string[]): Test =>
    (me) => {
      if (me.room && roomIds.includes(me.room)) return false;
      const targets = roomIds
        .map((id) => roomById.get(id))
        .filter((r): r is NonNullable<typeof r> => !!r);
      const { grid } = grids.get(me.gridId)!;
      const onGrid = targets.filter((r) => grid.rooms.some((gr) => gr.id === r.id));
      if (!onGrid.length) return false;
      const coords = onGrid.flatMap((r) => r.squares.map(parseSquare));
      if (way === 'west' || way === 'east') {
        const inRow = coords.filter((c) => c.row === me.row);
        const ref = inRow.length ? inRow : coords;
        const cols = ref.map((c) => c.column);
        return way === 'west' ? me.column < Math.min(...cols) : me.column > Math.max(...cols);
      }
      const inCol = coords.filter((c) => c.column === me.column);
      const ref = inCol.length ? inCol : coords;
      const rows = ref.map((c) => c.row);
      return way === 'north' ? me.row < Math.min(...rows) : me.row > Math.max(...rows);
    };

  const readDirection = (words: string, selfId?: string, ownerId?: string): Test | undefined => {
    const clean = words.replace(/^in the square located /, '');
    // “northwest of everyone else in that area”
    const everyoneInArea =
      /^(north|south|east|west|northeast|northwest|southeast|southwest) of everyone else in (?:that|his|her|their) (?:room|area)$/.exec(
        clean,
      );
    if (everyoneInArea) {
      const w = everyoneInArea[1]!;
      const ways: Way[] = w.length > 5 ? [w.slice(0, 5) as Way, w.slice(5) as Way] : [w as Way];
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const roomMates = mates(me, spots);
        if (roomMates.some((o) => ways.some((way) => distance(way, me, o) <= 0))) return false;
        return everybody(spots) || 'waiting';
      };
    }
    // “higher on the mountain than every other man/woman”
    const higherMtn = /^higher on the mountain than every other (man|woman|person)$/.exec(clean);
    if (higherMtn) {
      const fits = kindFilter(higherMtn[1]!);
      if (fits && !people.some((p) => fits(p) === undefined)) {
        return (me, spots) => {
          const peers = others(me, spots).filter((o) => fits(o.person));
          if (peers.some((o) => o.gridId === me.gridId && o.row <= me.row)) return false;
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “north of every knight and every other noble”
    const everyTwo = new RegExp(`^(${WAY}) of (every .+?) and (every .+)$`).exec(clean);
    if (everyTwo) {
      const w1 = whoIn(everyTwo[2]!, selfId, ownerId);
      const w2 = whoIn(everyTwo[3]!, selfId, ownerId);
      if (w1 && w2) {
        const d1 = direction([{ way: everyTwo[1] as Way }], w1);
        const d2 = direction([{ way: everyTwo[1] as Way }], w2);
        return (me, spots) => all([d1(me, spots), d2(me, spots)]);
      }
    }
    // “at least five rows north of a bear and in the same column”
    const atLeastDir = new RegExp(
      `^at least (${COUNT}) (rows?|columns?) (${WAY}) of (.+?)(?: and in the same (row|column))?$`,
    ).exec(clean);
    if (atLeastDir) {
      const n = numberOf(atLeastDir[1]!)!;
      const unit = atLeastDir[2]!;
      const way = atLeastDir[3] as Way;
      const sameAxis = atLeastDir[5] as 'row' | 'column' | undefined;
      if (unit.startsWith('row') === ['north', 'south'].includes(way)) {
        const things = objectsIn(atLeastDir[4]!);
        if (things) {
          return (me) =>
            things.some((id) => {
              const { gridId, squares } = objects.get(id)!;
              if (gridId !== me.gridId) return false;
              return squares.some((sq) => {
                const c = parseSquare(sq);
                const d = distance(way, me, { ...me, row: c.row, column: c.column });
                return d >= n && (!sameAxis || c[sameAxis] === me[sameAxis]);
              });
            });
        }
        const who = whoIn(atLeastDir[4]!, selfId, ownerId);
        if (who) {
          return (me, spots) =>
            anyOf(who, me, spots, (o) =>
              me.gridId !== o.gridId
                ? 'unclear'
                : distance(way, me, o) >= n && (!sameAxis || o[sameAxis] === me[sameAxis]),
            );
        }
      }
    }
    // “more than two columns away from Gark”
    const moreAway = new RegExp(`^more than (${COUNT}) (rows?|columns?) away from (.+)$`).exec(
      clean,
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
      const way = wayOf(plain[1]!)!;
      const steps = [{ way }];
      const who = whoIn(plain[2]!, selfId, ownerId);
      if (who) return direction(steps, who);
      const things = objectsIn(plain[2]!);
      if (things) return directionOfObject(steps, things);
      const targetRooms = roomsIn(plain[2]!);
      if (targetRooms) return directionOfRoom(way, targetRooms);
      return undefined;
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
        const gIds = gridsIn(target);
        if (gIds) {
          return (me) => {
            if (!gIds.includes(me.gridId)) return false;
            const { grid } = grids.get(me.gridId)!;
            const size = axis === 'row' ? grid.rows : grid.columns;
            const want = edge === 'top' || edge === 'leftmost' ? 0 : size - 1;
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
      const gIds = gridsIn(target);
      if (gIds) {
        return (me) => {
          if (!gIds.includes(me.gridId)) return false;
          const { grid } = grids.get(me.gridId)!;
          if (grid.missing.length) return 'unclear';
          return (
            me.row === (vert === 'top' ? 0 : grid.rows - 1) &&
            me.column === (horiz === 'left' ? 0 : grid.columns - 1)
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

    if (words === 'sitting') return isSitting;
    if (words === 'standing') return isStanding;
    if (words === 'at sea' && hasSeaAndLand) {
      return (me) => (!me.room ? 'unclear' : seaRoomIds.has(me.room));
    }
    if (words === 'on land' && hasSeaAndLand) {
      return (me) => (!me.room ? 'unclear' : !seaRoomIds.has(me.room));
    }
    if (words === 'inside' && hasInsideOutside) {
      return (me) => (!me.room ? 'unclear' : insideRoomIds.has(me.room));
    }
    if (words === 'outside' && hasInsideOutside) {
      return (me) => (!me.room ? 'unclear' : outsideRoomIds.has(me.room));
    }
    if (selfId) {
      const ownRoom =
        /^in (one of )?(?:his|her|their) own (?:rooms?|areas?|huts?|units?|offices?|apartments?|«\d+»)$/.exec(
          words,
        );
      if (ownRoom) {
        const mine = ownRoomsOf(selfId);
        if (mine.length && (ownRoom[1] || mine.length === 1)) return inRoom(mine);
      }
      const ownSpecific = /^in (?:his|her|their) («\d+»)$/.exec(words);
      if (ownSpecific) {
        const rooms = roomsIn(ownSpecific[1]!);
        const mine = ownRoomsOf(selfId);
        const overlap = rooms?.filter((id) => mine.includes(id));
        if (overlap?.length) return inRoom(overlap);
      }
    }
    const possRooms = /^in one of (.+?)'s (?:rooms|areas)$/.exec(words);
    if (possRooms) {
      const who = whoIn(possRooms[1]!, selfId, ownerId);
      if (who && who.exact && who.ids.length === 1) {
        const theirs = ownRoomsOf(who.ids[0]!);
        if (theirs.length) return inRoom(theirs);
      }
    }
    const parityRoom = /^(?:(.+?) )?in an (even|odd)-numbered (?:«\d+»|hole|room|area)$/.exec(
      words,
    );
    if (parityRoom) {
      const wantEven = parityRoom[2] === 'even';
      const inner = parityRoom[1] ? readAtom(parityRoom[1], selfId, ownerId) : undefined;
      if (!parityRoom[1] || inner) {
        return (me, spots) => {
          if (!me.room) return 'unclear';
          const info = roomNumberOf(me.room);
          if (!info) return false;
          const okParity = (info.num % 2 === 0) === wantEven;
          return inner ? all([inner(me, spots), okParity]) : okParity;
        };
      }
    }
    const oneOfCount = new RegExp(`^one of (?:exactly )?(${COUNT}) people (.+)$`).exec(words);
    if (oneOfCount) {
      const n = numberOf(oneOfCount[1]!)!;
      const pred = readAtom(oneOfCount[2]!);
      if (pred) {
        return (me, spots) => {
          const selfOk = pred(me, spots);
          if (selfOk !== true) return selfOk;
          const truths = [...spots.values()].map((s) => pred(s, spots));
          if (truths.includes('unclear')) return 'unclear';
          const count = truths.filter((t) => t === true).length;
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    const chairBeside = /^sitting (?:in|on) ((?:a|an|the) «\d+») that was (beside .+)$/.exec(words);
    if (chairBeside) {
      const objs = objectsIn(chairBeside[1]!);
      const tail = readAtom(chairBeside[2]!, selfId, ownerId);
      if (objs && tail) return (me, spots) => all([onObject(objs)(me, spots), tail(me, spots)]);
    }
    const bareRoom = roomsIn(words);
    if (bareRoom) {
      const seg = named(words);
      if (seg && /^(?:outside|upstairs|downstairs)$/i.test(seg.text)) return inRoom(bareRoom);
    }
    const sameSquareObj = /^in the same square as (.+)$/.exec(words)?.[1];
    if (sameSquareObj) {
      const things = objectsIn(sameSquareObj);
      if (things) return onObject(things);
    }
    const place = new RegExp(`^(?:${ON}|at|within|occupying|to occupy) (.+)$`).exec(words)?.[1];
    if (place) {
      const rooms = roomsIn(place);
      // “Sitting in a Shop” is about sitting too, and on what isn't said.
      if (rooms) return /^(?:sitting|standing|lying)/.test(words) ? undefined : inRoom(rooms);
      const gIds = gridsIn(place);
      if (gIds) {
        return /^(?:sitting|standing|lying)/.test(words)
          ? undefined
          : (me) => gIds.includes(me.gridId);
      }
      const things = /^at /.test(words) ? undefined : objectsIn(place);
      if (things) return onObject(things);
    }
    if (/^in (?:a|the) corner(?: of (?:his|her|their|a|the|any) (?:room|area))?$/.test(words)) {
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
    const cornerGrid = corner && /^(?:the|his|her|their) (?:grid|board) in (.+)$/.exec(corner)?.[1];
    if (cornerGrid) {
      const gIds = gridsIn(cornerGrid);
      if (gIds) {
        return (me) => {
          if (!gIds.includes(me.gridId)) return false;
          const { grid } = grids.get(me.gridId)!;
          if (grid.missing.length) return 'unclear';
          return [0, grid.rows - 1].includes(me.row) && [0, grid.columns - 1].includes(me.column);
        };
      }
    }
    const cornerRooms = corner && roomsIn(corner);
    if (cornerRooms) {
      return (me) =>
        inRoom(cornerRooms)(me, new Map()) && marked.corner!.get(me.gridId)!.has(me.square);
    }
    const cornerGrids = corner && gridsIn(corner);
    if (cornerGrids) {
      return (me) => {
        if (!cornerGrids.includes(me.gridId)) return false;
        const { grid } = grids.get(me.gridId)!;
        if (grid.missing.length) return 'unclear';
        return [0, grid.rows - 1].includes(me.row) && [0, grid.columns - 1].includes(me.column);
      };
    }
    const opening =
      /^(?:directly )?(?:beside|in front of|next to|at) (?:a|the|any) (door|window)$/.exec(words);
    if (opening) return (me) => marked[opening[1]!]!.get(me.gridId)!.has(me.square);
    if (
      /^(?:beside|next to|against) (?:a|any) wall$/.test(words) ||
      /^(?:beside|next to|on) the border of (?:his|her|their) (?:room|area)$/.test(words)
    ) {
      return (me) => {
        const { grid, onBoard } = grids.get(me.gridId)!;
        return neighbors(me.square, onBoard).some(
          ({ square, edge }) => !square || isWallEdge(edge, grid, onBoard),
        );
      };
    }
    // “beside exactly two cacti”, “beside at least one animal (horse, pig, or cow)”, “beside exactly two of the same object or animal”
    const besideCount = new RegExp(
      `^beside (exactly|at least) (${COUNT}) (.+?)(?: \\([^)]+\\))?$`,
    ).exec(words);
    if (besideCount) {
      const exact = besideCount[1] === 'exactly';
      const n = numberOf(besideCount[2]!)!;
      if (/^of the same object(?: or (?:animal|«\d+»))?$/.test(besideCount[3]!)) {
        return (me) => {
          const near = nextTo(me);
          const { grid } = grids.get(me.gridId)!;
          const byType = new Map<string, number>();
          for (const o of grid.objects) {
            if (o.squares.includes(me.square)) continue;
            if (o.squares.some((sq) => near.includes(sq))) {
              byType.set(o.type, (byType.get(o.type) ?? 0) + 1);
            }
          }
          return [...byType.values()].some((c) => (exact ? c === n : c >= n));
        };
      }
      const things = objectsIn(besideCount[3]!);
      if (things) {
        return (me) => {
          const near = nextTo(me);
          const count = things.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            return (
              gridId === me.gridId &&
              !squares.includes(me.square) &&
              squares.some((sq) => near.includes(sq))
            );
          }).length;
          return exact ? count === n : count >= n;
        };
      }
    }
    const besideDir =
      /^beside (.+?), (?:(?:he|she|they) was )?(?:directly )?(north|south|east|west|left|right|to its left|to its right|north or south|east or west)(?: of it)?$/.exec(
        words,
      );
    if (besideDir) {
      const things = objectsIn(besideDir[1]!);
      if (things) {
        const dirWord = besideDir[2]!;
        const ways: Way[] =
          dirWord === 'north or south'
            ? ['north', 'south']
            : dirWord === 'east or west'
              ? ['east', 'west']
              : [
                  dirWord === 'to its left' || dirWord === 'left'
                    ? 'west'
                    : dirWord === 'to its right' || dirWord === 'right'
                      ? 'east'
                      : (dirWord as Way),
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
      if (/^an? empty (?:room|area)$/.test(near)) {
        return (me, spots) => {
          const adj = roomsTouching(me);
          if (!adj.length) return false;
          return any(adj.map((r) => roomIsEmpty(r, spots)));
        };
      }
      const emptyObj = /^an? empty (.+)$/.exec(near)?.[1];
      if (emptyObj) {
        const things = objectsIn(emptyObj);
        if (things) {
          return (me, spots) => {
            const nearSq = nextTo(me);
            const touching = things.filter((id) => {
              const { gridId, squares } = objects.get(id)!;
              return (
                gridId === me.gridId &&
                !squares.includes(me.square) &&
                squares.some((sq) => nearSq.includes(sq))
              );
            });
            if (!touching.length) return false;
            return any(
              touching.map((id) => {
                const { gridId, squares } = objects.get(id)!;
                const occupied = [...spots.values()].some(
                  (s) => s.gridId === gridId && squares.includes(s.square),
                );
                return occupied ? false : everybody(spots) || 'waiting';
              }),
            );
          };
        }
      }
      const personArea = /^(.+?)'s (?:room|area)$/.exec(near)?.[1];
      if (personArea) {
        const who = whoIn(personArea, selfId, ownerId);
        if (who) {
          return (me, spots) =>
            anyOf(who, me, spots, (o) =>
              !o.room ? 'unclear' : o.gridId === me.gridId && roomsTouching(me).includes(o.room),
            );
        }
      }
      const things = objectsIn(near);
      if (things) return besideObject(things);
      const nearRoomTarget = near.replace(/, in (?:another|a different) (?:room|area)$/, '');
      const adjRooms = roomsIn(nearRoomTarget);
      if (adjRooms) {
        return (me) =>
          (!me.room || !adjRooms.includes(me.room)) &&
          roomsTouching(me).some((r) => adjRooms.includes(r));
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
    const roomSize = new RegExp(`^(?:in|on) a (${COUNT}) people (?:room|area|island)$`).exec(words);
    if (roomSize) {
      const n = numberOf(roomSize[1]!)!;
      return (me, spots) => {
        if (!me.room) return 'unclear';
        const count = mates(me, spots).length + 1;
        return count > n ? false : everybody(spots) ? count === n : 'waiting';
      };
    }
    const islandMix = new RegExp(
      `^(?:in|on) a (${COUNT}) people (?:room|area|island) of (?:exactly )?(${COUNT}) (men|women|people)$`,
    ).exec(words);
    if (islandMix) {
      const total = numberOf(islandMix[1]!)!;
      const k = numberOf(islandMix[2]!)!;
      const fits = kindFilter(islandMix[3]!)!;
      if (!people.some((p) => fits(p) === undefined)) {
        return (me, spots) => {
          if (!me.room) return 'unclear';
          const group = [me, ...mates(me, spots)];
          const matching = group.filter((o) => fits(o.person)).length;
          if (group.length > total || matching > k) return false;
          return everybody(spots) ? group.length === total && matching === k : 'waiting';
        };
      }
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
      /^(?:in|on) the same (?:room|area|island|hole|«\d+») as (.+)$/.exec(words)?.[1] ??
      /^(?:in|on) a (?:room|area|island|hole|«\d+») with (.+)$/.exec(words)?.[1];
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
    const sameGrid = new RegExp(`^(?:in|on) the same ${GRID_WORD} as (.+)$`).exec(words);
    if (sameGrid && puzzle.grids.length > 1) {
      const parts = sameGrid[1]!.split(/ and /).map((part) => whoIn(part, selfId, ownerId));
      if (
        !parts.some((who) => !who) &&
        !(parts.length > 1 && parts.some((who) => !who!.exact) && !isDisjoint(parts as Who[]))
      ) {
        return (me, spots) =>
          all(parts.map((who) => anyOf(who!, me, spots, (o) => me.gridId === o.gridId)));
      }
    }
    const floorCmp = /^on a (higher|lower) floor than (.+?)(?:, in the same position)?$/.exec(
      words,
    );
    if (floorCmp && gridFloorNumber.size >= 2) {
      const who = whoIn(floorCmp[2]!, selfId, ownerId);
      const wantHigher = floorCmp[1] === 'higher';
      const samePos = words.endsWith(', in the same position');
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => {
            const mf = gridFloorNumber.get(me.gridId);
            const of = gridFloorNumber.get(o.gridId);
            if (mf === undefined || of === undefined) return 'unclear';
            const okFloor = wantHigher ? mf > of : mf < of;
            return okFloor && (!samePos || (me.row === o.row && me.column === o.column));
          });
      }
    }
    const samePos = new RegExp(
      `^(?:in (.+?), )?in the same position as (.+?)(?:, (?:on|in) (?:another|a different) ${GRID_WORD})?$`,
    ).exec(words);
    if (samePos && puzzle.grids.length > 1) {
      const inG = samePos[1] ? gridsIn(samePos[1]) : undefined;
      const who = whoIn(samePos[2]!, selfId, ownerId);
      if (who && (!samePos[1] || inG)) {
        return (me, spots) =>
          anyOf(
            who,
            me,
            spots,
            (o) =>
              (!inG || inG.includes(me.gridId)) &&
              me.gridId !== o.gridId &&
              me.row === o.row &&
              me.column === o.column,
          );
      }
    }
    const sameLineOtherGrid = new RegExp(
      `^in the same (row|column) as (.+?), (?:on|in) (?:another|a different) ${GRID_WORD}$`,
    ).exec(words);
    if (sameLineOtherGrid && puzzle.grids.length > 1) {
      const axis = sameLineOtherGrid[1] as 'row' | 'column';
      const who = whoIn(sameLineOtherGrid[2]!, selfId, ownerId);
      if (who) {
        return (me, spots) =>
          anyOf(who, me, spots, (o) => me.gridId !== o.gridId && me[axis] === o[axis]);
      }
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
    const readClause = (part: string, extraOwner?: string): Test | undefined => {
      const neg = /^not (.+)$/.exec(part);
      if (!neg) return readPhrase(part, selfId, extraOwner ?? ownerId);
      const inner = readPhrase(neg[1]!, selfId, extraOwner ?? ownerId);
      const isList = / or /.test(neg[1]!) || !/, | and |» (?:in|on|with) /.test(neg[1]!);
      return inner && isList ? (me, spots) => not(inner(me, spots)) : undefined;
    };
    // “She was beside a cat and she was alone.”, “on a carpet and was directly beside an empty room”, “in the North Stands, and not sitting in a chair”.
    const repeated =
      /^(.+?)(?:, and | and |, but | but )(?:(?:he|she|they) )?(?:(?:was|were|is) )?(.+)$/.exec(
        words,
      );
    if (
      repeated &&
      /(?:, and | and |, but | but )(?:(?:he|she|they) (?:was|were|is)|(?:was|were|is)|not )/.test(
        words,
      )
    ) {
      const firstPeople = [...repeated[1]!.matchAll(/«(\d+)»/g)]
        .map((m) => names[Number(m[1])]!)
        .filter(
          (s) => s.people.length === 1 && !s.rooms.length && !s.objects.length && !s.grids.length,
        )
        .map((s) => s.people[0]!)
        .filter((id) => id !== selfId);
      const extraRef = firstPeople.length === 1 ? firstPeople[0] : undefined;
      const first = readClause(repeated[1]!);
      const second = readClause(repeated[2]!, extraRef);
      if (first && second) return (me, spots) => all([first(me, spots), second(me, spots)]);
    }

    // “West of Fely and in the same area”, “south of Giselle, in a different room”, “north of Nikita and on the same island”, “six rows south of Joseph, who was on the same island”.
    const withRoom =
      /^(.+?)(?:, and | and |, |, who (?:was|is) )(?:in|on) (the same|a different|another) (?:room|area|island|hole|«\d+»)$/.exec(
        words,
      );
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
    // “West of Kyler, on the same grid”, “south of Gauri and on the same train car”.
    const withGrid = new RegExp(
      `^(.+?)(?:, and | and |, )(?:in|on) (the same|a different|another) ${GRID_WORD}$`,
    ).exec(words);
    if (withGrid && puzzle.grids.length > 1) {
      const dir = readDirection(withGrid[1]!, selfId, ownerId);
      const target = / of (.+)$/.exec(withGrid[1]!)?.[1];
      const who = target && whoIn(target, selfId, ownerId);
      if (dir && who && who.exact && who.ids.length === 1) {
        const wantSame = withGrid[2] === 'the same';
        return (me, spots) => {
          const other = spots.get(who.ids[0]!);
          const gridMatch: Truth = !other ? 'waiting' : (me.gridId === other.gridId) === wantSame;
          return all([dir(me, spots), gridMatch]);
        };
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
    // “Beside a table in the Kitchen”, “sitting in a chair in the top row”, “beside a tree in London”.
    const inside =
      /^(.+») ((?:in|on|for) (?:the |a |an |either |(?:one|any) of the(?: (?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))? )?(?:«\d+»(?: (?:rooms?|areas?|sections?|squares?|racks?|tiles?|aisles?))?|<(?:row|column) \d+>))$/.exec(
        words,
      );
    if (inside) {
      const tail = inside[2]!.replace(/^for /, 'in ');
      const second = readAtom(tail, selfId, ownerId);
      const isLine = /<(?:row|column) \d+>$/.test(tail);
      const target = tail.replace(/^(?:in|on) /, '');
      if (second && (isLine || roomsIn(target) || gridsIn(target))) {
        const first = readAtom(inside[1]!, selfId, ownerId);
        return first && ((me, spots) => all([first(me, spots), second(me, spots)]));
      }
    }
    // “In the Kitchen alone with a man”, “in the Kitchen beside the table”, “sitting in a chair beside a plant”.
    const company =
      /^((?:in|on|at|sitting in|sitting on) .+?») ((?:alone )?with .+|beside .+)$/.exec(words);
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
    // “She was sitting, either in a chair or on a horse.”
    if (/^sitting, either .+ or .+$/.test(words)) {
      const sub = readPhrase(words.slice(9), selfId, ownerId);
      if (sub) return sub;
    }
    return undefined;
  };

  interface PrevContext {
    personId?: string;
    companionWho?: Who;
    otherClause?: { who: Who; pred: Test; gender?: 'man' | 'woman' };
    objectRef?: { ids: string[]; kind: 'inArea' | 'inRow' | 'inCol' | 'beside' | 'on' };
    roomRef?: { ids: string[]; kind: 'in' | 'beside' };
    besideWall?: boolean;
    twoLines?: { axis: 'row' | 'column'; values: [number, number] };
  }

  const readSentence = (
    sentence: string,
    me: Person,
    ctx: PrevContext = {},
  ): { test?: Test; next: PrevContext } => {
    const words = spoken(sentence).replace(/[.!*]+$/, '');
    const next: PrevContext = {};
    // Extract context for the next sentence from `words`.
    {
      const namedPeople = [...words.matchAll(/«(\d+)»/g)]
        .map((m) => names[Number(m[1])]!)
        .filter(
          (s) => s.people.length === 1 && !s.rooms.length && !s.objects.length && !s.grids.length,
        )
        .map((s) => s.people[0]!)
        .filter((id) => id !== me.id);
      if (namedPeople.length === 1) next.personId = namedPeople[0];
      const withMatch =
        /\b(?:alone )?with (someone(?: else)?|a man|a woman|another man|another woman)\b/.exec(
          words,
        );
      if (withMatch) {
        const w = whoIn(withMatch[1]!, me.id);
        if (w) next.companionWho = w;
      }
      if (/\bbeside (?:a|any) wall\b/.test(words)) next.besideWall = true;
      const twoL = /<(row|column) (\d+)> or (?:in )?(?:the )?<\1 (\d+)>/.exec(words);
      if (twoL) {
        next.twoLines = {
          axis: twoL[1] as 'row' | 'column',
          values: [Number(twoL[2]) - 1, Number(twoL[3]) - 1],
        };
      }
      const thingIn =
        /^there was (?:an?|some|at least one) («\d+») (?:somewhere )?in (?:his|her|their) (room|area|row|column)\b/.exec(
          words,
        );
      const thingInObjs = thingIn && objectsIn(thingIn[1]!);
      if (thingInObjs) {
        next.objectRef = {
          ids: thingInObjs,
          kind: thingIn![2] === 'row' ? 'inRow' : thingIn![2] === 'column' ? 'inCol' : 'inArea',
        };
      }
      if (!next.objectRef) {
        const onObj = /\b(?:on|in|inside) (?:a|an|the) («\d+»)/.exec(words);
        const onObjs = onObj && objectsIn(onObj[1]!);
        if (onObjs) next.objectRef = { ids: onObjs, kind: 'on' };
      }
      if (!next.objectRef) {
        const besObj = /\bbeside (?:a|an|the) («\d+»)/.exec(words);
        const besObjs = besObj && objectsIn(besObj[1]!);
        if (besObjs) next.objectRef = { ids: besObjs, kind: 'beside' };
      }
      const besRoom = /\bbeside ((?:the |a |an )?«\d+»)/.exec(words);
      const besRooms = besRoom && roomsIn(besRoom[1]!);
      if (besRooms) next.roomRef = { ids: besRooms, kind: 'beside' };
      else {
        const inR = /\b(?:in|on) ((?:the |a |an )?«\d+»)/.exec(words);
        const inRs = inR && roomsIn(inR[1]!);
        if (inRs) next.roomRef = { ids: inRs, kind: 'in' };
      }
    }
    const done = (test?: Test) => ({ test, next });

    // Guard: if a sentence starts with He/She whose gender disagrees with `me`, it refers to someone
    // from the previous sentence (e.g. "There was a woman one row north of him. She was on a ship."),
    // NEVER to `me`.
    const subjPronoun = /^(he|she) (?:was|is) (not )?(.+)$/.exec(words);
    if (subjPronoun) {
      const wantGender = subjPronoun[1] === 'he' ? 'man' : 'woman';
      const myGender = genderOf(me);
      if (myGender && myGender !== wantGender) {
        const predRaw = readPhrase(subjPronoun[3]!, undefined, me.id);
        const isList =
          / or /.test(subjPronoun[3]!) || !/, | and |» (?:in|on|with) /.test(subjPronoun[3]!);
        const pred: Test | undefined =
          predRaw &&
          (!subjPronoun[2] ? predRaw : isList ? (s, sp) => not(predRaw(s, sp)) : undefined);
        if (pred && ctx.otherClause && ctx.otherClause.gender === wantGender) {
          const { who, pred: prevPred } = ctx.otherClause;
          next.otherClause = {
            who,
            gender: wantGender,
            pred: (o, sp) => all([prevPred(o, sp), pred(o, sp)]),
          };
          return done((spot, spots) =>
            anyOf(who, spot, spots, (o) => all([prevPred(o, spots), pred(o, spots)])),
          );
        }
        if (pred && ctx.personId) {
          const ref = people.find((p) => p.id === ctx.personId);
          if (ref && genderOf(ref) === wantGender) {
            const refId = ctx.personId;
            return done((_spot, spots) => {
              const other = spots.get(refId);
              return other ? pred(other, spots) : 'waiting';
            });
          }
        }
        return done(undefined);
      }
    }

    // Cross-sentence: “It was occupied” / “It was empty” (referring to a beside room like The Dagger).
    const itRoom = /^it was (empty|occupied)$/.exec(words);
    if (itRoom && ctx.roomRef?.kind === 'beside' && ctx.roomRef.ids.length === 1) {
      const rId = ctx.roomRef.ids[0]!;
      const wantEmpty = itRoom[1] === 'empty';
      return done((_spot, spots) => {
        const emp = roomIsEmpty(rId, spots);
        return wantEmpty ? emp : not(emp);
      });
    }
    // Cross-sentence: “He was not beside it” / “No one was on it” (referring to an object in his area/row/column).
    const itBeside = /^(?:he|she|they) (?:was|were|is) (not )?beside it$/.exec(words);
    if (itBeside && ctx.objectRef) {
      const ref = ctx.objectRef;
      const neg = !!itBeside[1];
      return done((spot, spots) => {
        const scoped = ref.ids.filter((id) => {
          const { gridId, squares } = objects.get(id)!;
          if (gridId !== spot.gridId) return false;
          const { roomOf } = grids.get(gridId)!;
          return squares.some((sq) => {
            const c = parseSquare(sq);
            if (ref.kind === 'inArea') return roomOf.get(sq) === spot.room;
            if (ref.kind === 'inRow') return c.row === spot.row;
            if (ref.kind === 'inCol') return c.column === spot.column;
            return false;
          });
        });
        if (!scoped.length) return 'unclear';
        const results = scoped.map((id) => {
          const res = besideObject([id])(spot, spots);
          return neg ? not(res) : res;
        });
        if (results.every((v) => v === true)) return true;
        if (results.every((v) => v === false)) return false;
        return 'unclear';
      });
    }
    const itOn = /^(no one|someone) was on it$/.exec(words);
    if (itOn && ctx.objectRef) {
      const ref = ctx.objectRef;
      const wantNone = itOn[1] === 'no one';
      return done((spot, spots) => {
        const scoped = ref.ids.filter((id) => {
          const { gridId, squares } = objects.get(id)!;
          if (gridId !== spot.gridId) return false;
          const { roomOf } = grids.get(gridId)!;
          return squares.some((sq) => {
            const c = parseSquare(sq);
            if (ref.kind === 'inArea') return roomOf.get(sq) === spot.room;
            if (ref.kind === 'inRow') return c.row === spot.row;
            if (ref.kind === 'inCol') return c.column === spot.column;
            return false;
          });
        });
        if (!scoped.length) return 'unclear';
        const results = scoped.map((id) => {
          const { gridId, squares } = objects.get(id)!;
          const occupied = [...spots.values()].some(
            (s) => s.gridId === gridId && squares.includes(s.square),
          );
          return wantNone
            ? occupied
              ? false
              : everybody(spots) || 'waiting'
            : occupied || (everybody(spots) ? false : 'waiting');
        });
        if (results.every((v) => v === true)) return true;
        if (results.every((v) => v === false)) return false;
        return results.includes('waiting') ? 'waiting' : 'unclear';
      });
    }
    // Cross-sentence: “The other column was empty” / “The one she wasn't in was empty” / “The other row was empty”.
    if (
      ctx.twoLines &&
      /^the (?:other (?:row|column)|one (?:he|she|they) wasn't in) was empty$/.test(words)
    ) {
      const { axis, values } = ctx.twoLines;
      return done((spot, spots) => {
        if (!values.includes(spot[axis])) return 'unclear';
        const otherVal = values[0] === spot[axis] ? values[1] : values[0];
        const occupied = [...spots.values()].some(
          (s) => s.gridId === spot.gridId && s[axis] === otherVal,
        );
        return occupied ? false : everybody(spots) || 'waiting';
      });
    }
    // Cross-sentence: “The other cannon was in an empty row.” / “The other bed was in an empty row.”
    const otherObjEmpty = /^the other («\d+») was in an empty (row|column)$/.exec(words);
    if (otherObjEmpty && ctx.objectRef) {
      const objs = objectsIn(otherObjEmpty[1]!);
      const axis = otherObjEmpty[2] as 'row' | 'column';
      const refKind = ctx.objectRef.kind;
      if (objs && objs.length === 2) {
        return done((spot, spots) => {
          const mine = objs.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== spot.gridId) return false;
            if (refKind === 'on') return squares.includes(spot.square);
            if (refKind === 'inRow') return squares.some((sq) => parseSquare(sq).row === spot.row);
            if (refKind === 'inCol')
              return squares.some((sq) => parseSquare(sq).column === spot.column);
            return false;
          });
          if (mine.length !== 1) return 'unclear';
          const otherId = objs.find((id) => id !== mine[0])!;
          const { gridId, squares } = objects.get(otherId)!;
          const lines = new Set(squares.map((sq) => parseSquare(sq)[axis]));
          const occupied = [...spots.values()].some(
            (s) => s.gridId === gridId && lines.has(s[axis]),
          );
          return occupied ? false : everybody(spots) || 'waiting';
        });
      }
    }
    // Cross-sentence: “There was a woman in the other Elevator.”
    const otherRoom = /^there was (.+?) in the other («\d+»)$/.exec(words);
    if (otherRoom) {
      const who = whoIn(otherRoom[1]!, me.id);
      const rooms = roomsIn(otherRoom[2]!);
      if (who && rooms && rooms.length === 2) {
        return done((spot, spots) => {
          if (!spot.room || !rooms.includes(spot.room)) return 'unclear';
          const target = rooms[0] === spot.room ? rooms[1]! : rooms[0]!;
          return anyOf(who, spot, spots, (o) => o.room === target);
        });
      }
    }
    // Cross-sentence: “The room/area on the other side was empty/occupied/<Room>” (after "beside a wall").
    const otherSide = /^the (?:room|area) on the other side was (.+)$/.exec(words);
    if (otherSide && ctx.besideWall) {
      if (otherSide[1] === 'empty' || otherSide[1] === 'occupied') {
        const wantEmpty = otherSide[1] === 'empty';
        return done((spot, spots) => {
          const adj = roomsTouching(spot);
          if (!adj.length) return false;
          return any(
            adj.map((r) => {
              const emp = roomIsEmpty(r, spots);
              return wantEmpty ? emp : not(emp);
            }),
          );
        });
      }
      const targetRooms = roomsIn(otherSide[1]!);
      if (targetRooms) {
        return done((spot) => roomsTouching(spot).some((r) => targetRooms.includes(r)));
      }
    }
    // Cross-sentence: “They were in the same room/area.”
    if (/^they were in the same (?:room|area)$/.test(words) && ctx.personId) {
      const refId = ctx.personId;
      return done((spot, spots) => {
        const other = spots.get(refId);
        return !other ? 'waiting' : !spot.room || !other.room ? 'unclear' : sameRoom(spot, other);
      });
    }
    // Cross-sentence: “Both were …” / “They were both …”
    const bothWere = /^(?:both were|they were both) (not )?(.+)$/.exec(words);
    if (bothWere && (ctx.personId || ctx.companionWho)) {
      const raw = readPhrase(bothWere[2]!, me.id);
      const isList = / or /.test(bothWere[2]!) || !/, | and |» (?:in|on|with) /.test(bothWere[2]!);
      const pred: Test | undefined =
        raw && (!bothWere[1] ? raw : isList ? (s, sp) => not(raw(s, sp)) : undefined);
      if (pred) {
        if (ctx.personId) {
          const refId = ctx.personId;
          return done((spot, spots) => {
            const other = spots.get(refId);
            return all([pred(spot, spots), other ? pred(other, spots) : 'waiting']);
          });
        }
        const comp = ctx.companionWho!;
        return done((spot, spots) =>
          all([
            pred(spot, spots),
            anyOf(comp, spot, spots, (o) => all([sameRoom(spot, o), pred(o, spots)])),
          ]),
        );
      }
    }
    // Cross-sentence: “Someone else was beside the same TV.” / “Someone north of him was beside the same tree.” / “A man was beside the same table.”
    const sameObjBeside = /^(.+?) was beside the same («\d+»)$/.exec(words);
    if (sameObjBeside) {
      const who = whoIn(sameObjBeside[1]!, me.id, me.id);
      const objs = objectsIn(sameObjBeside[2]!);
      if (who && objs) {
        return done((spot, spots) => {
          const mine = objs.filter((id) => besideObject([id])(spot, spots) === true);
          if (!mine.length) return false;
          return any(
            mine.map((id) => anyOf(who, spot, spots, (o) => besideObject([id])(o, spots))),
          );
        });
      }
    }
    // Cross-sentence: “Someone else was in the room.” / “No one else was in the room.”
    if (/^someone else was in the (?:room|area)$/.test(words)) {
      return done((spot, spots) => not(alone(spot, spots)));
    }
    if (/^no one else was in the (?:room|area)$/.test(words)) {
      return done(alone);
    }
    // Cross-sentence: “Everyone there was <pred>.” / “No one there was <pred>.”
    const everyThere = /^(everyone|no one) there was (.+)$/.exec(words);
    if (everyThere) {
      const pred = readAtom(everyThere[2]!);
      if (pred) {
        const negate = everyThere[1] === 'no one';
        return done((spot, spots) => {
          if (!spot.room) return 'unclear';
          const truths = [spot, ...mates(spot, spots)].map((p) =>
            negate ? not(pred(p, spots)) : pred(p, spots),
          );
          if (truths.includes(false)) return false;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) ? all(truths) : 'waiting';
        });
      }
    }
    // Cross-sentence: “He was in its rightmost column.”
    const ownItsLine =
      /^(?:he|she|they) (?:was|is|were) in its (top|bottom|leftmost|rightmost) (row|column)$/.exec(
        words,
      );
    if (ownItsLine) {
      const edge = ownItsLine[1]!;
      const axis = ownItsLine[2] as 'row' | 'column';
      const validAxis =
        (axis === 'row' && (edge === 'top' || edge === 'bottom')) ||
        (axis === 'column' && (edge === 'leftmost' || edge === 'rightmost'));
      if (validAxis) {
        return done((spot) => {
          if (!spot.room) return 'unclear';
          const b = roomBounds.get(spot.room);
          if (!b) return 'unclear';
          const want = { top: b.minR, bottom: b.maxR, leftmost: b.minC, rightmost: b.maxC }[
            edge as 'top' | 'bottom' | 'leftmost' | 'rightmost'
          ];
          return spot[axis] === want;
        });
      }
    }

    const resolve = (): Test | undefined => {
      // “She and Claire were both in a Vineyard, but not the same one.”
      const bothDiffRoom =
        /^(?:he|she|they) and (.+?) were both (?:in|on) ((?:a|an) «\d+»), but not the same one$/.exec(
          words,
        );
      if (bothDiffRoom) {
        const who = whoIn(bothDiffRoom[1]!, me.id);
        const rooms = roomsIn(bothDiffRoom[2]!);
        if (who && rooms) {
          return (spot, spots) =>
            all([
              inRoom(rooms)(spot, spots),
              anyOf(who, spot, spots, (o) =>
                all([
                  inRoom(rooms)(o, spots),
                  !spot.room || !o.room ? 'unclear' : spot.room !== o.room,
                ]),
              ),
            ]);
        }
      }
      // “She was not with Igor, but their areas had the same name.”
      const sameRoomName =
        /^(?:he|she|they) (?:was|were|is) not with (.+?), but their (?:rooms|areas) had the same name$/.exec(
          words,
        );
      if (sameRoomName) {
        const who = whoIn(sameRoomName[1]!, me.id);
        if (who) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) => {
              if (!spot.room || !o.room) return 'unclear';
              const ra = roomById.get(spot.room);
              const rb = roomById.get(o.room);
              if (!ra || !rb) return 'unclear';
              return spot.room !== o.room && ra.name === rb.name;
            });
        }
      }
      // “He was not beside a table, but someone else in his area was.” / “He was not on a horse but at least one person was.”
      const notButOther =
        /^(?:he|she|they) (?:was|were|is) not (.+?),? but (someone else in (?:his|her|their) (?:room|area)|at least one person|someone else) was$/.exec(
          words,
        );
      if (notButOther) {
        const pred = readAtom(notButOther[1]!, me.id);
        const inMyArea = notButOther[2]!.includes(' in ');
        if (pred) {
          return (spot, spots) => {
            const selfNot = not(pred(spot, spots));
            if (selfNot === false) return false;
            const pool = inMyArea ? mates(spot, spots) : others(spot, spots);
            if (inMyArea && !spot.room) return 'unclear';
            const anyOther = any(pool.map((o) => pred(o, spots)));
            return all([
              selfNot,
              anyOther === true ? true : everybody(spots) ? anyOther : 'waiting',
            ]);
          };
        }
      }
      // “He was not beside a plant, chair, table, or crate, nor was he on a carpet.”
      const negNor =
        /^(?:he|she|they) (?:was|were|is) not (.+?), nor (?:was|were|is) (?:he|she|they) (.+)$/.exec(
          words,
        );
      if (negNor) {
        const p1 = readPhrase(negNor[1]!, me.id);
        const p2 = readPhrase(negNor[2]!, me.id);
        if (p1 && p2) {
          return (spot, spots) => all([not(p1(spot, spots)), not(p2(spot, spots))]);
        }
      }
      // “He was beside a window, as was a woman.” / “He was in a chair and so was a woman in another room.”
      const asWas = /^(?:he|she|they) (?:was|were|is) (.+?)(?:, as was | and so was )(.+)$/.exec(
        words,
      );
      if (asWas) {
        const pred = readAtom(asWas[1]!, me.id);
        const who = whoIn(asWas[2]!, me.id, me.id);
        if (pred && who) {
          return (spot, spots) =>
            all([pred(spot, spots), anyOf(who, spot, spots, (o) => pred(o, spots))]);
        }
      }
      // “He and a woman were each on a towel.”
      const pairEach = /^(?:he|she|they) and (.+?) were each (.+)$/.exec(words);
      if (pairEach) {
        const who = whoIn(pairEach[1]!, me.id);
        const pred = readAtom(pairEach[2]!, me.id);
        if (who && pred) {
          return (spot, spots) =>
            all([pred(spot, spots), anyOf(who, spot, spots, (o) => pred(o, spots))]);
        }
      }
      // “He and the only person sitting in a chair were in the same area.”
      const pairRoom =
        /^(?:he|she|they) and (.+?) were in the same (?:room|area|hole|island)$/.exec(words);
      if (pairRoom) {
        const who = whoIn(pairRoom[1]!, me.id);
        if (who) {
          return (spot, spots) =>
            !spot.room ? 'unclear' : anyOf(who, spot, spots, (o) => sameRoom(spot, o));
        }
      }
      // “His column was not adjacent to Dillard’s column.”
      const notAdjLine = /^(?:his|her|their) (row|column) was (not )?adjacent to (.+?)'s \1$/.exec(
        words,
      );
      if (notAdjLine) {
        const axis = notAdjLine[1] as 'row' | 'column';
        const neg = !!notAdjLine[2];
        const who = whoIn(notAdjLine[3]!, me.id);
        if (who) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) =>
              spot.gridId !== o.gridId ? 'unclear' : (Math.abs(spot[axis] - o[axis]) === 1) !== neg,
            );
        }
      }
      // “Exactly two people were south of her.”
      const exactDirCount = new RegExp(
        `^exactly (${COUNT}) (?:person|people) (?:was|were) (${WAY}) of (?:him|her|them)$`,
      ).exec(words);
      if (exactDirCount) {
        const n = numberOf(exactDirCount[1]!)!;
        const way = exactDirCount[2] as Way;
        return (spot, spots) => {
          const peers = others(spot, spots);
          if (peers.some((o) => o.gridId !== spot.gridId)) return 'unclear';
          const matching = peers.filter((o) => distance(way, o, spot) > 0).length;
          return matching > n ? false : everybody(spots) ? matching === n : 'waiting';
        };
      }
      // “There were two men in her room who were beside a shelf.”
      const roomCountPred = new RegExp(
        `^there (?:was|were) (${COUNT}) (men|women|people|suspects) in (?:his|her|their) (?:room|area) who (?:was|were) (.+)$`,
      ).exec(words);
      if (roomCountPred) {
        const n = numberOf(roomCountPred[1]!)!;
        const fits = kindFilter(roomCountPred[2]!);
        const pred = readAtom(roomCountPred[3]!);
        if (fits && pred && !people.some((p) => fits(p) === undefined)) {
          return (spot, spots) => {
            if (!spot.room) return 'unclear';
            const candidates = mates(spot, spots).filter((o) => fits(o.person));
            const truths = candidates.map((o) => pred(o, spots));
            if (truths.includes('unclear')) return 'unclear';
            const count = truths.filter((t) => t === true).length;
            return count >= n ? true : everybody(spots) ? false : 'waiting';
          };
        }
      }
      // “In total, four people were on a carpet, but he was not one of them.”
      const inTotalNot = new RegExp(
        `^in total, (${COUNT}) people were (.+?), but (?:he|she|they) (?:was|were) not one of them$`,
      ).exec(words);
      if (inTotalNot) {
        const n = numberOf(inTotalNot[1]!)!;
        const pred = readAtom(inTotalNot[2]!);
        if (pred) {
          return (spot, spots) => {
            const selfNot = not(pred(spot, spots));
            if (selfNot === false) return false;
            const truths = [...spots.values()].map((s) => pred(s, spots));
            if (truths.includes('unclear')) return 'unclear';
            const count = truths.filter((t) => t === true).length;
            return all([selfNot, count > n ? false : everybody(spots) ? count === n : 'waiting']);
          };
        }
      }
      // “Everyone else (on the plane) was sitting in a chair (including the victim).”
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
      // “In his room, he was the person standing farthest east.”
      const farthestInRoom = new RegExp(
        `^in (?:his|her|their) (?:room|area), (?:he|she|they) was the person (?:standing )?(?:farthest|furthest) (${WAY})$`,
      ).exec(words);
      if (farthestInRoom) {
        const way = farthestInRoom[1] as Way;
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const beaten = mates(spot, spots).some((o) => distance(way, spot, o) <= 0);
          return beaten ? false : everybody(spots) || 'waiting';
        };
      }
      // “In her area, someone was northwest of her.”
      const inAreaSomeone =
        /^in (?:his|her|their) (?:room|area), (someone|a man|a woman) was (.+)$/.exec(words);
      if (inAreaSomeone) {
        const who = whoIn(inAreaSomeone[1]!, me.id, me.id);
        const pred = readPhrase(inAreaSomeone[2]!, undefined, me.id);
        if (who && pred) {
          return (spot, spots) =>
            !spot.room
              ? 'unclear'
              : anyOf(who, spot, spots, (o) => all([sameRoom(spot, o), pred(o, spots)]));
        }
      }
      // “No one was beside the crate in his area.”
      const noOneBesideInArea =
        /^no one was beside ((?:the|a|an) «\d+») in (?:his|her|their) (?:room|area)$/.exec(words);
      if (noOneBesideInArea) {
        const objs = objectsIn(noOneBesideInArea[1]!);
        if (objs) {
          return (spot, spots) => {
            if (!spot.room) return 'unclear';
            const inArea = objs.filter((id) => {
              const { gridId, squares } = objects.get(id)!;
              if (gridId !== spot.gridId) return false;
              const { roomOf } = grids.get(gridId)!;
              return squares.some((sq) => roomOf.get(sq) === spot.room);
            });
            if (!inArea.length) return false;
            const testObj = besideObject(inArea);
            const truths = [spot, ...mates(spot, spots)].map((p) => not(testObj(p, spots)));
            if (truths.includes(false)) return false;
            if (truths.includes('unclear')) return 'unclear';
            return everybody(spots) ? all(truths) : 'waiting';
          };
        }
      }
      // “Exactly one person was in her Bedroom.” (possessive room)
      const exactInOwn = new RegExp(
        `^exactly (${COUNT}) (?:person|people) (?:was|were) in (?:his|her|their) («\\d+»)$`,
      ).exec(words);
      if (exactInOwn) {
        const n = numberOf(exactInOwn[1]!)!;
        const rooms = roomsIn(exactInOwn[2]!);
        const mine = ownRoomsOf(me.id);
        const overlap = rooms?.filter((id) => mine.includes(id));
        if (overlap?.length) {
          return (_spot, spots) => {
            const count = [...spots.values()].filter(
              (s) => !!s.room && overlap.includes(s.room),
            ).length;
            return count > n ? false : everybody(spots) ? count === n : 'waiting';
          };
        }
      }
      // “There was a bear in his column, exactly 4 rows north of him.” / “There was a windmill exactly one row south of her and in the same column.”
      const objDistLine =
        new RegExp(
          `^there was an? («\\d+») in (?:his|her|their) (row|column), (?:exactly )?(${COUNT}) (rows?|columns?) (${WAY}) of (?:him|her|them)$`,
        ).exec(words) ??
        new RegExp(
          `^there was an? («\\d+») (?:exactly )?(${COUNT}) (rows?|columns?) (${WAY}) of (?:him|her|them) and in the same (row|column)$`,
        ).exec(words);
      if (objDistLine) {
        const objs = objectsIn(objDistLine[1]!);
        const isFirst = words.includes(', ');
        const sameAxis = (isFirst ? objDistLine[2] : objDistLine[5]) as 'row' | 'column';
        const n = numberOf((isFirst ? objDistLine[3] : objDistLine[2])!)!;
        const unit = (isFirst ? objDistLine[4] : objDistLine[3])!;
        const way = (isFirst ? objDistLine[5] : objDistLine[4]) as Way;
        if (objs && unit.startsWith('row') === ['north', 'south'].includes(way)) {
          return (spot) =>
            objs.some((id) => {
              const { gridId, squares } = objects.get(id)!;
              if (gridId !== spot.gridId) return false;
              return squares.some((sq) => {
                const c = parseSquare(sq);
                // “bear is 4 rows north of him” => spot is 4 rows south of bear, i.e. distance(way, bear, spot) === n
                return (
                  c[sameAxis] === spot[sameAxis] &&
                  distance(way, { ...spot, row: c.row, column: c.column }, spot) === n
                );
              });
            });
        }
      }
      // “There was a tree directly to her left and another tree directly to her right.”
      const objLeftRight =
        /^there was an? («\d+») directly to (?:his|her|their) left and another («\d+») directly to (?:his|her|their) right$/.exec(
          words,
        );
      if (objLeftRight) {
        const leftObjs = objectsIn(objLeftRight[1]!);
        const rightObjs = objectsIn(objLeftRight[2]!);
        if (leftObjs && rightObjs) {
          const hasSide = (spot: Spot, ids: string[], dc: number) => {
            const { onBoard } = grids.get(spot.gridId)!;
            const target = `${spot.row},${spot.column + dc}`;
            if (!onBoard.has(target)) return false;
            return ids.some((id) => {
              const { gridId, squares } = objects.get(id)!;
              return gridId === spot.gridId && squares.includes(target);
            });
          };
          return (spot) => hasSide(spot, leftObjs, -1) && hasSide(spot, rightObjs, 1);
        }
      }
      // “To her west, the next two columns were empty.”
      const nextEmptyLines = new RegExp(
        `^to (?:his|her|their) (${WAY}), the next (${COUNT}) (row|column)s were empty$`,
      ).exec(words);
      if (nextEmptyLines) {
        const way = nextEmptyLines[1] as Way;
        const n = numberOf(nextEmptyLines[2]!)!;
        const axis = nextEmptyLines[3] as 'row' | 'column';
        if ((axis === 'row') === (way === 'north' || way === 'south')) {
          const step = way === 'north' || way === 'west' ? -1 : 1;
          return (spot, spots) => {
            const { grid } = grids.get(spot.gridId)!;
            const size = axis === 'row' ? grid.rows : grid.columns;
            const lines: number[] = [];
            for (let k = 1; k <= n; k++) {
              const v = spot[axis] + step * k;
              if (v < 0 || v >= size) return false;
              lines.push(v);
            }
            const occupied = [...spots.values()].some(
              (s) => s.gridId === spot.gridId && lines.includes(s[axis]),
            );
            return occupied ? false : everybody(spots) || 'waiting';
          };
        }
      }
      // “The adjacent column was empty.” (when on an outer row/column, e.g. after "first or last column")
      const singleAdjEmpty = /^the adjacent (row|column) was empty$/.exec(words);
      if (singleAdjEmpty) {
        const axis = singleAdjEmpty[1] as 'row' | 'column';
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const size = axis === 'row' ? grid.rows : grid.columns;
          const target = spot[axis] === 0 ? 1 : spot[axis] === size - 1 ? size - 2 : undefined;
          if (target === undefined) return 'unclear';
          const occupied = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && s[axis] === target,
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
      // “There was a shelf somewhere in his row, and another shelf in his column.”
      const objRowAndCol =
        /^there was an? («\d+») (?:somewhere )?in (?:his|her|their) row, and another («\d+») (?:somewhere )?in (?:his|her|their) column$/.exec(
          words,
        );
      if (objRowAndCol) {
        const rowObjs = objectsIn(objRowAndCol[1]!);
        const colObjs = objectsIn(objRowAndCol[2]!);
        if (rowObjs && colObjs) {
          return (spot) => {
            const inRow = rowObjs.filter((id) => {
              const { gridId, squares } = objects.get(id)!;
              return (
                gridId === spot.gridId && squares.some((sq) => parseSquare(sq).row === spot.row)
              );
            });
            const inCol = colObjs.filter((id) => {
              const { gridId, squares } = objects.get(id)!;
              return (
                gridId === spot.gridId &&
                squares.some((sq) => parseSquare(sq).column === spot.column)
              );
            });
            return inRow.some((a) => inCol.some((b) => a !== b));
          };
        }
      }
      // “A barrel was in his column somewhere.”
      const objInLineSomewhere =
        /^an? («\d+») was in (?:his|her|their) (row|column)(?: somewhere)?$/.exec(words);
      if (objInLineSomewhere) {
        const objs = objectsIn(objInLineSomewhere[1]!);
        const axis = objInLineSomewhere[2] as 'row' | 'column';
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
      // Numbered rooms: “She had a higher hole number than Harry”, “His hole number is greater than Naomi’s hole number”.
      const numRoomCmp =
        /^(?:he|she|they) had a (higher|lower) (?:«\d+»|hole|room|terrace) number than (.+?),?$/.exec(
          words,
        ) ??
        /^(?:his|her|their) (?:«\d+»|hole|room|terrace) number (?:is|was) (greater|higher|less|lower) than (.+?)'s (?:«\d+»|hole|room|terrace) number$/.exec(
          words,
        );
      if (numRoomCmp) {
        const wantHigher = numRoomCmp[1] === 'higher' || numRoomCmp[1] === 'greater';
        const who = whoIn(numRoomCmp[2]!, me.id);
        if (who) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) => {
              const a = spot.room && roomNumberOf(spot.room);
              const b = o.room && roomNumberOf(o.room);
              if (!a || !b || a.prefix !== b.prefix) return 'unclear';
              return wantHigher ? a.num > b.num : a.num < b.num;
            });
        }
      }
      // “She did not occupy the hole immediately before Naomi’s hole.”
      const notBeforeRoom =
        /^(?:he|she|they) did not occupy the (?:«\d+»|hole|room|terrace) immediately (before|after) (.+?)'s (?:«\d+»|hole|room|terrace)$/.exec(
          words,
        );
      if (notBeforeRoom) {
        const delta = notBeforeRoom[1] === 'before' ? -1 : 1;
        const who = whoIn(notBeforeRoom[2]!, me.id);
        if (who) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) => {
              const a = spot.room && roomNumberOf(spot.room);
              const b = o.room && roomNumberOf(o.room);
              if (!a || !b || a.prefix !== b.prefix) return 'unclear';
              return a.num !== b.num + delta;
            });
        }
      }
      // “The Terrace one number lower was empty.”
      const numRoomEmpty =
        /^the (?:«\d+»|hole|room|terrace) one number (lower|higher) was (empty|occupied)$/.exec(
          words,
        );
      if (numRoomEmpty) {
        const delta = numRoomEmpty[1] === 'lower' ? -1 : 1;
        const wantEmpty = numRoomEmpty[2] === 'empty';
        return (spot, spots) => {
          const info = spot.room && roomNumberOf(spot.room);
          if (!info) return false;
          const target = allRooms.find((r) => {
            const ri = roomNumberOf(r.id);
            return ri && ri.prefix === info.prefix && ri.num === info.num + delta;
          });
          if (!target) return false;
          const emp = roomIsEmpty(target.id, spots);
          return wantEmpty ? emp : not(emp);
        };
      }

      // “Either he or Cali was at sea; the other was on land.”
      const eitherOther = /^either (?:he|she|they) or (.+?) was (.+?); the other was (.+)$/.exec(
        words,
      );
      if (eitherOther) {
        const who = whoIn(eitherOther[1]!, me.id);
        const p1 = readPhrase(eitherOther[2]!, me.id);
        const p2 = readPhrase(eitherOther[3]!, me.id);
        if (who && p1 && p2) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) =>
              any([all([p1(spot, spots), p2(o, spots)]), all([p2(spot, spots), p1(o, spots)])]),
            );
        }
      }
      // “Either he or Betsy was on a bed.” / “Either he or Frek was at sea.”
      const eitherOr = /^either (?:he|she|they) or (.+?) was (.+)$/.exec(words);
      if (eitherOr) {
        const who = whoIn(eitherOr[1]!, me.id);
        const pred = readPhrase(eitherOr[2]!, me.id);
        if (who && pred) {
          return (spot, spots) =>
            any([pred(spot, spots), anyOf(who, spot, spots, (o) => pred(o, spots))]);
        }
      }
      // “He and Dalika were either both at sea or both on land.”
      const eitherBoth =
        /^(?:he|she|they) and (.+?) were (either|neither) both (.+?) (?:or|nor) both (.+)$/.exec(
          words,
        );
      if (eitherBoth) {
        const who = whoIn(eitherBoth[1]!, me.id);
        const p1 = readPhrase(eitherBoth[3]!, me.id);
        const p2 = readPhrase(eitherBoth[4]!, me.id);
        const isNeither = eitherBoth[2] === 'neither';
        if (who && p1 && p2) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) => {
              const bothSame = any([
                all([p1(spot, spots), p1(o, spots)]),
                all([p2(spot, spots), p2(o, spots)]),
              ]);
              return isNeither ? not(bothSame) : bothSame;
            });
        }
      }
      // “Her floor number was higher than Eyad’s”
      const floorNum = /^(?:his|her|their) floor number was (higher|lower) than (.+?)'s$/.exec(
        words,
      );
      if (floorNum && gridFloorNumber.size >= 2) {
        const who = whoIn(floorNum[2]!, me.id);
        const wantHigher = floorNum[1] === 'higher';
        if (who) {
          return (spot, spots) =>
            anyOf(who, spot, spots, (o) => {
              const mf = gridFloorNumber.get(spot.gridId);
              const of = gridFloorNumber.get(o.gridId);
              return mf === undefined || of === undefined
                ? 'unclear'
                : wantHigher
                  ? mf > of
                  : mf < of;
            });
        }
      }
      // “He and Vincent were in the same city”, “She and Walt were in different cities, in the same position”.
      const pairGrid =
        /^(?:he|she|they) and (.+?) were (?:in|on) (the same|different) (?:grids?|cit(?:y|ies)|train cars?|cars?|houses?|floors?)(, in the same position)?$/.exec(
          words,
        );
      if (pairGrid && puzzle.grids.length > 1) {
        const who = whoIn(pairGrid[1]!, me.id);
        const wantSame = pairGrid[2] === 'the same';
        const samePos = !!pairGrid[3];
        if (who) {
          return (spot, spots) =>
            anyOf(
              who,
              spot,
              spots,
              (o) =>
                (spot.gridId === o.gridId) === wantSame &&
                (!samePos || (spot.row === o.row && spot.column === o.column)),
            );
        }
      }
      // “No one was in the same position in the other city”, “The square at the same position in the other House was not occupied”.
      const otherGridPos = new RegExp(
        `^(?:no one was in|the square at) the same position in the other ${GRID_WORD}(?: was not occupied)?$`,
      ).exec(words);
      if (otherGridPos && puzzle.grids.length === 2) {
        return (spot, spots) => {
          const otherGrid = puzzle.grids.find((g) => g.id !== spot.gridId);
          if (!otherGrid) return 'unclear';
          const occupied = [...spots.values()].some(
            (s) => s.gridId === otherGrid.id && s.row === spot.row && s.column === spot.column,
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
      // “The top and bottom rows of his grid were empty”, “The two bottom rows of her grid were empty”.
      if (/^the top and bottom rows of (?:his|her|their) (?:grid|board) were empty$/.test(words)) {
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const occupied = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && (s.row === 0 || s.row === grid.rows - 1),
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
      const twoEdgeRows =
        /^the (?:two|2) (top|bottom) rows of (?:his|her|their) (?:grid|board) were empty$/.exec(
          words,
        );
      if (twoEdgeRows) {
        const isTop = twoEdgeRows[1] === 'top';
        return (spot, spots) => {
          const { grid } = grids.get(spot.gridId)!;
          const rows = isTop ? [0, 1] : [grid.rows - 2, grid.rows - 1];
          const occupied = [...spots.values()].some(
            (s) => s.gridId === spot.gridId && rows.includes(s.row),
          );
          return occupied ? false : everybody(spots) || 'waiting';
        };
      }
      // “At most two people were sitting in chairs in his city.”
      const gridCount = new RegExp(
        `^(at most|at least|exactly) (${COUNT}) (?:person|people) (?:was|were) (.+?) (?:in|on) (?:his|her|their) ${GRID_WORD}$`,
      ).exec(words);
      if (gridCount) {
        const n = numberOf(gridCount[2]!)!;
        const pred = readAtom(gridCount[3]!.replace(/ in chairs$/, ' in a chair'));
        if (pred) {
          const from = gridCount[1] === 'at most' ? 0 : n;
          const to = gridCount[1] === 'at least' ? Infinity : n;
          return (spot, spots) => {
            const inHere = [...spots.values()].filter((s) => s.gridId === spot.gridId);
            const truths = inHere.map((s) => pred(s, spots));
            if (truths.includes('unclear')) return 'unclear';
            const now = truths.filter((t) => t === true).length;
            return now > to
              ? false
              : everybody(spots)
                ? now >= from
                : now >= from && to === Infinity
                  ? true
                  : 'waiting';
          };
        }
      }
      // “He was not in water, but he was beside water”
      const negBut =
        /^(?:he|she|they) (?:was|is|were) not (.+?), but (?:(?:he|she|they) )?(?:was|is|were) (.+)$/.exec(
          words,
        );
      if (negBut) {
        const first = readPhrase(negBut[1]!, me.id);
        const second = readPhrase(negBut[2]!, me.id);
        if (first && second) {
          return (spot, spots) => all([not(first(spot, spots)), second(spot, spots)]);
        }
      }
      // “She was beside a wall, there was an empty area on the other side”
      if (
        /^(?:he|she|they) (?:was|were|is) beside a wall, there was an? empty (?:room|area) on the other side$/.test(
          words,
        )
      ) {
        return (spot, spots) => {
          const adj = roomsTouching(spot);
          if (!adj.length) return false;
          return any(adj.map((r) => roomIsEmpty(r, spots)));
        };
      }
      const own =
        /^(?:(?:(?:he|she|they)|(?:his|her|their) square) (?:was|is|were) )?(not )?(.+)$/.exec(
          words
            .replace(/^(he|she|they) occupied /, '$1 was occupying ')
            .replace(/^(he|she|they) did not occupy /, '$1 was not occupying ')
            .replace(/\bsitting at ((?:a|an|the) «\d+»)/g, 'beside $1'),
        )!;
      let refOwner: string | undefined;
      if (
        ctx.personId &&
        /^(?:he|she|they) /.test(words) &&
        /\b(?:him|her)\b/.test(own[2]!) &&
        !/\b(?:his|her|their) (?:room|area|row|column|grid|board)\b|\b(?:same|another|different) (?:room|area)\b/.test(
          own[2]!,
        )
      ) {
        const ref = people.find((p) => p.id === ctx.personId);
        const refGender = ref && genderOf(ref);
        const usesHim = /\bhim\b/.test(own[2]!);
        const usesHer = /\bher\b/.test(own[2]!);
        if ((!usesHim || refGender !== 'woman') && (!usesHer || refGender !== 'man')) {
          refOwner = ctx.personId;
        }
      }
      const test = readPhrase(own[2]!, me.id, refOwner);
      if (test) {
        if (!own[1]) return test;
        // “Not in the Kitchen, beside a table” can be meant in two ways.
        const isList = / or /.test(own[2]!) || !/, | and |» (?:in|on|with) /.test(own[2]!);
        return isList ? (spot, spots) => not(test(spot, spots)) : undefined;
      }
      // “There was an empty Cell beside his” / “There was an empty room beside hers”
      const emptyAdjRoom =
        /^there was an? empty (room|area|«\d+») beside (?:his|hers|theirs)(?: (?:room|area))?$/.exec(
          words,
        );
      if (emptyAdjRoom) {
        const allowed =
          emptyAdjRoom[1] === 'room' || emptyAdjRoom[1] === 'area'
            ? undefined
            : roomsIn(emptyAdjRoom[1]!);
        if (emptyAdjRoom[1] === 'room' || emptyAdjRoom[1] === 'area' || allowed) {
          return (spot, spots) => {
            if (!spot.room) return 'unclear';
            const adj = [...(adjacentRooms.get(spot.room) ?? [])].filter(
              (r) => !allowed || allowed.includes(r),
            );
            if (!adj.length) return false;
            return any(adj.map((r) => roomIsEmpty(r, spots)));
          };
        }
      }
      // “The room directly south of his was occupied”, “The area directly north of him was empty”.
      const dirRoom = new RegExp(
        `^the (?:room|area) directly (${WAY}) of (his|hers|theirs|him|her|them)(?: (?:room|area))? was (empty|occupied)$`,
      ).exec(words);
      if (dirRoom) {
        const way = dirRoom[1] as Way;
        const byRoom = ['his', 'hers', 'theirs'].includes(dirRoom[2]!);
        const wantEmpty = dirRoom[3] === 'empty';
        const delta = { north: [-1, 0], south: [1, 0], east: [0, 1], west: [0, -1] }[way]!;
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          if (byRoom) {
            const targets = [...(roomsBySide.get(spot.room)?.[way] ?? [])];
            if (!targets.length) return false;
            const results = targets.map((r) => {
              const emp = roomIsEmpty(r, spots);
              return wantEmpty ? emp : not(emp);
            });
            if (results.every((v) => v === true)) return true;
            if (results.every((v) => v === false)) return false;
            return results.includes('waiting') ? 'waiting' : 'unclear';
          }
          const { grid, roomOf } = grids.get(spot.gridId)!;
          let r = spot.row + delta[0]!;
          let c = spot.column + delta[1]!;
          while (r >= 0 && r < grid.rows && c >= 0 && c < grid.columns) {
            const other = roomOf.get(`${r},${c}`);
            if (other && other !== spot.room) {
              const emp = roomIsEmpty(other, spots);
              return wantEmpty ? emp : not(emp);
            }
            if (!other) break;
            r += delta[0]!;
            c += delta[1]!;
          }
          return false;
        };
      }
      const onSquare = /^there was (no|an?|the) («\d+») on (?:his|her|their) square$/.exec(words);
      if (onSquare) {
        const objs = objectsIn(onSquare[2]!);
        if (objs) {
          const testOn = onObject(objs);
          return (spot, spots) =>
            onSquare[1] === 'no' ? not(testOn(spot, spots)) : testOn(spot, spots);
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
                  parseSquare(sq)[axis] === spot[axis] &&
                  (roomOf.get(sq) === spot.room) === wantSame,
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
        /\b(?:him|her|them|his|her|their|someone else|same (?:room|area)|another (?:room|area)|different (?:room|area))\b/;
      const otherCheck = (whoText: string, predText: string): Test | undefined => {
        if (!mentionsMe.test(`${whoText} ${predText}`)) return undefined;
        const cleanWho = whoText.replace(/^at least one /, 'a ');
        const who = whoIn(cleanWho, me.id, me.id);
        const pred = readPhrase(predText, undefined, me.id);
        if (!who || !pred) return undefined;
        if (/^(?:a|another) (man|woman)$/.test(cleanWho)) {
          next.otherClause = {
            who,
            pred,
            gender: cleanWho.endsWith('woman') ? 'woman' : 'man',
          };
        }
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
          const twoDirs = /^(.+? of (?:him|her|them)) and (.+? of (?:him|her|them))$/.exec(
            predPart,
          );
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
        const leadPart = leadThere[1]!.replace(
          /^in (?:his|her|their) (?:hole|island|«\d+»)$/,
          'in his room',
        );
        const found =
          otherCheck(leadThere[2]!, leadPart) ??
          (() => {
            for (const match of leadThere[2]!.matchAll(
              / (?=(?:in |on |inside |beside |next to |at |sitting |standing |lying |alone |who ))/g,
            )) {
              const sub = leadThere[2]!.slice(0, match.index);
              const tail = leadThere[2]!.slice(match.index + 1);
              const res = otherCheck(sub, `${leadPart}, ${tail}`);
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
        // “Someone was in Jail.” (general existential inside a suspect's clue)
        if (inverted[1] === 'someone') {
          const pred = readAtom(inverted[2]!, undefined, me.id);
          if (pred) {
            return (_spot, spots) => {
              const truths = [...spots.values()].map((s) => pred(s, spots));
              if (truths.includes(true)) return true;
              if (truths.includes('unclear')) return 'unclear';
              return everybody(spots) ? false : 'waiting';
            };
          }
        }
      }
      return undefined;
    };
    return done(resolve());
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
      `^(?:there (?:was|were|is|are)|(?:this|each) grid has) (?:exactly )?(${COUNT}) empty (row|column)s?(?: (?:on|in) each ${GRID_WORD})?$`,
    ).exec(words);
    if (lines) {
      const line = lines[2] as 'row' | 'column';
      const count = numberOf(lines[1]!)!;
      const perGrid = words.startsWith('each grid') || / (?:on|in) each /.test(words);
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
    // “There were more men in House A than in House B.”
    const moreInGrid = /^there (?:were|are) more (men|women|people) in (.+?) than in (.+)$/.exec(
      words,
    );
    if (moreInGrid) {
      const fits = kindFilter(moreInGrid[1]!);
      const g1 = gridsIn(moreInGrid[2]!);
      const g2 = gridsIn(moreInGrid[3]!);
      if (fits && g1 && g2 && !people.some((p) => fits(p) === undefined)) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          const c1 = [...spots.values()].filter(
            (s) => g1.includes(s.gridId) && fits(s.person),
          ).length;
          const c2 = [...spots.values()].filter(
            (s) => g2.includes(s.gridId) && fits(s.person),
          ).length;
          return c1 > c2;
        };
      }
    }
    // “No two people were in adjacent columns.”
    const noAdjLines = /^no two people were in adjacent (row|column)s$/.exec(words);
    if (noAdjLines) {
      const axis = noAdjLines[1] as 'row' | 'column';
      return (spots) => {
        const list = [...spots.values()];
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i]!,
              b = list[j]!;
            if (a.gridId === b.gridId && Math.abs(a[axis] - b[axis]) === 1) return false;
          }
        }
        return everybody(spots) || 'waiting';
      };
    }
    // “Every island had a unique number of people (0 is possible)”, “There was a different number of people in each bedroom.”
    const uniquePerRoom =
      /^every («\d+») had a unique number of people(?: \(0 is possible\))?$/.exec(words) ??
      /^there was a different number of people in each («\d+»)$/.exec(words);
    if (uniquePerRoom) {
      const ids = roomsIn(uniquePerRoom[1]!);
      if (ids && ids.length >= 2) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          const counts = ids.map((id) => [...spots.values()].filter((s) => s.room === id).length);
          return new Set(counts).size === counts.length;
        };
      }
    }
    // “Alex, Brad, and Cora were in different rooms.”
    const diffRooms = /^(.+?) were in different (?:rooms|areas)$/.exec(words);
    if (diffRooms) {
      const parts = diffRooms[1]!.split(/, and |, | and /).map((p) => whoIn(p));
      if (parts.length >= 2 && parts.every((w) => w && w.exact && w.ids.length === 1)) {
        const ids = parts.map((w) => w!.ids[0]!);
        return (spots) => {
          const placed = ids.map((id) => spots.get(id)).filter((s): s is Spot => !!s);
          if (placed.some((s) => !s.room)) return 'unclear';
          const roomsUsed = placed.map((s) => s.room!);
          if (new Set(roomsUsed).size < roomsUsed.length) return false;
          return placed.length === ids.length || 'waiting';
        };
      }
    }
    // “Two grids are empty.”
    const emptyGrids = new RegExp(`^(${COUNT}) grids (?:are|were) empty$`).exec(words);
    if (emptyGrids && puzzle.grids.length > 1) {
      const count = numberOf(emptyGrids[1]!)!;
      return (spots) => {
        const used = new Set([...spots.values()].map((s) => s.gridId));
        const empty = puzzle.grids.filter((g) => !used.has(g.id)).length;
        return empty < count ? false : everybody(spots) ? empty === count : 'waiting';
      };
    }
    // “There were four people per car (three in the Engine Car)…”
    const perCar = new RegExp(
      `^there were (${COUNT}) people per car \\((${COUNT}) in (.+?)\\)(?:, .*)?$`,
    ).exec(words);
    if (perCar && puzzle.grids.length > 1) {
      const defCount = numberOf(perCar[1]!)!;
      const excCount = numberOf(perCar[2]!)!;
      const excGrids = gridsIn(perCar[3]!);
      if (excGrids) {
        return (spots) =>
          all(
            puzzle.grids.map((g) => {
              const target = excGrids.includes(g.id) ? excCount : defCount;
              const now = [...spots.values()].filter((s) => s.gridId === g.id).length;
              return now > target ? false : everybody(spots) ? now === target : 'waiting';
            }),
          );
      }
    }
    // “Annie, Ben, and Carl were in their respective apartments.” / “Anna, Betsy, and Gideon were each in their respective areas.”
    const respective =
      /^(.+?) were (?:each )?(?:in|inside) their (?:own|respective) (?:areas?|rooms?|apartments?|units?)$/.exec(
        words,
      );
    if (respective) {
      const parts = respective[1]!.split(/, and |, | and /).map((p) => whoIn(p));
      if (parts.length >= 2 && parts.every((w) => w && w.exact && w.ids.length === 1)) {
        const pairs = parts.map((w) => ({ id: w!.ids[0]!, rooms: ownRoomsOf(w!.ids[0]!) }));
        if (pairs.every((p) => p.rooms.length > 0)) {
          return (spots) =>
            all(
              pairs.map(({ id, rooms }) => {
                const s = spots.get(id);
                return !s ? 'waiting' : inRoom(rooms)(s, spots);
              }),
            );
        }
      }
    }
    // “Even-numbered holes have an even number of occupants…” / “Odd-numbered holes have an odd number of occupants.”
    const holeParity =
      /^(even|odd)-numbered (?:«\d+»|holes|rooms|areas) have an (even|odd) number of occupants/.exec(
        words,
      );
    if (holeParity) {
      const wantRoomEven = holeParity[1] === 'even';
      const wantCountEven = holeParity[2] === 'even';
      const targets = allRooms.filter((r) => {
        const info = roomNumberOf(r.id);
        return info && (info.num % 2 === 0) === wantRoomEven;
      });
      if (targets.length) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          return targets.every((r) => {
            const c = [...spots.values()].filter((s) => s.room === r.id).length;
            return (c % 2 === 0) === wantCountEven;
          });
        };
      }
    }
    // “Each empty row contains a bear.” / “Each empty column contains a shark.”
    const emptyLineHas = /^each empty (row|column)s? contains an? («\d+»)$/.exec(words);
    if (emptyLineHas) {
      const axis = emptyLineHas[1] as 'row' | 'column';
      const objs = objectsIn(emptyLineHas[2]!);
      if (objs) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          return puzzle.grids.every((grid) => {
            const used = new Set(
              [...spots.values()].filter((s) => s.gridId === grid.id).map((s) => s[axis]),
            );
            const size = axis === 'row' ? grid.rows : grid.columns;
            for (let i = 0; i < size; i++) {
              if (used.has(i)) continue;
              const hasObj = objs.some((id) => {
                const { gridId, squares } = objects.get(id)!;
                return gridId === grid.id && squares.some((sq) => parseSquare(sq)[axis] === i);
              });
              if (!hasObj) return false;
            }
            return true;
          });
        };
      }
    }
    // “Each camera had exactly one person beside it.” / “Every camera had at least one person beside it.”
    const eachObjBeside = new RegExp(
      `^(?:each|every) («\\d+») had (exactly|at least) (${COUNT}) (?:person|people) beside it$`,
    ).exec(words);
    if (eachObjBeside) {
      const objs = objectsIn(eachObjBeside[1]!);
      const exact = eachObjBeside[2] === 'exactly';
      const n = numberOf(eachObjBeside[3]!)!;
      if (objs) {
        return (spots) =>
          all(
            objs.map((id) => {
              const t = besideObject([id]);
              const truths = [...spots.values()].map((s) => t(s, spots));
              if (truths.includes('unclear')) return 'unclear';
              const count = truths.filter((v) => v === true).length;
              return exact
                ? count > n
                  ? false
                  : everybody(spots)
                    ? count === n
                    : 'waiting'
                : count >= n
                  ? true
                  : everybody(spots)
                    ? false
                    : 'waiting';
            }),
          );
      }
    }
    // “All the beds but one were occupied.”
    const allButOne = /^all the («\d+») but one were occupied$/.exec(words);
    if (allButOne) {
      const objs = objectsIn(allButOne[1]!);
      if (objs) {
        const want = objs.length - 1;
        return (spots) => {
          const occupied = objs.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            return [...spots.values()].some(
              (s) => s.gridId === gridId && squares.includes(s.square),
            );
          }).length;
          return occupied > want ? false : everybody(spots) ? occupied === want : 'waiting';
        };
      }
    }
    // “There was exactly one person on a carpet in each room.”
    const onePerRoomPred = new RegExp(
      `^there (?:was|were) exactly (${COUNT}) (?:person|people) (.+?) in each (?:room|area)$`,
    ).exec(words);
    if (onePerRoomPred) {
      const n = numberOf(onePerRoomPred[1]!)!;
      const pred = readAtom(onePerRoomPred[2]!);
      if (pred) {
        return (spots) =>
          all(
            allRooms.map((r) => {
              const inHere = [...spots.values()].filter((s) => s.room === r.id);
              const truths = inHere.map((s) => pred(s, spots));
              if (truths.includes('unclear')) return 'unclear';
              const count = truths.filter((v) => v === true).length;
              return count > n ? false : everybody(spots) ? count === n : 'waiting';
            }),
          );
      }
    }
    // “Only men can be in the King’s Chamber.”
    const onlyKindInRoom = /^only (men|women|«\d+») can be in (.+)$/.exec(words);
    if (onlyKindInRoom) {
      const fits = kindFilter(onlyKindInRoom[1]!);
      const rooms = roomsIn(onlyKindInRoom[2]!);
      if (fits && rooms && !people.some((p) => fits(p) === undefined)) {
        return (spots) =>
          all(
            [...spots.values()]
              .filter((s) => !!s.room && rooms.includes(s.room))
              .map((s) => !!fits(s.person)),
          );
      }
    }
    // “The Moat is the only empty area.”
    const onlyEmptyRoom = /^(.+?) (?:is|was) the only empty (?:room|area)$/.exec(words);
    if (onlyEmptyRoom) {
      const rooms = roomsIn(onlyEmptyRoom[1]!);
      if (rooms && rooms.length === 1) {
        const target = rooms[0]!;
        return (spots) => {
          if ([...spots.values()].some((s) => s.room === target)) return false;
          if (!everybody(spots)) return 'waiting';
          const used = new Set([...spots.values()].map((s) => s.room));
          return allRooms.every((r) => r.id === target || used.has(r.id));
        };
      }
    }
    // “Each noble was in a different area.”
    const eachDiffArea = /^(?:each|every) (man|woman|«\d+») was in a different (?:room|area)$/.exec(
      words,
    );
    if (eachDiffArea) {
      const fits = kindFilter(eachDiffArea[1]!);
      if (fits && !people.some((p) => fits(p) === undefined)) {
        const targets = people.filter((p) => fits(p));
        if (targets.length >= 2) {
          return (spots) => {
            const placed = targets.map(({ id }) => spots.get(id)).filter((s): s is Spot => !!s);
            if (placed.some((s) => !s.room)) return 'unclear';
            const used = placed.map((s) => s.room!);
            if (new Set(used).size < used.length) return false;
            return placed.length === targets.length || 'waiting';
          };
        }
      }
    }
    // “Either the top row or the bottom row was empty.”
    if (
      /^either the <(row|column) (\d+)> or the <\1 (\d+)> was empty$/.test(words) &&
      puzzle.grids.length === 1
    ) {
      const m = /^either the <(row|column) (\d+)> or the <\1 (\d+)> was empty$/.exec(words)!;
      const axis = m[1] as 'row' | 'column';
      const v1 = Number(m[2]) - 1;
      const v2 = Number(m[3]) - 1;
      return (spots) => {
        const occ1 = [...spots.values()].some((s) => s[axis] === v1);
        const occ2 = [...spots.values()].some((s) => s[axis] === v2);
        return occ1 && occ2 ? false : everybody(spots) || 'waiting';
      };
    }
    // “No women were in adjacent columns, and no men were in adjacent columns.”
    const noAdjGender =
      /^no (men|women) were in adjacent (row|column)s(?:, and no (men|women) were in adjacent \2s)?$/.exec(
        words,
      );
    if (noAdjGender) {
      const axis = noAdjGender[2] as 'row' | 'column';
      const kinds = [noAdjGender[1]!, ...(noAdjGender[3] ? [noAdjGender[3]] : [])].map((k) =>
        kindFilter(k)!,
      );
      if (kinds.every((f) => !people.some((p) => f(p) === undefined))) {
        return (spots) => {
          for (const fits of kinds) {
            const list = [...spots.values()].filter((s) => fits(s.person));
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
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Each noble was directly to the left of an empty column.”
    const eachLeftEmpty =
      /^(?:each|every) (man|woman|person|«\d+») was directly to the (left|right) of an empty column$/.exec(
        words,
      );
    if (eachLeftEmpty) {
      const fits = kindFilter(eachLeftEmpty[1]!);
      const delta = eachLeftEmpty[2] === 'left' ? 1 : -1;
      if (fits && !people.some((p) => fits(p) === undefined)) {
        const targets = people.filter((p) => fits(p));
        if (targets.length) {
          return (spots) =>
            all(
              targets.map(({ id }) => {
                const s = spots.get(id);
                if (!s) return 'waiting';
                const { grid } = grids.get(s.gridId)!;
                const col = s.column + delta;
                if (col < 0 || col >= grid.columns) return false;
                const occ = [...spots.values()].some(
                  (o) => o.gridId === s.gridId && o.column === col,
                );
                return occ ? false : everybody(spots) || 'waiting';
              }),
            );
        }
      }
    }
    // “There was a man and a woman on the Altar.”
    const manWomanIn = /^there was (a man|a woman) and (a man|a woman) (?:in|on) (.+)$/.exec(words);
    if (manWomanIn && manWomanIn[1] !== manWomanIn[2]) {
      const rooms = roomsIn(manWomanIn[3]!);
      const mFits = kindFilter('man')!;
      const wFits = kindFilter('woman')!;
      if (rooms && !people.some((p) => mFits(p) === undefined)) {
        return (spots) => {
          const inHere = [...spots.values()].filter((s) => !!s.room && rooms.includes(s.room));
          const hasM = inHere.some((s) => mFits(s.person));
          const hasW = inHere.some((s) => wFits(s.person));
          return hasM && hasW ? true : everybody(spots) ? false : 'waiting';
        };
      }
    }
    // “There was an empty row directly above each person on a Trail.”
    const emptyAboveEach =
      /^there was an empty row directly (above|below) each person (?:in|on) (.+)$/.exec(words);
    if (emptyAboveEach) {
      const delta = emptyAboveEach[1] === 'above' ? -1 : 1;
      const rooms = roomsIn(emptyAboveEach[2]!);
      if (rooms) {
        return (spots) => {
          const inHere = [...spots.values()].filter((s) => !!s.room && rooms.includes(s.room));
          for (const s of inHere) {
            const { grid } = grids.get(s.gridId)!;
            const targetRow = s.row + delta;
            if (targetRow < 0 || targetRow >= grid.rows) return false;
            if ([...spots.values()].some((o) => o.gridId === s.gridId && o.row === targetRow)) {
              return false;
            }
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “For every man beside a table, a woman was beside the same table.”
    const forEveryBeside =
      /^for every (man|woman) beside an? («\d+»), an? (man|woman) was beside the same «\d+»$/.exec(
        words,
      );
    if (forEveryBeside) {
      const f1 = kindFilter(forEveryBeside[1]!)!;
      const f2 = kindFilter(forEveryBeside[3]!)!;
      const objs = objectsIn(forEveryBeside[2]!);
      if (objs && !people.some((p) => f1(p) === undefined)) {
        return (spots) => {
          const list = [...spots.values()];
          const firsts = list.filter((s) => f1(s.person));
          const seconds = list.filter((s) => f2(s.person));
          for (const m of firsts) {
            const besideIds = objs.filter((id) => besideObject([id])(m, spots) === true);
            for (const id of besideIds) {
              const hasPartner = seconds.some((w) => besideObject([id])(w, spots) === true);
              if (!hasPartner) return everybody(spots) ? false : 'waiting';
            }
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Six people were at sea, and six people were on land.” / “There were five people west of the River and five people east of the River.”
    const splitCount = new RegExp(
      `^(?:there (?:was|were) )?(${COUNT}) (?:person|people) (?:was |were )?(.+?),? and (${COUNT}) (?:person|people) (?:was |were )?(.+)$`,
    ).exec(words);
    if (splitCount) {
      const n1 = numberOf(splitCount[1]!)!;
      const t1 = readAtom(splitCount[2]!);
      const n2 = numberOf(splitCount[3]!)!;
      const t2 = readAtom(splitCount[4]!);
      if (t1 && t2) {
        return (spots) => {
          const r1 = [...spots.values()].map((spot) => t1(spot, spots));
          const r2 = [...spots.values()].map((spot) => t2(spot, spots));
          if (r1.includes('unclear') || r2.includes('unclear')) return 'unclear';
          return all([
            counted(r1.filter((v) => v === true).length, spots, n1, n1),
            counted(r2.filter((v) => v === true).length, spots, n2, n2),
          ]);
        };
      }
    }
    // Definitions already applied to readClues state (inside/outside room definitions).
    if (
      hasInsideOutside &&
      (/^(?:the other (?:rooms|areas) are (?:inside|outside))$/.test(words) ||
        (/^(.+?) (?:is|are) (?:outside|inside)$/.test(words) &&
          /^(.+?) (?:is|are) (?:outside|inside)$/
            .exec(words)![1]!
            .split(/, and |, | and /)
            .every((p) => !!roomsIn(p.trim()))))
    ) {
      return () => true;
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
      .split(/(?<!\b(?:St|Mr|Mrs|Ms|Dr)\.)(?<=[.!?])\*?\s+(?=[“"(\p{Lu}])/u)
      .map((sentence) => sentence.trim())
      .filter(Boolean);
  const sentences: Sentence[] = [];
  const isOpen = [...puzzle.generalClues, ...puzzle.specialRules].some((t) => TO_FIND_OUT.test(t));
  for (const person of people) {
    let ctx: PrevContext = {};
    for (const text of split(person.clue)) {
      if (/^the victim\.?$/i.test(text)) continue;
      const { test, next } = readSentence(text, person, ctx);
      ctx = next;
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
