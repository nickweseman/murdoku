import { describe, expect, it } from 'vitest';
import { findCase } from '../src/model/findCase.ts';
import { createPerson } from '../src/model/people.ts';
import { createPuzzle, type Person, type Puzzle } from '../src/model/puzzle.ts';

const NINE = ['Ada', 'Bram', 'Cleo', 'Dov', 'Elif', 'Finn', 'Greta', 'Hugo', 'Ines'];

const board = (title: string, caseNumber: string, names: string[], more: Partial<Puzzle> = {}) => ({
  ...createPuzzle(),
  title,
  source: { book: 'Book One', caseNumber },
  people: names.reduce<Person[]>(
    (all, name) => [...all, createPerson({ name, clue: '' }, all)],
    [],
  ),
  ...more,
});
const page = (title: string, caseNumber: string, names: string[]) => ({
  title,
  caseNumber,
  people: names.map((name) => ({ name })),
});
const titles = (found: ReturnType<typeof findCase>) =>
  found.map(({ puzzle, sure }) => `${puzzle.title}${sure ? '' : '?'}`);
const replaced = (count: number, names = NINE) =>
  names.map((name, i) => (i < count ? `Other ${i}` : name));

const mill = board('The Mill', '8', NINE);
const harbor = board('The Harbor', '8', ['Jon', 'Kira', 'Liam', 'Mona', 'Nils', 'Olga'], {
  source: { book: 'Book Two', caseNumber: '8' },
});

describe('finding the case on a page', () => {
  it('finds the same people, whatever the capitals, accents and punctuation', () => {
    const accents = board('Café', '3', ['Zoë', 'Mr. O’Hara', 'José']);
    expect(titles(findCase(page('', '', ['JOSE', 'zoe', 'Mr O Hara']), [mill, accents]))).toEqual([
      'Café',
    ]);
  });

  it('allows a misread name, and needs the title and number once too many differ', () => {
    expect(titles(findCase(page('', '', replaced(1)), [mill]))).toEqual(['The Mill']);
    // 7 of 9 is less than 80%.
    expect(findCase(page('', '', replaced(2)), [mill])).toEqual([]);
    expect(findCase(page('The Mill', '', replaced(2)), [mill])).toEqual([]);
    expect(titles(findCase(page('THE MILL', 'Case 08', replaced(2)), [mill]))).toEqual([
      'The Mill?',
    ]);
    // Exactly 80% is enough.
    const ten = board('Ten', '1', [...NINE, 'Jon']);
    expect(titles(findCase(page('', '', replaced(2, [...NINE, 'Jon'])), [ten]))).toEqual(['Ten']);
  });

  it('never goes by the case number alone', () => {
    expect(titles(findCase(page('The Mill', '8', NINE), [harbor, mill]))).toEqual(['The Mill']);
    expect(findCase(page('Elsewhere', '8', ['Pia', 'Quin']), [harbor, mill])).toEqual([]);
    expect(findCase(page('', '8', []), [harbor, mill])).toEqual([]);
  });

  it('doesn’t take the same title with other people for the same case', () => {
    const other = board('The Mill', '20', ['Pia', 'Quin', 'Rosa', 'Sven']);
    expect(titles(findCase(page('The Mill', '8', NINE), [other, mill]))).toEqual(['The Mill']);
    expect(findCase(page('The Mill', '8', NINE), [other])).toEqual([]);
  });

  it('doesn’t confuse two cases that share 6 of 9 names', () => {
    const close = board('Close', '9', replaced(3));
    expect(titles(findCase(page('', '', NINE), [close, mill]))).toEqual(['The Mill']);
  });

  it('counts the longer list, so a part of the names isn’t enough', () => {
    expect(findCase(page('', '', NINE.slice(0, 4)), [mill])).toEqual([]);
    const few = board('Few', '2', NINE.slice(0, 4));
    expect(findCase(page('', '', NINE), [few])).toEqual([]);
  });

  it('counts a name that is there twice only as often as it is in both', () => {
    const twins = board('Twins', '4', ['Ada', 'Ada', 'Bram', 'Cleo']);
    expect(findCase(page('', '', ['Ada', 'Bram', 'Cleo', 'Dov']), [twins])).toEqual([]);
  });

  it('finds nothing among boards without names', () => {
    const empty = board('', '', []);
    expect(findCase(page('', '', []), [empty])).toEqual([]);
    expect(findCase(page('', '', ['', '…']), [empty])).toEqual([]);
  });

  it('shows archived boards and both copies, the best first', () => {
    const archived = board('The Mill', '8', NINE, { archived: true });
    const renamed = board('My copy', '8', NINE);
    const maybe = board('The Mill', '8', ['Pia', 'Quin']);
    const found = findCase(page('The Mill', '8', NINE), [maybe, renamed, archived, mill]);
    expect(found.map(({ puzzle }) => puzzle.id)).toEqual(
      [mill, archived, renamed, maybe].map(({ id }) => id),
    );
    expect(found.map(({ sure }) => sure)).toEqual([true, true, true, false]);
  });
});
