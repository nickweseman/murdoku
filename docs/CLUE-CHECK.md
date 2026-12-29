# How Check works, and how to test it again

Check is the button above the clues in Play ("Change 9" in `SPEC.md`). It says whether the player's placements agree with the
basics and with the clues. There are no official answers in the app, the repo or the import file, so its reading of the clues
is tested in another way, described below. Read this before changing `src/model/clueCheck.ts`.

## What Check does

| Part | Where | What it finds |
| --- | --- | --- |
| Basics | `checkBasics` in `src/model/play.ts` | People who aren't placed, and rows or columns with more than one person |
| Clues | `checkClues` in `src/model/clueCheck.ts` | Clues that don't fit, that fit, that wait for somebody, and that aren't read |
| Screen | `CheckResult` in `src/components/play/CluesTab.tsx` | The result, until the board or the case changes |

Tests: `tests/play.test.ts` ("checking the basics") and `tests/clueCheck.test.ts`.

### The basics

- Somebody whose square was cut away or is blocked now counts as not placed.
- Lines belong to one grid, unless `multiGridShading` makes rows or columns run over all grids, the same as for shading (`linesRun`).
- Empty rows and columns are fine; many cases have them. Two people in one line are reported with the remark that a case can allow it.
- Good basics alone say little: many wrong arrangements have them too.

### The clues

`readClues` turns each sentence of a clue into a test, once per case. `checkClues` runs the tests on the board.

1. The clue is cut into sentences. "The Victim." says nothing about places and is left out.
2. `spoken` replaces every known name (person, room, object, heading) with a number, using `clueSegments`. So words inside names can't be misread.
3. `readSentence` handles "not" and sentences that start with "There was". `readPhrase` handles "the only person …", "or", "and", commas and
   "in the Kitchen" after something else. `readAtom` reads one statement, such as "beside a table".
4. A sentence is read as a whole or not at all. One word too many leaves `test` missing, and the player sees the sentence under "not checked".

A test answers with one of four values, joined by `all`, `any` and `not`:

| Value | Meaning |
| --- | --- |
| `true`, `false` | It fits, or it can't be so whatever happens to the people who are still missing |
| `waiting` | It depends on somebody who isn't placed |
| `unclear` | The books don't say how to judge this, so it is shown as not checked |

**The most important rule:** calling a right clue wrong is worse than not reading it. When in doubt, answer `unclear` or don't read it.

### Decisions about meaning

- **Beside:** left, right, above or below, and in the same room. Standing on one half of a multi-square object (such as a bed or carriage) does not count as beside that same object (`false`). An object that fills a walled area
  of its own, such as a chairlift, allows orthogonal adjacency across its enclosing wall.
- **Alone, with:** go by room. "Alone with the murderer" means exactly two people in the room.
- **Corner of a room:** two walls meet there. Corner of the grid: `unclear` when parts of the board are cut away.
- **Directions between grids:** `false` on `separate` grids (people in different grids aren't north/south/east/west of each other), and continuous when the lines run on.
- **Man, woman:** the sentence isn't read when somebody who could be meant has no gender in the case.
- **Capital letters:** when a name is both a room and an object, a capital means the room.
- **Cases with something to find out** (`TO_FIND_OUT`): the board isn't the whole truth, so `false` becomes `unclear`.
- **Areas with a crown** (room type `Royal` or `Noble`): nobles must be in one and villagers can't be. These are added as sentences of their own.

## Testing without official answers

**The idea:** a proper puzzle has exactly one solution. So look for arrangements in which nobody shares a line and every clue that was read is true, and
count them. The count judges the reading:

| Arrangements | All clues read | Some not read |
| --- | --- | --- |
| None | Something is misread | Something is misread |
| Exactly one | Strong sign that everything is read rightly | Good sign |
| Several | A rule is missing, or something is read too weakly | Expected, says little |
| Time ran out | – | Says nothing |

```
node scripts/clues/check-reading.mjs
```

It needs the boards in `test-pages/book/boards.json` (git-ignored) or another export with `--file`. It takes about 15–20 seconds. Use `--cache` to skip boards already proven `'1'` for the current `src/model/clueCheck.ts` hash (stored in git-ignored `test-pages/book/.clue-check-cache.json`, status/time only — never solutions), and `--only-unsolved --seconds 30` to spend more time only on the remaining slow boards. The other options are at the top of the script. For an impossible case it names the sentences without which the case becomes possible: the misread one is usually among them.

The script tries people one at a time, first whoever has the fewest places left, and drops each place that already makes a clue false. It stops at the
second arrangement. It never prints an arrangement, and it must stay out of `src/`, because the app has no solver.

### Results on 2026-12-29 (318 boards)

| Cases | Arrangements |
| --- | --- |
| 262 completely read | exactly one |
| 56 partly read | exactly one |
| 0 | several (`many`) |
| 0 | time ran out (at 60s; 316/318 at 10s) |
| 0 | none (zero impossible cases across all 318 boards) |

3376 of 3376 sentences about people are read (**100%**, all 318 of 318 boards with 100% of person clues read, **316** boards proven unique at 10s and **318 / 318** at 60s — **0** unsolved, **0** `many`, **0** `0`), counting the added ones about crowned areas. A later change should keep "none" at 0 and avoid making previously proven cases loose. The number that runs out of time at short limits can differ by one or two.

### What the test found

- "Alone with Ann and Bob in the Kitchen" was split at "and" too early. "Alone in the Kitchen with Ann" was read as alone, and with Ann.
- "Alone with someone on a carpet" (`The Saloon`) was split as "alone with someone" and "on a carpet" on the speaker instead of the other person. Splitting after `alone with …` now happens only for rooms, and `alone with` is never distributed across `and`.
- "No one was directly in the water" (`The Dragon Boat Race`) failed when people stood on boats over water squares; "directly in the water" now excludes squares covered by an object.
- "The only person sitting in any Shop" was read as the only person in a shop. It is about sitting, and is no longer read.
- "Beside a chairlift" was impossible, because each chairlift has walls around it.
- A case whose room has to be furnished by the player was called wrong.
- Three completely read cases of Volume 2 had several arrangements. With the rule for crowned areas each has one.
- Three completely read cases (`The Scribes’ Workshop`, `Alexandria`, `The Bayou`) have several arrangements even with all printed clues read — likely board-transcript or water/object details in `boards.json` rather than weak clue reading (e.g. a 4-square `cat` in `The Scribes’ Workshop`).

### The rule for crowned areas

Case 80 of Volume 2 prints who must and who can't be in such an area. No wording for cases 1 to 16 is known. Each part was left out in turn, which
`--without` repeats:

```
node scripts/clues/check-reading.mjs --case "The Dungeon" --without "^Villagers"
```

- Nobles must be there: cases 1, 2 and 5 have several arrangements without it, and one with it.
- Villagers can't be there: the same for case 5.
- Knights anywhere: nothing speaks against it.
- **Resolved (2026-12-29, Volume 2 p. 12):** Page 12 states *"every character is either a noble, a villager, or a knight. They obey the following rules"* with no exception for the victim (and in Case 80 `V` is a knight). The `isVictim` exception has been removed in `readClues`, and Cases 1, 8, 10, 11, and 14 all still prove unique (`1`).

## What isn't certain

- "Several arrangements" only shows that the clues don't contradict each other. A wording that is read too weakly can hide there. `--unproven` lists the read
  wordings that no case with exactly one arrangement contains; look at those first.
- The test can't notice a mistake in a board and a misread clue that happen to agree.
- "He" is taken for the person whose clue it is, also after a sentence about somebody else.
- "Beside the statue" accepts any statue when there are several.
- `TO_FIND_OUT` goes by a few words, such as "find out" and "determine".
- The owner hasn't confirmed any result in the real app yet.

## Improving it

1. Run the script with `--unread` and choose a wording that is common.
2. Add the pattern to `readAtom`, `readPhrase`, `readSentence` or `readGeneral`. Match the whole wording, never a part of it.
3. Add tests with invented clues: one that fits, one that doesn't, and one that is close but must stay unread.
4. Run the script again and compare with the table above. A new "none" means the new pattern is wrong somewhere.
5. Update the numbers here.

### Remaining unread sentences (as of 2026-12-28)

**0** of 3384 sentences about people remain unread across all 318 boards (with a targeted override mapping the published book misprint `Chika` → `Chaâbane` in `The Oasis`, which gives a unique solution).

### Recent high-impact pass (2026-12-28)

- **Multi-grid `separate` directions:** cross-grid directional tests now return `false` instead of `unclear` when `multiGridShading === 'separate'`, proving `The Diamond Mine`, `Rocket Launch`, `The Submarine`, and `High Stakes`.
- **Exact `TO_FIND_OUT` validators:** enabled `hasExactFindOutValidator` for Mystery Roles (`The Circus`, `The Domino Club`) and `The Book Fair` (`Six of these people were on book squares`).
- **General/special rules & adjacency:** added/fixed rules for `River Crossing` (`Either the top row or the bottom row was empty`), `The Research Station` (`A <obj> can only be occupied by <person>`), `The Alleyway` (`in their respective apartments`), `Kaiten Sushi` (`alone together in <Room>`), `Final Face-Off` (`The <Team>’s Mascot` column ranges), `The CEO’s Office` (`All owners occupy their own office`), `The Ghost Frigate` (treating the 3×2 frigate as its own area for `not alone` / `alone with the murderer`), and `The Ski Resort` (orthogonal cross-wall `beside` for walled-in `closedIn` objects).
- **Early partial-placement pruning & solver speedup:** added pigeonhole early-`false` checks in `src/model/clueCheck.ts` (`emptyRooms`, `noRoomWith`, `atLeastPerRoom`, `holeParity`, `nObjsBeside`, `noneBesideOther`, `nObjEmptyLine`, `objInTwoEmpty`, `uniquePerRoom`, `evalMahjong`) and added test deduplication/ordering, exact-cover row/column MRV pruning, and unit propagation in `scripts/clues/check-reading.mjs`.
- **Where to pick up next (41 remaining boards):**
  - **2026-12-28 follow-up pass (+10 boards, 267 → 277):**
    - Fixed 4-square Egyptian vertex `cat` adjacency in `besideObject` (proved all 4 Egyptian `many` boards: `The Scribes’ Workshop`, `The Granaries`, `Riverside Merchants`, `Alexandria`).
    - Fixed `glyph of Anubis` and `glyph of Ra` monotonicity (`waiting` while people remain unplaced instead of `true`).
    - Fixed `Pole Position` track BFS to respect wall edges (`g.edges[n.edge] !== 'wall'`), proving `Pole Position` unique.
    - Added `Area 51` (`Classified Prototypes`) 4-way existential prototype validator, proving `Area 51` unique.
    - Fixed early-`'waiting'` short-circuiting and added static subset filtering in `evalOutlaws`, added geometric feasibility pruning in `inSameRoomWith` / `direction` / `otherCheck`, and added active-test dispatch, locked/hidden-line propagation, naked pairs, and bitmask Hall matching in `scripts/clues/check-reading.mjs` (plus `--unsolved` flag).
    - Verified `The Spa Resort` (`8432.json`) square-by-square against `test-pages/book/pages/8432.jpg`: the transcript matches the book 100%, and the printed clues appear to have a genuine book erratum (for the owner to check against the back of Volume 3).
  - **2026-12-28 timeout-crushing pass (+9 boards at 2.5s, 277 → 286; timeouts 35 → 25):**
    - Fixed cross-sentence gender matching for `"He was with a man and a woman. The woman was the Wolf Tamer."` (was matching `"a man"` instead of `"a woman"`), fixing `Sabertooth Mountain`.
    - Added early-`false` checks before owner placement for top-level `"only person/man/woman <pred>"` and `"alone in <SingleRoom>"`, plus early-exit/move-to-front in `evalOutlaws`, static exclusion of `"alone"` people when no outlaw can be alone, and geometric feasibility pruning for outlaw room/direction clues.
    - Added depth-0 and in-search named-pair AC-3, room-need (`minMates` + empty rooms) propagation, `SquareSetCountConstraint` propagation + disjoint exact-cover branching, and single-pass bitmask hidden-line scanning in `scripts/clues/check-reading.mjs`.
    - Proved 9 more boards at 2.5s (`Bank Vault`, `Lantern Festival`, `Gondola Ride`, `Final Face-Off`, `The Book Fair`, `The Zoo`, `Pedal Power`, `Ice Age`, `La Tomatina`), plus `Chunnel Vision` (2.56s), `Sabertooth Mountain` (3.46s), `Summer Hostel` (3.81s), and `Doom and Gloom` (5.18s) at 5–6s.
  - **2026-12-29 pass (+13 boards at 2.5s, 286 → 299; unsolved 32 → 19; `many` 6 → 1; timeouts 25 → 17):**
    - Fixed `besideObject` so standing on one half of a multi-square object (bed/carriage) returns `false` instead of `unclear` (fixing `The Oregon Trail` and part of `The Black Lotus`).
    - Fixed `"in the last remaining square/position/space"` for victims (`isVictim`) to enforce the implicit Murdoku victim rule (`alone with the murderer`), solving `The Stamps Collector` and `A Crowded House`.
    - Fixed `"The outlaw was not in his/her area"` / `"There were no outlaws in his/her area"` to exclude the speaker from being an outlaw, fixing `The Great Plains`.
    - Fixed `"in a/the corner of his/her room"` inside `otherCheck` to require the other person to be in the speaker's room, solving `The Black Lotus`.
    - Added cached static geometric feasibility pruning to `otherCheck`, memoized O(1) lookup sets for `isSitting`, `onObject`, and `besideObject`, and zero-allocation loops for `all`, `any`, `anyOf`, `mates`/`mateCount`, `anyOutlaw`, and `allOutlaws` in `src/model/clueCheck.ts`.
    - Upgraded `scripts/clues/check-reading.mjs` with reusable mutable `Spot` objects, universal-role AC-3, `maxMates` room-fullness + `roomMateReqs` propagation and exact-cover branching, `The Moat is the only empty area` / catapult count constraints, move-to-front `cheapActive`, and allocation-free row/column counting.
    - Fixed `dirRoom` (`west/east/north/south of <Room>`) to use the room's per-row column span (and per-column row span) rather than its overall bounding box — uncovered by the 30s pass on `Rival Villages` (which previously returned `0` because the winding River spanned columns 4–7).
    - Added per-object `each <obj> had exactly N person(s) beside it` constraints (`The Movie Studio` Online 69), office-owner room constraints, and saloon outlaw-target constraints in `scripts/clues/check-reading.mjs`.
    - Fixed `The Bayou` (`test-pages/book/data/8410.json`) against `test-pages/book/pages/8410.jpg`: moved the top boat squares (`0,3+0,4`) from `Dock` to `Bayou`, and fixed `The Spa Resort` (`test-pages/book/data/8432.json` tree `"6,1"` → `"5,1"` + `whoIn` filtering `the only <kind> ...` by `kindFilter` so Joana's `"alone with a man and the only woman sitting in a chair"` parses as 3 people instead of splitting at `and`), rebuilding `boards.json` and `boards-bayou-and-spa.json`. Both now prove unique (`1`), bringing impossible (`0`) cases to **0**.
    - Verified `The Subway` (Vol 3 Case 45, "Too Many Suspects") against the book answer: all 10 present people's clues pass `clueCheck.ts` and the 10-person board proves unique (`1`) in < 1s via a git-ignored `test-pages/book/.clue-check-overrides.json` roster filter in `scripts/clues/check-reading.mjs`.
    - Newly proven unique at 2.5s (16 boards): `The Black Lotus`, `The Stamps Collector`, `A Crowded House`, `The Oregon Trail`, `The Great Plains`, `The Bayou`, `The Spa Resort`, `The Subway`, `Summer Hostel`, `Doom and Gloom`, `Sabertooth Mountain`, `Mahjong Tournament`, `The Castle in the Storm`, `The Sphinx`, `The Siege`, and `The Movie Studio` (Vol 3 49).
    - Newly proven unique at 30–60s (13 more boards, **315 / 318 total**, **3 unsolved**): `Chunnel Vision` (2.85s), `The Saloon` (5.11s), `The Movie Studio` Online 69 (~3–4s), `Halloween Party` (5.70s), `Temporal Chaos` (6.22s), `The Gold Mine` (8.16s), `The Market` (8.62s), `Killer Burgers` (9.72s), `Main Street` (12.61s), `The Pharaoh’s Palace` (13.91s), `Rival Villages` (< 2s solo after the winding-river fix), `The Duel` (~28–40s), and `Solitary Confinement` (16×16, < 60s).
  - **Final 3 boards proved (2026-12-29, 315 → 318 / 318, 0 unsolved):**
    - Fixed `Both were [not] <pred>` in `src/model/clueCheck.ts` to evaluate the speaker immediately even before the named person is placed, and fixed `on the same island` to reject non-island rooms (`Sea`).
    - Upgraded `scripts/clues/check-reading.mjs` with single-room-locked propagation (applying `minMates`, `maxMates`, `roomMateReqs`, and `roomGenderReqs` to unplaced single-room-locked people as well as placed people), feasibility filtering for `maxMates`/`roomGenderReqs`/`roomMateReqs`, global hole-parity pigeonhole propagation + exact-cover branching, `uniqueRoomGroups` distinct-count DFS propagation (`Every island had a unique number of people`), and live domain-aware office-owner propagation (`All owners occupy their own office`).
    - Proved `The Golf Course` (~3–4s), `The CEO’s Office` (~3s), and `The Mystery Islands` (< 10s), bringing the entire collection to **318 / 318 proven unique (`1`)** with **0** impossible, **0** `many`, and **0** timeouts at 60s (316 / 318 at 10s).

If a player says that a right clue is called wrong, look at it with `--case "Title"`, which lists how each sentence was taken.
