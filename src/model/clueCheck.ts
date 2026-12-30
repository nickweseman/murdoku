import type { BoardState } from './attempt.ts';
import { clueSegments, termSquares, type ClueSegment } from './clueWords.ts';
import { readFloor } from './floors.ts';
import { parseSquare } from './geometry.ts';
import { genderFromClue } from './people.ts';
import { checkBasics, gridSquare, openSquares } from './play.ts';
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
const all = (truths: Truth[]): Truth => {
  let hasUnclear = false;
  let hasWaiting = false;
  for (let i = 0; i < truths.length; i++) {
    const t = truths[i];
    if (t === false) return false;
    if (t === 'unclear') hasUnclear = true;
    else if (t === 'waiting') hasWaiting = true;
  }
  return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : true;
};
const any = (truths: Truth[]): Truth => {
  let hasUnclear = false;
  let hasWaiting = false;
  for (let i = 0; i < truths.length; i++) {
    const t = truths[i];
    if (t === true) return true;
    if (t === 'unclear') hasUnclear = true;
    else if (t === 'waiting') hasWaiting = true;
  }
  return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : false;
};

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
      const open = openSquares(grid);
      const roomOf = new Map(
        grid.rooms.flatMap(({ id, squares }) => squares.map((square) => [square, id] as const)),
      );
      return [grid.id, { grid, onBoard, open, roomOf }];
    }),
  );
  const personById = new Map(people.map((p) => [p.id, p]));
  const roomOpenSquares = new Map(
    puzzle.grids.flatMap((grid) => {
      const open = grids.get(grid.id)!.open;
      return grid.rooms.map(
        (r) =>
          [
            r.id,
            r.squares
              .filter((sq) => open.has(sq))
              .map((sq) => ({ square: sq, ...parseSquare(sq) })),
          ] as const,
      );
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
  const seatSquares = new Set<string>();
  const unsureSeatSquares = new Set<string>();
  for (const grid of puzzle.grids) {
    for (const o of grid.objects) {
      if (SEAT_TYPES.has(o.type)) {
        for (const sq of o.squares) seatSquares.add(`${grid.id}|${sq}`);
      } else if (UNSURE_SEAT_TYPES.has(o.type)) {
        for (const sq of o.squares) unsureSeatSquares.add(`${grid.id}|${sq}`);
      }
    }
  }
  const isSitting: Test = (me) => {
    const key = `${me.gridId}|${me.square}`;
    if (seatSquares.has(key)) return true;
    if (unsureSeatSquares.has(key)) return 'unclear';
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
  // --- Dynamic roles & groups derived from board squares, card labels, and special rules --------

  const TASK_MAP: Record<string, string> = {
    hunter: 'hunttask',
    hunters: 'hunttask',
    fisher: 'fishtask',
    fishers: 'fishtask',
    toolmaker: 'tooltask',
    toolmakers: 'tooltask',
    gatherer: 'gathertask',
    gatherers: 'gathertask',
    'wolf tamer': 'wolftask',
    'wolf tamers': 'wolftask',
  };
  const objectsByType = (types: string[]) =>
    puzzle.grids.flatMap((g) => g.objects.filter((o) => types.includes(o.type)).map((o) => o.id));
  const taskObjs = (role: string) => {
    const t = TASK_MAP[role.toLowerCase()];
    return t ? objectsByType([t]) : [];
  };
  const allTaskObjs = objectsByType(['hunttask', 'fishtask', 'tooltask', 'gathertask', 'wolftask']);
  const bookObjs = (genre?: string) => {
    if (!genre) return objectsByType(['redbook', 'yellowbook', 'bluebook']);
    const g = genre.toLowerCase();
    if (g === 'romance') return objectsByType(['redbook']);
    if (g === 'crime') return objectsByType(['yellowbook']);
    if (g === 'sci-fi') return objectsByType(['bluebook']);
    return [];
  };
  const officeRoomIds = puzzle.grids.flatMap((g) =>
    g.rooms.filter((r) => /^office$/i.test(r.type ?? '')).map((r) => r.id),
  );
  const ceoRoomIds = puzzle.grids.flatMap((g) =>
    g.rooms.filter((r) => /ceo/i.test(r.name)).map((r) => r.id),
  );
  const hasOfficeOwnerRule = [...puzzle.generalClues, ...puzzle.specialRules].some((r) =>
    /office owner/i.test(r),
  );

  const dynamicGroups = new Map<string, Set<string>>();
  const addGroupMember = (groupName: string, id: string) => {
    const k = groupName.toLowerCase().replace(/s$/, '');
    const set = dynamicGroups.get(k) ?? new Set<string>();
    set.add(id);
    dynamicGroups.set(k, set);
  };
  const CARD_LABEL =
    /^(?:driver|jockey|chef|roman|gorilla|spectator|role unknown|the ringmaster|the clown|the firebreather)\.?$/i;
  for (const p of people) {
    for (const s of p.clue.split(/(?<!\bSt\.)(?<=[.!?])\s+(?=[“"(\p{Lu}])/u)) {
      const m = /^(driver|jockey|chef|roman|gorilla)\.?$/i.exec(s.trim());
      if (m) addGroupMember(m[1]!, p.id);
    }
  }
  if (dynamicGroups.has('gorilla')) {
    const gorillas = dynamicGroups.get('gorilla')!;
    for (const p of people) if (!gorillas.has(p.id)) addGroupMember('human', p.id);
  }
  const allRulesText = [...puzzle.generalClues, ...puzzle.specialRules].flatMap((r) =>
    r.split(/(?<=[.!?])\s+/),
  );
  let lastRangeGroup: Set<string> | undefined;
  for (const rule of allRulesText) {
    const rangeM = /^everyone from (\p{L}+) to (\p{L}+) (?:was|is) (?:a |an )?(\p{L}+)\.?$/iu.exec(
      rule.trim(),
    );
    if (rangeM) {
      const a = rangeM[1]!.toLowerCase();
      const b = rangeM[2]!.toLowerCase();
      const grp = rangeM[3]!;
      const matched = new Set<string>();
      for (const p of people) {
        const nm = p.name.toLowerCase();
        const inRange =
          a.length === 1 && b.length === 1
            ? nm[0]! >= a && nm[0]! <= b
            : nm >= a && nm <= `${b}\uffff`;
        if (inRange) {
          matched.add(p.id);
          addGroupMember(grp, p.id);
        }
      }
      lastRangeGroup = matched;
      continue;
    }
    const elseM = /^everyone else (?:was|is) (?:a |an )?(\p{L}+)\.?$/iu.exec(rule.trim());
    if (elseM && lastRangeGroup) {
      for (const p of people) {
        if (!lastRangeGroup.has(p.id)) addGroupMember(elseM[1]!, p.id);
      }
      lastRangeGroup = undefined;
      continue;
    }
    const listM = /^(.+?) (?:are|were) (\p{L}+)\.?$/iu.exec(rule.trim());
    if (listM) {
      const namesList = listM[1]!.split(/, and |, | and /).map((s) => s.trim().toLowerCase());
      const found = namesList.map((n) => people.find((p) => p.name.toLowerCase() === n));
      if (found.length >= 2 && found.every(Boolean)) {
        for (const p of found) addGroupMember(listM[2]!, p!.id);
      }
    }
  }
  const teamColRanges: { name: string; min: number; max: number }[] = [];
  for (const rule of allRulesText) {
    const tm = /every suspect in columns (\d+) to (\d+) was on team (\p{L}+)/iu.exec(rule);
    if (tm) {
      teamColRanges.push({
        name: tm[3]!.toLowerCase(),
        min: Number(tm[1]) - 1,
        max: Number(tm[2]) - 1,
      });
    }
  }
  const teamOfSpot = (spot: Spot): number | undefined => {
    if (teamColRanges.length < 2) return undefined;
    const idx = teamColRanges.findIndex((r) => spot.column >= r.min && spot.column <= r.max);
    return idx >= 0 ? idx : undefined;
  };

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
      if (words.length >= 2) {
        const lastTwo = `${words.at(-2)} ${words.at(-1)}`;
        addFamily(lastTwo, r.id);
        addFamily(`${lastTwo}s`, r.id);
        addFamily(`${lastTwo}es`, r.id);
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
  const mates = (me: Spot, spots: Spots): Spot[] => {
    const out: Spot[] = [];
    if (!me.room) return out;
    for (const o of spots.values()) {
      if (o.person.id !== me.person.id && o.room === me.room) out.push(o);
    }
    return out;
  };
  const mateCount = (me: Spot, spots: Spots): number => {
    if (!me.room) return 0;
    let count = 0;
    for (const o of spots.values()) {
      if (o.person.id !== me.person.id && o.room === me.room) count++;
    }
    return count;
  };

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
      .replace(/\bGuard['’]s Quarters\b/g, (whole) =>
        roomNames.has('Guards’ Quarters')
          ? 'Guards’ Quarters'
          : roomNames.has("Guards' Quarters")
            ? "Guards' Quarters"
            : whole,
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
    const hasChaabane =
      people.some((p) => p.name === 'Chaâbane') && !people.some((p) => p.name === 'Chika');
    const expanded = expandRooms(
      sentence
        .replace(/[’`]/g, "'")
        .replace(/\bChika\b/g, (whole) => (hasChaabane ? 'Chaâbane' : whole))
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
        // Check for capitalized room-family names (1 or 2 words) inside plain text.
        let text = segment.text;
        text = text.replace(/\b\p{Lu}[\p{L}'’]+ \p{Lu}[\p{L}'’]+\b/gu, (m) => {
          const fam = roomFamilies.get(m.toLowerCase());
          if (!fam?.length) return m;
          names.push({ text: m, rooms: fam, objects: [], people: [], grids: [] });
          return `«${names.length - 1}»`;
        });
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
    if (!found) {
      // Fallback for lowercase room-family words like “a sloop” when no object has that name.
      const bare = /^(?:the|a|an) (\p{L}+)$/u.exec(words)?.[1];
      return bare ? roomFamilies.get(bare) : undefined;
    }
    if (!found.rooms.length || found.people.length) return undefined;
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
  const traitOf = (person: Person, trait: 'glasses' | 'beard' | 'cap'): boolean | undefined => {
    if (person.portrait?.kind === 'parts') {
      const parts = person.portrait.parts;
      if (trait === 'glasses' && parts.glasses !== undefined) return parts.glasses !== 'none';
      if (trait === 'beard' && parts.beard !== undefined) return parts.beard !== 'none';
      if (trait === 'cap' && parts.hat !== undefined) return parts.hat === 'cap';
    }
    if (person.traits.length) {
      if (person.traits.some((t) => t.toLowerCase().includes(trait))) return true;
    }
    return undefined;
  };
  const objectsFull = new Map(
    puzzle.grids.flatMap(({ id: gridId, objects: on }) =>
      on.map((object) => [object.id, { gridId, object }] as const),
    ),
  );
  /** Front or back square of a 2+ square vehicle (`car`, `jeep`, `bus`, etc.), using rotation & flip. */
  const vehicleEnd = (id: string, end: 'front' | 'back'): string | undefined => {
    const entry = objectsFull.get(id);
    if (!entry) return undefined;
    const { squares, rotation, flipped } = entry.object;
    if (squares.length < 2) return undefined;
    const coords = squares.map((sq) => ({ sq, ...parseSquare(sq) }));
    const sameRow = coords.every((c) => c.row === coords[0]!.row);
    const sameCol = coords.every((c) => c.column === coords[0]!.column);
    if (sameRow) {
      coords.sort((a, b) => a.column - b.column);
      const frontIsRight = (rotation === 0) !== flipped;
      const wantRight = end === 'front' ? frontIsRight : !frontIsRight;
      return wantRight ? coords.at(-1)!.sq : coords[0]!.sq;
    }
    if (sameCol) {
      coords.sort((a, b) => a.row - b.row);
      const frontIsDown = (rotation === 90) !== flipped;
      const wantDown = end === 'front' ? frontIsDown : !frontIsDown;
      return wantDown ? coords.at(-1)!.sq : coords[0]!.sq;
    }
    return undefined;
  };
  const onVehicleEnd =
    (ids: string[], end: 'front' | 'back'): Test =>
    (me) =>
      ids.some((id) => {
        const entry = objectsFull.get(id);
        return entry?.gridId === me.gridId && vehicleEnd(id, end) === me.square;
      });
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
    [/^(?:someone|a person) (?:with|wearing) glasses$/, (p) => traitOf(p, 'glasses')],
    [
      /^a bearded man$/,
      (p) => {
        const g = genderOf(p);
        if (g === undefined) return undefined;
        if (g !== 'man') return false;
        return traitOf(p, 'beard');
      },
    ],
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
    const dyn = dynamicGroups.get(kind.toLowerCase().replace(/s$/, ''));
    if (dyn?.size) return ({ id }) => dyn.has(id);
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
    // Dynamic groups: “an employee”, “all employees”, “a zookeeper”
    const dynM = /^(?:(?:a|an|another|the|every|all) )?(\p{L}+)$/u.exec(words);
    if (dynM) {
      const dyn = dynamicGroups.get(dynM[1]!.toLowerCase().replace(/s$/, ''));
      if (dyn?.size) {
        const ids = people.filter((p) => p.id !== selfId && dyn.has(p.id)).map((p) => p.id);
        const isEvery = /^(?:every|all) /.test(words);
        return ids.length ? { ids, exact: false, ...(isEvery && { every: true }) } : undefined;
      }
    }
    // Task roles as people: “the Gatherer”, “the Hunter”, “both Hunters”, “everyone else with a task”
    const taskRoleM =
      /^(?:the |a |an |both )?(hunter|hunters|fisher|fishers|toolmaker|toolmakers|gatherer|gatherers|wolf tamer|wolf tamers|«\d+»)$/.exec(
        words,
      );
    if (taskRoleM && allTaskObjs.length) {
      const raw = taskRoleM[1]!;
      const roleName = /^«/.test(raw) ? (named(raw)?.text.toLowerCase() ?? '') : raw;
      const objs = taskObjs(roleName);
      if (objs.length) {
        const ids = people.filter((p) => p.id !== selfId).map((p) => p.id);
        const check = onObject(objs);
        const isBoth = words.startsWith('both ');
        if (isBoth) {
          return {
            ids,
            exact: false,
            every: true,
            match: (other, _me, spots) => check(other, spots),
          };
        }
        return { ids, exact: false, match: (other, _me, spots) => check(other, spots) };
      }
    }
    const everyoneTask = /^everyone else with a (task|«\d+»)$/.exec(words);
    if (everyoneTask && isWord(everyoneTask[1]!, /^task$/i) && allTaskObjs.length) {
      const ids = people.filter((p) => p.id !== selfId).map((p) => p.id);
      const check = onObject(allTaskObjs);
      return { ids, exact: false, every: true, match: (other, _me, spots) => check(other, spots) };
    }
    // Book readers: “a woman reading a Crime novel”
    const readerWho =
      /^(a (?:man|woman)|someone) reading (?:a )?(romance|crime|sci-fi)? ?novel$/.exec(words);
    if (readerWho) {
      const base = baseWho(readerWho[1]!, selfId, ownerId);
      const objs = bookObjs(readerWho[2]);
      if (base && objs.length) {
        const check = onObject(objs);
        return { ...base, match: (other, _me, spots) => check(other, spots) };
      }
    }
    // Office owners & CEO: “the CEO”, “an office owner”, “the only woman office owner”
    if (hasOfficeOwnerRule && officeRoomIds.length) {
      const ceoWord = /^the (ceo|«\d+»)$/.exec(words);
      if (ceoWord && isWord(ceoWord[1]!, /^ceo$/i) && ceoRoomIds.length) {
        const ids = people.filter((p) => p.id !== selfId).map((p) => p.id);
        return {
          ids,
          exact: false,
          match: (other, _me, spots) => inRoom(ceoRoomIds)(other, spots),
        };
      }
      const ownerWord = /^(?:an? )?(office|«\d+») owner$/.exec(words);
      if (ownerWord && isWord(ownerWord[1]!, /^office$/i)) {
        const ids = people.filter((p) => p.id !== selfId).map((p) => p.id);
        return {
          ids,
          exact: false,
          match: (other, _me, spots) => inRoom(officeRoomIds)(other, spots),
        };
      }
      const onlyOwner = /^the only (man|woman) (office|«\d+») owner$/.exec(words);
      if (onlyOwner && isWord(onlyOwner[2]!, /^office$/i)) {
        const fits = kindFilter(onlyOwner[1]!)!;
        if (!people.some((p) => fits(p) === undefined)) {
          const ids = people.filter((p) => p.id !== selfId && fits(p)).map((p) => p.id);
          return {
            ids,
            exact: false,
            match: (other, _me, spots) => inRoom(officeRoomIds)(other, spots),
          };
        }
      }
    }
    // “the ball” when “The Ball” is a Person in the case
    if (words === 'the ball') {
      const ball = people.find((p) => /^the ball$/i.test(p.name));
      if (ball) return { ids: [ball.id], exact: true };
    }
    const only =
      /^the only (person|suspect|man|woman|«\d+»|\p{L}+) (?:who (?:was|is) )?(.+)$/u.exec(words);
    if (only) {
      const test = onlyTest(only[1]!, only[2]!);
      const fits = kindFilter(only[1]!);
      const ids = people
        .filter((p) => p.id !== selfId && (!fits || fits(p) !== false))
        .map(({ id }) => id);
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
    const ids = who.ids;
    if (who.every) {
      let hasUnclear = false;
      let hasWaiting = false;
      for (let i = 0; i < ids.length; i++) {
        const spot = spots.get(ids[i]!);
        if (!spot) {
          hasWaiting = true;
          continue;
        }
        let t: Truth;
        if (who.match) {
          const m = who.match(spot, me, spots);
          if (m === false) continue;
          if (m === 'waiting') {
            hasWaiting = true;
            continue;
          }
          if (m === 'unclear') {
            hasUnclear = true;
            continue;
          }
          t = fits(spot);
        } else {
          t = fits(spot);
        }
        if (t === false) return false;
        if (t === 'unclear') hasUnclear = true;
        else if (t === 'waiting') hasWaiting = true;
      }
      return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : true;
    }
    let hasUnclear = false;
    let hasWaiting = false;
    for (let i = 0; i < ids.length; i++) {
      const spot = spots.get(ids[i]!);
      if (!spot) {
        hasWaiting = true;
        continue;
      }
      let t: Truth;
      if (who.match) {
        const m = who.match(spot, me, spots);
        if (m === false) continue;
        const f = fits(spot);
        if (f === false) continue;
        t =
          m === 'unclear' || f === 'unclear'
            ? 'unclear'
            : m === 'waiting' || f === 'waiting'
              ? 'waiting'
              : true;
      } else {
        t = fits(spot);
      }
      if (t === true) return true;
      if (t === 'unclear') hasUnclear = true;
      else if (t === 'waiting') hasWaiting = true;
    }
    return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : false;
  };

  // --- Single statements about one person ------------------------------------------------------

  const onObjectCache = new Map<string, Test>();
  const onObject = (ids: string[]): Test => {
    const cacheKey = ids.join(',');
    const cached = onObjectCache.get(cacheKey);
    if (cached) return cached;
    const sqSet = new Set<string>();
    for (const id of ids) {
      const { gridId, squares } = objects.get(id)!;
      for (const sq of squares) sqSet.add(`${gridId}|${sq}`);
    }
    const fn: Test = (me) => sqSet.has(`${me.gridId}|${me.square}`);
    onObjectCache.set(cacheKey, fn);
    return fn;
  };
  const beltPlatesBeside = [...puzzle.generalClues, ...puzzle.specialRules].some((r) =>
    /considered to be beside that plate/i.test(r),
  );
  const PLATE_TYPES = new Set(['temaki', 'makiplate', 'nigiriplate']);
  const besideObjectCache = new Map<string, Test>();
  const besideObject = (ids: string[]): Test => {
    const cacheKey = ids.join(',');
    const cached = besideObjectCache.get(cacheKey);
    if (cached) return cached;
    const sqSet = new Set<string>();
    for (const id of ids) {
      const { gridId, squares, type } = objects.get(id)!;
      if (type === 'cat' && squares.length === 4) {
        for (const sq of squares) sqSet.add(`${gridId}|${sq}`);
        continue;
      }
      const { onBoard, roomOf } = grids.get(gridId)!;
      const crossWall = closedIn.has(id) || (beltPlatesBeside && PLATE_TYPES.has(type));
      const own = new Set(squares);
      for (const sq of squares) {
        const oRoom = roomOf.get(sq);
        for (const { square: adj } of neighbors(sq, onBoard)) {
          if (!adj || own.has(adj)) continue;
          if (!crossWall && (!oRoom || roomOf.get(adj) !== oRoom)) continue;
          sqSet.add(`${gridId}|${adj}`);
        }
      }
    }
    const fn: Test = (me) => sqSet.has(`${me.gridId}|${me.square}`);
    besideObjectCache.set(cacheKey, fn);
    return fn;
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
    !me.room ? 'unclear' : mateCount(me, spots) ? false : everybody(spots) || 'waiting';

  /** Like anyOf(..., sameRoom), but returns false immediately if no unoccupied open square in me.room can satisfy who.match/extra. */
  const inSameRoomWith = (who: Who, me: Spot, spots: Spots, extra?: (o: Spot) => Truth): Truth => {
    const res = anyOf(who, me, spots, (o) =>
      extra ? all([sameRoom(me, o), extra(o)]) : sameRoom(me, o),
    );
    if (res !== 'waiting' || who.every || !me.room) return res;
    // If an already-placed candidate in me.room hasn't failed match/extra (only waiting/unclear), they can still satisfy it.
    for (const id of who.ids) {
      const o = spots.get(id);
      if (!o || !sameRoom(me, o)) continue;
      if (who.match && who.match(o, me, spots) === false) continue;
      if (extra && extra(o) === false) continue;
      return 'waiting';
    }
    const roomSqs = roomOpenSquares.get(me.room);
    if (!roomSqs || roomSqs.length < 2) return false;
    const unplaced = who.ids.filter((id) => !spots.has(id));
    if (!unplaced.length) return false;
    if (!who.match && !extra) {
      let occ = 1;
      for (const s of spots.values()) {
        if (s.room === me.room && s.person.id !== me.person.id) occ++;
      }
      return occ < roomSqs.length ? 'waiting' : false;
    }
    const occupied = new Set<string>();
    for (const s of spots.values()) if (s.gridId === me.gridId) occupied.add(s.square);
    occupied.add(me.square);
    for (const sq of roomSqs) {
      if (occupied.has(sq.square)) continue;
      for (const id of unplaced) {
        const dummy: Spot = {
          person: personById.get(id)!,
          gridId: me.gridId,
          square: sq.square,
          row: sq.row,
          column: sq.column,
          room: me.room,
        };
        if (who.match && who.match(dummy, me, spots) === false) continue;
        if (extra && extra(dummy) === false) continue;
        return 'waiting';
      }
    }
    return false;
  };

  const direction =
    (steps: { way: Way; count?: number }[], who: Who): Test =>
    (me, spots) => {
      const res = anyOf(who, me, spots, (other) =>
        all(
          steps.map(({ way, count }) => {
            const run = puzzle.multiGridShading;
            const upright = way === 'north' || way === 'south';
            const runs = run === 'continuous' || run === (upright ? 'rows' : 'columns');
            if (me.gridId !== other.gridId && !runs) return false;
            const far = distance(way, me, other);
            return count === undefined ? far > 0 : far === count;
          }),
        ),
      );
      if (res !== 'waiting' || who.every || !who.ids.length) return res;
      const run = puzzle.multiGridShading;
      const { grid, open } = grids.get(me.gridId)!;
      let targetRow: number | undefined;
      let targetCol: number | undefined;
      for (const { way, count } of steps) {
        const upright = way === 'north' || way === 'south';
        const runs = run === 'continuous' || run === (upright ? 'rows' : 'columns');
        if (puzzle.grids.length > 1 && runs) return 'waiting';
        const minStep = count ?? 1;
        if (way === 'north') {
          if (me.row + minStep >= grid.rows) return false;
          if (count !== undefined) targetRow = me.row + count;
        } else if (way === 'south') {
          if (me.row - minStep < 0) return false;
          if (count !== undefined) targetRow = me.row - count;
        } else if (way === 'west') {
          if (me.column + minStep >= grid.columns) return false;
          if (count !== undefined) targetCol = me.column + count;
        } else if (way === 'east') {
          if (me.column - minStep < 0) return false;
          if (count !== undefined) targetCol = me.column - count;
        }
      }
      if (targetRow !== undefined && targetCol !== undefined) {
        if (!open.has(`${targetRow},${targetCol}`)) return false;
      }
      return 'waiting';
    };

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
    // Task roles: “The Hunter”, “A Toolmaker”, “had a task”, “had no task”, “the northernmost person with a task”
    if (allTaskObjs.length) {
      const hadTask = /^had (a|no) (task|«\d+»)$/.exec(words);
      if (hadTask && isWord(hadTask[2]!, /^task$/i)) {
        return hadTask[1] === 'a'
          ? onObject(allTaskObjs)
          : (me, spots) => not(onObject(allTaskObjs)(me, spots));
      }
      const selfTask = /^(?:the |a |an )?(hunter|fisher|toolmaker|gatherer|wolf tamer|«\d+»)$/.exec(
        words,
      );
      if (selfTask) {
        const raw = selfTask[1]!;
        const roleName = /^«/.test(raw) ? (named(raw)?.text.toLowerCase() ?? '') : raw;
        const objs = taskObjs(roleName);
        if (objs.length) return onObject(objs);
      }
      const taskSuper = /^the (north|south|east|west)(?:ern)?most person with a (task|«\d+»)$/.exec(
        words,
      );
      if (taskSuper && isWord(taskSuper[2]!, /^task$/i)) {
        const way = taskSuper[1] as Way;
        const hasTask = onObject(allTaskObjs);
        return (me, spots) => {
          if (hasTask(me, spots) !== true) return false;
          const peers = others(me, spots).filter((o) => hasTask(o, spots) === true);
          if (peers.some((o) => o.gridId === me.gridId && distance(way, me, o) <= 0)) return false;
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “One of the penguins” -> standing on a penguin object
    const oneOfObj = /^one of the («\d+»)$/.exec(words);
    if (oneOfObj) {
      const objs = objectsIn(oneOfObj[1]!);
      if (objs) return onObject(objs);
    }
    // “in the same square as the volleyball”
    const sameSqObj = /^in the same square as (.+)$/.exec(words);
    if (sameSqObj) {
      const things = objectsIn(sameSqObj[1]!);
      if (things) return onObject(things);
    }
    // Book genres: “reading a Crime novel”, “reading a romance novel”, “reading a novel”
    const readingBook = /^reading (?:a )?(romance|crime|sci-fi)? ?novel$/.exec(words);
    if (readingBook) {
      const objs = bookObjs(readingBook[1]);
      if (objs.length) return onObject(objs);
    }
    // Portrait traits: “had a beard”, “wore glasses”, “wore a cap”
    const hasTraitAtom = /^(?:had a (beard)|wore (glasses)|wore a (cap)|wearing (glasses))$/.exec(
      words,
    );
    if (hasTraitAtom) {
      const trait = (hasTraitAtom[1] ?? hasTraitAtom[2] ?? hasTraitAtom[3] ?? hasTraitAtom[4]) as
        'glasses' | 'beard' | 'cap';
      if (!people.some((p) => traitOf(p, trait) === undefined)) {
        return (me) => !!traitOf(me.person, trait);
      }
    }
    // Vehicle seats: “in the front/back (seat) of a car/truck”, “inside a car, in the back”, “in a car or a bus, in the driver's seat”
    const seatMatch =
      /^(?:sitting )?(?:in|inside) the (front|back)(?: seat)? of (?:a|an|the) (.+)$/.exec(words) ??
      /^(?:sitting )?(?:in|inside) (?:a|an|the) (.+?), in the (front|back)(?: seat)?$/.exec(words);
    if (seatMatch) {
      const isSwapped = words.includes(', in the ');
      const end = (isSwapped ? seatMatch[2] : seatMatch[1]) as 'front' | 'back';
      const target = (isSwapped ? seatMatch[1] : seatMatch[2])!;
      const things = objectsIn(target);
      if (things) return onVehicleEnd(things, end);
    }
    const driverSeat = /^in (?:a|the) («\d+») or (?:a|the) («\d+»), in the driver's seat$/.exec(
      words,
    );
    if (driverSeat) {
      const a = objectsIn(driverSeat[1]!);
      const b = objectsIn(driverSeat[2]!);
      if (a && b) return onVehicleEnd([...a, ...b], 'front');
    }
    const westSeat = /^on (?:a|the) («\d+»), on its (west|east|north|south)(?:ern)?most seat$/.exec(
      words,
    );
    if (westSeat) {
      const things = objectsIn(westSeat[1]!);
      const way = westSeat[2] as Way;
      if (things) {
        return (me) =>
          things.some((id) => {
            const entry = objectsFull.get(id);
            if (entry?.gridId !== me.gridId || !entry.object.squares.includes(me.square)) {
              return false;
            }
            const coords = entry.object.squares.map(parseSquare);
            if (way === 'west') return me.column === Math.min(...coords.map((c) => c.column));
            if (way === 'east') return me.column === Math.max(...coords.map((c) => c.column));
            if (way === 'north') return me.row === Math.min(...coords.map((c) => c.row));
            return me.row === Math.max(...coords.map((c) => c.row));
          });
      }
    }
    // “in his own hut”, “in one of his own rooms”, “in his Living Room”
    if (selfPerson) {
      const ownRoom =
        /^(?:in|on) (?:one of )?(?:his|her|their) (?:own )?(rooms?|areas?|huts?|units?|apartments?|«\d+»(?: room)?)$/.exec(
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
      return (me) => {
        const w = marked.water!.get(me.gridId)!;
        return !w.has(me.square) && nextTo(me).some((sq) => w.has(sq));
      };
    }
    const floorMatch = /^on (?:the |a )?(grass|sand)(?: square)?$/.exec(words);
    if (floorMatch) {
      return (me) => {
        const { grid } = grids.get(me.gridId)!;
        const floor = grid.floors[me.square];
        return !!floor && readFloor(floor).base === floorMatch[1];
      };
    }
    if (/^in the last remaining (?:square|position|space)$/.test(words)) {
      return (me, spots) => {
        if (!me.person.isVictim) return true;
        const count = mateCount(me, spots);
        return !me.room
          ? 'unclear'
          : count > 1
            ? false
            : everybody(spots)
              ? count === 1
              : 'waiting';
      };
    }
    if (/^alone(?: in (?:his|her|their|the|a) (?:room|area))?$/.test(words)) return alone;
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
    if (ownerId && /^in (?:a|the) corner of (?:his|her|their) (?:room|area)$/.test(words)) {
      return (me, spots) => {
        const owner = spots.get(ownerId);
        if (!owner) return 'waiting';
        if (!me.room || !owner.room) return 'unclear';
        return sameRoom(me, owner) && marked.corner!.get(me.gridId)!.has(me.square);
      };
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
        const count = mateCount(me, spots);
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
        const present = all(parts.map((who) => inSameRoomWith(who!, me, spots)));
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
          !me.room ? 'unclear' : all(parts.map((who) => inSameRoomWith(who!, me, spots)));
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
    // “west of the Nile” / “east of the River” (direction of a room — uses the room's row/column span so winding rivers work accurately)
    const dirRoom = new RegExp(`^(${WAY}) of (.+)$`).exec(words);
    if (dirRoom) {
      const rids = roomsIn(dirRoom[2]!);
      if (rids && rids.length === 1) {
        const rid = rids[0]!;
        const b = roomBounds.get(rid);
        const way = dirRoom[1] as Way;
        if (b) {
          const roomObj = puzzle.grids
            .flatMap((g) => g.rooms.map((r) => ({ gridId: g.id, room: r })))
            .find((x) => x.room.id === rid);
          const rowMinC = new Map<number, number>();
          const rowMaxC = new Map<number, number>();
          const colMinR = new Map<number, number>();
          const colMaxR = new Map<number, number>();
          if (roomObj) {
            for (const sq of roomObj.room.squares) {
              const { row, column } = parseSquare(sq);
              rowMinC.set(row, Math.min(rowMinC.get(row) ?? Infinity, column));
              rowMaxC.set(row, Math.max(rowMaxC.get(row) ?? -Infinity, column));
              colMinR.set(column, Math.min(colMinR.get(column) ?? Infinity, row));
              colMaxR.set(column, Math.max(colMaxR.get(column) ?? -Infinity, row));
            }
          }
          return (me) => {
            if (me.room === rid) return false;
            if (way === 'west') return me.column < (rowMinC.get(me.row) ?? b.minC);
            if (way === 'east') return me.column > (rowMaxC.get(me.row) ?? b.maxC);
            if (way === 'north') return me.row < (colMinR.get(me.column) ?? b.minR);
            return me.row > (colMaxR.get(me.column) ?? b.maxR);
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
    // “sitting 3 columns west of …”
    const sittingDir = /^sitting (.+)$/.exec(words);
    if (sittingDir) {
      const d = readDirection(sittingDir[1]!, selfId, ownerId);
      if (d) return (me, spots) => all([isSitting(me, spots), d(me, spots)]);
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

    const only =
      /^the only (person|suspect|man|woman|«\d+»|\p{L}+) (?:who (?:was|is) )?(.+)$/u.exec(words);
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
      const scopeFamily =
        !isGridScope && isWord(withRoom[3]!, /^island$/i)
          ? (roomsIn(withRoom[3]!) ?? roomFamilies.get('island'))
          : undefined;
      if (dir && who && who.exact && who.ids.length === 1) {
        const wantSame = withRoom[2] === 'the same';
        return (me, spots) => {
          if (scopeFamily && (!me.room || !scopeFamily.includes(me.room))) return false;
          const other = spots.get(who.ids[0]!);
          const scopeMatch: Truth = !other
            ? 'waiting'
            : isGridScope
              ? (me.gridId === other.gridId) === wantSame
              : !me.room || !other.room
                ? 'unclear'
                : scopeFamily && !scopeFamily.includes(other.room)
                  ? false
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

    const withEitherTask = /^with either (?:the |a )?(.+?) or (?:the |a )?(.+)$/.exec(words);
    if (withEitherTask)
      return join([`with ${withEitherTask[1]}`, `with ${withEitherTask[2]}`], any);
    const aloneWithWho = /^alone with (a (?:man|woman)) who was (.+)$/.exec(words);
    if (aloneWithWho) {
      const who = whoIn(`${aloneWithWho[1]} who was ${aloneWithWho[2]}`, selfId, ownerId);
      if (who) {
        return (me, spots) => {
          if (!me.room) return 'unclear';
          const count = mates(me, spots).length;
          if (count > 1) return false;
          const present = inSameRoomWith(who, me, spots);
          return all([present, everybody(spots) ? count === 1 : 'waiting']);
        };
      }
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
    const aloneOwn =
      /^alone (in (?:his|her|their) (?:own )?(?:«\d+»(?: room)?|huts?|rooms?|areas?))$/.exec(words);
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
    const mascot = /^the (?:(\p{L}+)|«(\d+)»)'s? mascot$/u.exec(words);
    if (mascot) {
      const teamName = (mascot[1] ?? names[Number(mascot[2])]?.text ?? '').toLowerCase();
      const range = teamColRanges.find((r) => r.name === teamName);
      if (range) return (spot) => spot.column >= range.min && spot.column <= range.max;
    }
    const myGender = genderOf(me);
    const leadPronoun = /^(he|she|they|it) (?:was|is|were) /.exec(words)?.[1];
    // Cross-sentence references (uses `prevSentence` when present; standalone pronouns stay unread).
    if (prevSentence) {
      // 1. “He was in the Lounge. Someone else was in the room.”
      if (/^someone else was in the room$/.test(words))
        return (spot, spots) => not(alone(spot, spots));
      // 2. “She was on the Rampart. Everyone there was beside a barrel.” / “Everyone there wore a cap / glasses / had a beard.”
      const everyoneThere =
        /^everyone there (?:was (.+)|(had a beard|wore glasses|wore a cap))$/.exec(words);
      if (everyoneThere) {
        const pred = readAtom(everyoneThere[1] ?? everyoneThere[2]!);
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
              const mine = finalPred(spot, spots);
              if (mine === false) return false;
              const o = spots.get(otherId);
              if (!o) return 'waiting';
              return all([mine, finalPred(o, spots)]);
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
      // “There was a woman one row north of him. She was on a ship.” / “The woman was the Wolf Tamer.”
      const theGenderM = /^the (man|woman) was (.+)$/.exec(words);
      if (
        (leadPronoun === 'she' && myGender === 'man') ||
        (leadPronoun === 'he' && myGender === 'woman') ||
        theGenderM
      ) {
        const wantKind = theGenderM
          ? `a ${theGenderM[1]!}`
          : leadPronoun === 'she'
            ? 'a woman'
            : 'a man';
        const body = words.replace(/^(?:he|she|the man|the woman) (?:was|is) /, '');
        const pred = readPhrase(body);
        if (pred) {
          const savedNames = names;
          const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
          const prevThere = /^there was (a (?:man|woman)) (.+)$/.exec(prevWords);
          const prevWith =
            /\bwith\b/.test(prevWords) && prevWords.includes(wantKind) ? wantKind : undefined;
          const prevWho =
            prevThere && prevThere[1] === wantKind
              ? whoIn(prevThere[1]!, me.id, me.id)
              : prevWith
                ? whoIn(prevWith, me.id, me.id)
                : undefined;
          const prevPred =
            prevThere && prevThere[1] === wantKind
              ? readPhrase(prevThere[2]!, undefined, me.id)
              : undefined;
          names = savedNames;
          if (prevWho && prevPred) {
            return (spot, spots) =>
              anyOf(prevWho, spot, spots, (o) => all([prevPred(o, spots), pred(o, spots)]));
          }
          if (prevWho && prevWith) {
            return (spot, spots) =>
              !spot.room ? 'unclear' : inSameRoomWith(prevWho, spot, spots, (o) => pred(o, spots));
          }
        }
      }
      // “They were on opposing teams.” / “Those women were on opposing teams.”
      if (
        /^(?:they|those (?:men|women)) were on opposing teams$/.test(words) &&
        teamColRanges.length >= 2
      ) {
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
          const otherId = prevNamed[0]!.people[0]!;
          return (spot, spots) => {
            const o = spots.get(otherId);
            if (!o) return 'waiting';
            const t1 = teamOfSpot(spot);
            const t2 = teamOfSpot(o);
            return t1 === undefined || t2 === undefined ? 'unclear' : t1 !== t2;
          };
        }
        if (/^those women/.test(words)) {
          return (spot, spots) => {
            const inHere = mates(spot, spots).filter((o) => genderOf(o.person) === 'woman');
            if (inHere.length < 2) return everybody(spots) ? false : 'waiting';
            const teams = new Set(inHere.map(teamOfSpot));
            return teams.size >= 2;
          };
        }
      }
      // “Someone there had a task.”
      const someoneThereTask = /^someone there had a (task|«\d+»)$/.exec(words);
      if (someoneThereTask && isWord(someoneThereTask[1]!, /^task$/i) && allTaskObjs.length) {
        const hasTask = onObject(allTaskObjs);
        return (spot, spots) => {
          if (!spot.room) return 'unclear';
          const inHere = [spot, ...mates(spot, spots)];
          if (inHere.some((s) => hasTask(s, spots) === true)) return true;
          return everybody(spots) ? false : 'waiting';
        };
      }
      // Kaiten Sushi: “The sushi type was the same as Daiko's plate.” / “She was the only customer beside this type of sushi.”
      if (beltPlatesBeside) {
        const plateTypesOf = (spot: Spot): Set<string> => {
          const allAdj = neighbors(spot.square, grids.get(spot.gridId)!.onBoard)
            .map(({ square }) => square)
            .filter((s): s is string => !!s);
          const found = new Set<string>();
          for (const { gridId, squares, type } of objects.values()) {
            if (gridId !== spot.gridId || !PLATE_TYPES.has(type)) continue;
            if (!squares.includes(spot.square) && squares.some((sq) => allAdj.includes(sq))) {
              found.add(type);
            }
          }
          return found;
        };
        const sameSushi =
          /^the (?:sushi|«\d+») type was the same as («\d+»)'s (?:plate|«\d+»)$/.exec(words);
        if (sameSushi) {
          const who = whoIn(sameSushi[1]!, me.id);
          if (who?.exact && who.ids.length === 1) {
            return (spot, spots) => {
              const o = spots.get(who.ids[0]!);
              if (!o) return 'waiting';
              const a = plateTypesOf(spot);
              const b = plateTypesOf(o);
              return [...a].some((t) => b.has(t));
            };
          }
        }
        if (/^(?:he|she) was the only customer beside this type of (?:sushi|«\d+»)$/.test(words)) {
          const chefs = dynamicGroups.get('chef') ?? new Set<string>();
          return (spot, spots) => {
            const mine = plateTypesOf(spot);
            if (!mine.size) return false;
            const otherCustomers = others(spot, spots).filter((o) => !chefs.has(o.person.id));
            const unique = [...mine].some((t) =>
              otherCustomers.every((o) => !plateTypesOf(o).has(t)),
            );
            if (!unique) return false;
            return everybody(spots) || 'waiting';
          };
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
      /^(?:(?:he|she|they|it) (?:(?:was|is|were) |(?=had |occupied |did not occupy ))|(?:his|her|their) square was )?(not )?(.+)$/.exec(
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
    // “She and Julia were on the same team.”
    const sameTeam = /^(?:he|she) and («\d+») were on the same team$/.exec(words);
    if (sameTeam && teamColRanges.length >= 2) {
      const who = whoIn(sameTeam[1]!, me.id);
      if (who?.exact && who.ids.length === 1) {
        return (spot, spots) => {
          const o = spots.get(who.ids[0]!);
          if (!o) return 'waiting';
          const t1 = teamOfSpot(spot);
          const t2 = teamOfSpot(o);
          return t1 === undefined || t2 === undefined ? 'unclear' : t1 === t2;
        };
      }
    }
    // “No one had a task in his area.”
    const noOneTask = /^no one had a (task|«\d+») in (?:his|her|their) (?:room|area)$/.exec(words);
    if (noOneTask && isWord(noOneTask[1]!, /^task$/i) && allTaskObjs.length) {
      const hasTask = onObject(allTaskObjs);
      return (spot, spots) => {
        if (!spot.room) return 'unclear';
        const inHere = [spot, ...mates(spot, spots)];
        if (inHere.some((s) => hasTask(s, spots) === true)) return false;
        return everybody(spots) || 'waiting';
      };
    }
    // “Only one office owner was south of her.” / “There were exactly three office owners who were west of her.”
    const countOwnersDir = new RegExp(
      `^(?:only|there were exactly) (${COUNT}) (office|«\\d+») owners? (?:who )?(?:was|were) (${WAY}) of (?:him|her|them)$`,
    ).exec(words);
    if (
      countOwnersDir &&
      isWord(countOwnersDir[2]!, /^office$/i) &&
      hasOfficeOwnerRule &&
      officeRoomIds.length
    ) {
      const n = numberOf(countOwnersDir[1]!)!;
      const way = countOwnersDir[3] as Way;
      return (spot, spots) => {
        const matches = others(spot, spots).filter(
          (o) =>
            !!o.room &&
            officeRoomIds.includes(o.room) &&
            o.gridId === spot.gridId &&
            distance(way, o, spot) > 0,
        ).length;
        return matches > n ? false : everybody(spots) ? matches === n : 'waiting';
      };
    }
    // “The Hunter was a man.” (when printed on a person's card)
    const cardTaskGender =
      /^the (hunter|fisher|toolmaker|gatherer|wolf tamer|«\d+») was a (man|woman)$/.exec(words);
    if (cardTaskGender && allTaskObjs.length) {
      const raw = cardTaskGender[1]!;
      const roleName = /^«/.test(raw) ? (named(raw)?.text.toLowerCase() ?? '') : raw;
      const objs = taskObjs(roleName);
      const fits = kindFilter(cardTaskGender[2]!)!;
      if (objs.length && !people.some((p) => fits(p) === undefined)) {
        const check = onObject(objs);
        return (_spot, spots) => {
          const who = [...spots.values()].filter((s) => check(s, spots) === true);
          if (who.some((s) => !fits(s.person))) return false;
          return everybody(spots) ? who.length > 0 : 'waiting';
        };
      }
    }
    // “Like any suspect, no other character was in his row or column.”
    if (
      /^like any suspect, no other character was in (?:his|her|their) row or column$/.test(words)
    ) {
      return (spot, spots) => {
        const clash = others(spot, spots).some(
          (o) => o.gridId === spot.gridId && (o.row === spot.row || o.column === spot.column),
        );
        return clash ? false : everybody(spots) || 'waiting';
      };
    }
    // “All employees were northwest of him.”
    const allGroupDir = /^all (\p{L}+) were (.+? of (?:him|her|them))$/u.exec(words);
    if (allGroupDir) {
      const dyn = dynamicGroups.get(allGroupDir[1]!.toLowerCase().replace(/s$/, ''));
      const pred = readDirection(allGroupDir[2]!, undefined, me.id);
      if (dyn?.size && pred) {
        const targets = people.filter((p) => p.id !== me.id && dyn.has(p.id));
        return (_spot, spots) =>
          all(
            targets.map((p) => {
              const o = spots.get(p.id);
              return o ? pred(o, spots) : 'waiting';
            }),
          );
      }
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
          return (spot, spots) => (!spot.room ? 'unclear' : inSameRoomWith(who, spot, spots));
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
            !spot.room ? 'unclear' : inSameRoomWith(who, spot, spots, (o) => pred(o, spots));
        }
      } else {
        const who = whoIn(rest, me.id, me.id);
        if (who) {
          return (spot, spots) => (!spot.room ? 'unclear' : inSameRoomWith(who, spot, spots));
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
            : all([inSameRoomWith(man, spot, spots), inSameRoomWith(woman, spot, spots)]);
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
          const there = inSameRoomWith(who, spot, spots);
          return mate[1] === 'no' ? not(there) : there;
        })
      );
    }
    const roomAll =
      /^(everyone|no one) in (?:his|her|their) (?:room|area) (?:was (.+?)|(had a beard|wore glasses|wore a cap))(?:, including (?:himself|herself|themselves))?$/.exec(
        words,
      );
    if (roomAll) {
      const pred = readAtom(roomAll[2] ?? roomAll[3]!);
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
    const mentionsSameRoom =
      /\b(?:in (?:a|the) corner of|in) (?:his|her|their|the same) (?:room|area)\b/;
    const otherCheck = (whoText: string, predText: string): Test | undefined => {
      if (!mentionsMe.test(`${whoText} ${predText}`)) return undefined;
      const cleanWho = whoText.replace(/^at least one /, 'a ');
      const who = whoIn(cleanWho, me.id, me.id);
      const pred = readPhrase(predText, undefined, me.id);
      if (!who || !pred) return undefined;
      if (mentionsSameRoom.test(`${whoText} ${predText}`)) {
        return (spot, spots) =>
          !spot.room ? 'unclear' : inSameRoomWith(who, spot, spots, (o) => pred(o, spots));
      }
      // Static geometric feasibility cache per square of `me` (100% sound: if no open square on the
      // board can satisfy `pred` for any candidate in `who.ids` given only `spot`, it can never hold).
      const staticOk = new Map<string, boolean>();
      const allOpenSpots =
        !who.every && who.ids.length
          ? puzzle.grids.flatMap((g) => {
              const { open, roomOf } = grids.get(g.id)!;
              return [...open].map((sq) => ({
                gridId: g.id,
                square: sq,
                ...parseSquare(sq),
                room: roomOf.get(sq),
              }));
            })
          : undefined;
      return (spot, spots) => {
        const res = anyOf(who, spot, spots, (o) => pred(o, spots));
        if (res !== 'waiting' || !allOpenSpots) return res;
        const key = `${spot.gridId}|${spot.square}`;
        let ok = staticOk.get(key);
        if (ok === undefined) {
          const oneSpot: Spots = new Map([[spot.person.id, spot]]);
          ok = false;
          outer: for (const sq of allOpenSpots) {
            if (sq.gridId === spot.gridId && sq.square === spot.square) continue;
            for (const id of who.ids) {
              const dummy: Spot = { person: personById.get(id)!, ...sq };
              if (who.match && who.match(dummy, spot, oneSpot) === false) continue;
              if (pred(dummy, oneSpot) === false) continue;
              ok = true;
              break outer;
            }
          }
          staticOk.set(key, ok);
        }
        return ok ? 'waiting' : false;
      };
    };
    const thereWas = /^there was (.+)$/.exec(words);
    if (thereWas) {
      // “There was someone else in his room who was not beside a table or a shelf.”
      const whoNot = /^(.+?) who (?:was|is) not (.+)$/.exec(thereWas[1]!);
      if (whoNot) {
        const who = whoIn(whoNot[1]!, me.id, me.id);
        const pred = readPhrase(whoNot[2]!, undefined, me.id);
        if (who && pred) {
          return (spot, spots) => anyOf(who, spot, spots, (o) => not(pred(o, spots)));
        }
      }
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
        return (spots) => {
          const truths = [...spots.values()]
            .filter((spot) => onGlyph(spot, spots) === true)
            .map((spot) => alone(spot, spots));
          return all(everybody(spots) ? truths : [...truths, 'waiting']);
        };
      }
    }
    if (/^«\d+»: anyone on this square cannot be alone$/.test(words)) {
      const glyphs = puzzle.grids.flatMap((g) =>
        g.objects.filter((o) => o.type === 'rasymbol').map((o) => o.id),
      );
      if (glyphs.length) {
        const onGlyph = onObject(glyphs);
        return (spots) => {
          const truths = [...spots.values()]
            .filter((spot) => onGlyph(spot, spots) === true)
            .map((spot) => not(alone(spot, spots)));
          return all(everybody(spots) ? truths : [...truths, 'waiting']);
        };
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
        const left = people.length - spots.size;
        if (empty < count || empty - left > count) return false;
        return everybody(spots) ? empty === count : 'waiting';
      };
    }
    const emptyOfKind = new RegExp(
      `^there (?:was|were|is|are) (?:exactly )?(${COUNT}) empty («\\d+»|.+)$`,
    ).exec(words);
    if (emptyOfKind) {
      const ids = roomsIn(emptyOfKind[2]!) ?? roomFamilies.get(emptyOfKind[2]!);
      if (ids) {
        const count = numberOf(emptyOfKind[1]!)!;
        return (spots) => {
          const used = new Set([...spots.values()].map(({ room }) => room));
          const empty = ids.filter((id) => !used.has(id)).length;
          const left = people.length - spots.size;
          if (empty < count || empty - left > count) return false;
          return everybody(spots) ? empty === count : 'waiting';
        };
      }
    }
    const noRoomWith = new RegExp(
      `^(?:there (?:was|were) )?no (?:room|area) (?:with|contained) exactly (${COUNT}) (?:person|people)$`,
    ).exec(words);
    if (noRoomWith) {
      const n = numberOf(noRoomWith[1]!)!;
      return (spots) => {
        const counts = new Map<string, number>();
        for (const spot of spots.values()) {
          if (spot.room) counts.set(spot.room, (counts.get(spot.room) ?? 0) + 1);
        }
        const stuck = [...counts.values()].filter((c) => c === n).length;
        if (stuck > people.length - spots.size) return false;
        return everybody(spots) ? stuck === 0 : 'waiting';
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
          const needed = ids.reduce((sum, id) => sum + Math.max(0, n - (counts.get(id) ?? 0)), 0);
          if (needed === 0) return true;
          if (needed > people.length - spots.size) return false;
          return 'waiting';
        };
      }
    }
    const lines = new RegExp(
      `^(?:there (?:was|were|is|are)|(?:this|each) grid has) (?:exactly )?(${COUNT}) empty (row|column)s?(?: on each (?:grid|train car|car|floor))?$`,
    ).exec(words);
    if (lines) {
      const line = lines[2] as 'row' | 'column';
      const count = numberOf(lines[1]!)!;
      const perGrid = words.startsWith('each grid') || words.includes(' on each ');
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
    // “Either the top row or the bottom row was empty.”
    if (
      /^either (?:the )?(?:top row|<row \d+>) or (?:the )?(?:bottom row|<row \d+>) was empty$/.test(
        words,
      ) &&
      puzzle.grids.length === 1
    ) {
      const grid = puzzle.grids[0]!;
      return (spots) => {
        const topEmpty = ![...spots.values()].some((s) => s.row === 0);
        const botEmpty = ![...spots.values()].some((s) => s.row === grid.rows - 1);
        if (!topEmpty && !botEmpty) return false;
        return everybody(spots) || 'waiting';
      };
    }
    // “A penguin can only be occupied by Hopper.”
    const onlyOccupiedBy = /^(?:a|an) («\d+») can only be occupied by («\d+»)$/.exec(words);
    if (onlyOccupiedBy) {
      const objs = objectsIn(onlyOccupiedBy[1]!);
      const who = whoIn(onlyOccupiedBy[2]!);
      if (objs && who?.exact && who.ids.length === 1) {
        const allowedId = who.ids[0]!;
        const on = onObject(objs);
        return (spots) => {
          for (const s of spots.values()) {
            if (s.person.id !== allowedId && on(s, spots) === true) return false;
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Annie, Ben, and Carl were in their respective apartments.”
    const respectiveApts =
      /^(.+?) were in their respective (?:apartments?|rooms?|areas?|offices?|houses?)$/.exec(words);
    if (respectiveApts) {
      const tokens = respectiveApts[1]!.split(/, and |, | and /).map((t) => t.trim());
      const pairs = tokens
        .map((t) => {
          const w = whoIn(t);
          if (!w?.exact || w.ids.length !== 1) return undefined;
          const person = people.find((p) => p.id === w.ids[0]);
          if (!person) return undefined;
          const rids = ownRoomsOf(person);
          return rids.length ? { id: person.id, rids } : undefined;
        })
        .filter((x): x is { id: string; rids: string[] } => !!x);
      if (pairs.length >= 2 && pairs.length === tokens.length) {
        return (spots) =>
          all(
            pairs.map(({ id, rids }) => {
              const s = spots.get(id);
              return s ? inRoom(rids)(s, spots) : 'waiting';
            }),
          );
      }
    }
    // “Chefs: Ayumi and Bunta were chefs, alone together in the Chefs’ Island.”
    const aloneTogetherIn =
      /^(?:(?:[\p{L} ]+|«\d+»):\s*)?(«\d+») and («\d+») were (?:chefs|«\d+»|\p{L}+), alone together in (.+)$/u.exec(
        words,
      );
    if (aloneTogetherIn) {
      const w1 = whoIn(aloneTogetherIn[1]!);
      const w2 = whoIn(aloneTogetherIn[2]!);
      const rids = roomsIn(aloneTogetherIn[3]!);
      if (w1?.exact && w2?.exact && w1.ids.length === 1 && w2.ids.length === 1 && rids) {
        const pair = new Set([w1.ids[0]!, w2.ids[0]!]);
        return (spots) => {
          for (const s of spots.values()) {
            const inIt = !!s.room && rids.includes(s.room);
            if (pair.has(s.person.id) ? !inIt : inIt) return false;
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Reading: Six of these people were on book squares, reading their latest discovery.”
    const onBookCount = new RegExp(
      `^(?:reading:\\s*)?(${COUNT}) of these people were on book squares(?:, .+)?$`,
    ).exec(words);
    if (onBookCount && bookObjs().length) {
      const n = numberOf(onBookCount[1]!)!;
      const onBook = onObject(bookObjs());
      return (spots) => {
        const count = [...spots.values()].filter((s) => onBook(s, spots) === true).length;
        return counted(count, spots, n, n);
      };
    }
    // “All owners occupy their own office, including the CEO.”
    if (
      /^all owners occupy their own office(?:, including the ceo)?$/.test(words) &&
      officeRoomIds.length
    ) {
      return (spots) => {
        const used = new Set([...spots.values()].map((s) => s.room));
        const missing = officeRoomIds.filter((id) => !used.has(id)).length;
        if (missing === 0) return true;
        if (missing > people.length - spots.size) return false;
        return 'waiting';
      };
    }
    // “Even-numbered holes have an even number of occupants…” / “Odd-numbered holes have an odd number of occupants.”
    const holeParity =
      /^(even|odd)-numbered (?:holes|«\d+») have an (even|odd) number of occupants/.exec(words);
    if (holeParity) {
      const targetParity = holeParity[1] === 'even' ? 0 : 1;
      const wantParity = holeParity[2] === 'even' ? 0 : 1;
      const holeIds = puzzle.grids.flatMap((g) =>
        g.rooms
          .filter((r) => {
            const n = roomNumber(r.id);
            return n !== undefined && n % 2 === targetParity;
          })
          .map((r) => r.id),
      );
      if (holeIds.length) {
        return (spots) => {
          let wrong = 0;
          for (const id of holeIds) {
            const c = [...spots.values()].filter((s) => s.room === id).length;
            if (c % 2 !== wantParity) wrong++;
          }
          if (wrong > people.length - spots.size) return false;
          return everybody(spots) ? wrong === 0 : 'waiting';
        };
      }
    }
    // “There were four people per car (three in the Engine Car)…”
    const perCar = new RegExp(
      `^there were (${COUNT}) people per car \\((${COUNT}) in the («\\d+»)\\)`,
    ).exec(words);
    if (perCar && puzzle.grids.length > 1) {
      const usual = numberOf(perCar[1]!)!;
      const special = numberOf(perCar[2]!)!;
      const specialGrids = gridsIn(perCar[3]!) ?? [];
      return (spots) =>
        all(
          puzzle.grids.map((g) => {
            const cap = specialGrids.includes(g.id) ? special : usual;
            const c = [...spots.values()].filter((s) => s.gridId === g.id).length;
            return c > cap ? false : everybody(spots) ? c === cap : 'waiting';
          }),
        );
    }
    // “Two grids are empty.” / “Every grid is either empty or full.” (The Village: House A & Village Square = 4, others = 2)
    if (puzzle.grids.length > 1 && /^two grids are empty$/.test(words)) {
      return (spots) => {
        const used = new Set([...spots.values()].map((s) => s.gridId));
        const empty = puzzle.grids.length - used.size;
        return empty < 2 ? false : everybody(spots) ? empty === 2 : 'waiting';
      };
    }
    if (
      puzzle.grids.length > 1 &&
      (/^every grid is either empty or full$/.test(words) ||
        /^each other grid: 2 people$/.test(words))
    ) {
      const cap4Rule = allRulesText.find((r) => /: 4 people\.?$/i.test(r.trim()));
      const cap2Rule = allRulesText.find((r) => /each other grid: 2 people/i.test(r));
      if (cap4Rule && cap2Rule) {
        const cap4Raw = cap4Rule
          .replace(/: 4 people\.?$/i, '')
          .trim()
          .toLowerCase();
        const cap4Names = [cap4Raw, ...cap4Raw.split(/ and |, /).map((s) => s.trim())];
        return (spots) =>
          all(
            puzzle.grids.map((g) => {
              const cap = cap4Names.includes(g.name.toLowerCase()) ? 4 : 2;
              const c = [...spots.values()].filter((s) => s.gridId === g.id).length;
              if (c > cap) return false;
              return everybody(spots) ? c === 0 || c === cap : 'waiting';
            }),
          );
      }
    }
    // “Anna, Betsy, and Gideon were each in their respective areas / apartments / inside their own Unit.”
    const respective =
      /^(.+?) were each (?:in their respective (?:areas|rooms|apartments)|inside their own (?:unit|«\d+»))$/.exec(
        words,
      );
    if (respective) {
      const parts = respective[1]!.split(/, and |, | and /).map((p) => whoIn(p));
      if (parts.length >= 2 && parts.every((w) => w?.exact && w.ids.length === 1)) {
        const pairs = parts.map((w) => {
          const p = people.find((x) => x.id === w!.ids[0])!;
          return [p.id, ownRoomsOf(p)] as const;
        });
        if (pairs.every(([, rids]) => rids.length > 0)) {
          return (spots) =>
            all(
              pairs.map(([id, rids]) => {
                const s = spots.get(id);
                return s ? inRoom(rids)(s, spots) : 'waiting';
              }),
            );
        }
      }
    }
    // “The murderer and the victim were in the Private Table area.”
    const murdAndVic = /^the murderer and the victim were (?:in|on) (.+)$/.exec(words);
    if (murdAndVic) {
      const rids = roomsIn(murdAndVic[1]!);
      const vic = people.find((p) => p.isVictim);
      if (rids && vic) {
        return (spots) => {
          const vs = spots.get(vic.id);
          if (!vs) return 'waiting';
          if (!vs.room || !rids.includes(vs.room)) return false;
          const m = mates(vs, spots).length;
          return m > 1 ? false : everybody(spots) ? m === 1 : 'waiting';
        };
      }
    }
    // “There was a man and a woman on the Altar.”
    const genManWoman = /^there was a man and a woman ((?:in|on) .+)$/.exec(words);
    if (genManWoman) {
      const pred = readAtom(genManWoman[1]!);
      const man = whoIn('a man');
      const woman = whoIn('a woman');
      if (pred && man && woman) {
        return (spots) => {
          const hasMan = any(
            man.ids.map((id) => {
              const s = spots.get(id);
              return s ? pred(s, spots) : 'waiting';
            }),
          );
          const hasWoman = any(
            woman.ids.map((id) => {
              const s = spots.get(id);
              return s ? pred(s, spots) : 'waiting';
            }),
          );
          return all([hasMan, hasWoman]);
        };
      }
    }
    // “Three catapults each had exactly one person beside them.” / “No one was beside the other two catapults.”
    const nObjsBeside = new RegExp(
      `^(${COUNT}) («\\d+») each had exactly (${COUNT}) (?:person|people) beside them$`,
    ).exec(words);
    if (nObjsBeside) {
      const wantObjs = numberOf(nObjsBeside[1]!)!;
      const objs = objectsIn(nObjsBeside[2]!);
      const perObj = numberOf(nObjsBeside[3]!)!;
      if (objs) {
        return (spots) => {
          let matchCount = 0;
          let possible = 0;
          for (const id of objs) {
            const check = besideObject([id]);
            const c = [...spots.values()].filter((s) => check(s, spots) === true).length;
            if (c === perObj) matchCount++;
            if (c <= perObj) possible++;
          }
          if (possible < wantObjs) return false;
          return everybody(spots) ? matchCount >= wantObjs : 'waiting';
        };
      }
    }
    const noneBesideOther = new RegExp(`^no one was beside the other (${COUNT}) («\\d+»)$`).exec(
      words,
    );
    if (noneBesideOther) {
      const wantEmpty = numberOf(noneBesideOther[1]!)!;
      const objs = objectsIn(noneBesideOther[2]!);
      if (objs) {
        return (spots) => {
          let zeroCount = 0;
          for (const id of objs) {
            const check = besideObject([id]);
            const c = [...spots.values()].filter((s) => check(s, spots) === true).length;
            if (c === 0) zeroCount++;
          }
          if (zeroCount < wantEmpty) return false;
          return everybody(spots) ? zeroCount >= wantEmpty : 'waiting';
        };
      }
    }
    // “At least one person was beside each type of object and animal.” (The Market)
    if (/^at least one person was beside each type of object and (?:animal|«\d+»)$/.test(words)) {
      const listRule = allRulesText.find((r) => /as pictured beside the clue:/i.test(r));
      const allTypes = new Set(
        puzzle.grids.flatMap((g) => g.objects.filter((o) => o.type !== 'mud').map((o) => o.type)),
      );
      if (listRule && allTypes.size) {
        const groupsByType = [...allTypes].map((t) => objectsByType([t]));
        return (spots) =>
          all(
            groupsByType.map((ids) => {
              const check = besideObject(ids);
              const hit = [...spots.values()].some((s) => check(s, spots) === true);
              return hit ? true : everybody(spots) ? false : 'waiting';
            }),
          );
      }
    }
    // “Two crocodiles were in an empty row.”
    const nObjEmptyLine = new RegExp(`^(${COUNT}) («\\d+») were in an empty (row|column)$`).exec(
      words,
    );
    if (nObjEmptyLine && puzzle.grids.length === 1) {
      const n = numberOf(nObjEmptyLine[1]!)!;
      const objs = objectsIn(nObjEmptyLine[2]!);
      const axis = nObjEmptyLine[3] as 'row' | 'column';
      if (objs) {
        return (spots) => {
          const used = new Set([...spots.values()].map((s) => s[axis]));
          let count = 0;
          for (const id of objs) {
            const linesOfObj = new Set(objects.get(id)!.squares.map((sq) => parseSquare(sq)[axis]));
            if ([...linesOfObj].every((l) => !used.has(l))) count++;
          }
          if (count < n) return false;
          return everybody(spots) ? count >= n : 'waiting';
        };
      }
    }
    // “One mule occupies both empty columns.” / “One of the boats is entirelyinside the two empty columns.”
    const objInTwoEmpty =
      /^(?:one («\d+») occupies both empty (row|column)s|one of the («\d+») is entirely ?inside the two empty (row|column)s)$/.exec(
        words,
      );
    if (objInTwoEmpty && puzzle.grids.length === 1) {
      const objs = objectsIn((objInTwoEmpty[1] ?? objInTwoEmpty[3])!);
      const axis = (objInTwoEmpty[2] ?? objInTwoEmpty[4]) as 'row' | 'column';
      if (objs) {
        return (spots) => {
          const used = new Set([...spots.values()].map((s) => s[axis]));
          const ok = objs.some((id) => {
            const linesOfObj = new Set(objects.get(id)!.squares.map((sq) => parseSquare(sq)[axis]));
            return [...linesOfObj].every((l) => !used.has(l));
          });
          if (!ok) return false;
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “There was an empty row directly above each person on a Trail.”
    const emptyAboveEach =
      /^there was an empty row directly above each person (?:in|on) (.+)$/.exec(words);
    if (emptyAboveEach) {
      const rids = roomsIn(emptyAboveEach[1]!);
      if (rids) {
        return (spots) => {
          const onTrail = [...spots.values()].filter((s) => !!s.room && rids.includes(s.room));
          for (const s of onTrail) {
            if (s.row === 0) return false;
            if ([...spots.values()].some((o) => o.gridId === s.gridId && o.row === s.row - 1)) {
              return false;
            }
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “For every man beside a table, a woman was beside the same table.”
    const forEveryBesideSame =
      /^for every (man|woman) beside (?:a|an) («\d+»), a (man|woman) was beside the same («\d+»)$/.exec(
        words,
      );
    if (forEveryBesideSame) {
      const f1 = kindFilter(forEveryBesideSame[1]!)!;
      const f2 = kindFilter(forEveryBesideSame[3]!)!;
      const objs = objectsIn(forEveryBesideSame[2]!);
      if (objs && !people.some((p) => f1(p) === undefined || f2(p) === undefined)) {
        return (spots) => {
          if (!everybody(spots)) return 'waiting';
          for (const id of objs) {
            const check = besideObject([id]);
            const has1 = [...spots.values()].some((s) => f1(s.person) && check(s, spots) === true);
            if (!has1) continue;
            const has2 = [...spots.values()].some((s) => f2(s.person) && check(s, spots) === true);
            if (!has2) return false;
          }
          return true;
        };
      }
    }
    // “A, B, and C must be in a Noble area (crown).” / “D, E, F, G, and H cannot be in a Noble area (crown).”
    const initCrown =
      /^([a-z](?:, [a-z])*,? and [a-z]) (must be|cannot be) in a (?:noble|«\d+») area \(crown\)$/.exec(
        words,
      );
    if (initCrown) {
      const inits = initCrown[1]!.split(/, and |, | and /).map((x) => x.trim().toUpperCase());
      const targets = people.filter((p) => inits.includes(p.initial.toUpperCase()));
      const crownedIds = puzzle.grids.flatMap((g) =>
        g.rooms.filter((r) => /^(?:royal|noble)$/i.test(r.type ?? '')).map((r) => r.id),
      );
      if (targets.length && crownedIds.length) {
        const wantIn = initCrown[2] === 'must be';
        return (spots) =>
          all(
            targets.map((p) => {
              const s = spots.get(p.id);
              if (!s) return 'waiting';
              return inRoom(crownedIds)(s, spots) === wantIn;
            }),
          );
      }
    }
    // “One person is a Gatherer.” / “Two people are Hunters.” / “Three people are Hunters.”
    const taskCountRule = new RegExp(
      `^(${COUNT}) (?:person is|people are) (?:a |an )?(hunter|hunters|fisher|fishers|toolmaker|toolmakers|gatherer|gatherers|wolf tamer|wolf tamers|«\\d+»)$`,
    ).exec(words);
    if (taskCountRule && allTaskObjs.length) {
      const n = numberOf(taskCountRule[1]!)!;
      const raw = taskCountRule[2]!;
      const roleName = /^«/.test(raw) ? (named(raw)?.text.toLowerCase() ?? '') : raw;
      const objs = taskObjs(roleName);
      if (objs.length) {
        const check = onObject(objs);
        return (spots) => {
          const count = [...spots.values()].filter((s) => check(s, spots) === true).length;
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    // “The Hunter was a man.”
    const taskGenderRule =
      /^the (hunter|fisher|toolmaker|gatherer|wolf tamer|«\d+») was a (man|woman)$/.exec(words);
    if (taskGenderRule && allTaskObjs.length) {
      const raw = taskGenderRule[1]!;
      const roleName = /^«/.test(raw) ? (named(raw)?.text.toLowerCase() ?? '') : raw;
      const objs = taskObjs(roleName);
      const fits = kindFilter(taskGenderRule[2]!)!;
      if (objs.length && !people.some((p) => fits(p) === undefined)) {
        const check = onObject(objs);
        return (spots) => {
          const who = [...spots.values()].filter((s) => check(s, spots) === true);
          if (who.some((s) => !fits(s.person))) return false;
          return everybody(spots) ? who.length > 0 : 'waiting';
        };
      }
    }
    // “Red/Yellow/Blue squares with a book: There was exactly one Romance/Crime/Sci-Fi novel reader.”
    const bookCountRule = new RegExp(
      `^.+?: there (?:was|were) exactly (${COUNT}) (romance|crime|sci-fi) novel readers?$`,
    ).exec(words);
    if (bookCountRule) {
      const n = numberOf(bookCountRule[1]!)!;
      const objs = bookObjs(bookCountRule[2]!);
      if (objs.length) {
        const check = onObject(objs);
        return (spots) => {
          const count = [...spots.values()].filter((s) => check(s, spots) === true).length;
          return count > n ? false : everybody(spots) ? count === n : 'waiting';
        };
      }
    }
    // “Only Zookeepers could be in Habitats.” / “Drivers were the only people on Tracks.”
    const onlyGroupIn =
      /^only («\d+»|\p{L}+) (?:can|could) be (?:in|on) (.+)$/u.exec(words) ??
      /^(«\d+»|\p{L}+) were the only people (?:in|on) (.+)$/u.exec(words);
    if (onlyGroupIn) {
      const fits = kindFilter(onlyGroupIn[1]!);
      const rids = roomsIn(onlyGroupIn[2]!);
      if (fits && rids && !people.some((p) => fits(p) === undefined)) {
        return (spots) => {
          for (const s of spots.values()) {
            if (s.room && rids.includes(s.room) && !fits(s.person)) return false;
          }
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “Each Habitat had at least one Zookeeper in it.”
    const eachRoomHasGroup = new RegExp(
      `^each («\\d+») had at least (${COUNT}) («\\d+»|\\p{L}+) in it$`,
      'u',
    ).exec(words);
    if (eachRoomHasGroup) {
      const rids = roomsIn(eachRoomHasGroup[1]!);
      const n = numberOf(eachRoomHasGroup[2]!)!;
      const fits = kindFilter(eachRoomHasGroup[3]!);
      if (rids && fits && !people.some((p) => fits(p) === undefined)) {
        return (spots) =>
          all(
            rids.map((id) => {
              const count = [...spots.values()].filter(
                (s) => s.room === id && fits(s.person),
              ).length;
              return count >= n ? true : everybody(spots) ? false : 'waiting';
            }),
          );
      }
    }
    // “Every Driver was sitting in the front of a truck.” / “No employees were in a chair or in a car.” / “No human was on the border of the grid.”
    const universal =
      /^(every|all|no) (man|men|woman|women|person|people|«\d+»|\p{L}+) (?:was|were|is|are) (.+)$/u.exec(
        words,
      );
    if (universal) {
      const fits = kindFilter(universal[2]!);
      const pred = readPhrase(universal[3]!);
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
      /^(?:there was a different number of people in each|every) («\d+»|\p{L}+)(?: had a unique number of people(?: \(0 is possible\))?)?$/u.exec(
        words,
      );
    if (uniquePerRoom) {
      const rids = roomsIn(uniquePerRoom[1]!) ?? roomFamilies.get(uniquePerRoom[1]!);
      if (rids && rids.length > 1) {
        return (spots) => {
          const counts = rids
            .map((id) => [...spots.values()].filter((s) => s.room === id).length)
            .sort((a, b) => a - b);
          let needed = 0;
          let prev = -1;
          for (const c of counts) {
            const target = Math.max(c, prev + 1);
            needed += target - c;
            prev = target;
          }
          if (needed > people.length - spots.size) return false;
          return everybody(spots) ? needed === 0 : 'waiting';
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
          let c1 = 0;
          let c2 = 0;
          for (const s of spots.values()) {
            if (p1(s, spots) === true) c1++;
            if (p2(s, spots) === true) c2++;
          }
          const rem = people.length - spots.size;
          if (c1 > n1 || c2 > n2 || c1 + rem < n1 || c2 + rem < n2) return false;
          return rem === 0 ? c1 === n1 && c2 === n2 : 'waiting';
        };
      }
    }
    // “Everyone on the Windy Trail wore a cap.” / “Everyone on the Rocky Trail wore glasses.”
    const everyoneInRoomTrait =
      /^everyone (?:in|on) (.+?) (had a beard|wore glasses|wore a cap)$/.exec(words);
    if (everyoneInRoomTrait) {
      const rids = roomsIn(everyoneInRoomTrait[1]!);
      const pred = readAtom(everyoneInRoomTrait[2]!);
      if (rids && pred) {
        return (spots) => {
          const inHere = [...spots.values()].filter((s) => !!s.room && rids.includes(s.room));
          const truths = inHere.map((s) => pred(s, spots));
          if (truths.includes(false)) return false;
          if (truths.includes('unclear')) return 'unclear';
          return everybody(spots) || 'waiting';
        };
      }
    }
    // “In the Movie Area, any people in cars are either all sitting in the front seat or all sitting in the back seat.”
    const allFrontOrBack =
      /^in (.+?), any people in («\d+») are either all sitting in the front seat or all sitting in the back seat$/.exec(
        words,
      );
    if (allFrontOrBack) {
      const rids = roomsIn(allFrontOrBack[1]!);
      const cars = objectsIn(allFrontOrBack[2]!);
      if (rids && cars) {
        const onCar = onObject(cars);
        const onFront = onVehicleEnd(cars, 'front');
        const onBack = onVehicleEnd(cars, 'back');
        return (spots) => {
          const riders = [...spots.values()].filter(
            (s) => !!s.room && rids.includes(s.room) && onCar(s, spots) === true,
          );
          const allF = riders.every((s) => onFront(s, spots) === true);
          const allB = riders.every((s) => onBack(s, spots) === true);
          if (!allF && !allB) return false;
          return everybody(spots) || 'waiting';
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
  // --- Outlaw existential validation (checks whether some valid outlaw subset satisfies all outlaw clues without revealing who the outlaws are) ---

  const outlawCountRule = allRulesText
    .map((r) =>
      new RegExp(`^there(?:\\s+(?:is|are)|['’]s) (?:exactly )?(${COUNT}) outlaws?\\b`, 'i').exec(
        r.trim(),
      ),
    )
    .find(Boolean);
  const outlawCount = outlawCountRule ? numberOf(outlawCountRule[1]!.toLowerCase()) : undefined;
  type OutlawTest = (spots: Spots, outlaws: Set<string>) => Truth;
  const outlawForced = new Set<string>();
  const outlawExcluded = new Set<string>();
  const outlawTests: OutlawTest[] = [];
  const outlawSentenceIndices: number[] = [];
  const outlawClueOwners = new Set<string>();
  let outlawNeedsAll = false;

  const readOutlawPersonSentence = (
    sentence: string,
    me: Person,
    prevSentence?: string,
  ): OutlawTest | undefined => {
    const words = spoken(sentence).replace(/[.!*,]+$/, '');
    if (/^an outlaw$/.test(words)) {
      outlawForced.add(me.id);
      return (_spots, outlaws) => outlaws.has(me.id);
    }
    if (/^not (?:an|the) outlaw$/.test(words)) {
      outlawExcluded.add(me.id);
      return (_spots, outlaws) => !outlaws.has(me.id);
    }
    const outlawCandidates = (outlaws: Set<string>) => [...outlaws].filter((id) => id !== me.id);
    const anyOutlaw = (
      spots: Spots,
      outlaws: Set<string>,
      fits: (o: Spot, self: Spot) => Truth,
    ): Truth => {
      const self = spots.get(me.id);
      if (!self) return 'waiting';
      let hasCandidate = false;
      let hasUnclear = false;
      let hasWaiting = false;
      for (const id of outlaws) {
        if (id === me.id) continue;
        hasCandidate = true;
        const o = spots.get(id);
        if (!o) {
          hasWaiting = true;
          continue;
        }
        const t = fits(o, self);
        if (t === true) return true;
        if (t === 'unclear') hasUnclear = true;
        else if (t === 'waiting') hasWaiting = true;
      }
      if (!hasCandidate) return false;
      return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : false;
    };
    const allOutlaws = (
      spots: Spots,
      outlaws: Set<string>,
      fits: (o: Spot, self: Spot) => Truth,
    ): Truth => {
      const self = spots.get(me.id);
      if (!self) return 'waiting';
      let hasUnclear = false;
      let hasWaiting = false;
      for (const id of outlaws) {
        if (id === me.id) continue;
        const o = spots.get(id);
        if (!o) {
          hasWaiting = true;
          continue;
        }
        const t = fits(o, self);
        if (t === false) return false;
        if (t === 'unclear') hasUnclear = true;
        else if (t === 'waiting') hasWaiting = true;
      }
      return hasUnclear ? 'unclear' : hasWaiting ? 'waiting' : true;
    };

    // “He was with an/the outlaw.” / “He was not with an outlaw.”
    const withOutlaw = /^(?:he|she) was (not )?with (?:an|the) outlaw$/.exec(words);
    if (withOutlaw) {
      const neg = !!withOutlaw[1];
      return (spots, outlaws) => {
        const res = anyOutlaw(spots, outlaws, (o, self) =>
          !self.room || !o.room ? 'unclear' : sameRoom(self, o),
        );
        return neg ? not(res) : res;
      };
    }
    // “The outlaw was not in his area.” / “There were no outlaws in her area.”
    if (
      /^the outlaw was not in (?:his|her|their) (?:room|area)$/.test(words) ||
      /^there were no outlaws in (?:his|her|their) (?:room|area)$/.test(words)
    ) {
      return (spots, outlaws) => {
        if (outlaws.has(me.id)) return false;
        return allOutlaws(spots, outlaws, (o, self) =>
          !self.room || !o.room ? 'unclear' : !sameRoom(self, o),
        );
      };
    }
    // “She was in the Lobby with an outlaw.” / “She was in the Main Hall with an outlaw who was beside the piano.”
    const inRoomWithOutlaw =
      /^(?:he|she) was (?:in|on) (.+?) with (?:an|the) outlaw(?: who was (.+))?$/.exec(words);
    if (inRoomWithOutlaw) {
      const rids = roomsIn(inRoomWithOutlaw[1]!);
      const extra = inRoomWithOutlaw[2] ? readAtom(inRoomWithOutlaw[2]!) : undefined;
      if (rids && (!inRoomWithOutlaw[2] || extra)) {
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self) return 'waiting';
          const mine = inRoom(rids)(self, spots);
          if (mine !== true) return mine;
          return anyOutlaw(spots, outlaws, (o) =>
            extra ? all([sameRoom(self, o), extra(o, spots)]) : sameRoom(self, o),
          );
        };
      }
    }
    // “There was an outlaw beside dynamite/gold ore in her area.”
    const outlawBesideInArea =
      /^there was an outlaw (beside .+) in (?:his|her|their) (?:room|area)$/.exec(words);
    if (outlawBesideInArea) {
      const pred = readAtom(outlawBesideInArea[1]!);
      if (pred) {
        // Precompute which rooms contain at least one open square satisfying `pred`.
        const validRooms = new Set<string>();
        const empty: Spots = new Map();
        for (const g of puzzle.grids) {
          for (const r of g.rooms) {
            const sqs = roomOpenSquares.get(r.id) ?? [];
            if (sqs.length < 2) continue;
            if (
              sqs.some(
                (sq) =>
                  pred(
                    {
                      person: me,
                      gridId: g.id,
                      square: sq.square,
                      row: sq.row,
                      column: sq.column,
                      room: r.id,
                    },
                    empty,
                  ) !== false,
              )
            ) {
              validRooms.add(r.id);
            }
          }
        }
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self) return 'waiting';
          if (self.room && !validRooms.has(self.room)) return false;
          return anyOutlaw(spots, outlaws, (o, self2) => all([sameRoom(self2, o), pred(o, spots)]));
        };
      }
    }
    // “All outlaws were south of her.”
    const allOutlawsDir = new RegExp(`^all outlaws were (${WAY}) of (?:him|her|them)$`).exec(words);
    if (allOutlawsDir) {
      const way = allOutlawsDir[1] as Way;
      return (spots, outlaws) =>
        allOutlaws(spots, outlaws, (o, self) =>
          o.gridId !== self.gridId ? 'unclear' : distance(way, o, self) > 0,
        );
    }
    // “There was an outlaw exactly one column west of him.”
    const thereOutlawDir = new RegExp(
      `^there was an outlaw (?:exactly )?(${COUNT}) (rows?|columns?) (${WAY}) of (?:him|her|them)$`,
    ).exec(words);
    if (thereOutlawDir) {
      const n = numberOf(thereOutlawDir[1]!)!;
      const way = thereOutlawDir[3] as Way;
      if (thereOutlawDir[2]!.startsWith('row') === (way === 'north' || way === 'south')) {
        return (spots, outlaws) =>
          anyOutlaw(spots, outlaws, (o, self) =>
            o.gridId !== self.gridId ? 'unclear' : distance(way, o, self) === n,
          );
      }
    }
    // “She was (exactly N rows/columns) <way> of an/the outlaw (who was ... / in her car).”
    const dirOutlaw = new RegExp(
      `^(?:he|she) was (?:(?:exactly )?(${COUNT}) (rows?|columns?) )?(${WAY}) of (?:an|the) outlaw(?: (?:who was (.+)|(in (?:his|her|their) car)))?$`,
    ).exec(words);
    if (dirOutlaw) {
      const n = dirOutlaw[1] ? numberOf(dirOutlaw[1])! : undefined;
      const way = dirOutlaw[3] as Way;
      const validUnit =
        !dirOutlaw[2] || dirOutlaw[2].startsWith('row') === (way === 'north' || way === 'south');
      const extra = dirOutlaw[4] ? readAtom(dirOutlaw[4], undefined, me.id) : undefined;
      const sameCar = !!dirOutlaw[5];
      if (validUnit && (!dirOutlaw[4] || extra)) {
        // Precompute geometric feasibility on single-grid boards (e.g. “one column east of an outlaw who was on the Balcony”).
        const singleG = puzzle.grids.length === 1 ? puzzle.grids[0]! : undefined;
        const singleOpen = singleG
          ? [...grids.get(singleG.id)!.open].map((sq) => ({
              square: sq,
              ...parseSquare(sq),
              room: grids.get(singleG.id)!.roomOf.get(sq),
            }))
          : undefined;
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self) return 'waiting';
          if (singleG && singleOpen) {
            const minStep = n ?? 1;
            if (way === 'north' && self.row + minStep >= singleG.rows) return false;
            if (way === 'south' && self.row - minStep < 0) return false;
            if (way === 'west' && self.column + minStep >= singleG.columns) return false;
            if (way === 'east' && self.column - minStep < 0) return false;
            if (extra) {
              const possible = singleOpen.some((sq) => {
                const dummy: Spot = { person: me, gridId: singleG.id, ...sq };
                const d = distance(way, self, dummy);
                if (n === undefined ? d <= 0 : d !== n) return false;
                return extra(dummy, spots) !== false;
              });
              if (!possible) return false;
            }
          }
          return anyOutlaw(spots, outlaws, (o, self2) => {
            if (sameCar && o.gridId !== self2.gridId) return false;
            if (!sameCar && o.gridId !== self2.gridId) return 'unclear';
            const d = distance(way, self2, o);
            const okDir = n === undefined ? d > 0 : d === n;
            return extra ? all([okDir, extra(o, spots)]) : okDir;
          });
        };
      }
    }
    // “He was west of Harry and south of exactly one outlaw.”
    const dirAndExactOutlaw = new RegExp(
      `^(?:he|she) was (.+? of «\\d+») and (${WAY}) of exactly (${COUNT}) outlaws?$`,
    ).exec(words);
    if (dirAndExactOutlaw) {
      const dir1 = readDirection(dirAndExactOutlaw[1]!, me.id);
      const way = dirAndExactOutlaw[2] as Way;
      const n = numberOf(dirAndExactOutlaw[3]!)!;
      if (dir1) {
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self) return 'waiting';
          const first = dir1(self, spots);
          if (first === false) return false;
          const ids = outlawCandidates(outlaws);
          const placed = ids.map((id) => spots.get(id));
          if (placed.some((p) => !p)) return first === 'unclear' ? 'unclear' : 'waiting';
          const count = placed.filter(
            (o) => o!.gridId === self.gridId && distance(way, self, o!) > 0,
          ).length;
          return all([first, count === n]);
        };
      }
    }
    // “She was north of two outlaws and south of a woman outlaw.”
    const twoAndGenderOutlaw = new RegExp(
      `^(?:he|she) was (${WAY}) of (${COUNT}) outlaws and (${WAY}) of a (man|woman) outlaw$`,
    ).exec(words);
    if (twoAndGenderOutlaw) {
      const w1 = twoAndGenderOutlaw[1] as Way;
      const n1 = numberOf(twoAndGenderOutlaw[2]!)!;
      const w2 = twoAndGenderOutlaw[3] as Way;
      const fits = kindFilter(twoAndGenderOutlaw[4]!)!;
      if (!people.some((p) => fits(p) === undefined)) {
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self) return 'waiting';
          const ids = outlawCandidates(outlaws);
          const placed = ids.map((id) => spots.get(id));
          if (placed.some((p) => !p)) return 'waiting';
          const c1 = placed.filter(
            (o) => o!.gridId === self.gridId && distance(w1, self, o!) > 0,
          ).length;
          const has2 = placed.some(
            (o) => fits(o!.person) && o!.gridId === self.gridId && distance(w2, self, o!) > 0,
          );
          return c1 >= n1 && has2;
        };
      }
    }
    // “Exactly one outlaw was beside it.” (after “There was a <obj> in her area.” or “She was in a carriage.”)
    if (/^exactly one outlaw was beside it$/.test(words) && prevSentence) {
      const savedNames = names;
      const prevWords = spoken(prevSentence).replace(/[.!*,]+$/, '');
      const prevObjMatch =
        /^there was (?:a|an) («\d+») (?:somewhere )?in (?:his|her|their) (?:row|column|room|area)$/.exec(
          prevWords,
        ) ?? /^(?:he|she) was (?:in|on|inside) (?:a|an|the) («\d+»)$/.exec(prevWords);
      const isOnObj = /^(?:he|she) was (?:in|on|inside) /.test(prevWords);
      const prevObjs = prevObjMatch ? objectsIn(prevObjMatch[1]!) : undefined;
      names = savedNames;
      if (prevObjs) {
        return (spots, outlaws) => {
          const self = spots.get(me.id);
          if (!self?.room) return 'waiting';
          const { roomOf } = grids.get(self.gridId)!;
          const scoped = prevObjs.filter((id) => {
            const { gridId, squares } = objects.get(id)!;
            if (gridId !== self.gridId) return false;
            return isOnObj
              ? squares.includes(self.square)
              : squares.some((sq) => roomOf.get(sq) === self.room);
          });
          if (!scoped.length) return false;
          const check = besideObject(scoped);
          const ids = [...outlaws];
          const placed = ids.map((id) => spots.get(id));
          if (placed.some((p) => !p)) return 'waiting';
          const count = placed.filter((o) => check(o!, spots) === true).length;
          return count === 1;
        };
      }
    }
    return undefined;
  };

  const readOutlawGeneralSentence = (sentence: string): OutlawTest | undefined => {
    const words = spoken(sentence).replace(/[.!*,]+$/, '');
    // Ignore pure declaration rules (“There are 2 outlaws.”, “The outlaw may or may not be the murderer.”, “(Any suspect could be the outlaw.)”)
    if (
      /^there (?:is|are|'s) (?:exactly )?(?:\d{1,2}|one|two|three|four) outlaws?/.test(words) ||
      /^the outlaw may or may not be the murderer$/.test(words) ||
      /^\(any suspect could be the outlaw\)$/.test(words)
    ) {
      return () => true;
    }
    if (
      /^(?:all|every) outlaws? (?:was|were) in (?:different|a different) (?:rooms?|areas?)$/.test(
        words,
      )
    ) {
      return (spots, outlaws) => {
        const seen = new Set<string>();
        let waiting = false;
        let unclear = false;
        for (const id of outlaws) {
          const s = spots.get(id);
          if (!s) {
            waiting = true;
            continue;
          }
          if (!s.room) {
            unclear = true;
            continue;
          }
          if (seen.has(s.room)) return false;
          seen.add(s.room);
        }
        return waiting ? 'waiting' : unclear ? 'unclear' : true;
      };
    }
    if (
      /^(?:all|every) outlaws? (?:was|were) in a different car$/.test(words) &&
      puzzle.grids.length > 1
    ) {
      return (spots, outlaws) => {
        const seen = new Set<string>();
        let waiting = false;
        for (const id of outlaws) {
          const s = spots.get(id);
          if (!s) {
            waiting = true;
            continue;
          }
          if (seen.has(s.gridId)) return false;
          seen.add(s.gridId);
        }
        return waiting ? 'waiting' : true;
      };
    }
    if (/^(?:all|both) outlaws were alone with a non-outlaw$/.test(words)) {
      outlawNeedsAll = true;
      return (spots, outlaws) => {
        let waiting = false;
        let unclear = false;
        const allPlaced = everybody(spots);
        for (const id of outlaws) {
          const s = spots.get(id);
          if (!s) {
            waiting = true;
            continue;
          }
          if (!s.room) {
            unclear = true;
            continue;
          }
          const m = mates(s, spots);
          if (m.length > 1) return false;
          if (m.some((o) => outlaws.has(o.person.id))) return false;
          if (!allPlaced) {
            waiting = true;
          } else if (m.length !== 1) {
            return false;
          }
        }
        return waiting ? 'waiting' : unclear ? 'unclear' : true;
      };
    }
    if (/^no outlaw was alone$/.test(words)) {
      return (spots, outlaws) =>
        all(
          [...outlaws].map((id) => {
            const s = spots.get(id);
            return s ? not(alone(s, spots)) : 'waiting';
          }),
        );
    }
    if (/^the outlaw was a (man|woman)$/.test(words)) {
      const fits = kindFilter(words.endsWith('man') ? 'man' : 'woman')!;
      if (!people.some((p) => fits(p) === undefined)) {
        return (_spots, outlaws) =>
          [...outlaws].every((id) => fits(people.find((p) => p.id === id)!));
      }
    }
    const onlyOutlawsOn = /^the outlaws were the only two people (.+)$/.exec(words);
    if (onlyOutlawsOn) {
      const pred = readAtom(onlyOutlawsOn[1]!);
      if (pred) {
        return (spots, outlaws) => {
          let waiting = false;
          let unclear = false;
          for (const p of people) {
            const s = spots.get(p.id);
            if (!s) {
              waiting = true;
              continue;
            }
            const res = pred(s, spots);
            if (res === 'waiting') {
              waiting = true;
              continue;
            }
            if (res === 'unclear') {
              unclear = true;
              continue;
            }
            if (outlaws.has(p.id) ? res !== true : res === true) return false;
          }
          return waiting ? 'waiting' : unclear ? 'unclear' : true;
        };
      }
    }
    const outlawPred = /^(?:all outlaws were|both outlaws were|the outlaw was) (.+)$/.exec(words);
    if (outlawPred) {
      const pred = readPhrase(outlawPred[1]!);
      if (pred) {
        return (spots, outlaws) =>
          all(
            [...outlaws].map((id) => {
              const s = spots.get(id);
              return s ? pred(s, spots) : 'waiting';
            }),
          );
      }
    }
    return undefined;
  };

  for (const person of people) {
    const parts = split(person.clue);
    let prev: string | undefined;
    for (const text of parts) {
      if (/^the victim\.?$/i.test(text) || CARD_LABEL.test(text)) continue;
      // Strip leading “(Role unknown.) ” prefix if present on a clue sentence.
      const clean = text.replace(/^\(Role unknown\.\)\s*/i, '');
      const test = readSentence(clean, person, prev);
      if (test) {
        // For top-level “He/She was the only person/man/woman <pred>.”, another matching person
        // satisfying <pred> is already false even before `person` is placed.
        const onlyTop = /^(?:he|she) was the only (person|suspect|man|woman) (.+?)[.!]?$/i.exec(
          clean.trim(),
        );
        let earlyOtherPred: { fits: (p: Person) => boolean | undefined; pred: Test } | undefined;
        if (onlyTop && !/\b(?:or|not|his|her|their|him)\b/i.test(onlyTop[2]!)) {
          const kindWord = onlyTop[1]!.toLowerCase();
          const fits =
            kindWord === 'person'
              ? () => true
              : kindWord === 'suspect'
                ? (p: Person) => !p.isVictim
                : kindFilter(kindWord);
          if (fits && !people.some((p) => fits(p) === undefined)) {
            const pred = readAtom(spoken(onlyTop[2]!).replace(/[.!*,]+$/, ''));
            if (pred) earlyOtherPred = { fits, pred };
          }
        }
        // For top-level “He/She was alone in/on/at <SingleRoom>.”, no other person can be in that
        // room even before `person` is placed.
        let earlyAloneRoomId: string | undefined;
        const aloneRoomTop = /^(?:he|she) was alone (?:in|on|at) (.+?)[.!]?$/i.exec(clean.trim());
        if (
          aloneRoomTop &&
          !/\b(?:or|not|with|his|her|their)\b/i.test(aloneRoomTop[1]!) &&
          !/^(?:the|a|an) (?:room|area)$/i.test(aloneRoomTop[1]!.trim())
        ) {
          const rids = roomsIn(spoken(aloneRoomTop[1]!).replace(/[.!*,]+$/, ''));
          if (rids?.length === 1) earlyAloneRoomId = rids[0];
        }
        sentences.push({
          person,
          text,
          test: earlyOtherPred
            ? (spots) => {
                const me = spots.get(person.id);
                if (me) return test(me, spots);
                for (const s of spots.values()) {
                  if (s.person.id !== person.id && earlyOtherPred!.fits(s.person) === true) {
                    if (earlyOtherPred!.pred(s, spots) === true) return false;
                  }
                }
                return 'waiting';
              }
            : earlyAloneRoomId
              ? (spots) => {
                  const me = spots.get(person.id);
                  if (me) return test(me, spots);
                  for (const s of spots.values()) {
                    if (s.person.id !== person.id && s.room === earlyAloneRoomId) return false;
                  }
                  return 'waiting';
                }
              : (spots) => {
                  const me = spots.get(person.id);
                  return me ? test(me, spots) : 'waiting';
                },
        });
      } else if (outlawCount !== undefined && /\boutlaws?\b/i.test(clean)) {
        const ot = readOutlawPersonSentence(clean, person, prev);
        if (ot) {
          outlawTests.push(ot);
          outlawSentenceIndices.push(sentences.length);
          if (!/^(?:not )?(?:an|the) outlaw\.?$/i.test(clean)) outlawClueOwners.add(person.id);
          sentences.push({ person, text });
        } else {
          sentences.push({ person, text });
        }
      } else {
        sentences.push({ person, text });
      }
      prev = clean;
    }
  }
  for (const clue of [...puzzle.generalClues, ...puzzle.specialRules]) {
    for (const text of split(clue)) {
      const test = readGeneral(text);
      if (test) {
        sentences.push({ text, test });
      } else if (outlawCount !== undefined && /\boutlaws?\b/i.test(text)) {
        const ot = readOutlawGeneralSentence(text);
        if (ot) {
          outlawTests.push(ot);
          outlawSentenceIndices.push(sentences.length);
          sentences.push({ text });
        } else {
          sentences.push({ text });
        }
      } else {
        sentences.push({ text });
      }
    }
  }
  if (outlawCount !== undefined && outlawTests.length) {
    // If no outlaw can be alone, anyone whose clue states they were alone cannot be an outlaw.
    if (
      allRulesText.some((r) =>
        /^(?:no outlaw was alone|(?:all|both) outlaws were alone with a non-outlaw)\.?$/i.test(
          r.trim(),
        ),
      )
    ) {
      for (const p of people) {
        for (const s of split(p.clue)) {
          if (
            /^(?:he|she) was alone(?:\.| in | on |$)/i.test(s) &&
            !/\balone with\b|\bor\b/i.test(s)
          ) {
            outlawExcluded.add(p.id);
          }
        }
      }
    }
    const pool = people
      .map((p) => p.id)
      .filter((id) => !outlawForced.has(id) && !outlawExcluded.has(id));
    const need = outlawCount - outlawForced.size;
    const subsets: Set<string>[] = [];
    if (need >= 0 && need <= pool.length) {
      const chosen = [...outlawForced];
      const gen = (start: number) => {
        if (chosen.length === outlawCount) {
          subsets.push(new Set(chosen));
          return;
        }
        for (let i = start; i <= pool.length - (outlawCount - chosen.length); i++) {
          chosen.push(pool[i]!);
          gen(i + 1);
          chosen.pop();
        }
      };
      gen(0);
    }
    const emptySpots: Spots = new Map();
    const validSubsets = subsets.filter((subset) =>
      outlawTests.every((t) => t(emptySpots, subset) !== false),
    );
    const activeOutlawTests = outlawTests.filter((t) =>
      validSubsets.some((subset) => t(emptySpots, subset) !== true),
    );
    const ownerIds = [...outlawClueOwners];
    let lastAlive = 0;
    const evalOutlaws = (spots: Spots): Truth => {
      const canFinish =
        (!outlawNeedsAll || everybody(spots)) && ownerIds.every((id) => spots.has(id));
      let anyWaiting = false;
      let anyUnclear = false;
      const len = validSubsets.length;
      for (let step = 0; step < len; step++) {
        const idx = (lastAlive + step) % len;
        const subset = validSubsets[idx]!;
        let ok = true;
        let waiting = false;
        let unclear = false;
        for (let ti = 0; ti < activeOutlawTests.length; ti++) {
          const r = activeOutlawTests[ti]!(spots, subset);
          if (r === false) {
            ok = false;
            break;
          }
          if (r === 'waiting') waiting = true;
          if (r === 'unclear') unclear = true;
        }
        if (ok && !waiting && !unclear) {
          lastAlive = idx;
          return true;
        }
        if (ok && waiting) {
          lastAlive = idx;
          if (!canFinish) return 'waiting';
          anyWaiting = true;
        }
        if (ok && unclear) anyUnclear = true;
      }
      return anyWaiting ? 'waiting' : anyUnclear ? 'unclear' : false;
    };
    for (const idx of outlawSentenceIndices) {
      sentences[idx]!.test = evalOutlaws;
    }
  }
  // --- Mahjong ranked players existential validation (5 players ranked 1st..5th, never revealing ranks) ---

  const hasMahjongRanks = allRulesText.some((r) => /five mahjong players and their ranks/i.test(r));
  if (hasMahjongRanks) {
    const tableIds = objectsByType(['table', 'mahjongtable', 'cardtable']);
    const washroomIds = puzzle.grids.flatMap((g) =>
      g.rooms.filter((r) => /^washroom$/i.test(r.name)).map((r) => r.id),
    );
    const obsIds = puzzle.grids.flatMap((g) =>
      g.rooms.filter((r) => /^observation$/i.test(r.name)).map((r) => r.id),
    );
    const besideAnyTable = besideObject(tableIds);
    const mahjongIdxs: number[] = [];
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i]!;
      if (s.test) continue;
      if (
        /\b(?:player|players|rank|ranking)\b/i.test(s.text) ||
        /^no one else was beside a table\.?$/i.test(s.text)
      ) {
        mahjongIdxs.push(i);
      }
    }
    const ai = people.find((p) => p.name === 'Ai');
    const bing = people.find((p) => p.name === 'Bing');
    const chunhua = people.find((p) => p.name === 'Chunhua');
    const en = people.find((p) => p.name === 'En');
    const guang = people.find((p) => p.name === 'Guang');
    const huitan = people.find((p) => p.name === 'Huitan');
    if (
      ai &&
      bing &&
      chunhua &&
      en &&
      guang &&
      huitan &&
      tableIds.length &&
      washroomIds.length &&
      obsIds.length
    ) {
      const perms = <T>(arr: T[]): T[][] =>
        arr.length <= 1
          ? [arr]
          : arr.flatMap((x, i) =>
              perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((r) => [x, ...r]),
            );
      const evalMahjong = (spots: Spots): Truth => {
        const aiSpot0 = spots.get(ai.id);
        if (aiSpot0 && besideAnyTable(aiSpot0, spots) !== true) return false;
        const bingSpot0 = spots.get(bing.id);
        if (bingSpot0 && besideAnyTable(bingSpot0, spots) !== true) return false;
        const enSpot0 = spots.get(en.id);
        if (enSpot0 && besideAnyTable(enSpot0, spots) !== true) return false;
        const guangSpot0 = spots.get(guang.id);
        if (guangSpot0 && besideAnyTable(guangSpot0, spots) === true) return false;
        const chSpot0 = spots.get(chunhua.id);
        if (chSpot0 && (!obsIds.includes(chSpot0.room ?? '') || mates(chSpot0, spots).length > 1)) {
          return false;
        }
        if (chSpot0) {
          const chMates = mates(chSpot0, spots);
          if (chMates.length === 1 && besideAnyTable(chMates[0]!, spots) !== true) return false;
        }
        const hSpot0 = spots.get(huitan.id);
        if (hSpot0 && hSpot0.row < 4) return false;
        const placedBeside = [...spots.values()].filter((s) => besideAnyTable(s, spots) === true);
        if (placedBeside.length > 5) return false;
        if (placedBeside.length + (people.length - spots.size) < 5) return false;
        if (!everybody(spots)) return 'waiting';
        const players = people.filter((p) => besideAnyTable(spots.get(p.id)!, spots) === true);
        if (players.length !== 5) return false;
        const pIds = new Set(players.map((p) => p.id));
        if (!pIds.has(ai.id) || !pIds.has(bing.id) || !pIds.has(en.id) || pIds.has(guang.id)) {
          return false;
        }
        const rest = players.filter((p) => p.id !== en.id);
        for (const [r2, r3, r4, r5] of perms(rest)) {
          const rankOf = new Map<string, number>([
            [en.id, 1],
            [r2!.id, 2],
            [r3!.id, 3],
            [r4!.id, 4],
            [r5!.id, 5],
          ]);
          // 5th-rank player was in the Washroom.
          if (!washroomIds.includes(spots.get(r5!.id)!.room ?? '')) continue;
          // Bing's ranking is worse (higher number) than every woman player.
          const bingRank = rankOf.get(bing.id)!;
          if (players.some((p) => genderOf(p) === 'woman' && bingRank <= rankOf.get(p.id)!))
            continue;
          // Ai and the 3rd-rank player were beside the same table.
          if (r3!.id === ai.id) continue;
          const aiSpot = spots.get(ai.id)!;
          const r3Spot = spots.get(r3!.id)!;
          if (
            !tableIds.some(
              (tid) =>
                besideObject([tid])(aiSpot, spots) === true &&
                besideObject([tid])(r3Spot, spots) === true,
            )
          ) {
            continue;
          }
          // Chunhua was in the Observation area, alone with the 2nd-rank player.
          const chSpot = spots.get(chunhua.id)!;
          const r2Spot = spots.get(r2!.id)!;
          if (!obsIds.includes(chSpot.room ?? '')) continue;
          if (
            r2!.id === chunhua.id ||
            !sameRoom(chSpot, r2Spot) ||
            mates(chSpot, spots).length !== 1
          ) {
            continue;
          }
          // Huitan was exactly four rows south of the 4th-rank player.
          const hSpot = spots.get(huitan.id)!;
          const r4Spot = spots.get(r4!.id)!;
          if (hSpot.row - r4Spot.row !== 4) continue;
          return true;
        }
        return false;
      };
      for (const idx of mahjongIdxs) sentences[idx]!.test = evalMahjong;
    }
  }

  let hasExactFindOutValidator =
    bookObjs().length > 0 && allRulesText.some((r) => /reading their latest discovery/i.test(r));

  // --- Mystery Roles existential validation (The Domino Club & The Circus: assign N named suspects to N roles) ---

  const mysteryRule = allRulesText
    .map(
      (r) =>
        /^(?:mystery roles:\s*)?(.+?) were, in some order, (.+?)\.?$/i.exec(r.trim()) ??
        /figure out which of them was (.+?)\.?$/i.exec(r.trim()),
    )
    .find(Boolean);
  if (mysteryRule) {
    const splitList = (s: string) =>
      s
        .split(/, and |, | and /)
        .map((x) => x.trim().replace(/^the /i, ''))
        .filter(Boolean);
    let candidatePeople: Person[] = [];
    let roleNames: string[] = [];
    if (mysteryRule[2]) {
      candidatePeople = splitList(mysteryRule[1]!)
        .map((n) => people.find((p) => p.name.toLowerCase() === n.toLowerCase()))
        .filter((p): p is Person => !!p);
      roleNames = splitList(mysteryRule[2]);
    } else {
      roleNames = splitList(mysteryRule[1]!);
      const prevRule = allRulesText.find((r) => /which circus role/i.test(r));
      const nm = prevRule && /circus role (.+?) played/i.exec(prevRule);
      if (nm) {
        candidatePeople = splitList(nm[1]!)
          .map((n) => people.find((p) => p.name.toLowerCase() === n.toLowerCase()))
          .filter((p): p is Person => !!p);
      }
    }
    if (candidatePeople.length >= 2 && candidatePeople.length === roleNames.length) {
      const roleRegex = new RegExp(
        `\\b(${roleNames.map((r) => r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`,
        'i',
      );
      const roleSentenceIdxs: number[] = [];
      type RoleConstraint = (spots: Spots, roleToId: Map<string, string>) => Truth;
      const roleConstraints: RoleConstraint[] = [];
      for (let i = 0; i < sentences.length; i++) {
        const s = sentences[i]!;
        if (s.test) continue;
        const m = roleRegex.exec(s.text);
        if (!m) continue;
        const roleKey = m[1]!.toLowerCase();
        // Replace the role phrase with a placeholder person test evaluated dynamically for each assignment.
        const rawText = s.text;
        const buildFor = (assigned: Person): ((spots: Spots) => Truth) | undefined => {
          const rewritten = rawText.replace(
            new RegExp(`\\bthe ${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'),
            assigned.name,
          );
          if (s.person) {
            const t = readSentence(rewritten, s.person);
            if (t) {
              return (spots) => {
                const me = spots.get(s.person!.id);
                return me ? t(me, spots) : 'waiting';
              };
            }
            // “The Champ was sitting in a chair exactly one row north of her.” -> rewrite as Champ's clue about s.person
            const subjectRole = new RegExp(
              `^the ${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} was (.+?)\\.?$`,
              'i',
            ).exec(rawText);
            if (subjectRole) {
              const body = subjectRole[1]!.replace(/\b(?:him|her)\b/gi, s.person.name);
              const t2 = readSentence(
                `${assigned.gender === 'woman' ? 'She' : 'He'} was ${body}.`,
                assigned,
              );
              if (t2) {
                return (spots) => {
                  const me = spots.get(assigned.id);
                  return me ? t2(me, spots) : 'waiting';
                };
              }
            }
          } else {
            // General rule like “The Musician was in the Musicians' Corner.”
            const subj = new RegExp(
              `^the ${m[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} was (.+?)\\.?$`,
              'i',
            ).exec(rawText);
            if (subj) {
              const t = readSentence(
                `${assigned.gender === 'woman' ? 'She' : 'He'} was ${subj[1]!}.`,
                assigned,
              );
              if (t) {
                return (spots) => {
                  const me = spots.get(assigned.id);
                  return me ? t(me, spots) : 'waiting';
                };
              }
            }
          }
          return undefined;
        };
        const perCandidate = new Map<string, (spots: Spots) => Truth>();
        let allBuilt = true;
        for (const cand of candidatePeople) {
          const fn = buildFor(cand);
          if (!fn) {
            allBuilt = false;
            break;
          }
          perCandidate.set(cand.id, fn);
        }
        if (allBuilt) {
          roleSentenceIdxs.push(i);
          roleConstraints.push((spots, roleToId) =>
            perCandidate.get(roleToId.get(roleKey)!)!(spots),
          );
        }
      }
      if (roleConstraints.length) {
        hasExactFindOutValidator = true;
        const perms = <T>(arr: T[]): T[][] =>
          arr.length <= 1
            ? [arr]
            : arr.flatMap((x, i) =>
                perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((r) => [x, ...r]),
              );
        const roleKeys = roleNames.map((r) => r.toLowerCase());
        const assignments = perms(candidatePeople.map((p) => p.id)).map(
          (ids) => new Map(roleKeys.map((rk, i) => [rk, ids[i]!])),
        );
        const evalRoles = (spots: Spots): Truth => {
          let anyWaiting = false;
          let anyUnclear = false;
          for (const map of assignments) {
            let ok = true;
            let waiting = false;
            let unclear = false;
            for (const c of roleConstraints) {
              const r = c(spots, map);
              if (r === false) {
                ok = false;
                break;
              }
              if (r === 'waiting') waiting = true;
              if (r === 'unclear') unclear = true;
            }
            if (ok && !waiting && !unclear) return true;
            if (ok && waiting) anyWaiting = true;
            if (ok && unclear) anyUnclear = true;
          }
          return anyWaiting ? 'waiting' : anyUnclear ? 'unclear' : false;
        };
        for (const idx of roleSentenceIdxs) sentences[idx]!.test = evalRoles;
      }
    }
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
        // Per Volume 2 p. 12 (“every character is either a noble, a villager, or a knight. They obey the following rules”),
        // the crown rule applies to every character, including the victim.
        return inRoom(crowned)(me, spots) === (kind === 'noble');
      },
    });
  }
  // --- Office owners existential validation (The CEO’s Office: 5 owners, 1 per office, exact owner counts) ---
  if (hasOfficeOwnerRule && officeRoomIds.length >= 2 && ceoRoomIds.length) {
    const ownerRuleIdxs: number[] = [];
    const ownerWomanMateIds: string[] = [];
    const withCeoIds: string[] = [];
    const oneRowSouthIds: string[] = [];
    const countDirSpecs: { pid: string; n: number; way: Way }[] = [];
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i]!;
      const t = s.text.trim().replace(/[’`]/g, "'");
      if (!s.person) {
        if (/^all owners occupy their own office/i.test(t)) ownerRuleIdxs.push(i);
        continue;
      }
      if (/same area as the only woman office owner/i.test(t)) {
        ownerWomanMateIds.push(s.person.id);
        ownerRuleIdxs.push(i);
      } else if (/^he was with the ceo\.?$/i.test(t) || /^she was with the ceo\.?$/i.test(t)) {
        withCeoIds.push(s.person.id);
        ownerRuleIdxs.push(i);
      } else if (/exactly one row south of an office owner/i.test(t)) {
        oneRowSouthIds.push(s.person.id);
        ownerRuleIdxs.push(i);
      } else {
        const cdm = new RegExp(
          `^(?:only|there were exactly) (${COUNT}) office owners? (?:who )?(?:was|were) (${WAY}) of (?:him|her|them)\\.?$`,
          'i',
        ).exec(t);
        if (cdm) {
          countDirSpecs.push({
            pid: s.person.id,
            n: numberOf(cdm[1]!.toLowerCase())!,
            way: cdm[2]!.toLowerCase() as Way,
          });
          ownerRuleIdxs.push(i);
        }
      }
    }
    if (ownerRuleIdxs.length) {
      const officeBounds = new Map(
        officeRoomIds.map((rid) => {
          const sqs = roomOpenSquares.get(rid) ?? [];
          let minR = Infinity,
            maxR = -Infinity,
            minC = Infinity,
            maxC = -Infinity;
          for (const sq of sqs) {
            if (sq.row < minR) minR = sq.row;
            if (sq.row > maxR) maxR = sq.row;
            if (sq.column < minC) minC = sq.column;
            if (sq.column > maxC) maxC = sq.column;
          }
          return [rid, { minR, maxR, minC, maxC }] as const;
        }),
      );
      const evalOfficeOwners = (spots: Spots): Truth => {
        const byOffice = new Map<string, Spot[]>();
        for (const rid of officeRoomIds) byOffice.set(rid, []);
        for (const s of spots.values()) {
          if (s.room && byOffice.has(s.room)) byOffice.get(s.room)!.push(s);
        }
        const rem = people.length - spots.size;
        let emptyOffices = 0;
        for (const list of byOffice.values()) if (!list.length) emptyOffices++;
        if (emptyOffices > rem) return false;
        // Early checks for placed Aylin, Carter, Flora, Irene, Jolly
        for (const pid of ownerWomanMateIds) {
          const me = spots.get(pid);
          if (me && (!me.room || !officeRoomIds.includes(me.room))) return false;
        }
        for (const pid of withCeoIds) {
          const me = spots.get(pid);
          if (me && (!me.room || !ceoRoomIds.includes(me.room))) return false;
        }
        for (const pid of oneRowSouthIds) {
          const me = spots.get(pid);
          if (me) {
            let can = false;
            for (const b of officeBounds.values()) {
              if (b.minR <= me.row - 1 && b.maxR >= me.row - 1) {
                can = true;
                break;
              }
            }
            if (!can) return false;
          }
        }
        for (const { pid, n, way } of countDirSpecs) {
          const me = spots.get(pid);
          if (!me) continue;
          let must = 0;
          let can = 0;
          for (const b of officeBounds.values()) {
            if (way === 'south') {
              if (b.minR > me.row) must++;
              if (b.maxR > me.row) can++;
            } else if (way === 'north') {
              if (b.maxR < me.row) must++;
              if (b.minR < me.row) can++;
            } else if (way === 'west') {
              if (b.maxC < me.column) must++;
              if (b.minC < me.column) can++;
            } else if (way === 'east') {
              if (b.minC > me.column) must++;
              if (b.maxC > me.column) can++;
            }
          }
          if (must > n || can < n) return false;
        }
        if (!everybody(spots)) return 'waiting';
        if (emptyOffices > 0) return false;
        const lists = officeRoomIds.map((rid) => byOffice.get(rid)!);
        const chosen: Spot[] = [];
        const dfs = (idx: number): boolean => {
          if (idx === lists.length) {
            // Check only-woman-office-owner mates
            if (ownerWomanMateIds.length) {
              const womenOwners = chosen.filter((o) => genderOf(o.person) === 'woman');
              if (womenOwners.length !== 1) return false;
              const wo = womenOwners[0]!;
              for (const pid of ownerWomanMateIds) {
                const me = spots.get(pid)!;
                if (me.person.id === wo.person.id || me.room !== wo.room) return false;
              }
            }
            // Check with-CEO
            const ceoOwner = chosen.find((o) => ceoRoomIds.includes(o.room!));
            if (!ceoOwner) return false;
            for (const pid of withCeoIds) {
              const me = spots.get(pid)!;
              if (me.person.id === ceoOwner.person.id || me.room !== ceoOwner.room) return false;
            }
            // Check 1 row south of an office owner
            for (const pid of oneRowSouthIds) {
              const me = spots.get(pid)!;
              if (!chosen.some((o) => o.person.id !== pid && me.row === o.row + 1)) return false;
            }
            // Check directional owner counts (Irene, Jolly)
            for (const { pid, n, way } of countDirSpecs) {
              const me = spots.get(pid)!;
              let c = 0;
              for (const o of chosen) {
                if (o.person.id !== pid && distance(way, o, me) > 0) c++;
              }
              if (c !== n) return false;
            }
            return true;
          }
          for (const cand of lists[idx]!) {
            chosen.push(cand);
            if (dfs(idx + 1)) return true;
            chosen.pop();
          }
          return false;
        };
        return dfs(0);
      };
      for (const idx of ownerRuleIdxs) sentences[idx]!.test = evalOfficeOwners;
    }
  }
  // --- Unidentified ??? locations existential validation (The Prison Ship, Uncharted Islands, Smugglers' Cove, The Maelstrom) ---

  const mysteryRooms = puzzle.grids.flatMap((g) => g.rooms.filter((r) => r.name === '???'));
  if (mysteryRooms.length >= 2 && mysteryRooms.length <= 4) {
    const mysteryIds = mysteryRooms.map((r) => r.id);
    const listRule = allRulesText.find((r) =>
      /find out which is(?: the)?(?:…|\.\.\.| (?!which\b))/i.test(r),
    );
    const namesRaw =
      /find out which is(?: the)?[….\s]+(.+?)\.?$/i.exec(listRule ?? '')?.[1] ??
      allRulesText.find((r) => /\//.test(r));
    const mysteryNames = namesRaw
      ? namesRaw
          .split(/\s*\/\s*|, and |, | and /)
          .map((s) => s.trim().replace(/^(?:which is )?(?:the )?/i, ''))
          .filter((s) => s.length >= 3)
      : [];
    // If Uncharted Islands has “on an island”, any ??? room counts as an island.
    if (mysteryNames.every((n) => /island/i.test(n))) {
      for (const s of sentences) {
        if (!s.test && s.person && /\bon an island\b/i.test(s.text)) {
          const rewritten = s.text.replace(/\bon an island\b/i, 'on Water');
          // Build “either beside the boulder or on an island”
          const parts = /^(?:he|she) was either (.+?) or on an island\.?$/i.exec(s.text);
          if (parts) {
            const left = readAtom(spoken(parts[1]!), s.person.id);
            if (left) {
              const pid = s.person.id;
              s.test = (spots) => {
                const me = spots.get(pid);
                if (!me) return 'waiting';
                return any([left(me, spots), inRoom(mysteryIds)(me, spots)]);
              };
            }
          } else {
            void rewritten;
          }
        }
      }
    }
    if (mysteryNames.length === mysteryIds.length) {
      const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const namePat = new RegExp(`\\b(?:the )?(${mysteryNames.map(esc).join('|')})\\b`, 'i');
      type LocConstraint = (spots: Spots, map: Map<string, string>) => Truth;
      const locConstraints: LocConstraint[] = [];
      const locIdxs: number[] = [];
      let prevLocKey: string | undefined;
      for (let i = 0; i < sentences.length; i++) {
        const s = sentences[i]!;
        if (s.test || !s.person) {
          prevLocKey = undefined;
          continue;
        }
        const pid = s.person.id;
        if (/^it was occupied\.?$/i.test(s.text) && prevLocKey) {
          const k = prevLocKey;
          locIdxs.push(i);
          locConstraints.push((spots, map) => roomIsOccupied(map.get(k)!, spots));
          prevLocKey = undefined;
          continue;
        }
        const m = namePat.exec(s.text);
        if (!m) {
          prevLocKey = undefined;
          continue;
        }
        const locKey = m[1]!.toLowerCase();
        prevLocKey = locKey;
        const text = s.text.replace(/[’`]/g, "'").replace(/[.!]$/, '');
        const low = text.toLowerCase();
        const normName = m[0]!.toLowerCase();
        // Match the common unidentified-location sentence shapes:
        const onAndObj = new RegExp(
          `^(?:he|she) was (?:on|in) ${esc(normName)}, (beside .+|on .+)$`,
        ).exec(low);
        const onOnly = new RegExp(`^(?:he|she) was (alone )?(?:on|in) ${esc(normName)}$`).exec(low);
        const aloneWithSomeone = new RegExp(
          `^(?:he|she) was (?:on|in) ${esc(normName)} alone with someone$`,
        ).exec(low);
        const inWaterBeside = new RegExp(
          `^(?:he|she) was in the water, beside ${esc(normName)}$`,
        ).exec(low);
        const dirOfSomeoneOn = new RegExp(
          `^(?:he|she) was (?:(?:exactly )?(${COUNT}) (rows?|columns?) )?(${WAY}) of someone (?:who was )?(?:on|in) ${esc(normName)}$`,
        ).exec(low);
        const someoneInDir = new RegExp(
          `^someone was (?:on|in) ${esc(normName)} (?:exactly )?(${COUNT}) (rows?|columns?) (${WAY}) of (?:him|her)$`,
        ).exec(low);

        if (onAndObj) {
          const objTest = readAtom(spoken(onAndObj[1]!), pid);
          if (objTest) {
            locIdxs.push(i);
            locConstraints.push((spots, map) => {
              const me = spots.get(pid);
              if (!me) return 'waiting';
              return all([inRoom([map.get(locKey)!])(me, spots), objTest(me, spots)]);
            });
          }
        } else if (onOnly) {
          const isAlone = !!onOnly[1];
          locIdxs.push(i);
          locConstraints.push((spots, map) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const inIt = inRoom([map.get(locKey)!])(me, spots);
            return isAlone ? all([inIt, alone(me, spots)]) : inIt;
          });
        } else if (aloneWithSomeone) {
          locIdxs.push(i);
          locConstraints.push((spots, map) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const inIt = inRoom([map.get(locKey)!])(me, spots);
            if (inIt !== true) return inIt;
            const count = mates(me, spots).length;
            return count > 1 ? false : everybody(spots) ? count === 1 : 'waiting';
          });
        } else if (inWaterBeside) {
          const waterIds = puzzle.grids.flatMap((g) =>
            g.rooms.filter((r) => /^water$/i.test(r.name)).map((r) => r.id),
          );
          locIdxs.push(i);
          locConstraints.push((spots, map) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            return all([
              inRoom(waterIds)(me, spots),
              adjRoomsOfSquare(me).includes(map.get(locKey)!),
            ]);
          });
        } else if (dirOfSomeoneOn) {
          const n = dirOfSomeoneOn[1] ? numberOf(dirOfSomeoneOn[1])! : undefined;
          const way = dirOfSomeoneOn[3] as Way;
          locIdxs.push(i);
          locConstraints.push((spots, map) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const rid = map.get(locKey)!;
            const hits = others(me, spots).some((o) => {
              if (o.room !== rid || o.gridId !== me.gridId) return false;
              const d = distance(way, me, o);
              return n === undefined ? d > 0 : d === n;
            });
            return hits ? true : everybody(spots) ? false : 'waiting';
          });
        } else if (someoneInDir) {
          const n = numberOf(someoneInDir[1]!)!;
          const way = someoneInDir[3] as Way;
          locIdxs.push(i);
          locConstraints.push((spots, map) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const rid = map.get(locKey)!;
            const hits = others(me, spots).some(
              (o) => o.room === rid && o.gridId === me.gridId && distance(way, o, me) === n,
            );
            return hits ? true : everybody(spots) ? false : 'waiting';
          });
        }
      }
      if (locConstraints.length) {
        hasExactFindOutValidator = true;
        const perms = <T>(arr: T[]): T[][] =>
          arr.length <= 1
            ? [arr]
            : arr.flatMap((x, idx) =>
                perms([...arr.slice(0, idx), ...arr.slice(idx + 1)]).map((r) => [x, ...r]),
              );
        const keys = mysteryNames.map((n) => n.toLowerCase());
        const assignments = perms(mysteryIds).map(
          (ids) => new Map(keys.map((k, idx) => [k, ids[idx]!])),
        );
        const evalLocs = (spots: Spots): Truth => {
          let anyWaiting = false;
          let anyUnclear = false;
          for (const map of assignments) {
            let ok = true;
            let waiting = false;
            let unclear = false;
            for (const c of locConstraints) {
              const r = c(spots, map);
              if (r === false) {
                ok = false;
                break;
              }
              if (r === 'waiting') waiting = true;
              if (r === 'unclear') unclear = true;
            }
            if (ok && !waiting && !unclear) return true;
            if (ok && waiting) anyWaiting = true;
            if (ok && unclear) anyUnclear = true;
          }
          return anyWaiting ? 'waiting' : anyUnclear ? 'unclear' : false;
        };
        for (const idx of locIdxs) sentences[idx]!.test = evalLocs;
      }
    }
  }

  // --- The Ghost Frigate existential validation (3×2 rectangle on water, no boulders) ---

  if (allRulesText.some((r) => /3[×x]2 Frigate/i.test(r)) && puzzle.grids.length === 1) {
    const grid = puzzle.grids[0]!;
    const waterSqs = marked.water!.get(grid.id)!;
    const boulderSqs = new Set(
      grid.objects.filter((o) => o.type === 'rock').flatMap((o) => o.squares),
    );
    const rects: Set<string>[] = [];
    for (let r = 0; r <= grid.rows - 2; r++) {
      for (let c = 0; c <= grid.columns - 3; c++) {
        const sqs = [
          `${r},${c}`,
          `${r},${c + 1}`,
          `${r},${c + 2}`,
          `${r + 1},${c}`,
          `${r + 1},${c + 1}`,
          `${r + 1},${c + 2}`,
        ];
        if (sqs.every((sq) => waterSqs.has(sq) && !boulderSqs.has(sq))) rects.push(new Set(sqs));
      }
    }
    const onIds: string[] = [];
    const offIds: string[] = [];
    const notAloneIds: string[] = [];
    const aloneWithMurdIds: string[] = [];
    const gfIdxs: number[] = [];
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i]!;
      if (!s.person) continue;
      if (!s.test && /^(?:he|she) was on the ghost frigate\.?$/i.test(s.text)) {
        onIds.push(s.person.id);
        gfIdxs.push(i);
      } else if (!s.test && /^(?:he|she) was not on the ghost frigate\.?$/i.test(s.text)) {
        offIds.push(s.person.id);
        gfIdxs.push(i);
      } else if (/^(?:he|she) was not alone\.?$/i.test(s.text)) {
        notAloneIds.push(s.person.id);
        gfIdxs.push(i);
      } else if (/^(?:he|she) was alone with the murderer\.?$/i.test(s.text)) {
        aloneWithMurdIds.push(s.person.id);
        gfIdxs.push(i);
      }
    }
    if (rects.length && gfIdxs.length) {
      hasExactFindOutValidator = true;
      const effRoom = (s: Spot, rect: Set<string>) =>
        rect.has(s.square) ? '__ghost_frigate__' : s.room;
      const evalGF = (spots: Spots): Truth => {
        const allPlaced = everybody(spots);
        const placed = [...spots.values()];
        const someValid = rects.some((rect) => {
          if (!onIds.every((id) => !spots.has(id) || rect.has(spots.get(id)!.square))) return false;
          if (!offIds.every((id) => !spots.has(id) || !rect.has(spots.get(id)!.square)))
            return false;
          for (const id of aloneWithMurdIds) {
            const s = spots.get(id);
            if (!s) continue;
            const r = effRoom(s, rect);
            const roomMates = placed.filter((o) => o.person.id !== id && effRoom(o, rect) === r);
            if (roomMates.length > 1) return false;
            if (allPlaced && roomMates.length !== 1) return false;
          }
          if (allPlaced) {
            for (const id of notAloneIds) {
              const s = spots.get(id);
              if (!s) continue;
              const r = effRoom(s, rect);
              if (!placed.some((o) => o.person.id !== id && effRoom(o, rect) === r)) return false;
            }
          }
          return true;
        });
        if (!someValid) return false;
        return allPlaced || 'waiting';
      };
      for (const idx of gfIdxs) sentences[idx]!.test = evalGF;
    }
  }

  // --- The PC Bang portrait-matching existential validation (portraits A–I matched to suspects) ---

  const portraitDefs = new Map<string, Set<string>>();
  for (const rule of allRulesText) {
    const pm = /^([A-I]): (.+?)\.?$/.exec(rule.trim());
    if (pm) {
      portraitDefs.set(pm[1]!, new Set(pm[2]!.split(',').map((t) => t.trim().toLowerCase())));
    }
  }
  if (portraitDefs.size === people.length && portraitDefs.size >= 2) {
    const portraitKeys = [...portraitDefs.keys()];
    const allowed = new Map<string, string[]>(people.map((p) => [p.id, [...portraitKeys]]));
    const pcIdxs: number[] = [];
    type PcRel = (spots: Spots, portraitOf: Map<string, string>) => Truth;
    const pcRels: PcRel[] = [];
    const hasPortraitTrait = (key: string, trait: string) => {
      const set = portraitDefs.get(key)!;
      if (trait === 'facial hair')
        return set.has('mustache') || set.has('small beard') || set.has('beard');
      return set.has(trait);
    };
    const chairIds = objectsByType(['chair', 'armchair', 'deckchair']);
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i]!;
      if (s.test || !s.person) continue;
      const pid = s.person.id;
      const txt = s.text.replace(/[’`]/g, "'").replace(/[.!]$/, '').toLowerCase();
      const posTrait = /^(?:wears (?:a )?|has )(hoodie|headphones|colored hair|cap|glasses)$/.exec(
        txt,
      );
      if (posTrait) {
        allowed.set(
          pid,
          allowed.get(pid)!.filter((k) => hasPortraitTrait(k, posTrait[1]!)),
        );
        pcIdxs.push(i);
        continue;
      }
      if (txt === 'has no facial hair') {
        allowed.set(
          pid,
          allowed.get(pid)!.filter((k) => !hasPortraitTrait(k, 'facial hair')),
        );
        pcIdxs.push(i);
        continue;
      }
      if (txt === "isn't wearing a cap") {
        allowed.set(
          pid,
          allowed.get(pid)!.filter((k) => !hasPortraitTrait(k, 'cap')),
        );
        pcIdxs.push(i);
        continue;
      }
      if (txt === 'with someone who was wearing a necklace and who was not in a chair') {
        pcIdxs.push(i);
        pcRels.push((spots, pOf) => {
          const me = spots.get(pid);
          if (!me) return 'waiting';
          const hits = mates(me, spots).some(
            (o) =>
              hasPortraitTrait(pOf.get(o.person.id)!, 'necklace') &&
              onObject(chairIds)(o, spots) !== true,
          );
          return hits ? true : everybody(spots) ? false : 'waiting';
        });
        continue;
      }
      if (txt === 'three rows south, one column west of someone wearing headphones') {
        pcIdxs.push(i);
        pcRels.push((spots, pOf) => {
          const me = spots.get(pid);
          if (!me) return 'waiting';
          const hits = others(me, spots).some(
            (o) =>
              o.gridId === me.gridId &&
              me.row - o.row === 3 &&
              o.column - me.column === 1 &&
              hasPortraitTrait(pOf.get(o.person.id)!, 'headphones'),
          );
          return hits ? true : everybody(spots) ? false : 'waiting';
        });
      }
    }
    if (pcIdxs.length) {
      hasExactFindOutValidator = true;
      // Precompute all valid person->portrait bijections that satisfy every person's own trait clue.
      const order = [...people].sort(
        (a, b) => allowed.get(a.id)!.length - allowed.get(b.id)!.length,
      );
      const bijections: Map<string, string>[] = [];
      const used = new Set<string>();
      const cur = new Map<string, string>();
      const dfs = (idx: number) => {
        if (bijections.length >= 2000) return;
        if (idx === order.length) {
          bijections.push(new Map(cur));
          return;
        }
        const pid = order[idx]!.id;
        for (const k of allowed.get(pid)!) {
          if (used.has(k)) continue;
          used.add(k);
          cur.set(pid, k);
          dfs(idx + 1);
          cur.delete(pid);
          used.delete(k);
        }
      };
      dfs(0);
      const evalPC = (spots: Spots): Truth => {
        let anyWaiting = false;
        for (const bij of bijections) {
          let ok = true;
          let waiting = false;
          for (const rel of pcRels) {
            const r = rel(spots, bij);
            if (r === false) {
              ok = false;
              break;
            }
            if (r === 'waiting') waiting = true;
          }
          if (ok && !waiting) return true;
          if (ok && waiting) anyWaiting = true;
        }
        return anyWaiting ? 'waiting' : false;
      };
      for (const idx of pcIdxs) sentences[idx]!.test = evalPC;
    }
  }

  // --- Race / track order (Horse Racing, Desert Rally, Pole Position) --------------------------

  const raceRankMap = new Map<string, number>();
  const hasRaceRule = allRulesText.some((r) =>
    /\bwas ahead\b|\bnearest the finish line\b/i.test(r),
  );
  if (hasRaceRule) {
    const trackKey = (gridId: string, sq: string) => `${gridId}|${sq}`;
    const trackSquares = new Set<string>();
    const gridById = new Map(puzzle.grids.map((g) => [g.id, g]));
    for (const g of puzzle.grids) {
      for (const r of g.rooms) {
        if (/track/i.test(r.name)) {
          for (const sq of r.squares) trackSquares.add(trackKey(g.id, sq));
        }
      }
    }
    const bfsTrack = (starts: [string, string][], blocked: Set<string>) => {
      const queue: [string, string, number][] = [];
      for (const [gid, sq] of starts) {
        const k = trackKey(gid, sq);
        if (raceRankMap.has(k)) continue;
        raceRankMap.set(k, 0);
        queue.push([gid, sq, 0]);
      }
      while (queue.length) {
        const [gid, sq, d] = queue.shift()!;
        const g = gridById.get(gid)!;
        const { onBoard } = grids.get(gid)!;
        const { row, column } = parseSquare(sq);
        const nexts: [string, string][] = neighbors(sq, onBoard).flatMap((n) =>
          n.square && g.edges[n.edge] !== 'wall' ? [[gid, n.square] as [string, string]] : [],
        );
        if (puzzle.grids.length === 2) {
          const [gW, gE] = puzzle.grids;
          if (gid === gW!.id && column === gW!.columns - 1) nexts.push([gE!.id, `${row},0`]);
          if (gid === gE!.id && column === 0) nexts.push([gW!.id, `${row},${gW!.columns - 1}`]);
        }
        for (const [ngid, nsq] of nexts) {
          const nk = trackKey(ngid, nsq);
          if (!trackSquares.has(nk) || blocked.has(nk) || raceRankMap.has(nk)) continue;
          raceRankMap.set(nk, d + 1);
          queue.push([ngid, nsq, d + 1]);
        }
      }
    };
    const finishRoom = puzzle.grids[0]?.rooms.find((r) => /finish/i.test(r.name));
    const greenCar = puzzle.grids
      .flatMap((g) => g.objects.map((o) => ({ gid: g.id, o })))
      .find(({ o }) => o.type === 'greenracecar');
    if (finishRoom) {
      const g0 = puzzle.grids[0]!;
      const fCoords = finishRoom.squares.map(parseSquare);
      const minC = Math.min(...fCoords.map((c) => c.column));
      const maxC = Math.max(...fCoords.map((c) => c.column));
      const starts = fCoords
        .map((c): [string, string] => [g0.id, `${c.row},${minC - 1}`])
        .filter(([gid, sq]) => trackSquares.has(trackKey(gid, sq)));
      const blocked = new Set(fCoords.map((c) => trackKey(g0.id, `${c.row},${maxC + 1}`)));
      bfsTrack(starts, blocked);
    } else if (greenCar) {
      const c0 = parseSquare(greenCar.o.squares[0]!);
      bfsTrack(
        [[greenCar.gid, greenCar.o.squares[0]!]],
        new Set([trackKey(greenCar.gid, `${c0.row - 1},${c0.column}`)]),
      );
    } else if (puzzle.grids.length === 1) {
      const g0 = puzzle.grids[0]!;
      const leader = g0.objects.find(
        (o) => o.type === 'jeep' && o.squares.every((sq) => parseSquare(sq).column === 0),
      );
      if (leader) {
        const rows = leader.squares.map((sq) => parseSquare(sq).row);
        const minR = Math.min(...rows);
        const maxR = Math.max(...rows);
        const blocked = new Set([
          trackKey(g0.id, `${minR - 1},0`),
          trackKey(g0.id, `${minR - 1},1`),
          trackKey(g0.id, `${minR},1`),
        ]);
        bfsTrack(
          [
            [g0.id, `${minR},0`],
            [g0.id, `${maxR},0`],
          ],
          blocked,
        );
      }
    }
    void gridById;
  }
  const raceRankOf = (spot: Spot): number | undefined =>
    raceRankMap.get(`${spot.gridId}|${spot.square}`);

  if (raceRankMap.size) {
    const resolveRacer = (tok: string, selfId: string): Person | undefined => {
      const seg = named(tok);
      if (seg?.people.length === 1) return people.find((p) => p.id === seg.people[0]);
      if (/^[a-z]$/i.test(tok)) {
        const matches = people.filter(
          (p) => p.id !== selfId && p.initial.toLowerCase() === tok.toLowerCase(),
        );
        return matches.length === 1 ? matches[0] : undefined;
      }
      return undefined;
    };
    for (const s of sentences) {
      if (s.test || !s.person) continue;
      const pid = s.person.id;
      const w = spoken(s.text).replace(/[.!*,]+$/, '');
      const aheadBehind = /^(?:he|she) was ahead of («\d+») and behind («\d+»)$/.exec(w);
      if (aheadBehind) {
        const a = resolveRacer(aheadBehind[1]!, pid);
        const b = resolveRacer(aheadBehind[2]!, pid);
        if (a && b) {
          s.test = (spots) => {
            const me = spots.get(pid);
            const sa = spots.get(a.id);
            const sb = spots.get(b.id);
            if (!me || !sa || !sb) return 'waiting';
            const rMe = raceRankOf(me);
            const rA = raceRankOf(sa);
            const rB = raceRankOf(sb);
            if (rMe === undefined || rA === undefined || rB === undefined) return false;
            return rMe < rA && rMe > rB;
          };
          continue;
        }
      }
      const simpleOrder = /^(?:he|she) was (ahead of|behind) (.+)$/.exec(w);
      if (simpleOrder) {
        const isAhead = simpleOrder[1] === 'ahead of';
        const targets = simpleOrder[2]!
          .split(/, and |, | and /)
          .map((t) => resolveRacer(t.trim(), pid));
        if (targets.length && targets.every((t): t is Person => !!t)) {
          s.test = (spots) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const rMe = raceRankOf(me);
            if (rMe === undefined) return false;
            return all(
              targets.map((t) => {
                const st = spots.get(t.id);
                if (!st) return 'waiting';
                const rT = raceRankOf(st);
                if (rT === undefined) return false;
                return isAhead ? rMe < rT : rMe > rT;
              }),
            );
          };
          continue;
        }
      }
      const lastDriver = new RegExp(
        `^of the (${COUNT}) (?:drivers|«\\d+»), (?:he|she) was last$`,
      ).exec(w);
      if (lastDriver) {
        const drivers = dynamicGroups.get('driver');
        if (drivers?.size) {
          const peers = [...drivers].filter((id) => id !== pid);
          s.test = (spots) => {
            const me = spots.get(pid);
            if (!me) return 'waiting';
            const rMe = raceRankOf(me);
            if (rMe === undefined) return false;
            return all(
              peers.map((id) => {
                const st = spots.get(id);
                if (!st) return 'waiting';
                const rT = raceRankOf(st);
                if (rT === undefined) return false;
                return rMe > rT;
              }),
            );
          };
        }
      }
    }
  }

  // --- Parrot Island existential validation (Harper's parrot repeats another suspect's clue) ---

  if (allRulesText.some((r) => /repeats another suspect['’]s clue/i.test(r) || /parrot/i.test(r))) {
    const parrotPerson = people.find((p) => /squawk!/i.test(p.clue));
    if (parrotPerson) {
      const parrotIdxs: number[] = [];
      for (let i = 0; i < sentences.length; i++) {
        if (sentences[i]!.person?.id === parrotPerson.id && !sentences[i]!.test) parrotIdxs.push(i);
      }
      const altTests: ((spots: Spots) => Truth)[] = [];
      for (const other of people) {
        if (other.id === parrotPerson.id || other.isVictim) continue;
        const parts = split(other.clue);
        const compiled: Test[] = [];
        let prev: string | undefined;
        let ok = true;
        for (const text of parts) {
          const t = readSentence(text, parrotPerson, prev);
          prev = text;
          if (!t) {
            ok = false;
            break;
          }
          compiled.push(t);
        }
        if (ok && compiled.length) {
          altTests.push((spots) => {
            const me = spots.get(parrotPerson.id);
            if (!me) return 'waiting';
            return all(compiled.map((t) => t(me, spots)));
          });
        }
      }
      if (parrotIdxs.length && altTests.length) {
        hasExactFindOutValidator = true;
        const evalParrot = (spots: Spots): Truth => any(altTests.map((t) => t(spots)));
        for (const idx of parrotIdxs) sentences[idx]!.test = evalParrot;
      }
    }
  }

  // --- Area 51 Classified Prototypes (4 reference 3×3 grids; exactly one fits in the Secret Hangar) ---

  if (allRulesText.some((r) => /classified prototypes:/i.test(r)) && puzzle.grids.length === 5) {
    const mainGrid = puzzle.grids[0]!;
    const hangar = mainGrid.rooms.find((r) => /^secret hangar$/i.test(r.name));
    const protoGrids = puzzle.grids.slice(1);
    if (hangar && protoGrids.every((g) => g.rows === 3 && g.columns === 3)) {
      const hangarCoords = hangar.squares.map(parseSquare);
      const minR = Math.min(...hangarCoords.map((c) => c.row));
      const minC = Math.min(...hangarCoords.map((c) => c.column));
      const baseChairs = new Set(
        mainGrid.objects.filter((o) => SEAT_TYPES.has(o.type)).flatMap((o) => o.squares),
      );
      const baseTvs = new Set(
        mainGrid.objects.filter((o) => o.type === 'television').flatMap((o) => o.squares),
      );
      const { roomOf } = grids.get(mainGrid.id)!;
      const protos = protoGrids.map((pg) => {
        const blocked = new Set<string>();
        const chairs = new Set<string>(baseChairs);
        const tvs = new Set<string>(baseTvs);
        for (const obj of pg.objects) {
          for (const sq of obj.squares) {
            const c = parseSquare(sq);
            const mapped = `${c.row + minR},${c.column + minC}`;
            if (obj.canBeOccupied === false) blocked.add(mapped);
            if (SEAT_TYPES.has(obj.type)) chairs.add(mapped);
            if (obj.type === 'television') tvs.add(mapped);
          }
        }
        return { blocked, chairs, tvs };
      });
      const briar = people.find((p) => p.name === 'Briar');
      const greg = people.find((p) => p.name === 'Greg');
      const illa = people.find((p) => p.name === 'Illa');
      const a51Idxs: number[] = [];
      for (let i = 0; i < sentences.length; i++) {
        const s = sentences[i]!;
        if (
          (!s.test && /classified prototypes|prototype/i.test(s.text)) ||
          (briar && s.person?.id === briar.id && /beside a tv/i.test(s.text)) ||
          (greg && s.person?.id === greg.id && /sitting in a chair/i.test(s.text)) ||
          (illa && s.person?.id === illa.id && /sitting in a chair/i.test(s.text))
        ) {
          a51Idxs.push(i);
        }
      }
      if (a51Idxs.length) {
        hasExactFindOutValidator = true;
        const evalArea51 = (spots: Spots): Truth => {
          for (const s of spots.values()) {
            if (s.gridId !== mainGrid.id) return false;
          }
          const allPlaced = everybody(spots);
          const someValid = protos.some(({ blocked, chairs, tvs }) => {
            for (const s of spots.values()) {
              if (blocked.has(s.square)) return false;
            }
            if (greg) {
              const gs = spots.get(greg.id);
              if (gs && !chairs.has(gs.square)) return false;
            }
            if (illa) {
              const is = spots.get(illa.id);
              if (is && !chairs.has(is.square)) return false;
              for (const s of spots.values()) {
                if (
                  s.person.id !== illa.id &&
                  genderOf(s.person) === 'woman' &&
                  chairs.has(s.square)
                ) {
                  return false;
                }
              }
            }
            if (briar) {
              const bs = spots.get(briar.id);
              if (bs) {
                const below = `${bs.row + 1},${bs.column}`;
                if (!tvs.has(below) || roomOf.get(below) !== bs.room) return false;
              }
            }
            return true;
          });
          if (!someValid) return false;
          return allPlaced || 'waiting';
        };
        for (const idx of a51Idxs) sentences[idx]!.test = evalArea51;
      }
    }
  }

  if (isOpen && !hasExactFindOutValidator) {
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

/** Whether the board is right, without saying why not. `open` means that something is still to be judged. */
export function checkVerdict(
  puzzle: Puzzle,
  board: BoardState,
): { result: 'wrong' | 'open' | 'right'; unread: number } {
  const { missing, shared } = checkBasics(puzzle, board);
  const { broken, waiting, unread } = checkClues(puzzle, board);
  const isWrong = shared.length > 0 || broken.length > 0;
  const isOpen = missing.length > 0 || waiting.length > 0 || unread.length > 0;
  return { result: isWrong ? 'wrong' : isOpen ? 'open' : 'right', unread: unread.length };
}
