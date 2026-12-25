import type { Puzzle } from './puzzle.ts';
import type { TextReading } from './reading.ts';

/** Finding the board that a photographed page belongs to, by the names on it. Clues play no part. */

/** Without capitals, accents, spaces and punctuation. */
const bare = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** "Case 08", "8." and "8" are the same case. */
const bareNumber = (text = '') =>
  bare(text)
    .replace(/^case/, '')
    .replace(/^0+(?=\d)/, '');

const namesOf = (people: readonly { name: string }[]) =>
  people.map(({ name }) => bare(name)).filter(Boolean);

/** How many names are in both lists. A name that is there twice needs a partner each time. */
function countShared(a: string[], b: string[]): number {
  const left = [...b];
  return a.filter((name) => {
    const at = left.indexOf(name);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  }).length;
}

export interface CaseMatch {
  puzzle: Puzzle;
  /** False when only the title and the case number fit, so it may be another case. */
  sure: boolean;
}

/**
 * The boards that may be the case on the page, the best first. The case number alone never counts,
 * because every book has a case 8.
 */
export function findCase(
  page: Pick<TextReading, 'title' | 'caseNumber'> & { people: readonly { name: string }[] },
  puzzles: readonly Puzzle[],
): CaseMatch[] {
  const names = namesOf(page.people);
  const title = bare(page.title);
  const caseNumber = bareNumber(page.caseNumber);
  return puzzles
    .flatMap((puzzle) => {
      const others = namesOf(puzzle.people);
      const shared = countShared(names, others);
      const longer = Math.max(names.length, others.length);
      // At least 80%, in whole numbers.
      const sure = longer > 0 && shared * 5 >= longer * 4;
      const sameTitle = title !== '' && title === bare(puzzle.title);
      const sameNumber = caseNumber !== '' && caseNumber === bareNumber(puzzle.source.caseNumber);
      if (!sure && !(sameTitle && sameNumber)) return [];
      return [
        {
          match: { puzzle, sure },
          printed: Number(sameTitle) + Number(sameNumber),
          share: longer > 0 ? shared / longer : 0,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.match.sure) - Number(a.match.sure) ||
        b.printed - a.printed ||
        b.share - a.share ||
        Number(a.match.puzzle.archived) - Number(b.match.puzzle.archived) ||
        b.match.puzzle.updatedAt.localeCompare(a.match.puzzle.updatedAt),
    )
    .map(({ match }) => match);
}
