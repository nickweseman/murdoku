// Finds clues that the app reads wrongly, without knowing any answers. Explained in docs/CLUE-CHECK.md.
//
//   node scripts/clues/check-reading.mjs                    all boards, about 15 seconds
//   node scripts/clues/check-reading.mjs --case "Title"     one case, with its clues and more time
//   node scripts/clues/check-reading.mjs --unread           sentences that aren't read, most common first
//   node scripts/clues/check-reading.mjs --unproven         read wordings that no proven case contains
//   node scripts/clues/check-reading.mjs --without REGEX    leaves out sentences that match, to see if they matter
//   --file PATH   another export file          --seconds N   time for each case
//
// It looks for arrangements in which every clue that was read is true. It never prints one, and it
// must stay outside the app, which has no solver.
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
// Node runs these TypeScript files as they are.
import { readClues } from '../../src/model/clueCheck.ts';
import { openSquares } from '../../src/model/play.ts';

const { values: options } = parseArgs({
  options: {
    file: { type: 'string', default: 'test-pages/book/boards.json' },
    case: { type: 'string' },
    without: { type: 'string' },
    seconds: { type: 'string' },
    unread: { type: 'boolean' },
    unproven: { type: 'boolean' },
    part: { type: 'string' },
  },
});
const seconds = Number(options.seconds ?? (options.case ? 20 : 2.5));
const puzzles = JSON.parse(readFileSync(options.file, 'utf8'))
  .puzzles.map((entry) => entry.puzzle ?? entry)
  .filter(({ title }) => !options.case || title === options.case);

/** How many arrangements make every test true: '0', '1', 'many', or 'timeout' when time ran out first. */
function countArrangements(puzzle, sentences, limit) {
  const run = puzzle.multiGridShading;
  const rowsRun = run === 'rows' || run === 'continuous';
  const columnsRun = run === 'columns' || run === 'continuous';
  const places = puzzle.grids.flatMap((grid) => {
    const roomOf = new Map(grid.rooms.flatMap((r) => r.squares.map((square) => [square, r.id])));
    return [...openSquares(grid)].map((square) => {
      const [row, column] = square.split(',').map(Number);
      return { gridId: grid.id, square, row, column, room: roomOf.get(square) };
    });
  });
  // Nobody shares a row or column. A case whose own rules allow it would show up as impossible.
  const clash = (a, b) =>
    (a.row === b.row && (a.gridId === b.gridId || rowsRun)) ||
    (a.column === b.column && (a.gridId === b.gridId || columnsRun));

  const spots = new Map();
  const end = Date.now() + limit * 1000;
  let found = 0;
  let isLate = false;
  const isPossible = () => sentences.every(({ test }) => test(spots) !== false);
  const search = (choices) => {
    if (Date.now() > end) isLate = true;
    if (found > 1 || isLate) return;
    if (!choices.size) {
      found++;
      return;
    }
    // Drop every place that already makes a clue false, then go on with whoever has the fewest left.
    const left = new Map();
    let next;
    for (const [person, options] of choices) {
      const kept = options.filter((place) => {
        spots.set(person.id, { person, ...place });
        return isPossible();
      });
      spots.delete(person.id);
      if (!kept.length) return;
      left.set(person, kept);
      if (!next || kept.length < left.get(next).length) next = person;
    }
    for (const place of left.get(next)) {
      spots.set(next.id, { person: next, ...place });
      const rest = [...left].filter(([person]) => person !== next);
      search(new Map(rest.map(([p, list]) => [p, list.filter((other) => !clash(other, place))])));
      spots.delete(next.id);
      if (found > 1 || isLate) return;
    }
  };
  search(new Map(puzzle.people.map((person) => [person, places])));
  if (found > 1) return 'many';
  return isLate ? 'timeout' : String(found);
}

function examine(puzzle) {
  const leaveOut = options.without && new RegExp(options.without, 'i');
  const sentences = readClues(puzzle).sentences.filter(({ text }) => !leaveOut?.test(text));
  const read = sentences.filter(({ test }) => test);
  const result = countArrangements(puzzle, read, seconds);
  // A sentence without which the case becomes possible is the one to look at.
  const suspects =
    result === '0'
      ? read.filter((one) => {
          const others = read.filter((other) => other !== one);
          return countArrangements(puzzle, others, 0.5) !== '0';
        })
      : [];
  const plain = ({ person, text }) => ({ name: person?.name, text });
  return {
    title: puzzle.title,
    source: [puzzle.source.book, puzzle.source.caseNumber].filter(Boolean).join(' '),
    names: [...puzzle.people, ...puzzle.grids.flatMap(({ rooms }) => rooms)].map((x) => x.name),
    result,
    read: read.map(plain),
    unread: sentences.filter(({ test }) => !test).map(plain),
    suspects: suspects.map(plain),
  };
}

const say = ({ name, text }) => (name ? `${name}: ${text}` : text);
const tally = (words) => {
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};

function report(cases) {
  const kinds = tally(
    cases.map(({ result, unread }) => `${result}, ${unread.length ? 'partly' : 'completely'} read`),
  );
  console.log(`${cases.length} cases. Arrangements that fit all clues that were read:`);
  for (const [kind, count] of kinds) console.log(`  ${String(count).padStart(4)}  ${kind}`);
  const own = (key) => cases.flatMap((one) => one[key]).filter(({ name }) => name).length;
  console.log(`Sentences about people: ${own('read')} read, ${own('unread')} not.`);

  const wrong = cases.filter(({ result }) => result === '0');
  for (const { title, source, suspects } of wrong) {
    console.log(`\nIMPOSSIBLE, so something is misread: ${title} (${source})`);
    for (const one of suspects) console.log(`  look at  ${say(one)}`);
  }
  for (const { title, source, result, unread } of cases) {
    if (result === 'many' && !unread.length) {
      console.log(`\nLOOSE, so a rule is missing or read too weakly: ${title} (${source})`);
    }
  }
  if (options.case) {
    for (const one of cases[0]?.read ?? []) console.log(`  read      ${say(one)}`);
    for (const one of cases[0]?.unread ?? []) console.log(`  not read  ${say(one)}`);
  }
  if (options.unread) {
    console.log('\nNot read:');
    const texts = cases.flatMap(({ unread }) => unread.map(({ text }) => text));
    for (const [text, count] of tally(texts)) console.log(`${String(count).padStart(4)}  ${text}`);
  }
  if (options.unproven) {
    const shapes = (one) => one.read.map(({ text }) => shape(text, one.names));
    const isProven = ({ result }) => result === '1';
    const proven = new Set(cases.filter(isProven).flatMap(shapes));
    const rest = cases.filter((one) => !isProven(one)).flatMap(shapes);
    console.log('\nRead, but in no case with exactly one arrangement:');
    for (const [text, count] of tally(rest.filter((text) => !proven.has(text)))) {
      console.log(`${String(count).padStart(4)}  ${text}`);
    }
  }
}

/** A sentence without what differs between cases, so that the same wording counts once. */
function shape(text, names) {
  let short = text;
  for (const name of names.filter(Boolean).sort((a, b) => b.length - a.length)) {
    short = short.replaceAll(name, '#');
  }
  return short
    .replace(/\b(He|She)\b/g, 'P')
    .replace(/\b(his|her)\b/g, 'their')
    .replace(/\b(beside|on|in) (a|an|the|some) [a-z ]+?(?=[,.]| and| or|$)/g, '$1 THING')
    .replace(/\b(first|second|third|[a-z]+th|top|bottom|last)(?= (?:row|column|or)\b)/g, 'NTH')
    .replace(/\b(two|three|four|five|six|seven|eight)\b/g, 'N')
    .replace(/\b(north|south|east|west)\b/g, 'WAY');
}

const parts = options.case ? 1 : Math.max(1, Math.min(6, cpus().length - 2));
if (options.part !== undefined) {
  process.send(puzzles.filter((_, i) => i % parts === Number(options.part)).map(examine), () =>
    process.exit(0),
  );
} else if (parts === 1) {
  report(puzzles.map(examine));
} else {
  const self = fileURLToPath(import.meta.url);
  const results = await Promise.all(
    Array.from(
      { length: parts },
      (_, part) =>
        new Promise((done, fail) => {
          let answer;
          const child = fork(self, [...process.argv.slice(2), '--part', String(part)]);
          child.on('message', (message) => (answer = message));
          child.on('exit', () => (answer ? done(answer) : fail(new Error(`Part ${part} failed`))));
        }),
    ),
  );
  report(results.flat());
}
