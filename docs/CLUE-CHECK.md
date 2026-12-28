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
| 114 completely read | exactly one |
| 3 completely read | several (`The Scribes’ Workshop`, `Alexandria`, `The Bayou`) |
| 4 completely read | time ran out |
| 19 partly read | exactly one |
| 161 partly read | several |
| 17 partly read | time ran out |
| 0 | none |

2919 of 3418 sentences about people are read (85%), counting the added ones about crowned areas. A later change should keep "none" at 0 and avoid making previously proven cases loose. The number that runs out of time can differ by one or two.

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
- **Open: the victim.** In cases 1, 8, 10, 11 and 14 the victim is a noble or a villager, and no case shows whether the rule holds for them. Check never calls
  a victim wrong by it. The owner will look around pages 12–13 of Volume 2. If it holds, remove the exception for `isVictim` in `readClues`.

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

### Additional areas for improvement (as of 2026-12-28)

Of the remaining 499 unread sentences about people, the main groups fall into three buckets:

**Can be added directly in `clueCheck.ts`:**

- **Adjacent and empty rooms / areas (~16 sentences):** "beside an empty area", "beside the Road, in another area", "beside Damien's area", "there was an empty Cell beside his", "the room directly south of his was occupied". Needs a room-adjacency helper (two rooms sharing a wall edge, or a square bordering another room's wall).
- **Multi-grid, floor, and island relations (~24 sentences):** "in the same position as Fatima, on another floor", "on a higher/lower floor than …", "in different rooms/cities", "same car as A and B", "four people per car", "unique number of people per island".
- **Standing / not sitting (~12 sentences):** "she was standing", "he was not sitting", "no one in her room was sitting". Needs a clear list of which objects count as seats (chairs, sofas, horses, cars — and respecting case notes like "Dragon boat seats do not count as chairs").
- **Sea / land and inside / outside (~13 sentences):** "at sea", "on land", "not Outside", "neither both inside nor both outside" — mostly driven by room types or water/land rooms.
- **Cross-sentence and pronoun references (~38 sentences):** "he was not beside it", "both were sitting in a chair", "they were in the same room", "the other column was empty", "someone else was beside the same TV/tree/table", "everyone there …". Right now each sentence is read on its own with no memory of the previous sentence.
- **Compound and comparative wordings:** "either he or Betsy was on a bed", "she and Claire were both in a Vineyard, but not the same one", "he was not beside a table, but someone else in his area was", "he was beside exactly two cacti", "each camera had exactly one person beside it", "at least five rows north of a bear and in the same column".

**Blocked by missing board or person data:**

- **Missing `gender` on a suspect with no pronoun in their clue (~20 sentences):** `genderFromClue` now infers gender from `him`/`his`/`her` as well as `he`/`she` (and `clueCheck.ts` falls back to it on already-imported boards), leaving only suspects whose clues have no pronoun at all (e.g. `"The Hunter."` or `"The victim."`).
- **Appearance traits (~27 sentences):** "everyone in his area had a beard", "wore glasses", "wearing a cap/hoodie/headphones/necklace". `Person.traits` exists on the model, so once populated on the boards these can be checked directly.
- **Vehicle / boat seat orientation (~11 sentences):** "front seat of a car/truck", "back of a car", "driver's seat", "westernmost seat of a dragon boat" — depends on knowing which square of a multi-square vehicle is its front.
- **Possessive / own rooms (~9 sentences):** "in his own hut", "in one of her own rooms", "each in their respective areas" — depends on matching a person's name to a room name.
- **Three loose completely-read cases:** `The Scribes’ Workshop`, `Alexandria`, and `The Bayou` are worth checking against the printed pages (for example, the 4-square `cat` in `The Scribes’ Workshop`).

**Needs player input (not stored on the board):**

- **Outlaws (~109 sentences)** and **tasks / mystery roles (~179 sentences)** — Gatherer, Fisher, Hunter, Toolmaker, Wolf Tamer, Driver, Jockey, Chef, Roman, Gorilla, Office Owner, Guard/Prisoner, Zookeeper/Visitor, Mystery Roles, etc. Because Check never solves and roles aren't stored on the board, these can only be checked if the player marks roles themselves.

If a player says that a right clue is called wrong, look at it with `--case "Title"`, which lists how each sentence was taken.
