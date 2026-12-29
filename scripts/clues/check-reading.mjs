// Finds clues that the app reads wrongly, without knowing any answers. Explained in docs/CLUE-CHECK.md.
//
//   node scripts/clues/check-reading.mjs                    all boards, about 15 seconds
//   node scripts/clues/check-reading.mjs --case "Title"     one case, with its clues and more time
//   node scripts/clues/check-reading.mjs --cache            skip boards already proven '1' for current clueCheck.ts
//   node scripts/clues/check-reading.mjs --only-unsolved    run only boards not yet cached as '1' (updates cache)
//   node scripts/clues/check-reading.mjs --unread           sentences that aren't read, most common first
//   node scripts/clues/check-reading.mjs --unproven         read wordings that no proven case contains
//   node scripts/clues/check-reading.mjs --without REGEX    leaves out sentences that match, to see if they matter
//   --file PATH   another export file          --seconds N   time for each case
//
// It looks for arrangements in which every clue that was read is true. It never prints one, and it
// must stay outside the app, which has no solver.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
// Node runs these TypeScript files as they are.
import { readClues } from '../../src/model/clueCheck.ts';
import { termSquares } from '../../src/model/clueWords.ts';
import { genderFromClue } from '../../src/model/people.ts';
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
    cache: { type: 'boolean' },
    'only-unsolved': { type: 'boolean' },
    part: { type: 'string' },
  },
});
const useCache = Boolean((options.cache || options['only-unsolved']) && !options.without);
const cachePath = join(dirname(options.file), '.clue-check-cache.json');
const clueCheckHash = createHash('sha256')
  .update(readFileSync(new URL('../../src/model/clueCheck.ts', import.meta.url)))
  .digest('hex')
  .slice(0, 16);
const loadCache = () => {
  if (!useCache || !existsSync(cachePath)) return { clueCheckHash, cases: {} };
  try {
    const raw = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (raw?.clueCheckHash === clueCheckHash && raw.cases) return raw;
  } catch {}
  return { clueCheckHash, cases: {} };
};
const cacheData = loadCache();
const overridesPath = join(dirname(options.file), '.clue-check-overrides.json');
const overrides = existsSync(overridesPath)
  ? JSON.parse(readFileSync(overridesPath, 'utf8'))
  : {};
const caseKey = (puzzle) =>
  `${puzzle.title} (${[puzzle.source.book, puzzle.source.caseNumber].filter(Boolean).join(' ')})`;
const seconds = Number(options.seconds ?? (options.case ? 20 : 2.5));
const allPuzzles = JSON.parse(readFileSync(options.file, 'utf8'))
  .puzzles.map((entry) => entry.puzzle ?? entry)
  .map((puzzle) => {
    const ov = overrides[caseKey(puzzle)];
    if (!ov?.present) return puzzle;
    const keep = new Set(ov.present);
    return {
      ...puzzle,
      specialRules: ov.clearSpecialRules ? [] : puzzle.specialRules,
      people: puzzle.people.filter((p) => keep.has(p.name)),
    };
  })
  .filter(({ title }) => !options.case || title === options.case);
const puzzles = options['only-unsolved']
  ? allPuzzles.filter((p) => cacheData.cases[caseKey(p)]?.result !== '1')
  : allPuzzles;

/** How many arrangements make every test true: '0', '1', 'many', or 'timeout' when time ran out first. */
function countArrangements(puzzle, sentences, limit) {
  const run = puzzle.multiGridShading;
  const rowsRun = run === 'rows' || run === 'continuous';
  const columnsRun = run === 'columns' || run === 'continuous';
  const places = puzzle.grids.flatMap((grid) => {
    const roomOf = new Map(grid.rooms.flatMap((r) => r.squares.map((square) => [square, r.id])));
    return [...openSquares(grid)].map((square) => {
      const [row, column] = square.split(',').map(Number);
      return { gridId: grid.id, square, key: `${grid.id}|${square}`, row, column, room: roomOf.get(square) };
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
  for (const { person, text, test } of sentences) {
    const prev = testInfo.get(test);
    // Top-level “only person/man/woman ...” and “alone in <Room>” can fail before their owner is placed, so treat them as shared.
    const isGlobalOnly =
      !!person &&
      (/^(?:(?:he|she) was )?the only (?:person|suspect|man|woman) /i.test(text.trim()) ||
        /^(?:he|she) was alone (?:in|on|at) /i.test(text.trim()));
    const owner = isGlobalOnly ? null : (person?.id ?? null);
    if (!prev) testInfo.set(test, { test, count: 1, owner });
    else {
      prev.count++;
      if (prev.owner !== owner) prev.owner = null;
    }
  }
  const allEntries = [...testInfo.values()].sort((a, b) => a.count - b.count);
  const ownedBy = new Map(puzzle.people.map((p) => [p.id, []]));
  const sharedEntries = [];
  for (const entry of allEntries) {
    if (entry.owner) ownedBy.get(entry.owner).push(entry);
    else sharedEntries.push(entry);
  }

  // Pre-allocated mutable Spot objects (zero allocations in the search inner loop).
  const probeSpotOf = new Map(
    puzzle.people.map((person) => [
      person.id,
      { person, gridId: '', square: '', key: '', row: 0, column: 0, room: undefined },
    ]),
  );
  const placedSpotOf = new Map(
    puzzle.people.map((person) => [
      person.id,
      { person, gridId: '', square: '', key: '', row: 0, column: 0, room: undefined },
    ]),
  );
  const setSpot = (map, personId, place) => {
    const s = map.get(personId);
    s.gridId = place.gridId;
    s.square = place.square;
    s.key = place.key;
    s.row = place.row;
    s.column = place.column;
    s.room = place.room;
    return s;
  };

  // Pre-filter each person's domain at depth 0, and drop pure unary tests (those that resolve to true on every surviving square of their owner).
  const initialChoices = new Map();
  const droppedUnary = new Set();
  for (const person of puzzle.people) {
    const own = ownedBy.get(person.id);
    const kept = [];
    const stillWaiting = new Set();
    for (const place of places) {
      spots.set(person.id, setSpot(probeSpotOf, person.id, place));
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

  // Sound lower and upper bounds on how many room-mates each person must have, plus room gender counts.
  const minMatesMap = new Map();
  const maxMatesMap = new Map();
  const roomGenderReqs = new Map();
  const personGender = new Map(puzzle.people.map((p) => [p.id, p.gender ?? genderFromClue(p.clue)]));
  for (const p of puzzle.people) {
    let need = 0;
    let cap = Infinity;
    for (const raw of p.clue.split(/(?<=[.!?])\s+/)) {
      const s = raw.trim().replace(/[’`]/g, "'");
      if (/\bnot with\b/i.test(s) || /\bno (?:man|woman|one|other|outlaw)/i.test(s)) continue;
      if (/\bwith [A-Z][a-z]+ or [A-Z][a-z]+\b/.test(s)) {
        need = Math.max(need, 1);
        continue;
      }
      if (/\bor\b/i.test(s)) continue;
      if (
        /^(?:he|she) was alone(?:\.| in | on | at |$)/i.test(s) &&
        !/\bwith\b/i.test(s)
      ) {
        cap = Math.min(cap, 0);
      } else if (
        /\balone with (?:the murderer|a (?:man|woman|suspect)|another (?:man|woman|suspect|person)|someone|somebody|an outlaw|the outlaw|[A-Z][a-z]+)\b/i.test(
          s,
        ) &&
        !/\b(?:two|three|four|and)\b/i.test(s)
      ) {
        cap = Math.min(cap, 1);
      }
      if (/\b(?:alone with|with) three\b/i.test(s)) need = Math.max(need, 3);
      else if (/\b(?:alone with|with) (?:two|a man and a woman|another man and (?:a )?woman)\b/i.test(s)) need = Math.max(need, 2);
      else if (
        /\b(?:alone with|not alone|in a (?:room|area) with|with (?:someone|somebody|a man|a woman|another|an outlaw|the outlaw|the only|the ceo))\b/i.test(s) ||
        /\bin the same area as the only woman office owner\b/i.test(s) ||
        /\b(?:someone else|another (?:man|woman|person|suspect|guard|prisoner)) (?:was |in (?:his|her|their) (?:room|area|hole))/i.test(s) ||
        /\bthere was an outlaw .+ in (?:his|her|their) (?:room|area)\b/i.test(s) ||
        /\bin (?:his|her|their) (?:room|area|hole), there was (?:a |another |someone )/i.test(s)
      ) {
        need = Math.max(need, 1);
      }
      const nPeopleAreaM = /\b(?:in|on) a (two|three|four|five|six|\d+) people (?:room|area|island|hole)(?: of (?:exactly )?(one|two|three|four|five|six|\d+) (men|women))?\b/i.exec(s);
      if (nPeopleAreaM) {
        const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
        const w = nPeopleAreaM[1].toLowerCase();
        const total = /^\d+$/.test(w) ? Number(w) : words.indexOf(w);
        if (total > 1) {
          need = Math.max(need, total - 1);
          cap = Math.min(cap, total - 1);
          if (nPeopleAreaM[2] && nPeopleAreaM[3]) {
            const kw = nPeopleAreaM[2].toLowerCase();
            const k = /^\d+$/.test(kw) ? Number(kw) : words.indexOf(kw);
            if (k >= 0 && k <= total) {
              const isWomen = nPeopleAreaM[3].toLowerCase() === 'women';
              roomGenderReqs.set(p.id, {
                total,
                women: isWomen ? k : total - k,
                men: isWomen ? total - k : k,
              });
            }
          }
        }
      }
    }
    if (p.isVictim && /\bin the last remaining (?:square|position|space)\b/i.test(p.clue)) {
      need = Math.max(need, 1);
      cap = Math.min(cap, 1);
    }
    if (need > 0) minMatesMap.set(p.id, need);
    if (cap < Infinity) maxMatesMap.set(p.id, cap);
  }
  let allRoomIds = puzzle.grids.flatMap((g) => g.rooms.map((r) => r.id));
  let exactEmptyRooms;
  for (const rule of [...puzzle.generalClues, ...puzzle.specialRules]) {
    if (/\bno empty (?:rooms?|areas?)\b/i.test(rule)) exactEmptyRooms = 0;
    else {
      const onlyEmptyM = /^the (.+?) (?:is|was) the only empty (?:room|area)\.?$/i.exec(rule.trim());
      if (onlyEmptyM) {
        const target = onlyEmptyM[1].toLowerCase();
        const excluded = new Set(
          puzzle.grids.flatMap((g) =>
            g.rooms.filter((r) => r.name.toLowerCase() === target).map((r) => r.id),
          ),
        );
        if (excluded.size) {
          allRoomIds = allRoomIds.filter((id) => !excluded.has(id));
          exactEmptyRooms = 0;
        }
      } else {
        const m = /\bexactly (one|two|three|four|five|six|\d+) empty (?:rooms?|areas?)\b/i.exec(rule);
        if (m) {
          const w = m[1].toLowerCase();
          const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
          exactEmptyRooms = /^\d+$/.test(w) ? Number(w) : words.indexOf(w);
        }
      }
    }
  }

  // General count constraints over sets of squares: { sqSet: Set<"gridId|square">, min, max }
  const sqCountConstraints = [];
  const objSqSet = (types, beside = false) => {
    const set = new Set();
    for (const g of puzzle.grids) {
      const roomOf = new Map(g.rooms.flatMap((r) => r.squares.map((sq) => [sq, r.id])));
      const open = openSquares(g);
      for (const o of g.objects) {
        if (!types.includes(o.type)) continue;
        if (!beside) {
          for (const sq of o.squares) if (open.has(sq)) set.add(`${g.id}|${sq}`);
        } else {
          const own = new Set(o.squares);
          for (const sq of o.squares) {
            const [r, c] = sq.split(',').map(Number);
            const oRoom = roomOf.get(sq);
            for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
              const nsq = `${nr},${nc}`;
              if (!own.has(nsq) && open.has(nsq) && roomOf.get(nsq) === oRoom) {
                set.add(`${g.id}|${nsq}`);
              }
            }
          }
        }
      }
    }
    return set;
  };
  const TASK_TYPES = {
    hunter: ['hunttask'],
    fisher: ['fishtask'],
    toolmaker: ['tooltask'],
    gatherer: ['gathertask'],
    'wolf tamer': ['wolftask'],
  };
  const OBJ_WORDS = {
    chair: ['chair', 'armchair', 'deckchair', 'stool'],
    bed: ['bed'],
    bicycle: ['bicycle', 'bike'],
    'tomato splatter': ['tomatosplat', 'tomatosplatter', 'splatter', 'tomato'],
    'tomato splatters': ['tomatosplat', 'tomatosplatter', 'splatter', 'tomato'],
    book: ['redbook', 'yellowbook', 'bluebook'],
    'book square': ['redbook', 'yellowbook', 'bluebook'],
    'book squares': ['redbook', 'yellowbook', 'bluebook'],
    table: ['table', 'mahjongtable', 'cardtable'],
  };
  const numWord = (w) => {
    const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const low = w.toLowerCase();
    return /^\d+$/.test(low) ? Number(low) : words.indexOf(low);
  };
  for (const rule of [...puzzle.generalClues, ...puzzle.specialRules].flatMap((r) => r.split(/(?<=[.!?])\s+/))) {
    const t = rule.trim().replace(/[’`]/g, "'");
    const taskM = /^(one|two|three|four|\d+) (?:person|people) (?:is|are|was|were) (?:a )?(hunter|fisher|toolmaker|gatherer|wolf tamer)s?\.?$/i.exec(t);
    if (taskM) {
      const n = numWord(taskM[1]);
      const sqSet = objSqSet(TASK_TYPES[taskM[2].toLowerCase()], false);
      if (n > 0 && sqSet.size) sqCountConstraints.push({ sqSet, min: n, max: n });
      continue;
    }
    const exactObjM = /^(?:there (?:was|were) )?(exactly|at least) (one|two|three|four|five|six|seven|eight|\d+) (?:person|people) (?:was |were )?(on|in|sitting in|sitting on|beside) (?:a |an )?(.+?)\.?$/i.exec(t);
    if (exactObjM) {
      const n = numWord(exactObjM[2]);
      const prep = exactObjM[3].toLowerCase();
      const types = OBJ_WORDS[exactObjM[4].toLowerCase()];
      if (n > 0 && types) {
        const sqSet = objSqSet(types, prep === 'beside');
        if (sqSet.size) {
          sqCountConstraints.push({
            sqSet,
            min: n,
            max: exactObjM[1].toLowerCase() === 'exactly' ? n : Infinity,
          });
        }
      }
      continue;
    }
    if (/five mahjong players and their ranks/i.test(t)) {
      const sqSet = objSqSet(OBJ_WORDS.table, true);
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 5, max: 5 });
    }
    if (/at least one person was beside each type of object and animal/i.test(t)) {
      for (const type of ['jar', 'barrel', 'statue', 'table', 'weapons', 'cow', 'crate', 'pig', 'horse', 'plant']) {
        const sqSet = objSqSet([type], true);
        if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
      }
    }
    if (/^the outlaw was on a glyph square\.?$/i.test(t)) {
      const sqSet = objSqSet(['anubissymbol', 'rasymbol'], false);
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
    }
    if (/^both outlaws were beside a carriage\.?$/i.test(t)) {
      const sqSet = objSqSet(['carriage'], true);
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 2, max: Infinity });
    }
    if (/^three catapults each had exactly one person beside them\.?$/i.test(t)) {
      const sqSet = objSqSet(['catapult'], true);
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 3, max: 3 });
    }
    const eachObjBesideM = /^each (camera|catapult|table|piano|statue|tree|bed|chair) had exactly (one|two|\d+) (?:person|people) beside it\.?$/i.exec(t);
    if (eachObjBesideM) {
      const n = numWord(eachObjBesideM[2]);
      const objType = eachObjBesideM[1].toLowerCase();
      if (n > 0) {
        for (const g of puzzle.grids) {
          const roomOf = new Map(g.rooms.flatMap((r) => r.squares.map((sq) => [sq, r.id])));
          const open = openSquares(g);
          for (const o of g.objects) {
            if (o.type !== objType) continue;
            const sqSet = new Set();
            const own = new Set(o.squares);
            for (const sq of o.squares) {
              const [r, c] = sq.split(',').map(Number);
              const oRoom = roomOf.get(sq);
              for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
                const nsq = `${nr},${nc}`;
                if (!own.has(nsq) && open.has(nsq) && roomOf.get(nsq) === oRoom) {
                  sqSet.add(`${g.id}|${nsq}`);
                }
              }
            }
            if (sqSet.size) sqCountConstraints.push({ sqSet, min: n, max: n });
          }
        }
      }
    }
    if (/all owners occupy their own office/i.test(t)) {
      for (const g of puzzle.grids) {
        const open = openSquares(g);
        for (const r of g.rooms) {
          if (!/^office$/i.test(r.type ?? '')) continue;
          const sqSet = new Set(r.squares.filter((sq) => open.has(sq)).map((sq) => `${g.id}|${sq}`));
          if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
        }
      }
    }
    if (/odd-numbered holes have an odd number of occupants/i.test(t)) {
      for (const g of puzzle.grids) {
        const open = openSquares(g);
        for (const r of g.rooms) {
          const hm = /\bhole (\d+)\b/i.exec(r.name);
          if (!hm || Number(hm[1]) % 2 === 0) continue;
          const sqSet = new Set(r.squares.filter((sq) => open.has(sq)).map((sq) => `${g.id}|${sq}`));
          if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
        }
      }
    }
  }
  // Hole parity constraints (e.g. The Golf Course: even holes -> even count, odd holes -> odd count).
  const holeParityRules = [];
  const holeParityByRoom = new Map();
  for (const rule of [...puzzle.generalClues, ...puzzle.specialRules]) {
    if (/even-numbered holes have an even number of occupants/i.test(rule)) {
      for (const g of puzzle.grids) {
        for (const r of g.rooms) {
          const hm = /\bhole (\d+)\b/i.exec(r.name);
          if (hm && Number(hm[1]) % 2 === 0) {
            holeParityRules.push({ rid: r.id, parity: 0 });
            holeParityByRoom.set(r.id, 0);
          }
        }
      }
    }
    if (/odd-numbered holes have an odd number of occupants/i.test(rule)) {
      for (const g of puzzle.grids) {
        for (const r of g.rooms) {
          const hm = /\bhole (\d+)\b/i.exec(r.name);
          if (hm && Number(hm[1]) % 2 === 1) {
            holeParityRules.push({ rid: r.id, parity: 1 });
            holeParityByRoom.set(r.id, 1);
          }
        }
      }
    }
  }
  // Depth-0 parity filter: a person with an exact room size (minMates === maxMates) can only be in parity-matching holes.
  if (holeParityByRoom.size) {
    for (const p of puzzle.people) {
      const mn = minMatesMap.get(p.id);
      const mx = maxMatesMap.get(p.id);
      if (mn !== undefined && mx === mn) {
        const wantParity = (mn + 1) % 2;
        const next = initialChoices.get(p).filter((o) => {
          const rp = holeParityByRoom.get(o.room);
          return rp === undefined || rp === wantParity;
        });
        if (!next.length) return '0';
        initialChoices.set(p, next);
      }
    }
  }
  // Unique-count room groups (e.g. "Every island had a unique number of people (0 is possible)").
  const uniqueRoomGroups = [];
  for (const rule of [...puzzle.generalClues, ...puzzle.specialRules]) {
    const um = /(?:every|in each) (island|bedroom|room)s?(?: had a unique number of people)?/i.exec(rule);
    if (um && /unique number|different number/i.test(rule)) {
      const fam = um[1].toLowerCase();
      const rids = puzzle.grids.flatMap((g) =>
        g.rooms
          .filter(
            (r) =>
              (r.type ?? '').toLowerCase() === fam ||
              r.name.toLowerCase().includes(fam),
          )
          .map((r) => r.id),
      );
      if (rids.length >= 2 && rids.length <= 8) uniqueRoomGroups.push(rids);
    }
  }
  // Exact row/column tightening on mustFill single-grid boards for “Exactly N people were north/south/east/west of him/her.”
  if (puzzle.grids.length === 1 && fullGridCap) {
    const g0 = puzzle.grids[0];
    const officeRows = new Set();
    const officeBounds = [];
    for (const r of g0.rooms) {
      if (!/^office$/i.test(r.type ?? '')) continue;
      let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
      for (const sq of r.squares) {
        const [rr, cc] = sq.split(',').map(Number);
        officeRows.add(rr);
        if (rr < minR) minR = rr;
        if (rr > maxR) maxR = rr;
        if (cc < minC) minC = cc;
        if (cc > maxC) maxC = cc;
      }
      officeBounds.push({ minR, maxR, minC, maxC });
    }
    for (const p of puzzle.people) {
      let cur = initialChoices.get(p);
      for (const raw of p.clue.split(/(?<=[.!?])\s+/)) {
        const s = raw.trim().replace(/[’`]/g, "'").replace(/[.!]$/, '');
        const exactDirM = /^exactly (one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:person|people) (?:was|were) (north|south|east|west) of (?:him|her|them)$/i.exec(s);
        if (exactDirM) {
          const n = numWord(exactDirM[1]);
          const way = exactDirM[2].toLowerCase();
          if (n >= 0) {
            if (way === 'south' && mustFillRows.get(g0.id)) cur = cur.filter((o) => o.row === g0.rows - 1 - n);
            else if (way === 'north' && mustFillRows.get(g0.id)) cur = cur.filter((o) => o.row === n);
            else if (way === 'east' && mustFillCols.get(g0.id)) cur = cur.filter((o) => o.column === g0.columns - 1 - n);
            else if (way === 'west' && mustFillCols.get(g0.id)) cur = cur.filter((o) => o.column === n);
          }
        }
        if (officeRows.size && /exactly one row south of an office owner/i.test(s)) {
          cur = cur.filter((o) => officeRows.has(o.row - 1));
        }
        if (officeBounds.length) {
          const ownDirM = /^(?:only|there were exactly) (one|two|three|four|five|\d+) office owners? (?:who )?(?:was|were) (north|south|east|west) of (?:him|her|them)$/i.exec(s);
          if (ownDirM) {
            const n = numWord(ownDirM[1]);
            const way = ownDirM[2].toLowerCase();
            if (n >= 0) {
              cur = cur.filter((o) => {
                let must = 0, can = 0;
                for (const b of officeBounds) {
                  if (way === 'south') {
                    if (b.minR > o.row) must++;
                    if (b.maxR > o.row) can++;
                  } else if (way === 'north') {
                    if (b.maxR < o.row) must++;
                    if (b.minR < o.row) can++;
                  } else if (way === 'west') {
                    if (b.maxC < o.column) must++;
                    if (b.minC < o.column) can++;
                  } else if (way === 'east') {
                    if (b.minC > o.column) must++;
                    if (b.maxC > o.column) can++;
                  }
                }
                return must <= n && can >= n;
              });
            }
          }
        }
      }
      if (!cur.length) return '0';
      initialChoices.set(p, cur);
    }
  }
  // Office-owner constraint metadata (The CEO's Office: 5 owners, 1 per office, exact owner counts & genders).
  const hasOfficeOwners = [...puzzle.generalClues, ...puzzle.specialRules].some((r) =>
    /all owners occupy their own office/i.test(r),
  );
  const officeRoomIds = hasOfficeOwners
    ? puzzle.grids.flatMap((g) => g.rooms.filter((r) => /^office$/i.test(r.type ?? '')).map((r) => r.id))
    : [];
  const ceoRoomId = hasOfficeOwners
    ? puzzle.grids.flatMap((g) => g.rooms.filter((r) => /\bceo\b/i.test(r.name)).map((r) => r.id))[0]
    : undefined;
  let womanOwnerMateId;
  let withCeoPersonId;
  let oneRowSouthPersonId;
  const officeOwnerDirSpecs = [];
  if (hasOfficeOwners && officeRoomIds.length >= 2) {
    for (const p of puzzle.people) {
      for (const raw of p.clue.split(/(?<=[.!?])\s+/)) {
        const s = raw.trim().replace(/[’`]/g, "'").replace(/[.!]$/, '');
        if (/same area as the only woman office owner/i.test(s)) womanOwnerMateId = p.id;
        else if (/^(?:he|she) was with the ceo$/i.test(s)) withCeoPersonId = p.id;
        else if (/exactly one row south of an office owner/i.test(s)) oneRowSouthPersonId = p.id;
        else {
          const m = /^(?:only|there were exactly) (one|two|three|four|five|\d+) office owners? (?:who )?(?:was|were) (north|south|east|west) of (?:him|her|them)$/i.exec(s);
          if (m) officeOwnerDirSpecs.push({ p, n: numWord(m[1]), way: m[2].toLowerCase() });
        }
      }
    }
  }

  // Existential square-set needs implied by outlaw/solitary clues.
  for (const p of puzzle.people) {
    if (/someone was in solitary/i.test(p.clue)) {
      const sqSet = new Set();
      for (const g of puzzle.grids) {
        const open = openSquares(g);
        for (const r of g.rooms) {
          if (/^solitary$/i.test(r.name)) {
            for (const sq of r.squares) if (open.has(sq)) sqSet.add(`${g.id}|${sq}`);
          }
        }
      }
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
    }
    if (/with an outlaw who was beside the piano/i.test(p.clue)) {
      const sqSet = objSqSet(['piano'], true);
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
    }
    if (/of an outlaw who was on the balcony/i.test(p.clue)) {
      const sqSet = new Set();
      for (const g of puzzle.grids) {
        const open = openSquares(g);
        for (const r of g.rooms) {
          if (/^balcony$/i.test(r.name)) {
            for (const sq of r.squares) if (open.has(sq)) sqSet.add(`${g.id}|${sq}`);
          }
        }
      }
      if (sqSet.size) sqCountConstraints.push({ sqSet, min: 1, max: Infinity });
    }
  }

  // Room-mate predicate requirements: when owner is placed in room R, at least one person in candIds
  // must occupy a square in room R that is also in sqSet (e.g. carpet, chair, corner, beside TV/window/tree/table).
  const cornerSqSet = new Set();
  for (const [gid, set] of termSquares(puzzle, 'corner')) {
    for (const sq of set) cornerSqSet.add(`${gid}|${sq}`);
  }
  const windowSqSet = new Set();
  for (const [gid, set] of termSquares(puzzle, 'window')) {
    for (const sq of set) windowSqSet.add(`${gid}|${sq}`);
  }
  const predSqSet = (phrase) => {
    const p = phrase.trim().toLowerCase().replace(/^who was /, '');
    if (/^(?:on|standing on) (?:a |the )?(?:carpet|rug)$/.test(p)) return objSqSet(['rug', 'carpet'], false);
    if (/^(?:sitting in|sitting on|in|on) (?:a |the )?chair$/.test(p)) return objSqSet(OBJ_WORDS.chair, false);
    if (/^(?:on|in|lying on) (?:a |the )?bed$/.test(p)) return objSqSet(['bed'], false);
    if (/^(?:in|on) (?:a |the )?(?:golf )?cart$/.test(p)) return objSqSet(['golfcart', 'cart'], false);
    if (/^in (?:a|the) corner$/.test(p)) return cornerSqSet.size ? cornerSqSet : null;
    if (/^beside (?:a |the )?window$/.test(p)) return windowSqSet.size ? windowSqSet : null;
    if (/^beside (?:a |the )?(?:tv|television)$/.test(p)) return objSqSet(['television', 'tv'], true);
    if (/^beside (?:a |the )?tree$/.test(p)) return objSqSet(['tree', 'deadtree', 'christmastree'], true);
    if (/^beside (?:a |the )?table$/.test(p)) return objSqSet(OBJ_WORDS.table, true);
    if (/^beside (?:a |the )?piano$/.test(p)) return objSqSet(['piano'], true);
    if (/^beside (?:a |the )?camera$/.test(p)) return objSqSet(['camera'], true);
    if (/^beside (?:a |the )?plant$/.test(p)) return objSqSet(['plant'], true);
    return null;
  };
  const candSetFor = (whoText, selfId) => {
    const w = whoText.trim().toLowerCase();
    const ids = new Set();
    for (const p of puzzle.people) {
      if (p.id === selfId) continue;
      const g = p.gender ?? genderFromClue(p.clue);
      if (/^(?:another |a )?woman$/.test(w) || /^a female suspect$/.test(w)) {
        if (g !== 'woman') continue;
        if (/suspect/.test(w) && p.isVictim) continue;
      } else if (/^(?:another |a )?man$/.test(w) || /^a male suspect$/.test(w)) {
        if (g !== 'man') continue;
        if (/suspect/.test(w) && p.isVictim) continue;
      } else if (/^(?:someone|someone else|somebody|a person|at least one person|another person|another suspect)$/.test(w)) {
        if (/suspect/.test(w) && p.isVictim) continue;
      } else {
        return null;
      }
      ids.add(p.id);
    }
    return ids.size ? ids : null;
  };
  const roomMateReqs = new Map();
  const personByName = new Map(puzzle.people.map((p) => [p.name.toLowerCase(), p]));
  for (const p of puzzle.people) {
    const reqs = [];
    for (const raw of p.clue.split(/(?<=[.!?])\s+/)) {
      const s = raw.trim().replace(/[’`]/g, "'").replace(/[.!]$/, '');
      if (/\bnot\b/i.test(s)) continue;
      // "He was in the Kitchen with Aylin or Jolly, who was sitting in a chair"
      const orWithM = /\bwith ([A-Z][a-z]+) or ([A-Z][a-z]+)(?:, who was (.+))?$/.exec(s);
      if (orWithM) {
        const p1 = personByName.get(orWithM[1].toLowerCase());
        const p2 = personByName.get(orWithM[2].toLowerCase());
        if (p1 && p2) {
          const sqSet = orWithM[3] ? predSqSet(orWithM[3]) : null;
          reqs.push({ candIds: new Set([p1.id, p2.id]), sqSet });
        }
        continue;
      }
      if (/\bor\b/i.test(s)) continue;
      if (/in the same area as the only woman office owner/i.test(s)) {
        const candIds = candSetFor('another woman', p.id);
        if (candIds) reqs.push({ candIds, sqSet: null });
        continue;
      }
      let whoStr, predStr;
      let m;
      if ((m = /^(?:there was )?(a woman|another woman|a man|another man|a male suspect|a female suspect|someone else|someone|at least one person) (?:was )?(.+?) in (?:his|her|their) (?:room|area)$/i.exec(s))) {
        whoStr = m[1]; predStr = m[2];
      } else if ((m = /^(?:there was )?(a woman|another woman|a man|another man|a male suspect|a female suspect|someone else|someone) in (?:his|her|their) (?:room|area) (?:who was |was )(.+)$/i.exec(s))) {
        whoStr = m[1]; predStr = m[2];
      } else if ((m = /^in (?:his|her|their) (?:room|area|hole), (?:there was )?(a woman|another woman|a man|another man|a male suspect|a female suspect|someone else|someone) (?:who was |was )?(.+)$/i.exec(s))) {
        whoStr = m[1]; predStr = m[2];
      } else if ((m = /^(?:he|she) was (?:in a (?:room|area)|in the .+? |alone) ?(?:alone )?with (a woman|another woman|a man|another man|someone|somebody) (?:who was )?(.+)$/i.exec(s))) {
        whoStr = m[1]; predStr = m[2];
      }
      if (whoStr && predStr) {
        const candIds = candSetFor(whoStr, p.id);
        const sqSet = predSqSet(predStr);
        if (candIds && sqSet && sqSet.size) reqs.push({ candIds, sqSet });
      }
      const wolfM = /^the (woman|man) was the (wolf tamer|hunter|fisher|toolmaker|gatherer)$/i.exec(s);
      if (wolfM) {
        const candIds = candSetFor(wolfM[1], p.id);
        const sqSet = objSqSet(TASK_TYPES[wolfM[2].toLowerCase()], false);
        if (candIds && sqSet.size) reqs.push({ candIds, sqSet });
      }
    }
    if (reqs.length) roomMateReqs.set(p.id, reqs);
  }

  // Pairwise constraints for AC-3: named pairs + universal-role pairs (“every/all <role>”).
  const namedPairs = [];
  for (const a of puzzle.people) {
    const aTests = ownActiveMap.get(a.id);
    if (!aTests.length) continue;
    const isUniversal = /\b(?:every|all)\b/i.test(a.clue);
    for (const b of puzzle.people) {
      if (b === a) continue;
      const mentionsName = new RegExp(`\\b${b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(a.clue);
      if (mentionsName) {
        namedPairs.push([a, b, aTests]);
      } else if (isUniversal) {
        const domA = initialChoices.get(a);
        const domB = initialChoices.get(b);
        let hasConflict = false;
        const stepA = Math.max(1, Math.floor(domA.length / 8));
        const stepB = Math.max(1, Math.floor(domB.length / 8));
        outer: for (let i = 0; i < domA.length; i += stepA) {
          spots.set(a.id, setSpot(probeSpotOf, a.id, domA[i]));
          for (let j = 0; j < domB.length; j += stepB) {
            if (clash(domA[i], domB[j])) continue;
            spots.set(b.id, setSpot(probeSpotOf, b.id, domB[j]));
            for (let t = 0; t < aTests.length; t++) {
              if (aTests[t].test(spots) === false) {
                hasConflict = true;
                break outer;
              }
            }
          }
        }
        spots.delete(b.id);
        spots.delete(a.id);
        if (hasConflict) namedPairs.push([a, b, aTests]);
      }
    }
  }
  // Degree score per person (for MRV tie-breaking: fail-first on more constrained people).
  const degreeOf = new Map(puzzle.people.map((p) => [p.id, ownActiveMap.get(p.id).length]));
  for (const [a, b] of namedPairs) {
    degreeOf.set(a.id, degreeOf.get(a.id) + 2);
    degreeOf.set(b.id, degreeOf.get(b.id) + 2);
  }
  for (const [pid] of roomMateReqs) degreeOf.set(pid, degreeOf.get(pid) + 2);
  for (const [pid] of minMatesMap) degreeOf.set(pid, degreeOf.get(pid) + 1);

  // Depth-0 AC-3 on named pairs (runs once, shrinks directional/same-room chains before search starts).
  if (namedPairs.length) {
    let acChanged = true;
    while (acChanged) {
      acChanged = false;
      for (const [a, b, aTests] of namedPairs) {
        const domA = initialChoices.get(a);
        const domB = initialChoices.get(b);
        const nextA = domA.filter((pa) => {
          spots.set(a.id, setSpot(probeSpotOf, a.id, pa));
          let supported = false;
          for (let i = 0; i < domB.length; i++) {
            const pb = domB[i];
            if (clash(pa, pb)) continue;
            spots.set(b.id, setSpot(probeSpotOf, b.id, pb));
            let ok = true;
            for (let t = 0; t < aTests.length; t++) {
              if (aTests[t].test(spots) === false) {
                ok = false;
                break;
              }
            }
            if (ok) {
              supported = true;
              break;
            }
          }
          spots.delete(b.id);
          spots.delete(a.id);
          return supported;
        });
        if (!nextA.length) return '0';
        if (nextA.length < domA.length) {
          initialChoices.set(a, nextA);
          acChanged = true;
        }
        const curA = initialChoices.get(a);
        const nextB = domB.filter((pb) => {
          spots.set(b.id, setSpot(probeSpotOf, b.id, pb));
          let supported = false;
          for (let i = 0; i < curA.length; i++) {
            const pa = curA[i];
            if (clash(pa, pb)) continue;
            spots.set(a.id, setSpot(probeSpotOf, a.id, pa));
            let ok = true;
            for (let t = 0; t < aTests.length; t++) {
              if (aTests[t].test(spots) === false) {
                ok = false;
                break;
              }
            }
            if (ok) {
              supported = true;
              break;
            }
          }
          spots.delete(a.id);
          spots.delete(b.id);
          return supported;
        });
        if (!nextB.length) return '0';
        if (nextB.length < domB.length) {
          initialChoices.set(b, nextB);
          acChanged = true;
        }
      }
    }
  }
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
      const checkHeavy = heavyActive.length > 0 && options.length <= 12;
      const kept = [];
      for (const place of options) {
        spots.set(person.id, setSpot(probeSpotOf, person.id, place));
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
              if (i > 0) {
                const tmp = cheapActive[i];
                cheapActive[i] = cheapActive[0];
                cheapActive[0] = tmp;
              }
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
    // In-search AC-3 on named pairs when domains are small enough (catches directional/same-room chains immediately).
    if (namedPairs.length && left.size > 1) {
      let acChanged = true;
      while (acChanged) {
        acChanged = false;
        for (let pi = 0; pi < namedPairs.length; pi++) {
          const [a, b, aTests] = namedPairs[pi];
          const domA = left.get(a);
          const domB = left.get(b);
          if (!domA || !domB || domA.length * domB.length > 400) continue;
          const nextA = [];
          for (let i = 0; i < domA.length; i++) {
            const pa = domA[i];
            spots.set(a.id, setSpot(probeSpotOf, a.id, pa));
            let supported = false;
            for (let j = 0; j < domB.length; j++) {
              const pb = domB[j];
              if (clash(pa, pb)) continue;
              spots.set(b.id, setSpot(probeSpotOf, b.id, pb));
              let ok = true;
              for (let t = 0; t < aTests.length; t++) {
                if (aTests[t].test(spots) === false) {
                  ok = false;
                  break;
                }
              }
              if (ok) {
                supported = true;
                break;
              }
            }
            spots.delete(b.id);
            spots.delete(a.id);
            if (supported) nextA.push(pa);
          }
          if (!nextA.length) return;
          if (nextA.length < domA.length) {
            left.set(a, nextA);
            acChanged = true;
          }
          const curA = left.get(a);
          const nextB = [];
          for (let j = 0; j < domB.length; j++) {
            const pb = domB[j];
            spots.set(b.id, setSpot(probeSpotOf, b.id, pb));
            let supported = false;
            for (let i = 0; i < curA.length; i++) {
              const pa = curA[i];
              if (clash(pa, pb)) continue;
              spots.set(a.id, setSpot(probeSpotOf, a.id, pa));
              let ok = true;
              for (let t = 0; t < aTests.length; t++) {
                if (aTests[t].test(spots) === false) {
                  ok = false;
                  break;
                }
              }
              if (ok) {
                supported = true;
                break;
              }
            }
            spots.delete(a.id);
            spots.delete(b.id);
            if (supported) nextB.push(pb);
          }
          if (!nextB.length) return;
          if (nextB.length < domB.length) {
            left.set(b, nextB);
            acChanged = true;
          }
        }
      }
    }
    // Room-need propagation: placed AND single-room-locked people who need mates, room fullness, room-mate predicates,
    // gender counts, exact empty-room rules, square-set counts, parity, and unique room counts.
    if (left.size > 0) {
      let roomChanged = true;
      while (roomChanged) {
        roomChanged = false;
        // Build list of room-committed people: all placed people + unplaced people whose entire domain is in one room.
        const lockedRoomOf = new Map();
        for (const [p, opts] of left) {
          const r0 = opts[0].room;
          if (!r0) continue;
          let same = true;
          for (let i = 1; i < opts.length; i++) {
            if (opts[i].room !== r0) {
              same = false;
              break;
            }
          }
          if (same) lockedRoomOf.set(p.id, r0);
        }
        const committed = [];
        for (const s of spots.values()) if (s.room) committed.push({ id: s.person.id, room: s.room });
        for (const [pid, rid] of lockedRoomOf) committed.push({ id: pid, room: rid });

        // 1. Committed people (placed or single-room-locked) who require room-mates, cap room size, or have room-mate/gender reqs
        for (let ci0 = 0; ci0 < committed.length; ci0++) {
          const { id: ownerId, room: rid } = committed[ci0];
          const needTotal = minMatesMap.get(ownerId);
          const maxTotal = maxMatesMap.get(ownerId);
          const reqs = roomMateReqs.get(ownerId);
          const gReq = roomGenderReqs.get(ownerId);
          if (!needTotal && maxTotal === undefined && !reqs && !gReq) continue;
          let committedMates = 0;
          for (let j = 0; j < committed.length; j++) {
            if (committed[j].id !== ownerId && committed[j].room === rid) committedMates++;
          }
          if (maxTotal !== undefined) {
            if (committedMates > maxTotal) return;
            if (committedMates === maxTotal) {
              for (const [p, opts] of left) {
                if (p.id === ownerId || lockedRoomOf.get(p.id) === rid) continue;
                if (!opts.some((o) => o.room === rid)) continue;
                const next = opts.filter((o) => o.room !== rid);
                if (!next.length) return;
                left.set(p, next);
                roomChanged = true;
              }
            }
          }
          if (needTotal && committedMates < needTotal) {
            const need = needTotal - committedMates;
            const reach = [];
            for (const [p, opts] of left) {
              if (p.id === ownerId || lockedRoomOf.get(p.id) === rid) continue;
              for (let i = 0; i < opts.length; i++) {
                if (opts[i].room === rid) {
                  reach.push(p);
                  break;
                }
              }
            }
            if (reach.length < need) return;
            if (reach.length === need) {
              for (const p of reach) {
                const cur = left.get(p);
                const next = cur.filter((o) => o.room === rid);
                if (!next.length) return;
                if (next.length < cur.length) {
                  left.set(p, next);
                  roomChanged = true;
                }
              }
            }
          }
          if (reqs) {
            for (let ri = 0; ri < reqs.length; ri++) {
              const { candIds, sqSet } = reqs[ri];
              let satisfied = false;
              for (const other of spots.values()) {
                if (other.room === rid && candIds.has(other.person.id) && (!sqSet || sqSet.has(other.key))) {
                  satisfied = true;
                  break;
                }
              }
              if (satisfied) continue;
              let onlyP = null;
              let reachCount = 0;
              for (const [p, opts] of left) {
                if (!candIds.has(p.id)) continue;
                for (let i = 0; i < opts.length; i++) {
                  if (opts[i].room === rid && (!sqSet || sqSet.has(opts[i].key))) {
                    onlyP = p;
                    reachCount++;
                    break;
                  }
                }
                if (reachCount > 1) break;
              }
              if (reachCount === 0) return;
              if (reachCount === 1) {
                const cur = left.get(onlyP);
                const next = cur.filter((o) => o.room === rid && (!sqSet || sqSet.has(o.key)));
                if (!next.length) return;
                if (next.length < cur.length) {
                  left.set(onlyP, next);
                  roomChanged = true;
                }
              }
            }
          }
          if (gReq) {
            for (const targetGender of ['woman', 'man']) {
              const want = targetGender === 'woman' ? gReq.women : gReq.men;
              let curG = 0;
              for (let j = 0; j < committed.length; j++) {
                if (committed[j].room === rid && personGender.get(committed[j].id) === targetGender) curG++;
              }
              if (curG > want) return;
              const flexG = [];
              for (const [p, opts] of left) {
                if (lockedRoomOf.get(p.id) === rid || personGender.get(p.id) !== targetGender) continue;
                for (let i = 0; i < opts.length; i++) {
                  if (opts[i].room === rid) {
                    flexG.push(p);
                    break;
                  }
                }
              }
              if (curG + flexG.length < want) return;
              if (curG === want && flexG.length) {
                for (const p of flexG) {
                  const cur = left.get(p);
                  const next = cur.filter((o) => o.room !== rid);
                  if (!next.length) return;
                  left.set(p, next);
                  roomChanged = true;
                }
              } else if (curG + flexG.length === want && flexG.length) {
                for (const p of flexG) {
                  const cur = left.get(p);
                  const next = cur.filter((o) => o.room === rid);
                  if (!next.length) return;
                  if (next.length < cur.length) {
                    left.set(p, next);
                    roomChanged = true;
                  }
                }
              }
            }
          }
        }
        // 1b. Feasibility filter for unplaced people with roomMateReqs, maxMates, or roomGenderReqs
        for (const [p, opts] of left) {
          const reqs = roomMateReqs.get(p.id);
          const maxM = maxMatesMap.get(p.id);
          const gReq = roomGenderReqs.get(p.id);
          if (!reqs && maxM === undefined && !gReq) continue;
          const roomOkCache = new Map();
          const next = [];
          for (let oi = 0; oi < opts.length; oi++) {
            const o = opts[oi];
            const rid = o.room;
            let ok = roomOkCache.get(rid);
            if (ok === undefined) {
              ok = true;
              if (maxM !== undefined) {
                let others = 0;
                for (let j = 0; j < committed.length; j++) {
                  if (committed[j].room === rid && committed[j].id !== p.id) others++;
                }
                if (others > maxM) ok = false;
              }
              if (ok && gReq) {
                let cw = personGender.get(p.id) === 'woman' ? 1 : 0;
                let cm = personGender.get(p.id) === 'man' ? 1 : 0;
                for (let j = 0; j < committed.length; j++) {
                  if (committed[j].room === rid && committed[j].id !== p.id) {
                    const g = personGender.get(committed[j].id);
                    if (g === 'woman') cw++;
                    else if (g === 'man') cm++;
                  }
                }
                if (cw > gReq.women || cm > gReq.men) ok = false;
              }
              if (ok && reqs) {
                for (let ri = 0; ri < reqs.length; ri++) {
                  const { candIds, sqSet } = reqs[ri];
                  let canSat = false;
                  for (const other of spots.values()) {
                    if (other.room === rid && candIds.has(other.person.id) && (!sqSet || sqSet.has(other.key))) {
                      canSat = true;
                      break;
                    }
                  }
                  if (!canSat) {
                    for (const [q, qOpts] of left) {
                      if (q === p || !candIds.has(q.id)) continue;
                      for (let qi = 0; qi < qOpts.length; qi++) {
                        if (qOpts[qi].room === rid && (!sqSet || sqSet.has(qOpts[qi].key))) {
                          canSat = true;
                          break;
                        }
                      }
                      if (canSat) break;
                    }
                  }
                  if (!canSat) {
                    ok = false;
                    break;
                  }
                }
              }
              roomOkCache.set(rid, ok);
            }
            if (ok) next.push(o);
          }
          if (!next.length) return;
          if (next.length < opts.length) {
            left.set(p, next);
            roomChanged = true;
          }
        }
        // 2. Exact empty rooms (e.g. "There was no empty room")
        if (exactEmptyRooms !== undefined) {
          const usedRooms = new Set();
          for (const s of spots.values()) if (s.room) usedRooms.add(s.room);
          let permEmpty = 0;
          const singleReach = [];
          for (const rid of allRoomIds) {
            if (usedRooms.has(rid)) continue;
            let count = 0;
            let onlyP = null;
            for (const [p, opts] of left) {
              if (opts.some((o) => o.room === rid)) {
                onlyP = p;
                count++;
                if (count > 1) break;
              }
            }
            if (count === 0) permEmpty++;
            else if (count === 1) singleReach.push([rid, onlyP]);
          }
          if (permEmpty > exactEmptyRooms) return;
          if (permEmpty === exactEmptyRooms) {
            for (const [rid, p] of singleReach) {
              const cur = left.get(p);
              const next = cur.filter((o) => o.room === rid);
              if (!next.length) return;
              if (next.length < cur.length) {
                left.set(p, next);
                roomChanged = true;
              }
            }
          }
        }
        // 3. Square-set count constraints (exact/at-least counts on task/object squares)
        for (let ci = 0; ci < sqCountConstraints.length; ci++) {
          const { sqSet, min, max } = sqCountConstraints[ci];
          let already = 0;
          for (const s of spots.values()) {
            if (sqSet.has(s.key)) already++;
          }
          if (already > max) return;
          const canIn = [];
          let mustIn = 0;
          for (const [p, opts] of left) {
            let hasIn = false;
            let hasOut = false;
            for (let i = 0; i < opts.length; i++) {
              if (sqSet.has(opts[i].key)) hasIn = true;
              else hasOut = true;
              if (hasIn && hasOut) break;
            }
            if (hasIn) canIn.push(p);
            if (hasIn && !hasOut) mustIn++;
          }
          if (already + mustIn > max || already + canIn.length < min) return;
          if (already + mustIn === max) {
            // Nobody else who has outside options may pick inside sqSet
            for (const p of canIn) {
              const cur = left.get(p);
              const next = cur.filter((o) => !sqSet.has(o.key));
              if (next.length && next.length < cur.length) {
                left.set(p, next);
                roomChanged = true;
              }
            }
          }
          if (already + canIn.length === min) {
            for (const p of canIn) {
              const cur = left.get(p);
              const next = cur.filter((o) => sqSet.has(o.key));
              if (!next.length) return;
              if (next.length < cur.length) {
                left.set(p, next);
                roomChanged = true;
              }
            }
          }
        }
        // 4. Room parity propagation (even/odd holes) with global pigeonhole check
        if (holeParityRules.length) {
          let totalNeed = 0;
          const needRids = new Set();
          let totalFlex = 0;
          for (const [p] of left) if (!lockedRoomOf.has(p.id)) totalFlex++;
          for (let hi = 0; hi < holeParityRules.length; hi++) {
            const { rid, parity } = holeParityRules[hi];
            let lockedCount = 0;
            for (let j = 0; j < committed.length; j++) if (committed[j].room === rid) lockedCount++;
            if (lockedCount % 2 === parity) continue;
            totalNeed++;
            needRids.add(rid);
            let onlyP = null;
            let reachCount = 0;
            for (const [p, opts] of left) {
              if (lockedRoomOf.get(p.id) === rid) continue;
              for (let i = 0; i < opts.length; i++) {
                if (opts[i].room === rid) {
                  onlyP = p;
                  reachCount++;
                  break;
                }
              }
              if (reachCount > 1) break;
            }
            if (reachCount === 0) return;
            if (reachCount === 1) {
              const cur = left.get(onlyP);
              const next = cur.filter((o) => o.room === rid);
              if (!next.length) return;
              if (next.length < cur.length) {
                left.set(onlyP, next);
                roomChanged = true;
              }
            }
          }
          if (totalNeed > totalFlex) return;
          if (totalNeed === totalFlex && totalNeed > 0) {
            for (const [p, opts] of left) {
              if (lockedRoomOf.has(p.id)) continue;
              const next = opts.filter((o) => needRids.has(o.room));
              if (!next.length) return;
              if (next.length < opts.length) {
                left.set(p, next);
                roomChanged = true;
              }
            }
          }
        }
        // 5. Unique-count room groups (e.g. "Every island had a unique number of people (0 is possible)")
        for (let gi = 0; gi < uniqueRoomGroups.length; gi++) {
          const rids = uniqueRoomGroups[gi];
          const k = rids.length;
          const ridSet = new Set(rids);
          const commC = new Int32Array(k);
          const reachC = new Int32Array(k);
          const minC = new Int32Array(k);
          const maxC = new Int32Array(k);
          for (let i = 0; i < k; i++) {
            const rid = rids[i];
            let mn = 0;
            for (let j = 0; j < committed.length; j++) if (committed[j].room === rid) mn++;
            let flex = 0;
            for (const [p, opts] of left) {
              if (lockedRoomOf.get(p.id) === rid) continue;
              for (let oi = 0; oi < opts.length; oi++) {
                if (opts[oi].room === rid) {
                  flex++;
                  break;
                }
              }
            }
            commC[i] = mn;
            reachC[i] = mn + flex;
            // Tighten [mn, cap] by any minMates / maxMates of someone committed to rid
            let cap = mn + flex;
            for (let j = 0; j < committed.length; j++) {
              if (committed[j].room === rid) {
                const need = minMatesMap.get(committed[j].id);
                if (need !== undefined && need + 1 > mn) mn = need + 1;
                const mx = maxMatesMap.get(committed[j].id);
                if (mx !== undefined && mx + 1 < cap) cap = mx + 1;
              }
            }
            minC[i] = mn;
            maxC[i] = cap;
            if (mn > cap) return;
          }
          // Compute [minTotal, maxTotal] of people who will end up in rids
          let placedIn = 0;
          let placedOut = 0;
          for (const s of spots.values()) {
            if (ridSet.has(s.room)) placedIn++;
            else placedOut++;
          }
          let mustIn = placedIn;
          let canIn = placedIn;
          for (const [p, opts] of left) {
            let hasIn = false;
            let hasOut = false;
            for (let oi = 0; oi < opts.length; oi++) {
              if (ridSet.has(opts[oi].room)) hasIn = true;
              else hasOut = true;
              if (hasIn && hasOut) break;
            }
            if (hasIn) canIn++;
            if (hasIn && !hasOut) mustIn++;
          }
          // Also tighten minTotal using maxMates caps on rooms outside rids (e.g. Cassius alone with 1 in Sea => Sea <= 2)
          const outRoomCaps = new Map();
          for (let j = 0; j < committed.length; j++) {
            const { id, room } = committed[j];
            if (ridSet.has(room)) continue;
            const mx = maxMatesMap.get(id);
            if (mx !== undefined) {
              const prev = outRoomCaps.get(room) ?? Infinity;
              if (mx + 1 < prev) outRoomCaps.set(room, mx + 1);
            }
          }
          let allOutCapped = true;
          const outRooms = allRoomIds.filter((r) => !ridSet.has(r));
          let maxOutTotal = 0;
          for (const orid of outRooms) {
            const c = outRoomCaps.get(orid);
            if (c === undefined) {
              allOutCapped = false;
              break;
            }
            maxOutTotal += c;
          }
          const minTotal = allOutCapped ? Math.max(mustIn, puzzle.people.length - maxOutTotal) : mustIn;
          const maxTotal = canIn;
          // Suffix sums of minC and maxC for fast pruning in the k-room distinct-count DFS
          const sufMin = new Int32Array(k + 1);
          const sufMax = new Int32Array(k + 1);
          for (let i = k - 1; i >= 0; i--) {
            sufMin[i] = sufMin[i + 1] + minC[i];
            sufMax[i] = sufMax[i + 1] + maxC[i];
          }
          const tightMin = new Int32Array(k).fill(999);
          const tightMax = new Int32Array(k).fill(-1);
          const curVals = new Int32Array(k);
          let anyValid = false;
          const dfsUnique = (idx, sum, usedMask) => {
            if (sum + sufMin[idx] > maxTotal || sum + sufMax[idx] < minTotal) return;
            if (idx === k) {
              anyValid = true;
              for (let i = 0; i < k; i++) {
                if (curVals[i] < tightMin[i]) tightMin[i] = curVals[i];
                if (curVals[i] > tightMax[i]) tightMax[i] = curVals[i];
              }
              return;
            }
            for (let v = minC[idx]; v <= maxC[idx]; v++) {
              if (usedMask & (1 << v)) continue;
              curVals[idx] = v;
              dfsUnique(idx + 1, sum + v, usedMask | (1 << v));
            }
          };
          dfsUnique(0, 0, 0);
          if (!anyValid) return;
          for (let i = 0; i < k; i++) {
            const rid = rids[i];
            if (tightMax[i] === commC[i]) {
              // Room i cannot take any more flexible people
              for (const [p, opts] of left) {
                if (lockedRoomOf.get(p.id) === rid) continue;
                if (!opts.some((o) => o.room === rid)) continue;
                const next = opts.filter((o) => o.room !== rid);
                if (!next.length) return;
                left.set(p, next);
                roomChanged = true;
              }
            }
            if (tightMin[i] === reachC[i] && tightMin[i] > commC[i]) {
              // Every flexible person who can enter room i MUST enter room i
              for (const [p, opts] of left) {
                if (lockedRoomOf.get(p.id) === rid) continue;
                if (!opts.some((o) => o.room === rid)) continue;
                const next = opts.filter((o) => o.room === rid);
                if (!next.length) return;
                if (next.length < opts.length) {
                  left.set(p, next);
                  roomChanged = true;
                }
              }
            }
          }
        }
        // 6. Office-owner propagation (5 offices, 1 owner per office, 1 woman owner, directional owner counts)
        if (officeRoomIds.length >= 2) {
          const aylinSpot = womanOwnerMateId ? spots.get(womanOwnerMateId) : undefined;
          const aylinRoom = aylinSpot?.room ?? (womanOwnerMateId ? lockedRoomOf.get(womanOwnerMateId) : undefined);
          const ownerOk = (pid, rid) => {
            if (rid === ceoRoomId && pid === withCeoPersonId) return false;
            if (aylinRoom) {
              if (rid === aylinRoom) {
                if (pid === womanOwnerMateId || personGender.get(pid) !== 'woman') return false;
              } else {
                if (personGender.get(pid) !== 'man') return false;
              }
            }
            return true;
          };
          // Compute live candidate owner bounding boxes & counts per office
          const offInfo = officeRoomIds.map((rid) => {
            let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
            let placedCount = 0;
            const unplacedPeople = [];
            for (const s of spots.values()) {
              if (s.room === rid && ownerOk(s.person.id, rid)) {
                placedCount++;
                if (s.row < minR) minR = s.row;
                if (s.row > maxR) maxR = s.row;
                if (s.column < minC) minC = s.column;
                if (s.column > maxC) maxC = s.column;
              }
            }
            for (const [p, opts] of left) {
              if (!ownerOk(p.id, rid)) continue;
              let any = false;
              for (let i = 0; i < opts.length; i++) {
                const o = opts[i];
                if (o.room !== rid) continue;
                any = true;
                if (o.row < minR) minR = o.row;
                if (o.row > maxR) maxR = o.row;
                if (o.column < minC) minC = o.column;
                if (o.column > maxC) maxC = o.column;
              }
              if (any) unplacedPeople.push(p);
            }
            return { rid, minR, maxR, minC, maxC, placedCount, unplacedPeople };
          });
          for (let oi = 0; oi < offInfo.length; oi++) {
            const info = offInfo[oi];
            if (info.placedCount === 0) {
              if (info.unplacedPeople.length === 0) return;
              if (info.unplacedPeople.length === 1) {
                const p = info.unplacedPeople[0];
                const cur = left.get(p);
                const next = cur.filter((o) => o.room === info.rid);
                if (!next.length) return;
                if (next.length < cur.length) {
                  left.set(p, next);
                  roomChanged = true;
                }
              }
            }
          }
          // Check directional office-owner counts (Irene: 1 south, Jolly: 3 west)
          const satisfiesWay = (way, o, refRow, refCol) =>
            way === 'south' ? o.row > refRow : way === 'north' ? o.row < refRow : way === 'west' ? o.column < refCol : o.column > refCol;
          for (let di = 0; di < officeOwnerDirSpecs.length; di++) {
            const { p: dp, n, way } = officeOwnerDirSpecs[di];
            const placedMe = spots.get(dp.id);
            let refRow = placedMe?.row;
            let refCol = placedMe?.column;
            if (!placedMe) {
              const cur = left.get(dp);
              if (!cur) continue;
              // Filter dp's domain against live office bounds
              const next = cur.filter((o) => {
                let must = 0, can = 0;
                for (let oi = 0; oi < offInfo.length; oi++) {
                  const b = offInfo[oi];
                  if (way === 'south') {
                    if (b.minR > o.row) must++;
                    if (b.maxR > o.row) can++;
                  } else if (way === 'north') {
                    if (b.maxR < o.row) must++;
                    if (b.minR < o.row) can++;
                  } else if (way === 'west') {
                    if (b.maxC < o.column) must++;
                    if (b.minC < o.column) can++;
                  } else if (way === 'east') {
                    if (b.minC > o.column) must++;
                    if (b.maxC > o.column) can++;
                  }
                }
                return must <= n && can >= n;
              });
              if (!next.length) return;
              if (next.length < cur.length) {
                left.set(dp, next);
                roomChanged = true;
              }
              if (next.length === 1) {
                refRow = next[0].row;
                refCol = next[0].column;
              } else {
                const sameR = next.every((o) => o.row === next[0].row);
                const sameC = next.every((o) => o.column === next[0].column);
                if ((way === 'north' || way === 'south') && sameR) refRow = next[0].row;
                if ((way === 'east' || way === 'west') && sameC) refCol = next[0].column;
              }
            }
            if ((way === 'north' || way === 'south') ? refRow !== undefined : refCol !== undefined) {
              const mustOffs = [];
              const canOffs = [];
              for (let oi = 0; oi < offInfo.length; oi++) {
                const b = offInfo[oi];
                const isMust =
                  way === 'south' ? b.minR > refRow : way === 'north' ? b.maxR < refRow : way === 'west' ? b.maxC < refCol : b.minC > refCol;
                const isCan =
                  way === 'south' ? b.maxR > refRow : way === 'north' ? b.minR < refRow : way === 'west' ? b.minC < refCol : b.maxC > refCol;
                if (isMust) mustOffs.push(b);
                if (isCan) canOffs.push(b);
              }
              if (mustOffs.length > n || canOffs.length < n) return;
              if (canOffs.length === n) {
                // Every office in canOffs MUST have an owner satisfying `way` of (refRow, refCol)
                for (let ci = 0; ci < canOffs.length; ci++) {
                  const b = canOffs[ci];
                  let hasPlacedSat = false;
                  for (const s of spots.values()) {
                    if (s.room === b.rid && ownerOk(s.person.id, b.rid) && satisfiesWay(way, s, refRow, refCol)) {
                      hasPlacedSat = true;
                      break;
                    }
                  }
                  if (hasPlacedSat) continue;
                  let onlyP = null;
                  let cnt = 0;
                  for (let ui = 0; ui < b.unplacedPeople.length; ui++) {
                    const up = b.unplacedPeople[ui];
                    const opts = left.get(up);
                    if (opts.some((o) => o.room === b.rid && satisfiesWay(way, o, refRow, refCol))) {
                      onlyP = up;
                      cnt++;
                      if (cnt > 1) break;
                    }
                  }
                  if (cnt === 0) return;
                  if (cnt === 1) {
                    const cur = left.get(onlyP);
                    const next = cur.filter((o) => o.room === b.rid && satisfiesWay(way, o, refRow, refCol));
                    if (!next.length) return;
                    if (next.length < cur.length) {
                      left.set(onlyP, next);
                      roomChanged = true;
                    }
                  }
                }
              }
              if (mustOffs.length === n) {
                // Every office NOT in mustOffs MUST have an owner NOT satisfying `way`
                const mustSet = new Set(mustOffs);
                for (let oi = 0; oi < offInfo.length; oi++) {
                  const b = offInfo[oi];
                  if (mustSet.has(b)) continue;
                  let hasPlacedFail = false;
                  for (const s of spots.values()) {
                    if (s.room === b.rid && ownerOk(s.person.id, b.rid) && !satisfiesWay(way, s, refRow, refCol)) {
                      hasPlacedFail = true;
                      break;
                    }
                  }
                  if (hasPlacedFail) continue;
                  let onlyP = null;
                  let cnt = 0;
                  for (let ui = 0; ui < b.unplacedPeople.length; ui++) {
                    const up = b.unplacedPeople[ui];
                    const opts = left.get(up);
                    if (opts.some((o) => o.room === b.rid && !satisfiesWay(way, o, refRow, refCol))) {
                      onlyP = up;
                      cnt++;
                      if (cnt > 1) break;
                    }
                  }
                  if (cnt === 0) return;
                  if (cnt === 1) {
                    const cur = left.get(onlyP);
                    const next = cur.filter((o) => o.room === b.rid && !satisfiesWay(way, o, refRow, refCol));
                    if (!next.length) return;
                    if (next.length < cur.length) {
                      left.set(onlyP, next);
                      roomChanged = true;
                    }
                  }
                }
              }
            }
          }
        }
      }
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
        // 2. Hidden single-person lines on mustFill grids (single-pass bitmask scan, zero Set allocations).
        if (fullGridCap) {
          for (const grid of puzzle.grids) {
            if (mustFillRows.get(grid.id) && grid.rows <= 30) {
              let usedMask = 0;
              for (const s of spots.values()) if (s.gridId === grid.id) usedMask |= 1 << s.row;
              const counts = new Int32Array(grid.rows);
              const owners = new Array(grid.rows);
              for (const [p, opts] of left) {
                let pMask = 0;
                for (let i = 0; i < opts.length; i++) {
                  if (opts[i].gridId === grid.id) pMask |= 1 << opts[i].row;
                }
                while (pMask) {
                  const bit = pMask & -pMask;
                  pMask ^= bit;
                  const r = 31 - Math.clz32(bit);
                  counts[r]++;
                  owners[r] = p;
                }
              }
              for (let r = 0; r < grid.rows; r++) {
                if (usedMask & (1 << r)) continue;
                if (counts[r] === 0) return;
                if (counts[r] === 1) {
                  const owner = owners[r];
                  const cur = left.get(owner);
                  const next = cur.filter((o) => o.gridId === grid.id && o.row === r);
                  if (!next.length) return;
                  if (next.length < cur.length) {
                    left.set(owner, next);
                    changed = true;
                  }
                }
              }
            }
            if (mustFillCols.get(grid.id) && grid.columns <= 30) {
              let usedMask = 0;
              for (const s of spots.values()) if (s.gridId === grid.id) usedMask |= 1 << s.column;
              const counts = new Int32Array(grid.columns);
              const owners = new Array(grid.columns);
              for (const [p, opts] of left) {
                let pMask = 0;
                for (let i = 0; i < opts.length; i++) {
                  if (opts[i].gridId === grid.id) pMask |= 1 << opts[i].column;
                }
                while (pMask) {
                  const bit = pMask & -pMask;
                  pMask ^= bit;
                  const c = 31 - Math.clz32(bit);
                  counts[c]++;
                  owners[c] = p;
                }
              }
              for (let c = 0; c < grid.columns; c++) {
                if (usedMask & (1 << c)) continue;
                if (counts[c] === 0) return;
                if (counts[c] === 1) {
                  const owner = owners[c];
                  const cur = left.get(owner);
                  const next = cur.filter((o) => o.gridId === grid.id && o.column === c);
                  if (!next.length) return;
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
    let bestDeg = -1;
    for (const [person, kept] of left) {
      const deg = degreeOf.get(person.id) ?? 0;
      if (!best || kept.length < best.length || (kept.length === best.length && deg > bestDeg)) {
        best = kept.map((place) => [person, place]);
        bestDeg = deg;
      }
    }
    // Bipartite matching (Hall's condition) on rows and columns for single-grid puzzles (<=30 lines).
    if (
      singleGrid &&
      best.length > 1 &&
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
        spots.set(person.id, setSpot(placedSpotOf, person.id, place));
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
    let bestDisjoint = false;
    if (fullGridCap && best.length > 1) {
      for (const grid of puzzle.grids) {
        if (mustFillRows.get(grid.id) && grid.rows <= 30) {
          let usedMask = 0;
          for (const s of spots.values()) if (s.gridId === grid.id) usedMask |= 1 << s.row;
          const counts = new Int32Array(grid.rows);
          for (const opts of left.values()) {
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].gridId === grid.id) counts[opts[i].row]++;
            }
          }
          let bestR = -1;
          let bestRC = best.length;
          for (let r = 0; r < grid.rows; r++) {
            if (usedMask & (1 << r)) continue;
            if (counts[r] === 0) return;
            if (counts[r] < bestRC) {
              bestRC = counts[r];
              bestR = r;
            }
          }
          if (bestR !== -1) {
            const list = [];
            for (const [person, opts] of left) {
              for (let i = 0; i < opts.length; i++) {
                if (opts[i].gridId === grid.id && opts[i].row === bestR) list.push([person, opts[i]]);
              }
            }
            best = list;
          }
        }
        if (mustFillCols.get(grid.id) && grid.columns <= 30) {
          let usedMask = 0;
          for (const s of spots.values()) if (s.gridId === grid.id) usedMask |= 1 << s.column;
          const counts = new Int32Array(grid.columns);
          for (const opts of left.values()) {
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].gridId === grid.id) counts[opts[i].column]++;
            }
          }
          let bestC = -1;
          let bestCC = best.length;
          for (let c = 0; c < grid.columns; c++) {
            if (usedMask & (1 << c)) continue;
            if (counts[c] === 0) return;
            if (counts[c] < bestCC) {
              bestCC = counts[c];
              bestC = c;
            }
          }
          if (bestC !== -1) {
            const list = [];
            for (const [person, opts] of left) {
              for (let i = 0; i < opts.length; i++) {
                if (opts[i].gridId === grid.id && opts[i].column === bestC) list.push([person, opts[i]]);
              }
            }
            best = list;
          }
        }
      }
    }
    // Exact-cover branching on unsatisfied square-set count constraints (min > already) and room-mate needs.
    if (best.length > 1) {
      for (let ci = 0; ci < sqCountConstraints.length; ci++) {
        const { sqSet, min, max } = sqCountConstraints[ci];
        let already = 0;
        for (const s of spots.values()) {
          if (sqSet.has(s.key)) already++;
        }
        if (already >= min) continue;
        const cands = [];
        for (const [person, opts] of left) {
          for (let i = 0; i < opts.length; i++) {
            if (sqSet.has(opts[i].key)) cands.push([person, opts[i]]);
          }
        }
        if (!cands.length) return;
        if (cands.length < best.length) {
          best = cands;
          bestDisjoint = max > 1;
        }
      }
      for (const s of spots.values()) {
        const needTotal = minMatesMap.get(s.person.id);
        if (!needTotal || !s.room) continue;
        let curMates = 0;
        for (const other of spots.values()) {
          if (other.person.id !== s.person.id && other.room === s.room) curMates++;
        }
        if (curMates >= needTotal) continue;
        const cands = [];
        for (const [person, opts] of left) {
          for (let i = 0; i < opts.length; i++) {
            if (opts[i].room === s.room) cands.push([person, opts[i]]);
          }
        }
        if (!cands.length) return;
        if (cands.length < best.length) {
          best = cands;
          bestDisjoint = true;
        }
      }
      // Exact-cover branching on unsatisfied room-mate predicate requirements.
      for (const s of spots.values()) {
        if (!s.room) continue;
        const reqs = roomMateReqs.get(s.person.id);
        if (!reqs) continue;
        for (let ri = 0; ri < reqs.length; ri++) {
          const { candIds, sqSet } = reqs[ri];
          let satisfied = false;
          for (const other of spots.values()) {
            if (other.room === s.room && candIds.has(other.person.id) && (!sqSet || sqSet.has(other.key))) {
              satisfied = true;
              break;
            }
          }
          if (satisfied) continue;
          const cands = [];
          for (const [person, opts] of left) {
            if (!candIds.has(person.id)) continue;
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].room === s.room && (!sqSet || sqSet.has(opts[i].key))) cands.push([person, opts[i]]);
            }
          }
          if (!cands.length) return;
          if (cands.length < best.length) {
            best = cands;
            bestDisjoint = true;
          }
        }
      }
      // Exact-cover branching on wrong-parity holes.
      if (holeParityRules.length) {
        for (let hi = 0; hi < holeParityRules.length; hi++) {
          const { rid, parity } = holeParityRules[hi];
          let curCount = 0;
          for (const s of spots.values()) if (s.room === rid) curCount++;
          if (curCount % 2 === parity) continue;
          const cands = [];
          for (const [person, opts] of left) {
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].room === rid) cands.push([person, opts[i]]);
            }
          }
          if (!cands.length) return;
          if (cands.length < best.length) {
            best = cands;
            bestDisjoint = true;
          }
        }
      }
      // Exact-cover branching on must-fill empty rooms (when exactEmptyRooms === 0).
      if (exactEmptyRooms === 0) {
        const usedRooms = new Set();
        for (const s of spots.values()) if (s.room) usedRooms.add(s.room);
        for (let ri = 0; ri < allRoomIds.length; ri++) {
          const rid = allRoomIds[ri];
          if (usedRooms.has(rid)) continue;
          const cands = [];
          for (const [person, opts] of left) {
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].room === rid) cands.push([person, opts[i]]);
            }
          }
          if (!cands.length) return;
          if (cands.length < best.length) {
            best = cands;
            bestDisjoint = true;
          }
        }
      }
    }
    for (const [next, place] of best) {
      spots.set(next.id, setSpot(placedSpotOf, next.id, place));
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
      if (bestDisjoint) {
        const cur = left.get(next);
        const pruned = cur.filter((o) => o !== place);
        if (!pruned.length) return;
        left.set(next, pruned);
      }
    }
  };
  search(initialChoices, initialActive.filter((e) => !e.owner));
  if (found > 1) return 'many';
  return isLate ? 'timeout' : String(found);
}

function examine(puzzle) {
  const key = caseKey(puzzle);
  const leaveOut = options.without && new RegExp(options.without, 'i');
  const sentences = readClues(puzzle).sentences.filter(({ text }) => !leaveOut?.test(text));
  const read = sentences.filter(({ test }) => test);
  const unread = sentences.filter(({ test }) => !test);
  const cached = useCache ? cacheData.cases[key] : undefined;
  let result;
  let elapsed = 0;
  if (cached && cached.result === '1') {
    result = '1';
    elapsed = cached.seconds ?? 0;
  } else {
    const t0 = Date.now();
    result = countArrangements(puzzle, read, seconds);
    elapsed = Number(((Date.now() - t0) / 1000).toFixed(2));
  }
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
    key,
    title: puzzle.title,
    source: [puzzle.source.book, puzzle.source.caseNumber].filter(Boolean).join(' '),
    peopleCount: puzzle.people.length,
    grids: puzzle.grids.map((g) => `${g.rows}x${g.columns}`).join('+'),
    isOutlaw: [...puzzle.generalClues, ...puzzle.specialRules].some((r) => /outlaw/i.test(r)),
    names: [...puzzle.people, ...puzzle.grids.flatMap(({ rooms }) => rooms)].map((x) => x.name),
    result,
    elapsed,
    read: read.map(plain),
    unread: unread.map(plain),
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

const saveCache = (cases) => {
  if (!useCache) return;
  const next = { clueCheckHash, cases: { ...cacheData.cases } };
  for (const c of cases) {
    const prev = next.cases[c.key];
    // Never overwrite a previously proven '1' with a shorter-timeout 'timeout'.
    if (prev?.result === '1' && c.result === 'timeout') continue;
    next.cases[c.key] = { result: c.result, seconds: c.elapsed, unread: c.unread.length };
  }
  writeFileSync(cachePath, JSON.stringify(next, null, 2) + '\n', 'utf8');
};

const parts = options.case ? 1 : Math.max(1, Math.min(6, cpus().length - 2));
if (options.part !== undefined) {
  process.send(puzzles.filter((_, i) => i % parts === Number(options.part)).map(examine), () =>
    process.exit(0),
  );
} else if (parts === 1) {
  const out = puzzles.map(examine);
  saveCache(out);
  report(out);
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
  const flat = results.flat();
  saveCache(flat);
  report(flat);
}
