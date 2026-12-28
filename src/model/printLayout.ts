import type { Person, Puzzle } from './puzzle.ts';

/** From this many people on, the clues only fit under the board when both are a little smaller. */
const TIGHT_FROM = 9;
/** With more people than this the clues never fit under the board. */
const MOST_ON_ONE_PAGE = 13;
/** Two boards of up to this many rows share a page. */
const HALF_PAGE_ROWS = 9;

export interface PrintLayout {
  tight: boolean;
  /** The clues start on their own page, instead of leaving a few people behind on it. */
  cluesApart: boolean;
  /** The grids that take half a page, by id. */
  halves: string[];
}

export function printLayout({ grids, people }: Pick<Puzzle, 'grids' | 'people'>): PrintLayout {
  const several = grids.length > 1;
  const halves = several ? grids.filter(({ rows }) => rows <= HALF_PAGE_ROWS) : [];
  // Pairs of small boards fill their pages, so nothing is left below them.
  const pairs = several && halves.length === grids.length && grids.length % 2 === 0;
  return {
    tight: people.length >= TIGHT_FROM,
    cluesApart: pairs || (!several && people.length > MOST_ON_ONE_PAGE),
    halves: halves.map(({ id }) => id),
  };
}

/** What is left of a Letter page inside margins of an inch, in mm. */
const PHONE_PAGE = { width: 165, height: 228 };
/** The smallest board to print, in mm. */
const SMALLEST_BOARD = 90;

/**
 * How high a board may be for its clues to fit below it on a phone's page, in mm. A phone may use wide
 * margins of its own, whatever the page asks for. The text is estimated, a little on the high side.
 */
export function phoneBoardHeight(
  puzzle: Pick<Puzzle, 'grids' | 'people' | 'generalClues' | 'specialRules'>,
): number | undefined {
  const { tight, cluesApart } = printLayout(puzzle);
  if (puzzle.grids.length !== 1 || cluesApart) return undefined;
  const line = tight ? 4.41 : 5.05;
  const letter = tight ? 1.8 : 1.98;
  const lines = (text: string, width: number) => Math.ceil((text.length * letter) / width);
  const rules = [...puzzle.generalClues, ...puzzle.specialRules].map(
    (text) => lines(text, PHONE_PAGE.width - 5) * line + 1,
  );
  // Two columns, less the portrait and the initial.
  const beside = (PHONE_PAGE.width - 6) / 2 - (tight ? 20 : 23.5);
  const people = puzzle.people.map(({ clue }) => {
    const text = (1 + lines(clue, beside)) * line;
    return Math.max(text, tight ? 9 : 11) + (tight ? 1.5 : 2.5);
  });
  const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
  const column = sum(people) / 2 + Math.max(0, ...people) / 2;
  // The title, the line under it and the spaces.
  const rest = 26;
  const room = PHONE_PAGE.height - rest - sum(rules) - column;
  return Math.max(SMALLEST_BOARD, Math.min(tight ? 122 : 135, Math.floor(room)));
}

/** What stands behind a name. Clues speak of knights and guards, so paper has to say who they are. */
export function printedFacts(person: Pick<Person, 'isVictim' | 'group' | 'traits'>): string {
  const facts = [person.isVictim && 'victim', person.group, ...person.traits].filter(Boolean);
  return facts.length > 0 ? ` (${facts.join(', ')})` : '';
}
