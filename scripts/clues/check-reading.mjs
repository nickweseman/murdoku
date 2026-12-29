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
    unsolved: { type: 'boolean' },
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

  // Grids where every row or every column must be occupied (pigeonhole: N people, N lines).
  const fullGridCap =
    puzzle.grids.length === 1 ||
    (run === 'separate' &&
      puzzle.grids.reduce((sum, g) => sum + Math.min(g.rows, g.columns), 0) ===
        puzzle.people.length);
  const mustFillRows = new Map(
    puzzle.grids.map((g) => [
      g.id,
      fullGridCap &&
        (puzzle.grids.length === 1 ? puzzle.people.length === g.rows : g.rows <= g.columns),
    ]),
  );
  const mustFillCols = new Map(
    puzzle.grids.map((g) => [
      g.id,
      fullGridCap &&
        (puzzle.grids.length === 1 ? puzzle.people.length === g.columns : g.columns <= g.rows),
    ]),
  );

  const spots = new Map();
  const end = Date.now() + limit * 1000;
  let found = 0;
  let isLate = false;
  // Deduplicate tests, tagging tests that belong solely to one person so we don't call them while their owner isn't placed.
  const testInfo = new Map();
  for (const { person, test } of sentences) {
    const prev = testInfo.get(test);
    if (!prev) testInfo.set(test, { test, count: 1, owner: person?.id ?? null });
    else {
      prev.count++;
      if (prev.owner !== (person?.id ?? null)) prev.owner = null;
    }
  }
  const allEntries = [...testInfo.values()].sort((a, b) => a.count - b.count);
  const ownedBy = new Map(puzzle.people.map((p) => [p.id, []]));
  const sharedEntries = [];
  for (const entry of allEntries) {
    if (entry.owner) ownedBy.get(entry.owner).push(entry);
    else sharedEntries.push(entry);
  }

  // Pre-filter each person's domain at depth 0, and drop pure unary tests (those that resolve to true on every surviving square of their owner).
  const initialChoices = new Map();
  const droppedUnary = new Set();
  for (const person of puzzle.people) {
    const own = ownedBy.get(person.id);
    const kept = [];
    const stillWaiting = new Set();
    for (const place of places) {
      spots.set(person.id, { person, ...place });
      let ok = true;
      for (const e of own) {
        const r = e.test(spots);
        if (r === false) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (const e of sharedEntries) {
          if (e.test(spots) === false) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        kept.push(place);
        for (const e of own) {
          if (e.test(spots) === 'waiting') stillWaiting.add(e);
        }
      }
    }
    spots.delete(person.id);
    if (!kept.length) return '0';
    initialChoices.set(person, kept);
    for (const e of own) {
      if (!stillWaiting.has(e)) droppedUnary.add(e);
    }
  }
  const initialActive = allEntries.filter((e) => !droppedUnary.has(e));
  const ownActiveMap = new Map(
    puzzle.people.map((p) => [p.id, ownedBy.get(p.id).filter((e) => !droppedUnary.has(e))]),
  );
  const singleGrid = puzzle.grids.length === 1;
  const standardLineRules =
    !singleGrid ||
    (puzzle.people.length <= puzzle.grids[0].rows &&
      puzzle.people.length <= puzzle.grids[0].columns);
  // Fast zero-allocation bitmask bipartite matching (Hall's condition) on <= 30 lines.
  const matchLine = new Int32Array(32);
  const seenStamp = new Int32Array(32);
  let stamp = 0;
  const canMatch = (masks, len) => {
    matchLine.fill(-1);
    const augment = (u, curStamp) => {
      let m = masks[u];
      while (m) {
        const bit = m & -m;
        m ^= bit;
        const idx = 31 - Math.clz32(bit);
        if (seenStamp[idx] === curStamp) continue;
        seenStamp[idx] = curStamp;
        const prev = matchLine[idx];
        if (prev === -1 || augment(prev, curStamp)) {
          matchLine[idx] = u;
          return true;
        }
      }
      return false;
    };
    for (let u = 0; u < len; u++) {
      stamp++;
      if (!augment(u, stamp)) return false;
    }
    return true;
  };
  const rMasksBuf = new Int32Array(32);
  const cMasksBuf = new Int32Array(32);

  const search = (choices, activeSharedAndPlaced) => {
    if (Date.now() > end) isLate = true;
    if (found > 1 || isLate) return;
    if (!choices.size) {
      // Final verification of all remaining active tests (including deferred existential ones).
      for (let i = 0; i < activeSharedAndPlaced.length; i++) {
        if (activeSharedAndPlaced[i].test(spots) === false) return;
      }
      found++;
      return;
    }
    // Split active tests into cheap (count === 1) vs expensive shared existential (count > 1).
    const cheapActive = [];
    const heavyActive = [];
    for (let i = 0; i < activeSharedAndPlaced.length; i++) {
      const e = activeSharedAndPlaced[i];
      if (e.count > 1) heavyActive.push(e);
      else cheapActive.push(e);
    }
    const left = new Map();
    for (const [person, options] of choices) {
      const ownTests = ownActiveMap.get(person.id);
      const checkHeavy = heavyActive.length > 0 && options.length <= 6;
      const kept = [];
      for (const place of options) {
        spots.set(person.id, { person, ...place });
        let ok = true;
        for (let i = 0; i < ownTests.length; i++) {
          if (ownTests[i].test(spots) === false) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let i = 0; i < cheapActive.length; i++) {
            if (cheapActive[i].test(spots) === false) {
              ok = false;
              break;
            }
          }
        }
        if (ok && checkHeavy) {
          for (let i = 0; i < heavyActive.length; i++) {
            if (heavyActive[i].test(spots) === false) {
              ok = false;
              break;
            }
          }
        }
        if (ok) kept.push(place);
      }
      spots.delete(person.id);
      if (!kept.length) return;
      left.set(person, kept);
    }
    // Locked-line, hidden-line, and naked-pair propagation on rows and columns (fixpoint).
    if (standardLineRules && left.size > 1) {
      let changed = true;
      while (changed) {
        changed = false;
        // 1. Locked rows/columns: if all options of person P share one row (or column), clear it from others.
        for (const [p, opts] of left) {
          const g0 = opts[0].gridId;
          const r0 = opts[0].row;
          const c0 = opts[0].column;
          let sameRow = true;
          let sameCol = true;
          for (let i = 1; i < opts.length; i++) {
            const o = opts[i];
            if (o.row !== r0 || (!rowsRun && o.gridId !== g0)) sameRow = false;
            if (o.column !== c0 || (!columnsRun && o.gridId !== g0)) sameCol = false;
            if (!sameRow && !sameCol) break;
          }
          if (sameRow || sameCol) {
            for (const [q, qOpts] of left) {
              if (q === p) continue;
              const next = qOpts.filter(
                (o) =>
                  !(sameRow && o.row === r0 && (rowsRun || o.gridId === g0)) &&
                  !(sameCol && o.column === c0 && (columnsRun || o.gridId === g0)),
              );
              if (!next.length) return;
              if (next.length < qOpts.length) {
                left.set(q, next);
                changed = true;
              }
            }
          }
        }
        // 2. Hidden single-person lines on mustFill grids: if only one person can fill row r (or col c), restrict them to it.
        if (fullGridCap) {
          for (const grid of puzzle.grids) {
            if (mustFillRows.get(grid.id)) {
              const used = new Set();
              for (const s of spots.values()) if (s.gridId === grid.id) used.add(s.row);
              for (let r = 0; r < grid.rows; r++) {
                if (used.has(r)) continue;
                let owner = null;
                let count = 0;
                for (const [p, opts] of left) {
                  if (opts.some((o) => o.gridId === grid.id && o.row === r)) {
                    owner = p;
                    count++;
                    if (count > 1) break;
                  }
                }
                if (count === 0) return;
                if (count === 1) {
                  const cur = left.get(owner);
                  const next = cur.filter((o) => o.gridId === grid.id && o.row === r);
                  if (next.length < cur.length) {
                    left.set(owner, next);
                    changed = true;
                  }
                }
              }
            }
            if (mustFillCols.get(grid.id)) {
              const used = new Set();
              for (const s of spots.values()) if (s.gridId === grid.id) used.add(s.column);
              for (let c = 0; c < grid.columns; c++) {
                if (used.has(c)) continue;
                let owner = null;
                let count = 0;
                for (const [p, opts] of left) {
                  if (opts.some((o) => o.gridId === grid.id && o.column === c)) {
                    owner = p;
                    count++;
                    if (count > 1) break;
                  }
                }
                if (count === 0) return;
                if (count === 1) {
                  const cur = left.get(owner);
                  const next = cur.filter((o) => o.gridId === grid.id && o.column === c);
                  if (next.length < cur.length) {
                    left.set(owner, next);
                    changed = true;
                  }
                }
              }
            }
          }
        }
        // 3. Single-grid naked pairs on rows & columns (2 people sharing the exact same 2 rows or 2 cols).
        if (singleGrid && puzzle.grids[0].rows <= 30 && puzzle.grids[0].columns <= 30) {
          const peopleList = [...left.keys()];
          const n = peopleList.length;
          for (let i = 0; i < n; i++) {
            const opts = left.get(peopleList[i]);
            let rm = 0;
            let cm = 0;
            for (let t = 0; t < opts.length; t++) {
              rm |= 1 << opts[t].row;
              cm |= 1 << opts[t].column;
            }
            rMasksBuf[i] = rm;
            cMasksBuf[i] = cm;
          }
          const isPair = (m) => m && (m & (m - 1)) && !((m & (m - 1)) & ((m & (m - 1)) - 1));
          for (let i = 0; i < n; i++) {
            const rm = rMasksBuf[i];
            if (isPair(rm)) {
              for (let j = i + 1; j < n; j++) {
                if (rMasksBuf[j] !== rm) continue;
                for (let k = 0; k < n; k++) {
                  if (k === i || k === j || !(rMasksBuf[k] & rm)) continue;
                  const pk = peopleList[k];
                  const next = left.get(pk).filter((o) => !((1 << o.row) & rm));
                  if (!next.length) return;
                  left.set(pk, next);
                  rMasksBuf[k] &= ~rm;
                  changed = true;
                }
              }
            }
            const cm = cMasksBuf[i];
            if (isPair(cm)) {
              for (let j = i + 1; j < n; j++) {
                if (cMasksBuf[j] !== cm) continue;
                for (let k = 0; k < n; k++) {
                  if (k === i || k === j || !(cMasksBuf[k] & cm)) continue;
                  const pk = peopleList[k];
                  const next = left.get(pk).filter((o) => !((1 << o.column) & cm));
                  if (!next.length) return;
                  left.set(pk, next);
                  cMasksBuf[k] &= ~cm;
                  changed = true;
                }
              }
            }
          }
        }
      }
    }
    let best = null;
    for (const [person, kept] of left) {
      if (!best || kept.length < best.length) {
        best = kept.map((place) => [person, place]);
      }
    }
    // Bipartite matching (Hall's condition) on rows and columns for single-grid puzzles (<=30 lines).
    if (
      singleGrid &&
      left.size > 1 &&
      puzzle.people.length <= puzzle.grids[0].rows &&
      puzzle.people.length <= puzzle.grids[0].columns &&
      puzzle.grids[0].rows <= 30 &&
      puzzle.grids[0].columns <= 30
    ) {
      let idx = 0;
      for (const opts of left.values()) {
        let rm = 0;
        let cm = 0;
        for (let i = 0; i < opts.length; i++) {
          rm |= 1 << opts[i].row;
          cm |= 1 << opts[i].column;
        }
        rMasksBuf[idx] = rm;
        cMasksBuf[idx] = cm;
        idx++;
      }
      if (!canMatch(rMasksBuf, idx) || !canMatch(cMasksBuf, idx)) return;
    }
    // Unit propagation: if multiple people have only 1 option left, place them all at once.
    const forced = [...left].filter(([, opts]) => opts.length === 1);
    if (forced.length > 1) {
      const placed = [];
      let nextActive = activeSharedAndPlaced;
      let ok = true;
      for (const [person, [place]] of forced) {
        if (placed.some(([, prev]) => clash(prev, place))) {
          ok = false;
          break;
        }
        spots.set(person.id, { person, ...place });
        placed.push([person, place]);
        const combined = [...ownActiveMap.get(person.id), ...nextActive];
        const still = [];
        for (let i = 0; i < combined.length; i++) {
          const r = combined[i].test(spots);
          if (r === false) {
            ok = false;
            break;
          }
          if (r === 'waiting') still.push(combined[i]);
        }
        if (!ok) break;
        nextActive = still;
      }
      if (ok) {
        const forcedSet = new Set(placed.map(([p]) => p));
        const nextChoices = new Map();
        for (const [p, list] of left) {
          if (forcedSet.has(p)) continue;
          const filtered = list.filter((other) => placed.every(([, pl]) => !clash(other, pl)));
          if (!filtered.length) {
            ok = false;
            break;
          }
          nextChoices.set(p, filtered);
        }
        if (ok) search(nextChoices, nextActive);
      }
      for (const [person] of placed) spots.delete(person.id);
      return;
    }
    if (fullGridCap && best.length > 1) {
      for (const grid of puzzle.grids) {
        if (mustFillRows.get(grid.id)) {
          const used = new Set();
          for (const s of spots.values()) if (s.gridId === grid.id) used.add(s.row);
          const byRow = Array.from({ length: grid.rows }, () => []);
          for (const [person, opts] of left) {
            for (const pl of opts) if (pl.gridId === grid.id) byRow[pl.row].push([person, pl]);
          }
          for (let r = 0; r < grid.rows; r++) {
            if (used.has(r)) continue;
            if (!byRow[r].length) return;
            if (byRow[r].length < best.length) best = byRow[r];
          }
        }
        if (mustFillCols.get(grid.id)) {
          const used = new Set();
          for (const s of spots.values()) if (s.gridId === grid.id) used.add(s.column);
          const byCol = Array.from({ length: grid.columns }, () => []);
          for (const [person, opts] of left) {
            for (const pl of opts) if (pl.gridId === grid.id) byCol[pl.column].push([person, pl]);
          }
          for (let c = 0; c < grid.columns; c++) {
            if (used.has(c)) continue;
            if (!byCol[c].length) return;
            if (byCol[c].length < best.length) best = byCol[c];
          }
        }
      }
    }
    for (const [next, place] of best) {
      spots.set(next.id, { person: next, ...place });
      const combined = [...ownActiveMap.get(next.id), ...activeSharedAndPlaced];
      const nextActive = [];
      let ok = true;
      for (let i = 0; i < combined.length; i++) {
        const r = combined[i].test(spots);
        if (r === false) {
          ok = false;
          break;
        }
        if (r === 'waiting') nextActive.push(combined[i]);
      }
      if (ok) {
        const rest = [...left].filter(([person]) => person !== next);
        search(
          new Map(rest.map(([p, list]) => [p, list.filter((other) => !clash(other, place))])),
          nextActive,
        );
      }
      spots.delete(next.id);
      if (found > 1 || isLate) return;
    }
  };
  search(initialChoices, initialActive.filter((e) => !e.owner));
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
    peopleCount: puzzle.people.length,
    grids: puzzle.grids.map((g) => `${g.rows}x${g.columns}`).join('+'),
    isOutlaw: [...puzzle.generalClues, ...puzzle.specialRules].some((r) => /outlaw/i.test(r)),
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
  if (options.unsolved) {
    console.log('\nUnsolved cases:');
    for (const c of cases.filter(({ result }) => result !== '1')) {
      const tag = c.isOutlaw ? ' [OUTLAW]' : '';
      const part = c.unread.length ? ` (${c.unread.length} unread)` : '';
      console.log(`  ${c.result.padEnd(7)} ${String(c.peopleCount).padStart(2)}p ${c.grids.padEnd(14)} ${c.title} (${c.source})${tag}${part}`);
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
