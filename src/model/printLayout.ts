import type { Attempt } from './attempt.ts';
import { genderFromClue } from './people.ts';
import type { Grid, Person, Puzzle } from './puzzle.ts';

type Size = Pick<Grid, 'rows' | 'columns'>;

/** What can surely be printed on, in mm: the smaller of Letter and A4 each way, inside the margins. */
export const PAPER = { width: 196, height: 262 };
/** A phone may use wide margins of its own. */
export const PHONE_PAPER = { width: 160, height: 224 };

/** One square of blank paper to the right of a grid and below it, for the player's own notes. */
export const NOTE_SQUARES = 1;
/** Space beside the outer walls, in squares. */
export const EDGE = 0.15;
/** Between two grids, and what the name above a grid takes, in mm. */
export const GAP = 4;
export const CAPTION = 7;

/** Squares in mm. Above the largest, paper is better left for notes. Below the others, writing gets hard. */
const LARGEST = 20;
const SMALLEST_WITH_CLUES = 9;
const SMALLEST = 6.5;
/** Larger squares than this aren't worth smaller letters. */
const ROOMY = 16;

/** How much paper a grid takes in squares, with its blank strip. */
export const printedSize = ({ rows, columns }: Size) => ({
  width: columns + EDGE + NOTE_SQUARES,
  height: rows + EDGE + NOTE_SQUARES,
});

/** Puts the grids beside each other as long as they fit, then on the next line. */
export function gridLines<T extends Size>(
  grids: T[],
  square: number,
  width: number,
): { lines: T[][]; height: number } | undefined {
  const lines: T[][] = [];
  let used = Infinity;
  for (const grid of grids) {
    const wide = printedSize(grid).width * square;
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
      sum + caption + GAP + square * Math.max(...line.map((grid) => printedSize(grid).height)),
    0,
  );
  return { lines, height };
}

/** The largest square with which all grids fit. They share it, so a small grid isn't blown up. */
export function largestSquare(grids: Size[], width: number, height: number): number {
  for (let square = LARGEST; square > 0; square -= 0.25) {
    const fit = gridLines(grids, square, width);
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
  /** Blank lines for each room. */
  rooms: number;
}

export interface PagePlan<Text> {
  square: number;
  text: Text;
  /** What starts on a page of its own. */
  cluesApart: boolean;
  roomsApart: boolean;
}

/**
 * Everything on one page if the squares stay large enough to write in. Otherwise the lines for the rooms
 * go to the next page, and then the clues. Grids are the last to be spread over pages.
 */
export function planPage<Text extends TextHeights>(
  grids: Size[],
  texts: Text[],
  paper: { width: number; height: number },
): PagePlan<Text> {
  const best = (needed: (text: Text) => number) =>
    texts
      .map((text) => {
        const square = largestSquare(grids, paper.width, paper.height - needed(text));
        return { text, square, score: Math.min(square, ROOMY) + text.points };
      })
      .filter(({ square }) => square >= SMALLEST_WITH_CLUES)
      .sort((a, b) => b.score - a.score)[0];
  const all = best(({ heading, clues, rooms }) => heading + clues + rooms);
  if (all) return { ...all, cluesApart: false, roomsApart: false };
  const [text] = texts as [Text];
  const withClues = text.rooms > 0 && best(({ heading, clues }) => heading + clues);
  if (withClues) return { ...withClues, cluesApart: false, roomsApart: true };
  const alone = largestSquare(grids, paper.width, paper.height - text.heading);
  // Too small to use, so each grid may take its own page.
  const spread = Math.min(
    ...grids.map((grid) =>
      largestSquare([grid], paper.width, paper.height - text.heading - CAPTION),
    ),
  );
  return {
    text,
    square: alone >= SMALLEST ? alone : spread,
    cluesApart: true,
    roomsApart: false,
  };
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
