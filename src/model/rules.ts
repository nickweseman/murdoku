import type { Rule, RuleTarget } from './attempt.ts';
import { gridSquare } from './play.ts';
import { parseSquare } from './geometry.ts';
import type { Puzzle } from './puzzle.ts';

/** Rules the player wrote, read back as sentences. Nothing here checks one against the board. */

const list = (items: string[], word: 'and' | 'or') =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;

export function targetName(puzzle: Puzzle, target: RuleTarget): string {
  switch (target.kind) {
    case 'person':
      return puzzle.people.find((p) => p.id === target.personId)?.name || 'someone removed';
    case 'room': {
      const room = puzzle.grids.flatMap((g) => g.rooms).find((r) => r.id === target.roomId);
      if (!room) return 'a removed room';
      if (!room.name) return 'an unnamed room';
      return /^(the|a|an)\s|^\W/i.test(room.name) ? room.name : `the ${room.name}`;
    }
    default: {
      const index = puzzle.grids.findIndex((g) => g.id === target.gridId);
      const grid = puzzle.grids[index];
      if (!grid) return 'a removed grid';
      const where = puzzle.grids.length > 1 ? ` of ${grid.name || `Grid ${index + 1}`}` : '';
      const origin = grid.origin ?? { row: 0, column: 0 };
      if (target.kind === 'row') return `row ${target.row + origin.row + 1}${where}`;
      if (target.kind === 'column') return `column ${target.column + origin.column + 1}${where}`;
      const { row, column } = parseSquare(gridSquare(grid, target.square));
      return `row ${row + 1}, column ${column + 1}${where}`;
    }
  }
}

export function ruleSentence(
  puzzle: Puzzle,
  rule: Pick<Rule, 'type' | 'targets' | 'text'>,
): string {
  const names = (people: boolean) =>
    rule.targets
      .filter((target) => (target.kind === 'person') === people)
      .map((target) => targetName(puzzle, target));
  const people = names(true);
  const places = names(false);
  const who = list(people, 'and');
  const many = people.length > 1;
  const where = places.length ? ` in ${list(places, 'or')}` : '';
  switch (rule.type) {
    case 'in-one-of':
      return `${who} ${many ? 'are each' : 'is'}${where}`;
    case 'not-in-any':
      return many ? `None of ${who} is${where}` : `${who} is not${where}`;
    case 'together':
      return `${who} are together${where}`;
    case 'not-together':
      return `${who} are not together${where}`;
    case 'alone':
      return `${who} ${many ? 'are each' : 'is'} alone${where}`;
    case 'custom':
      return rule.text || 'An empty rule';
  }
}

export const RULE_CHOICES: { type: Rule['type']; label: string }[] = [
  { type: 'in-one-of', label: 'is in one of these' },
  { type: 'not-in-any', label: 'is not in any of these' },
  { type: 'together', label: 'are together' },
  { type: 'not-together', label: 'are not together' },
  { type: 'alone', label: 'is alone' },
  { type: 'custom', label: 'My own words' },
];

/** Whether a choice makes a sentence with these people and places. */
export function ruleFits(type: Rule['type'], targets: RuleTarget[]): boolean {
  const people = targets.filter((target) => target.kind === 'person').length;
  const places = targets.length - people;
  switch (type) {
    case 'in-one-of':
    case 'not-in-any':
      return people > 0 && places > 0;
    case 'together':
    case 'not-together':
      return people > 1;
    case 'alone':
      return people > 0;
    case 'custom':
      return true;
  }
}

export const sameTarget = (a: RuleTarget, b: RuleTarget) => JSON.stringify(a) === JSON.stringify(b);

export const toggleTarget = (targets: RuleTarget[], target: RuleTarget): RuleTarget[] =>
  targets.some((t) => sameTarget(t, target))
    ? targets.filter((t) => !sameTarget(t, target))
    : [...targets, target];

export const mentions = (rule: Rule, kind: 'person' | 'room', id: string) =>
  rule.targets.some(
    (t) =>
      (kind === 'person' && t.kind === 'person' && t.personId === id) ||
      (kind === 'room' && t.kind === 'room' && t.roomId === id),
  );
