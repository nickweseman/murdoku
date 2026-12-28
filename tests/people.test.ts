import { describe, expect, it } from 'vitest';
import { createDraft, commitPuzzle, undo } from '../src/model/draft.ts';
import { addGrid, removeGrid, shiftGrid } from '../src/model/grids.ts';
import {
  addPeople,
  changeClue,
  changePerson,
  genderFromClue,
  initialFor,
  missingFrom,
  parsePeople,
  setVictim,
} from '../src/model/people.ts';
import { defaultParts, partsOf } from '../src/model/portraits.ts';
import { createPuzzle, puzzleSchema } from '../src/model/puzzle.ts';
import { paintRoom } from '../src/model/rooms.ts';

const LIST = `
1. Andy: He was in the Pigsty.
• Anna: She was beside a shelf,
next to: nobody at all in there.
Bo
Vera (victim): She was alone with the murderer.
`;

describe('changing a clue', () => {
  it('suggests man or woman, and leaves the player’s own choice alone', () => {
    const [person] = parsePeople('Andy: Hello.');
    const puzzle = addPeople(createPuzzle(6, 6), [person!]);
    const { id } = puzzle.people[0]!;
    const suggested = changeClue(puzzle, id, 'She was in the Pigsty.');
    expect(suggested.people[0]).toMatchObject({ gender: 'woman', clue: 'She was in the Pigsty.' });
    const chosen = changePerson(puzzle, id, { gender: 'man' });
    expect(changeClue(chosen, id, 'She was in the Pigsty.').people[0]!.gender).toBe('man');
  });
});

describe('people', () => {
  it('reads a pasted list, with broken lines, bullets and the victim', () => {
    expect(parsePeople(LIST)).toEqual([
      { name: 'Andy', clue: 'He was in the Pigsty.', isVictim: false },
      { name: 'Anna', clue: 'She was beside a shelf,', isVictim: false },
      { name: 'next to', clue: 'nobody at all in there.', isVictim: false },
      { name: 'Bo', clue: '', isVictim: false },
      { name: 'Vera', clue: 'She was alone with the murderer.', isVictim: true },
    ]);
    expect(parsePeople('Al: He sat\non a chair')).toEqual([
      { name: 'Al', clue: 'He sat on a chair', isVictim: false },
    ]);
    expect(parsePeople('\n \n')).toEqual([]);
    expect(parsePeople('Al:\nHe sat\non a chair.\nBo (victim):\n\nShe was alone.\nCy\nDi')).toEqual(
      [
        { name: 'Al', clue: 'He sat on a chair.', isVictim: false },
        { name: 'Bo', clue: 'She was alone.', isVictim: true },
        { name: 'Cy', clue: '', isVictim: false },
        { name: 'Di', clue: '', isVictim: false },
      ],
    );
  });

  it('gives everybody a different initial and color, and a valid record', () => {
    const puzzle = addPeople(createPuzzle(), parsePeople('Andy: He\nAnna: She\nAnn: She\nBo:'));
    expect(puzzle.people.map((p) => p.initial)).toEqual(['A', 'An', 'A2', 'B']);
    expect(new Set(puzzle.people.map((p) => p.initial)).size).toBe(4);
    expect(new Set(puzzle.people.map((p) => p.color)).size).toBe(4);
    expect(puzzle.people.map((p) => p.gender)).toEqual(['man', 'woman', 'woman', undefined]);
    expect(puzzleSchema.safeParse(puzzle).success).toBe(true);
  });

  it('picks initials and man or woman', () => {
    expect(initialFor('andy', [])).toBe('A');
    expect(initialFor('Andy', ['a'])).toBe('An');
    expect(initialFor('Al', ['A', 'Al'])).toBe('A2');
    expect(initialFor('Élodie', [])).toBe('É');
    expect(initialFor('  ', [])).toBe('');
    expect(genderFromClue('The heir: she saw he')).toBe('woman');
    expect(genderFromClue('There was a chair in his room.')).toBe('man');
    expect(genderFromClue('One row above her, someone sat.')).toBe('woman');
    expect(genderFromClue('One row above him and her.')).toBeUndefined();
    expect(genderFromClue('There was a chair')).toBeUndefined();
  });

  it('keeps one victim and leaves cleared fields out', () => {
    let puzzle = addPeople(createPuzzle(), parsePeople('A (victim): x\nB: He'));
    const [a, b] = puzzle.people;
    puzzle = setVictim(puzzle, b!.id);
    expect(puzzle.people.map((p) => p.isVictim)).toEqual([false, true]);
    puzzle = changePerson(puzzle, b!.id, { gender: undefined, group: '' });
    expect('gender' in puzzle.people[1]!).toBe(false);
    expect('group' in puzzle.people[1]!).toBe(false);
    expect(puzzle.people[0]!.id).toBe(a!.id);
  });

  it('lists what is missing without blocking', () => {
    const empty = createPuzzle();
    expect(missingFrom(empty)).toEqual(['A title', 'Rooms', 'People']);
    const room = paintRoom(empty.grids[0]!, ['0,0', '0,1'], {
      newId: () => 'r',
      remembered: [],
    });
    const some = addPeople({ ...empty, title: 'T', grids: [room] }, parsePeople('Andy'));
    expect(missingFrom(some)).toEqual(['A name for one room', 'The victim', 'A clue for Andy']);
  });

  it('draws the same default face every time and ignores unknown parts', () => {
    const person = { id: 'someone', gender: 'woman' as const };
    expect(defaultParts(person)).toEqual(defaultParts(person));
    expect(defaultParts(person).beard).toBe('none');
    const parts = partsOf({
      ...person,
      portrait: { kind: 'parts', parts: { hat: 'crown', hair: 'antlers' } },
    });
    expect(parts.hat).toBe('crown');
    expect(parts.hair).toBe(defaultParts(person).hair);
  });
});

describe('grids', () => {
  it('are added, reordered and removed, and undo brings one back', () => {
    let draft = createDraft();
    const first = draft.puzzle.grids[0]!.id;
    expect(removeGrid(draft.puzzle, first)).toBe(draft.puzzle);
    draft = commitPuzzle(draft, addGrid(draft.puzzle, 9, 5));
    const second = draft.puzzle.grids[1]!.id;
    expect(shiftGrid(draft.puzzle, second, -1).grids.map((g) => g.id)).toEqual([second, first]);
    expect(shiftGrid(draft.puzzle, second, 1)).toBe(draft.puzzle);
    const removed = commitPuzzle(draft, removeGrid(draft.puzzle, first));
    expect(removed.puzzle.grids.map((g) => g.id)).toEqual([second]);
    expect(undo(removed).puzzle.grids).toEqual(draft.puzzle.grids);
    expect(puzzleSchema.safeParse(draft.puzzle).success).toBe(true);
  });
});
