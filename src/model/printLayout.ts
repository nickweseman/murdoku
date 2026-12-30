import type { Attempt } from './attempt.ts';
import { genderFromClue } from './people.ts';
import type { Grid, Person, Puzzle } from './puzzle.ts';

type Size = Pick<Grid, 'rows' | 'columns'>;

/** What can surely be printed on, in mm: the smaller of Letter and A4 each way, inside the margins. */
export const PAPER = { width: 196, height: 262 };
/** A phone may use wide margins of its own. */
export const PHONE_PAPER = { width: 160, height: 224 };

/**
 * Paper for the player's own notes, in mm. Rows and columns run on past the grid for `strip`, and `blank`
 * stays empty below that. The first is what the owner asked for: 1.5 inches and 1 inch. The others are for
 * cases that would otherwise need another page.
 */
export interface Space {
  strip: number;
  blank: number;
}
export const SPACES: Space[] = [
  { strip: 38, blank: 25 },
  { strip: 32, blank: 20 },
  { strip: 26, blank: 14 },
  { strip: 18, blank: 8 },
];
/** Without those lines, only a margin that also holds the row and column numbers. */
export const PLAIN_SPACES: Space[] = SPACES.map(({ blank }) => ({ strip: 8, blank }));
/** Space beside the outer walls, in squares. */
export const EDGE = 0.15;
/** Between two grids, and what the name above a grid takes, in mm. */
export const GAP = 4;
export const CAPTION = 7;
/** How wide the lines for rooms are at least when they stand beside the grids. */
export const BESIDE = 44;

/** Squares in mm. Above the largest, paper is better left for notes. Below the others, writing gets hard. */
const LARGEST = 20;
const COMFORTABLE = 10;
const SMALLEST_WITH_CLUES = 9;
const SMALLEST = 6.5;
/** Larger squares than this aren't worth smaller letters. */
const ROOMY = 14;

/** How much paper a grid takes in mm, with the strips where its rows and columns run on. */
export const printedSize = ({ rows, columns }: Size, square: number, strip: number) => ({
  width: (columns + EDGE) * square + strip,
  height: (rows + EDGE) * square + strip,
});

/** Puts the grids beside each other as long as they fit, then on the next line. */
export function gridLines<T extends Size>(
  grids: T[],
  square: number,
  strip: number,
  width: number,
): { lines: T[][]; height: number } | undefined {
  const lines: T[][] = [];
  let used = Infinity;
  for (const grid of grids) {
    const wide = printedSize(grid, square, strip).width;
    if (wide > width) return undefined;
    if (used + GAP + wide > width) {
      lines.push([]);
      used = -GAP;
    }
    lines.at(-1)!.push(grid);
    used += GAP + wide;
  }
  const caption = grids.length > 1 ? CAPTION : 0;
  const height = lines.reduce(
    (sum, line) =>
      sum +
      caption +
      GAP +
      Math.max(...line.map((grid) => printedSize(grid, square, strip).height)),
    0,
  );
  return { lines, height };
}

/** The largest square with which all grids fit. They share it, so a small grid isn't blown up. */
export function largestSquare(grids: Size[], strip: number, width: number, height: number): number {
  for (let square = LARGEST; square > 0; square -= 0.25) {
    const fit = gridLines(grids, square, strip, width);
    if (fit && fit.height <= height) return square;
  }
  return 0;
}

/** A way to set the text, and how high its parts then are in mm. */
export interface TextHeights {
  /** Size of the letters, in points. */
  points: number;
  columns: number;
  heading: number;
  /** People, clues and the player's notes. */
  clues: number;
  /** Blank lines for each room, below everything else. */
  rooms: number;
  /** The same in one narrow column. */
  roomsBeside: number;
}

export interface PagePlan<Text> {
  square: number;
  space: Space;
  text: Text;
  rooms: 'below' | 'beside' | 'apart';
  /** Whether the clues start on a page of their own. The lines for rooms then follow them. */
  cluesApart: boolean;
}

/**
 * Everything on one page if the squares stay large enough to write in, with a bit less space for notes if
 * that helps. Otherwise the lines for the rooms go to the next page, and then the clues. Grids are the
 * last to be spread over pages.
 */
export function planPage<Text extends TextHeights>(
  grids: Size[],
  texts: Text[],
  paper: { width: number; height: number },
  spaces = SPACES,
): PagePlan<Text> {
  const place = (space: Space, text: Text, rooms: PagePlan<Text>['rooms']) => {
    const height =
      paper.height - text.heading - text.clues - space.blank - (rooms === 'below' ? text.rooms : 0);
    const isBeside = rooms === 'beside';
    if (isBeside && (!text.rooms || text.roomsBeside > height)) return 0;
    const width = paper.width - (isBeside ? BESIDE + GAP : 0);
    return largestSquare(grids, space.strip, width, height);
  };
  /** The blank paper below the grids, with what the page has left over. */
  const roomier = (space: Space, { text, rooms, square }: Omit<PagePlan<Text>, 'space'>) => {
    const width = paper.width - (rooms === 'beside' ? BESIDE + GAP : 0);
    const grid = gridLines(grids, square, space.strip, width)!.height;
    const top = Math.max(grid, rooms === 'beside' ? text.roomsBeside : 0);
    const used = text.heading + text.clues + top + (rooms === 'below' ? text.rooms : 0);
    return Math.max(space.blank, Math.min(spaces[0]!.blank, paper.height - used));
  };
  const best = (tried: Space[], ways: PagePlan<Text>['rooms'][], smallest: number) => {
    for (const space of tried) {
      const found = texts
        .flatMap((text) =>
          ways.map((rooms) => {
            const square = place(space, text, rooms);
            // Two columns leave more room to write beside each person.
            const score = Math.min(square, ROOMY) + text.points - text.columns / 2;
            return { text, space, rooms, square, score, cluesApart: false };
          }),
        )
        .filter(({ square }) => square >= smallest)
        .sort((x, y) => y.score - x.score)[0];
      if (found) return { ...found, space: { ...space, blank: roomier(space, found) } };
    }
    return undefined;
  };
  const together =
    best(spaces.slice(0, 3), ['below', 'beside'], COMFORTABLE) ??
    best(spaces.slice(0, 3), ['below', 'beside'], SMALLEST_WITH_CLUES) ??
    best(spaces.slice(0, 3), ['apart'], SMALLEST_WITH_CLUES) ??
    best(spaces.slice(3), ['below', 'beside'], SMALLEST_WITH_CLUES) ??
    best(spaces.slice(3), ['apart'], SMALLEST_WITH_CLUES);
  if (together) return together;
  const [text] = texts as [Text];
  const apart = { text, rooms: 'below' as const, cluesApart: true };
  const alone = spaces.map((space) => ({
    space,
    square: largestSquare(
      grids,
      space.strip,
      paper.width,
      paper.height - text.heading - space.blank,
    ),
  }));
  const fit =
    alone.find(({ square }) => square >= SMALLEST_WITH_CLUES) ??
    alone.filter(({ square }) => square >= SMALLEST).at(-1);
  if (fit) return { ...apart, ...fit };
  // Too small to use, so each grid may take its own page.
  const space = spaces.at(-1)!;
  const height = paper.height - text.heading - CAPTION - space.blank;
  const square = Math.min(
    ...grids.map((grid) => largestSquare([grid], space.strip, paper.width, height)),
  );
  return { ...apart, space, square };
}

/** Whether there is a note to print. One about somebody who was deleted from the case doesn't count. */
export function hasNotes(puzzle: Puzzle, notes: Attempt['notes']): boolean {
  const rooms = puzzle.grids.flatMap((grid) => grid.rooms);
  const texts = [
    notes.general,
    ...puzzle.people.map(({ id }) => notes.people[id]),
    ...rooms.map(({ id }) => notes.rooms[id]),
  ];
  return texts.some((text) => text?.trim());
}

/**
 * What stands behind a name. Clues speak of knights and guards, so paper has to say who they are. Faces
 * aren't printed, so it also says who wears glasses and the like when a clue in this case asks for it.
 */
export function printedFacts(puzzle: Puzzle, person: Person): string {
  const clues = [
    ...puzzle.generalClues,
    ...puzzle.specialRules,
    ...puzzle.people.map(({ clue }) => clue),
  ].join(' ');
  const parts = person.portrait?.kind === 'parts' ? person.portrait.parts : {};
  const has = (part?: string) => part !== undefined && part !== 'none';
  const looks = [
    /\bglasses\b/i.test(clues) && has(parts.glasses) && 'glasses',
    /\bbeard/i.test(clues) && has(parts.beard) && 'beard',
    /\bcaps?\b/i.test(clues) && parts.hat === 'cap' && 'cap',
  ].filter((look) => look && !person.traits.some((trait) => trait.toLowerCase().includes(look)));
  const facts = [
    person.isVictim && 'victim',
    // The clue mostly says "he" or "she" already.
    /\b(wom[ae]n|m[ae]n|fe?male|male|boys?|girls?)\b/i.test(clues) &&
      !genderFromClue(person.clue) &&
      person.gender,
    person.group,
    ...person.traits,
    ...looks,
  ].filter(Boolean);
  return facts.length > 0 ? ` (${facts.join(', ')})` : '';
}
