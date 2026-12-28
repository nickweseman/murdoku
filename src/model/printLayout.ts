import type { Attempt } from './attempt.ts';
import type { Grid, Person, Puzzle } from './puzzle.ts';

/** The largest square when a case has several grids, in mm. Tiny grids then share a page. */
const LARGEST_SQUARE = 36;

/** How wide a grid may get on paper. One by itself takes all there is. */
export const printedWidth = (grids: Grid[], grid: Pick<Grid, 'columns'>): string | undefined =>
  grids.length > 1 ? `${grid.columns * LARGEST_SQUARE}mm` : undefined;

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

/** What stands behind a name. Clues speak of knights and guards, so paper has to say who they are. */
export function printedFacts(person: Pick<Person, 'isVictim' | 'group' | 'traits'>): string {
  const facts = [person.isVictim && 'victim', person.group, ...person.traits].filter(Boolean);
  return facts.length > 0 ? ` (${facts.join(', ')})` : '';
}
