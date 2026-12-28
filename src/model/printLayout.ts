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

/** What stands behind a name. Clues speak of knights and guards, so paper has to say who they are. */
export function printedFacts(person: Pick<Person, 'isVictim' | 'group' | 'traits'>): string {
  const facts = [person.isVictim && 'victim', person.group, ...person.traits].filter(Boolean);
  return facts.length > 0 ? ` (${facts.join(', ')})` : '';
}
