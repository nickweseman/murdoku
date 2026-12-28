import type { Person, Puzzle } from './puzzle.ts';

/** Adding and changing people. Nothing here reads a clue for its meaning, apart from "he" or "she". */

export const PERSON_COLORS = [
  '#c0392b',
  '#2471a3',
  '#1e8449',
  '#8e44ad',
  '#b9770e',
  '#0e7c86',
  '#ad1457',
  '#5d6d1e',
  '#3f51b5',
  '#a04000',
  '#00695c',
  '#6d4c41',
  '#7b1fa2',
  '#37618e',
  '#827717',
  '#b03a5b',
];

/** The first letter that isn't taken, or two letters when names clash. Empty without a name. */
export function initialFor(name: string, taken: string[]): string {
  const letters = [...name.toUpperCase()].filter((letter) => /[\p{L}\p{N}]/u.test(letter));
  const [first, ...rest] = letters;
  if (!first) return '';
  const used = new Set(taken.map((initial) => initial.toUpperCase()));
  if (!used.has(first)) return first;
  const digits = ['2', '3', '4', '5', '6', '7', '8', '9'];
  const second = [...rest, ...digits].find((letter) => !used.has(first + letter));
  return second ? first + second.toLowerCase() : first;
}

/** From the first "he"/"she" in the clue, or unambiguous "him"/"his"/"her". The player can change it. */
export function genderFromClue(clue: string): Person['gender'] {
  const subject = /\b(he|she)\b/i.exec(clue)?.[1]?.toLowerCase();
  if (subject) return subject === 'he' ? 'man' : 'woman';
  const male = /\b(?:him|his|himself)\b/i.test(clue);
  const female = /\b(?:her|hers|herself)\b/i.test(clue);
  if (male !== female) return male ? 'man' : 'woman';
  return undefined;
}

export function createPerson(
  { name, clue, isVictim = false }: { name: string; clue: string; isVictim?: boolean },
  others: Person[],
): Person {
  const used = new Set(others.map((person) => person.color));
  const gender = genderFromClue(clue);
  return {
    id: crypto.randomUUID(),
    name: name.slice(0, 80),
    initial: initialFor(
      name,
      others.map((person) => person.initial),
    ),
    color:
      PERSON_COLORS.find((color) => !used.has(color)) ??
      PERSON_COLORS[others.length % PERSON_COLORS.length]!,
    clue: clue.slice(0, 2000),
    ...(gender && { gender }),
    traits: [],
    isVictim,
  };
}

/**
 * Reads lines such as "Andy: He was in the Pigsty". A line without a name in front carries on the clue
 * above it, because clues copied from a page are often broken over lines. After "Andy:" with nothing
 * behind it, the next line is the clue. "(victim)" marks the victim.
 */
export function parsePeople(text: string): { name: string; clue: string; isVictim: boolean }[] {
  const people: { name: string; clue: string; isVictim: boolean }[] = [];
  let isOpen = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[•*·–-]|\d+[.)])\s+/, '');
    if (!line) continue;
    const match = /^([^:]{1,40}?)\s*:\s*(.*)$/.exec(line);
    // More than four words in front of a colon is part of a sentence, not a name.
    const named = match && match[1]!.split(/\s+/).length <= 4;
    const last = people.at(-1);
    // A short line after a finished sentence is the next name, still without a clue.
    const nameOnly =
      /[.!?…]["”’)]*$/.test(last?.clue ?? '') &&
      !/[.!?]$/.test(line) &&
      line.split(/\s+/).length <= 3;
    if (!named && last && (last.clue ? !nameOnly : isOpen)) {
      last.clue = last.clue ? `${last.clue} ${line}` : line;
      continue;
    }
    isOpen = Boolean(named);
    const front = named ? match[1]! : line;
    const name = front.replace(/\s*\(victim\)\s*/i, ' ').trim();
    if (name) people.push({ name, clue: named ? match[2]! : '', isVictim: name !== front.trim() });
  }
  return people;
}

export function addPeople(puzzle: Puzzle, found: ReturnType<typeof parsePeople>): Puzzle {
  let next = puzzle;
  for (const item of found) {
    const person = createPerson({ ...item, isVictim: false }, next.people);
    next = { ...next, people: [...next.people, person] };
    if (item.isVictim) next = setVictim(next, person.id);
  }
  return next;
}

export function changePerson(puzzle: Puzzle, id: string, fields: Partial<Person>): Puzzle {
  return {
    ...puzzle,
    people: puzzle.people.map((person) => {
      if (person.id !== id) return person;
      const next = { ...person, ...fields };
      // An optional field that was cleared is left out, so it doesn't count as a change.
      for (const key of ['gender', 'group', 'portrait'] as const) if (!next[key]) delete next[key];
      return next;
    }),
  };
}

/** Also suggests man or woman from the clue, unless the player has already chosen. */
export function changeClue(puzzle: Puzzle, id: string, clue: string): Puzzle {
  const person = puzzle.people.find((p) => p.id === id);
  const gender = person?.gender ?? genderFromClue(clue);
  return changePerson(puzzle, id, { clue, gender });
}

export const removePerson = (puzzle: Puzzle, id: string): Puzzle => ({
  ...puzzle,
  people: puzzle.people.filter((person) => person.id !== id),
});

/** There is only one victim, so choosing somebody clears the one before. */
export const setVictim = (puzzle: Puzzle, id: string | undefined): Puzzle => ({
  ...puzzle,
  people: puzzle.people.map((person) =>
    person.isVictim === (person.id === id) ? person : { ...person, isVictim: person.id === id },
  ),
});

/** Whoever else already uses these letters, in capitals or not. */
export const initialOwner = (people: Person[], id: string, initial: string): Person | undefined =>
  people.find((p) => p.id !== id && p.initial.toUpperCase() === initial.toUpperCase());

/** What an unfinished board is still missing. It never blocks anything. */
export function missingFrom(puzzle: Puzzle): string[] {
  const { people, grids } = puzzle;
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
  const unnamed = grids.flatMap((grid) => grid.rooms).filter((room) => !room.name).length;
  const noClue = people.filter((person) => !person.clue && !person.isVictim);
  const noInitial = people.filter((person) => !person.initial).length;
  const clashes = people.some((p) => p.initial && initialOwner(people, p.id, p.initial));
  return [
    !puzzle.title && 'A title',
    grids.every((grid) => grid.rooms.length === 0) && 'Rooms',
    unnamed > 0 && plural(unnamed, 'A name for one room', 'rooms without a name'),
    people.length === 0 && 'People',
    people.length > 0 && !people.some((person) => person.isVictim) && 'The victim',
    noClue.length > 0 &&
      (noClue.length === 1 ? `A clue for ${noClue[0]!.name}` : `${noClue.length} people’s clues`),
    noInitial > 0 && plural(noInitial, 'An initial for one person', 'people without an initial'),
    clashes && 'Different initials for people who share one',
  ].filter((item) => item !== false);
}
