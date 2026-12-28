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

- **Beside:** left, right, above or below, and in the same room. On one half of a bed, beside the other half: `unclear`. An object that fills a walled area
  of its own, such as a chairlift: `unclear`.
- **Alone, with:** go by room. "Alone with the murderer" means exactly two people in the room.
- **Corner of a room:** two walls meet there. Corner of the grid: `unclear` when parts of the board are cut away.
- **Directions between grids:** `unclear`, unless the lines run on.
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

It needs the boards in `test-pages/book/boards.json` (git-ignored) or another export with `--file`. It takes about 15 seconds. The other options are at
the top of the script. For an impossible case it names the sentences without which the case becomes possible: the misread one is usually among them.

The script tries people one at a time, first whoever has the fewest places left, and drops each place that already makes a clue false. It stops at the
second arrangement. It never prints an arrangement, and it must stay out of `src/`, because the app has no solver.

### Results on 2026-12-28 (318 boards)

| Cases | Arrangements |
| --- | --- |
| 168 completely read | exactly one |
| 8 completely read | several (`The Scribes’ Workshop`, `Alexandria`, `The Bayou`, `Riverside Merchants`, `Gondola Ride`, `The Stamps Collector`, `The Submarine`, `The Granaries`) |
| 20 completely read | time ran out |
| 24 partly read | exactly one |
| 86 partly read | several |
| 12 partly read | time ran out |
| 0 | none |

3154 of 3417 sentences about people are read (92.3%), counting the added ones about crowned areas (up from 2919 / 85.4%). A later change should keep "none" at 0 and avoid making previously proven cases loose. The number that runs out of time can differ by one or two.

### What the test found

- "Alone with Ann and Bob in the Kitchen" was split at "and" too early. "Alone in the Kitchen with Ann" was read as alone, and with Ann.
- "Alone with someone on a carpet" (`The Saloon`) was split as "alone with someone" and "on a carpet" on the speaker instead of the other person. Splitting after `alone with …` now happens only for rooms, and `alone with` is never distributed across `and`.
- "No one was directly in the water" (`The Dragon Boat Race`) failed when people stood on boats over water squares; "directly in the water" now excludes squares covered by an object.
- "The only person sitting in any Shop" was read as the only person in a shop. It is about sitting, and is no longer read.
- "Beside a chairlift" was impossible, because each chairlift has walls around it.
- A case whose room has to be furnished by the player was called wrong.
- Three completely read cases of Volume 2 had several arrangements. With the rule for crowned areas each has one.
- In `The Blockade`, `Florent` (a man) had `"There was a woman one row north of him. She was on a ship."` Reading `"She"` as `Florent` contradicted `"He was on land."` Opposite-gender subject pronouns now refine the person introduced in the previous sentence (or stay unread if no matching referent exists), never applying to `me`.
- In `Kaiten Sushi`, the Conveyor Belt special rule (`"Anyone who is adjacent to a plate on the belt is considered to be beside that plate"`) requires cross-wall adjacency for plates inside the Conveyor Belt room.
- In `The Emir’s Villa`, `"The area directly north of him was empty"` walks north past squares of the speaker's own room to the neighboring room directly north.
- In `The Ski Resort`, `"There was a tree directly to her left and another tree directly to her right"` checks grid-level left/right squares across room borders rather than same-room `beside`.
- In `Twin Houses`, pluralizing single-letter tagged names turned `"House A"` into `"House as"`, hijacking `"in the same House as Bogna"`. Names ending in a single letter or number are no longer pluralized in `clueWords.ts`.
- Eight completely read cases (`The Scribes’ Workshop`, `Alexandria`, `The Bayou`, `Riverside Merchants`, `Gondola Ride`, `The Stamps Collector`, `The Submarine`, `The Granaries`) have several arrangements even with all printed clues read — driven by unprinted water/boat rules, cross-grid `unclear` directions, `"last remaining position"`, or board-transcript details rather than weak clue reading.

### The rule for crowned areas

Case 80 of Volume 2 prints who must and who can't be in such an area. No wording for cases 1 to 16 is known. Each part was left out in turn, which
`--without` repeats:

```
node scripts/clues/check-reading.mjs --case "The Dungeon" --without "^Villagers"
```

- Nobles must be there: cases 1, 2 and 5 have several arrangements without it, and one with it.
- Villagers can't be there: the same for case 5.
- Knights anywhere: nothing speaks against it.
- **Open: the victim.** In cases 1, 8, 10, 11 and 14 the victim is a noble or a villager, and no case shows whether the rule holds for them. Check never calls
  a victim wrong by it. The owner will look around pages 12–13 of Volume 2. If it holds, remove the exception for `isVictim` in `readClues`.

## What isn't certain

- "Several arrangements" only shows that the clues don't contradict each other. A wording that is read too weakly can hide there. `--unproven` lists the read
  wordings that no case with exactly one arrangement contains; look at those first.
- The test can't notice a mistake in a board and a misread clue that happen to agree.
- Same-gender `"He"`/`"She"` after a sentence about another person of the same gender is still taken for the person whose clue it is (opposite-gender pronouns are now guarded and resolved against the previous sentence).
- "Beside the statue" accepts any statue when there are several.
- `TO_FIND_OUT` goes by a few words, such as "find out" and "determine".
- The owner hasn't confirmed any result in the real app yet.

## Improving it

1. Run the script with `--unread` and choose a wording that is common.
2. Add the pattern to `readAtom`, `readPhrase`, `readSentence` or `readGeneral`. Match the whole wording, never a part of it.
3. Add tests with invented clues: one that fits, one that doesn't, and one that is close but must stay unread.
4. Run the script again and compare with the table above. A new "none" means the new pattern is wrong somewhere.
5. Update the numbers here.

### Additional areas for improvement (as of 2026-12-28)

Now implemented in `clueCheck.ts` and `clueWords.ts`:

- **Parsing & name matching:** fixed `expandRooms` capitalized prefixes (`Sauna A, B, or C`, `Room 1, 2, or 3`, `Al’s or Beth’s Dining Room`), parenthesized room names (`Forest (West)`), `St.` sentence splitting, grid names (`House B`, `London`, `Engine Car`), implicit room families (`Tent`, `Car`, `Bedroom`, `Trail`, `Passage`, `Rooms`, etc.), and single-letter tag pluralization.
- **Adjacent and empty rooms / areas:** `beside an empty room/area`, `beside <Room>, in another area`, `beside <Person>’s area`, `there was an empty Cell beside his`, `the room/area directly <dir> of his/him was empty/occupied`, `not beside the border of his area`, `beside an empty <object>`.
- **Multi-grid, floor, and island relations:** `in <Grid>`, `in the same position as …`, `on a higher/lower floor than …`, `floor number was higher/lower than …`, `no one was in the same position in the other …`, `same car as A and B`, `four people per car`, `more men in House A than in House B`, `unique number of people per island/bedroom`, `no two people in adjacent columns`, same-city compass direction rule.
- **Standing / not sitting, sea / land, and inside / outside:** `standing`, `not sitting`, `no one in her room was sitting`, `at sea`, `on land`, `either … or … was at sea; the other was on land`, `neither both inside nor both outside`, plus dynamic inside/outside room definitions from case clues.
- **Cross-sentence context and pronoun resolution:** opposite-gender subject guard & existential refinement (`There was a woman… She was on a ship.`), `northwest of him`, `both were …`, `they were in the same room`, `not beside it`, `no one was on it`, `beside the same TV/tree/table`, `the other column/row/Elevator/cannon/bed was empty`, `the room on the other side was …`, `everyone there …`.
- **Compound, comparative, possessive/own-room, and general clues:** `in his own hut`, `in one of Beth’s rooms`, `in their respective apartments`, `either … or …`, `both in a Vineyard, but not the same one`, `not beside a table, but someone else in his area was`, `beside exactly two cacti / of the same object`, `at least N rows north of …`, `more than N columns away`, `column not adjacent to …`, numbered-room parity/order (`The Golf Course`, `The Rice Terrace`), `west/east of the Nile/River`, `each camera had exactly one person beside it`, `each empty row/column contains a …`, `only men/women can be in …`, `all the beds but one were occupied`, and Conveyor Belt cross-wall adjacency.

### Top 3 categories remaining to reach 100% (517 unread sentences: 263 person + 254 general)

Recommended order for the next pass: **2 (pure code) → 3 (board metadata + parsed orientation) → 1 (Play UI for player-marked roles/labels)**.

1. **Player-deduced roles, outlaws, and hidden names (~323 sentences — ~62%: ~198 person, ~125 general):**
   - *Mystery roles, ranks & teams (~195):* Outlaws & Sheriff, Gatherer/Hunter/Fisher/Toolmaker, Guard/Prisoner, Zookeeper/Visitor, Gorilla/Poacher, Chef/Customer, Roman/Villager, ranked players (`1st–4th-rank player`), Circus roles (`Ringmaster`, `Clown`, `Spectator`), `CEO` / office owners, book genres, liars/truth-tellers.
   - *Unnamed / discoverable locations & movable tokens (~20):* Cases where the player deduces which island, ship, cave, dock, or fort has which name (`Uncharted Islands`, `The Maelstrom`, `Smugglers’ Cove`, `The Prison Ship`, `The Oregon Trail`) or tracks a movable item (`the ball`, sushi types).
   - *What is needed:* Because Check never solves and these aren't fixed on the board, checking them requires letting the player mark deduced roles/outlaws/labels in Play mode, then validating clues against those marks in `clueCheck.ts`.

2. **General case rules and the last edge-case wordings (~128 sentences — ~25%: ~14 person, ~114 general):**
   - *General case-rule sentences (~114):* Many are explanatory definitions or flavor text rather than constraints (e.g. `"West of Z" means in any column west of Z's column`, `"Empty Grids: These ten characters must fit across six grids"`). Classify non-checkable definitions cleanly and implement the remaining checkable case-wide rules (e.g. `Every grid is either empty or full`, `All other columns with a barrel were empty`).
   - *Last ~14 pure-grammar person sentences (no UI or data blockers):* `on one of the Docks (West or East)`, `alone with a man and another woman`, `Chairlift in her row`, `same object type as …`, `one column east of the person at the Summit`, `alone in her Living Room` (room name split across `Living ` + `Room` family), `on either a dragon boat or the rowboat` (missing `rowboat` alias), `sitting in a chair in one of Beth’s rooms`, `someone else in his room who was not beside a table or a shelf`, `with A or B, who was sitting in a chair`, `only person on a mud puddle`.
   - *What is needed:* Pure code changes in `clueCheck.ts` and `clueWords.ts`.

3. **Missing board and suspect metadata (~66 sentences — ~13%: ~51 person, ~15 general):**
   - *Portrait / appearance traits (~28):* `had a beard`, `bearded man`, `wore glasses`, `wearing a cap/hoodie/headphones/necklace`. `Person.traits` already exists on the model — populate it on the boards and wire trait matching into `clueCheck.ts`.
   - *Vehicle / boat seat orientation and race direction (~23):* `front/back seat of a car/truck`, `back of a car`, `westernmost seat of a dragon boat`, `ahead of` / `behind`, `last of the drivers`. Many cases state orientation directly in a general rule (e.g. `The front of each truck is its right half`), which can be parsed automatically.
   - *Missing `gender` on pronoun-less suspects (~15):* Suspects whose clues contain no pronoun at all (`The Victim.`, `The Hunter.`), which currently blocks `man`/`woman` clues across the whole case.
   - *What is needed:* Populate board/person metadata (`traits`, `gender`) and parse vehicle/track orientation — no extra player input during play.

If a player says that a right clue is called wrong, look at it with `--case "Title"`, which lists how each sentence was taken.

