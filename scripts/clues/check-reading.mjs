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
      (/^(?:he|she) was the only (?:person|suspect|man|woman) /i.test(text.trim()) ||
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

  // Sound lower bound on how many room-mates each person must have (used for room-reachability pruning).
  const minMatesMap = new Map();
  for (const p of puzzle.people) {
    let need = 0;
    for (const raw of p.clue.split(/(?<=[.!?])\s+/)) {
      const s = raw.trim().replace(/[’`]/g, "'");
      if (/\bor\b/i.test(s) || /\bnot with\b/i.test(s) || /\bno (?:man|woman|one|other|outlaw)/i.test(s)) continue;
      if (/\b(?:alone with|with) three\b/i.test(s)) need = Math.max(need, 3);
      else if (/\b(?:alone with|with) (?:two|a man and a woman|another man and (?:a )?woman)\b/i.test(s)) need = Math.max(need, 2);
      else if (
        /\b(?:alone with|not alone|in a (?:room|area) with|with (?:someone|somebody|a man|a woman|another|an outlaw|the outlaw|the only))\b/i.test(s) ||
        /\b(?:someone else|another (?:man|woman|person|suspect)) (?:was |in (?:his|her|their) (?:room|area))/i.test(s) ||
        /\bthere was an outlaw .+ in (?:his|her|their) (?:room|area)\b/i.test(s) ||
        /\bin (?:his|her|their) (?:room|area), there was (?:a |another |someone )/i.test(s)
      ) {
        need = Math.max(need, 1);
      }
    }
    if (need > 0) minMatesMap.set(p.id, need);
  }
  const allRoomIds = puzzle.grids.flatMap((g) => g.rooms.map((r) => r.id));
  let exactEmptyRooms;
  for (const rule of [...puzzle.generalClues, ...puzzle.specialRules]) {
    if (/\bno empty (?:rooms?|areas?)\b/i.test(rule)) exactEmptyRooms = 0;
    else {
      const m = /\bexactly (one|two|three|four|five|six|\d+) empty (?:rooms?|areas?)\b/i.exec(rule);
      if (m) {
        const w = m[1].toLowerCase();
        const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
        exactEmptyRooms = /^\d+$/.test(w) ? Number(w) : words.indexOf(w);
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
    const exactObjM = /^there (?:was|were) (exactly|at least) (one|two|three|four|five|six|seven|eight|\d+) (?:person|people) (on|in|sitting in|sitting on|beside) (?:a |an )?(.+?)\.?$/i.exec(t);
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
  }

  // Named pairwise constraints (A's clue mentions B by name) for AC-3 arc consistency.
  const namedPairs = [];
  for (const a of puzzle.people) {
    const aTests = ownActiveMap.get(a.id);
    if (!aTests.length) continue;
    for (const b of puzzle.people) {
      if (b === a) continue;
      if (new RegExp(`\\b${b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(a.clue)) {
        namedPairs.push([a, b, aTests]);
      }
    }
  }
  // Depth-0 AC-3 on named pairs (runs once, shrinks directional/same-room chains before search starts).
  if (namedPairs.length) {
    let acChanged = true;
    while (acChanged) {
      acChanged = false;
      for (const [a, b, aTests] of namedPairs) {
        const domA = initialChoices.get(a);
        const domB = initialChoices.get(b);
        const nextA = domA.filter((pa) => {
          spots.set(a.id, { person: a, ...pa });
          let supported = false;
          for (let i = 0; i < domB.length; i++) {
            const pb = domB[i];
            if (clash(pa, pb)) continue;
            spots.set(b.id, { person: b, ...pb });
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
          spots.set(b.id, { person: b, ...pb });
          let supported = false;
          for (let i = 0; i < curA.length; i++) {
            const pa = curA[i];
            if (clash(pa, pb)) continue;
            spots.set(a.id, { person: a, ...pa });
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
    // In-search AC-3 on named pairs when domains are small enough (catches directional/same-room chains immediately).
    if (namedPairs.length && left.size > 1) {
      let acChanged = true;
      while (acChanged) {
        acChanged = false;
        for (let pi = 0; pi < namedPairs.length; pi++) {
          const [a, b, aTests] = namedPairs[pi];
          const domA = left.get(a);
          const domB = left.get(b);
          if (!domA || !domB || domA.length * domB.length > 250) continue;
          const nextA = [];
          for (let i = 0; i < domA.length; i++) {
            const pa = domA[i];
            spots.set(a.id, { person: a, ...pa });
            let supported = false;
            for (let j = 0; j < domB.length; j++) {
              const pb = domB[j];
              if (clash(pa, pb)) continue;
              spots.set(b.id, { person: b, ...pb });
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
            spots.set(b.id, { person: b, ...pb });
            let supported = false;
            for (let i = 0; i < curA.length; i++) {
              const pa = curA[i];
              if (clash(pa, pb)) continue;
              spots.set(a.id, { person: a, ...pa });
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
    // Room-need propagation: placed people who need mates + exact empty-room rules.
    if (left.size > 0) {
      let roomChanged = true;
      while (roomChanged) {
        roomChanged = false;
        // 1. Placed people who require room-mates
        for (const s of spots.values()) {
          const needTotal = minMatesMap.get(s.person.id);
          if (!needTotal || !s.room) continue;
          let curMates = 0;
          for (const other of spots.values()) {
            if (other.person.id !== s.person.id && other.room === s.room) curMates++;
          }
          const need = needTotal - curMates;
          if (need <= 0) continue;
          const reach = [];
          for (const [p, opts] of left) {
            for (let i = 0; i < opts.length; i++) {
              if (opts[i].room === s.room) {
                reach.push(p);
                break;
              }
            }
          }
          if (reach.length < need) return;
          if (reach.length === need) {
            for (const p of reach) {
              const cur = left.get(p);
              const next = cur.filter((o) => o.room === s.room);
              if (!next.length) return;
              if (next.length < cur.length) {
                left.set(p, next);
                roomChanged = true;
              }
            }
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
    for (const [person, kept] of left) {
      if (!best || kept.length < best.length) {
        best = kept.map((place) => [person, place]);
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
    let bestDisjoint = false;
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
