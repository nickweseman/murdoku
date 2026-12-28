# Book pages to ready-made boards

How photos of book pages become boards that can be played right away. Written for a new session that is told something like
**“Do the next 80 pages that I copied to `test-pages/book-photos`.”** Everything needed is here; read `AGENTS.md` too.

The boards are ordinary boards. They go through the app’s own **Import**, are saved on the device and sync into the D1 database, so
there is no second format and no separate catalog. A board’s id comes from its book and case number, so importing a page again finds the
board that is already there and never makes a double.

## Starting a new batch

1. **See what is new.** Everything listed under “Done so far” is finished. The owner deletes `test-pages/book-photos/` after an
   import to save space, and keeps the originals offsite, so whatever is in it is normally new. `pages/` and `small/` have every finished page as JPEG; ask for an original only if a word can’t be read there.
2. **See what it is:**
   - Photos of a book (`IMG_….HEIC`): “The steps”, from step 1. Other file names are skipped by `photos.py`; rename photos to `IMG_…` first.
   - Screenshots of puzzles from the site: “The online puzzles”. The next one is `W71`, case 71, in the book `Murdoku Online`.
   - Printables from the site: the same section. The next one is `P09`, case 9, in the book `Murdoku Printables`.
   - Anything else is another book with its own name and its own letter for the ids. Ask the owner if it isn’t clear.
3. **Check for repeats** by title against the titles in `data/`.
4. **Write a puzzle’s short lines into its `cases` file as soon as it is read**, not all of them at the end. Reading 33 puzzles filled a whole session, and what was only in the
   conversation was nearly lost.
5. Look early for objects the catalog lacks, because a new one must be live before the owner imports the boards.
6. After the checks: the import files, the table under “Done so far”, `AGENTS.md`, a commit, and a push when the owner agrees. The puzzles themselves stay out of git.

## Where things are

Everything about real pages is in `test-pages/`, which git ignores. **No photo, clue, title or board of the book may get into the repo**,
not in tests, documents or commit messages either.

| Path | What |
| --- | --- |
| `test-pages/book-photos/` | The photos as they came, `IMG_8110.HEIC` and so on. Never changed. The owner may delete them once their boards are imported |
| `test-pages/book/book.json` | The name of the book, as it should be shown |
| `test-pages/book/pages/`, `small/` | The photos as JPEG, 2400 and 1500 pixels on the longest side |
| `test-pages/book/data/8110.json` | One page written out. **This is the source**; boards are made from it |
| `test-pages/book/boards.json` | All boards in one file, to import. Made again at any time |
| `test-pages/book/out/` | Pictures for checking. Can be deleted, see “Freeing space” |
| `scripts/book/` | The tools, and `src/model/transcript.ts` the data format and the conversion |

`data/` and the `batch…` folders are the result of the work, so never delete them. They are in `C:\dev\murdoku` on the laptop and in its nightly backup, which leaves out
`pages/` and `small/`. The old copy of this project in OneDrive ends before Volume 3; don't work there.

## Freeing space

Sizes are from 2026-12-24, with 248 pages done. `out/` was deleted that day, which took `test-pages/book` from 630 to about 270 MB.

| In `test-pages/` | Size | Can it go? |
| --- | --- | --- |
| `book/out/` | 359 MB | **Yes, once a batch is checked and imported.** `measure.mjs` and `compare.mjs` make the folder and their pictures again. Look first for scripts or notes a session left there: those can’t be remade |
| `book-photos/` | empty | Yes, after the import. The owner keeps the originals offsite |
| `book/venv/` | 60 MB | Only if no more iPhone photos are coming. “Setting up” makes it again |
| `book/pages/` | 137 MB | No. The sharpest copies on this computer, and `measure.mjs`, `check.mjs` and `compare.mjs` read them |
| `book/small/` | 69 MB | No. `photos.py` sees by it which photos are done, and corners are in its pixels |
| `book/data/`, the `cases` files and scripts | a few MB | **Never.** They are the work itself |
| `tools/` | 75 MB | No. The canvas library that the scripts need is in it |

- Most of `out/` was 214 MB of `.raw` files from the first pages. Only old helper scripts in `book/` (`cache.mjs`, `load.mjs`) use them, not the steps below.
- Ask the owner before deleting.
- **The nightly backup stops when `C:\dev` would pass 500 MB.** 88 iPhone photos are 240 MB, and `out/` grew by 106 MB with Volume 3, so clear both once a batch is imported.
- `photos.py` reads only `book-photos/`. When the owner puts photos in `test-pages/` itself, move them there. Copying them, as was done for Volume 3, keeps everything twice.

## Setting up (once per computer)

- Python with Pillow and pillow-heif, for iPhone photos. On the first computer this is done, in `test-pages/book/venv`. Elsewhere:
  `python -m venv test-pages/book/venv`, then `test-pages/book/venv/Scripts/python -m pip install pillow pillow-heif`.
- The canvas library for the tools: `npm install --prefix test-pages/tools @napi-rs/canvas`.

## The steps

1. **Convert the new photos:** `test-pages/book/venv/Scripts/python scripts/book/photos.py`. It only makes what is missing, and ends with
   the pages that have no data file yet. Those are the work.
2. **Look at all new pages** in `small/` for what kind they are: a case, a rules page, or something else. Note where a new chapter or a new
   book starts. **Another book needs its own name:** see “More than one book”. Read the rules pages first, because they explain the
   symbols and the legend of a whole chapter.
3. **Start each data file** with the corners, rows and columns of every grid:
   `{ "photo": "8110", "kind": "case", "grids": [{ "corners": [[x,y],…4], "rows": 9, "columns": 9 }] }`. Corners are pixels of the
   picture in `small/`, the middle of the thick outer line, clockwise from the top left. If a corner is cut away, give the corner that
   the full rectangle would have.
4. **Measure:** `node scripts/book/measure.mjs 8110` writes `out/8110-0.jpg`, straightened and with “row,column” in every square, and prints the
   areas and gray squares it found. If the drawn lines don’t fit, correct the corners, rows or columns first.
5. **Write out the page** in the format below. The printed areas are a draft; the picture decides. Enlarge a part of `pages/` whenever a word
   or an object isn’t certain. Never guess.
6. **Check:** `node scripts/book/check.mjs 8110`. `FIX` lines must go. `look again` lines are differences from the photo: look again, then correct the
   file or keep it and say why in `notes`.
7. **Make the boards:** `node scripts/book/boards.mjs`. It writes `boards.json` only when every page is without slips, and tests that the app’s import takes all.
8. **Compare by eye:** `node scripts/book/compare.mjs 8110 8111 …` puts each finished board beside its photo, six to a sheet. Go through **every** board. This
   step found mistakes that no check had: a floor that should block people, and marks hidden under a carpet.
9. **Hand over:** tell the owner to open Boards, Import, and choose `test-pages/book/boards.json`. New boards are added, and the ones that are there and
   unchanged are left alone. For boards that differ the app asks once for all of them: “Use the file’s” takes the corrected pages, and marks
   made on the old ones move to earlier attempts. “Keep both” would make copies.
10. Update the table under “Done so far”.

**Working in parallel:** about 9 to 13 pages for one helper is a good size. Give each its own page numbers and its own folder in `out/`, this document, and one finished
data file as an example. Helpers write only their data files, send nothing anywhere and never solve a case. One session does steps 7 to 10 for all.

**Commands on many pages** take one to two seconds a page. Run them in three or four parts at once with the page numbers divided. `compare.mjs` names each sheet after
the first page on it, so parts don't overwrite each other.

**What made the first batch of Volume 1 quick** (22 photos in one session, without helpers):

- Look at all pages in `small/` first and note the corners of every grid while looking. Then write all starting files with one script and measure them together.
- Put the straightened pictures from `out/` two to a sheet (about 1640 pixels wide). With “row,column” in each square, objects can be read off directly.
- Write the data files with a throwaway script that takes short lines, such as `table 1,3 4,5+5,5` (`+` joins the squares of one object), and fills in names and
  `canBeOccupied`. Keep that script outside the repo, because it holds the book's words.
- **Read every clue beside the fold again, enlarged from the original HEIC.** A hidden word can turn a clue around, and no check finds it. Signs: part of a letter
  at the edge, or a line that isn't centered like the others. If the word can't be told for certain, use `[?]`; if part of it shows and only one word
  fits, write it, say so in `notes` and ask the owner to look in the book.

**The second batch of Volume 1** (30 photos) went the same way. What helped more:

- One text file for all pages, one short line for each room list, object kind, window and person, and a script that turns it into data files. Let that script also report two standing
  objects on one square and a number of people that isn't the shorter side of the grid.
- Cut the strip beside the fold out of every original HEIC at once, four strips to a sheet, and read all those clues in one go.
- When a clue speaks of glasses, give **everybody** on that page a `look` with `glasses`, also `none`. Without it the app may draw glasses on somebody at random.
- When a clue speaks of the back or front of a car, compare which way it faces. The app's cars and buses face right, and `*` (`flipped`) turns them. In Volume 3 they face both ways.

The scripts of that batch are kept in `test-pages/book/batch/` (git-ignored, because `cases.txt` holds the book's words). Page numbers, corners and folders in them are
written for photos 8220 to 8249, so copy and change them for the next batch. In order:

| Script | What it does |
| --- | --- |
| `start.mjs` | Starting files from one line a page: photo, rows, columns, four corners. It overwrites data files, so never run it on finished pages |
| `sheet.mjs <folder>` | After `measure.mjs`: the straightened pictures, two to a sheet |
| `fold.py <folder>` | The strips beside the fold, from the HEICs. It needs the x of the fold on each small picture. Run it with the Python in `venv` |
| `cases.txt` | The pages as short lines. `f` flavor, `m` map, `r` rooms, `o` objects, `w` windows, `p` person, `v` victim, `g` general clue, `s` special rule, `l` legend, `n` note |
| `write.mjs <folder>` | `cases.txt` in that folder into data files. It keeps the corners and works out the page numbers (case n is on pages 2n + 6 and 2n + 7) |

**The third batch of Volume 1** (30 photos) used changed copies of these scripts, kept in `test-pages/book/batch-3/`. Start from those next time:

- `start.mjs` reads the corners from `corners.txt` and only updates the corners of a page that is already written out.
- `write.mjs` also knows more objects, `d` lines for doors and `V` for a victim whose card has other words than usual, and it reports a map of the wrong size.
- What the book prints is copied even when it looks like a slip, with a line in `notes`.
- `boards.mjs` gives every board a new `createdAt` and `updatedAt`, so two versions of `boards.json` always differ there. Leave those out when comparing them.

**What the check says about Volume 1, and what was behind it:**

- “N lines differ from the small copy” was the pale copy every time, on six pages, once with 41 lines. The thick lines on the straightened board were clear.
- “The board (less sure)” with dozens of lines, all “open in the file”, came from a blurry photo (8234) whose small copy wasn't found. The areas of `measure.mjs` are useless
  then; read the map from the picture.
- One square “gray, but nothing blocks” near the bottom was a finger on the copy.
- The measured areas can join rooms that are apart (8237, 8246), so compare the draft map with the picture before using it.

**Choices made in this batch, to repeat:**

- A thing without a drawing that no clue mentions gets the closest type and the book's word as its name (a barrel for the punching bag), and a line in `notes`. If a later clue
  depends on it, add a real object.
- Tables of every kind (chess, casino, workbench) are `table`, and screens of every kind are `television`, because the clues call them table and TV.
- The Chief's yellow notes go into `specialRules` when they state a fact, such as how many rows or columns stay empty.
- Boards aren't always square: people are as many as the shorter side. For a board with cut-away corners, work out the corners of the full rectangle from the height of the rows.
- A room that nobody is said to enter or not (water beside a terrace) is left open, with a line in `notes`.

## The data format

`transcriptSchema` in `src/model/transcript.ts` is the exact definition. Unknown fields are refused. Squares are `"row,column"`, counted from 1.

```json
{
  "photo": "0001", "kind": "case", "pages": [10, 11], "caseNumber": "7", "title": "The Invented Camp", "flavor": "The joke under the title",
  "grids": [{
    "name": "", "corners": [[100, 100], [600, 100], [600, 600], [100, 600]], "rows": 5, "columns": 5,
    "map": ["RCCC.", "RCCCC", "CCCCC", "CCRTT", "CCRTT"],
    "rooms": {
      "R": { "name": "River", "floor": "water" },
      "C": { "name": "Camp", "floor": "grass" },
      "T": { "name": "Tent", "type": "Royal", "floor": "plain" }
    },
    "otherFloors": [{ "floor": "sand", "squares": ["3,1"] }],
    "openings": [{ "kind": "door", "square": "4,4", "side": "top" }],
    "objects": [{ "type": "barrel", "name": "Barrel", "squares": ["2,2"], "canBeOccupied": false }],
    "squareMarks": [{ "mark": "fisher", "squares": ["3,4", "3,5"] }]
  }],
  "people": [
    { "name": "Ada", "clue": "Word for word.", "isVictim": false, "group": "Knight" },
    { "name": "Vera", "clue": "The victim.", "isVictim": true, "group": "" }
  ],
  "generalClues": ["There are 2 outlaws."], "specialRules": [], "legend": [], "notes": ["For whoever checks this page"]
}
```

- **kind:** `case`, `rules` or `other` (a story, a comic). The last two need no grids or people and make no board, but keep every photo accounted for.
- **map:** one letter for each room, `.` for cut away. A room printed in several pieces with one label has one letter. Two rooms with the same name have two
  letters. Keep the letters when correcting a page, because the player’s notes are tied to them.
- **rooms:** the name as printed, but not in capitals. `type` is the kind of area, when clues speak of kinds: `Royal` or `Noble` (crown), `Ship`, `Island`, `Hut`. Ships
  that people stand in are rooms with the floor `planks`, never objects. A “???” label is the name `???`.
- **floor:** an id from `src/model/floors.ts`, or `plain`. Take the closest one.
- **objects:** `type` is an id from `src/model/objectTypes.ts`, and `name` is the book’s word. `canBeOccupied` is always given: from the legend, or from the small copy, where
  gray is blocked. Things that lie on others (carpets) may share squares with them. A cat on the point where four squares meet covers those four.
  `"flipped": true` mirrors the drawing, for when a clue depends on which way something faces (“ahead of”). The app’s horse faces left.
- **squareMarks:** `hunter`, `fisher`, `toolmaker`, `gatherer`, `wolftamer`, `anubis`, `ra`. They belong to the framed square, not to the one the symbol sticks out to.
- **openings:** doors and windows on a line. The line has to be a wall or the outside.
- **people:** in the printed order, clues word for word. `group` is the word clues use for that kind of card, or empty. `look` only when a clue depends on how somebody
  looks, with parts from `src/model/portraits.ts`: `"look": { "beard": "full" }`.
- **victimless:** `true` for a family puzzle, where nobody was killed. How to find the culprit goes into `specialRules`. Without it, a page must have exactly one victim.
- **generalClues:** clues that aren’t on a card, counts and badges, each as its own text. A handwritten note only if it states a fact that helps.
- **specialRules:** rules for this case, what its symbols mean, and lists of names to find out.
- **[?]** stands for words that can’t be read. Such a board arrives as a draft with that place marked, and can be played after a look.
- **Never write down a solution**, not in `notes` either, even where a rules page shows one.

## When something doesn’t fit

- **An object that isn’t in the catalog:** use a close one only if a clue can’t tell the difference. Otherwise add it: a line in `objectTypes.ts`, an original drawing in
  `src/components/art/`, and the words clues use for it in `ALSO` in `clueWords.ts`. Never rename or remove an id. The new object has to be deployed before the boards are imported,
  or an older app shows them without its picture.
- **A new kind of marked square:** a flat object, and a line in `MARKS` in `transcript.ts`.
- **A new kind of rule:** write it as text in `specialRules`. If it needs something to mark that the app can’t, tell the owner. New features are planned in `SPEC.md` first.
- **A second photo of a page** (the first had a finger on it): correct the data file of the first photo, and give the new photo a file of kind `other` whose note says
  which page it belongs to. Two files with the same case number would be refused. For a few corrected boards, make a small file to import, so the owner’s
  “Use the file’s” touches only those: `node scripts/book/boards.mjs 8146 8148`, copy `boards.json` to another name, then run it again without numbers.
- **An object that bends** needs art per square (`stretch: shape`). The check says so.

## More than one book

**Volume 1** needs `"book": "Murdoku Volume 1"` in every data file, rules pages too, because `book.json` names Volume 2. Its rules are in 8197 and 8198: chairs, carpets and beds
can be occupied; tables, TVs, plants, shelves and boxes can't. New objects are explained on the page of the case (“cannot be occupied”). Windows are `openings`,
on the outer line or between two squares. Little pictures that explain a word (corner, south of) go into `specialRules`; advice on solving goes into `notes`.

Volume 1’s small copies never show gray, so “blocked, but not gray” from the check means nothing there. On pale copies the check can miss the thick lines too: compare
those walls by eye.

**Volume 3** needs `"book": "Murdoku Volume 3"` in every data file. Its rules are in 8352 to 8355. What is different:

- Case n is on pages 2n + 10 and 2n + 11. A round stamp names the place; it goes into `notes`.
- Rooms are called areas. Beds, chairs, carpets, puddles, cars, boats and trucks can be occupied; tables, shelves, trees, shrubs, plants, trash cans and boulders can't.
- New objects are explained on postage stamps under the board: a small green square means it can be occupied, a red one that it can't, one for each part of a large object.
- The small copy shows gray again, but it is pale. A shadow on the page makes whole rows look gray to the check, so compare by eye.
- With several grids, each has one person per row and one per column, unless the case says otherwise, and anybody can be on any grid.
  Cases 8, 11, 17, 20, 36, 39, 43, 51, 54, 56, 75, 78, 79 and 80 have two to six grids, some only 2 by 2. Case 20 has fewer people, by its own rule. In case 51 only one
  of four small grids counts, and case 45 has more suspects than places, so the warnings about the number of people are expected there.
- A red and a blue shipping container are two objects (`redcontainer`, `bluecontainer`), because clues tell them apart by color. Another color would need its own.
- A truck is a `jeep` named Truck, always drawn in one color. Its front is on the right; `*` after the object in `cases.txt` turns it around. Where
  clues need the colors (case 33), a rule in our own words says which truck stands where.
- A float is two objects, `float` (rear, can be occupied) and `floatfront`, because only half of it can be occupied.
- Cases 79 and 80 take two spreads each. The first spread is a data file of kind `other`; the second one holds the case, with all four pages in `pages`.
- Clues that say “on a carpet” mean the object. In such a case no area gets the floor `carpet`, or the board shows more carpets than the page.
- A jet is two objects, `jetrear` and `jetfront`. An object of one square can't show which way it points, so its data has `rotation` (0, 90, 180 or 270).
  In `boards.txt` that is `@90` after the object. The race cars of case 79 are turned the same way, in the direction of the race.
- `eiffeltower` has `arch` in the catalog: squares under its middle can stay free.
- Where clues tell cars apart by color there are `bluecar` and `whitecar`; `car` is red. Plates are objects of their own on top of the table.
- A thick line inside one area, with the same area on both sides, goes into `innerWalls` (an `i` line: `i 5,6 top 5,7 top`). The map can't hold it, and the
  only sign from the check is “open in the file” against the small copy. Case 79 has one.
- **Cases 6 to 40:** the scripts are in `test-pages/book/batch-5/`: `corners.txt` (a line per grid), `start.mjs`, `cases.txt` and `write.mjs`. For cases 35 and 43 to 80 see `batch-6/` below.
  In `cases.txt`, `G` starts another grid, `F` gives squares another floor, and `Name~Type` gives a room its type. The table `T` in `write.mjs` lists the objects.
  `write.mjs` uses `protect.mjs`, which refuses to replace finished pages without `--force`, and then saves the old ones first. `rules.mjs` is done; don't run it again.
- **Cases 35 and 43 to 80:** in `test-pages/book/batch-6/`, `people.txt` (words and people) and `boards.txt` (maps and objects) go through `finish.mjs` (floors and
  corrections) into `cases.txt`, and `write.mjs` makes the data files. Correct a page in `finish.mjs` or `boards.txt`, then run from the top folder
  `node test-pages/book/batch-6/finish.mjs` and `node test-pages/book/batch-6/write.mjs test-pages/book/batch-6 --force`.
- **Cases 41 and 42:** `test-pages/book/batch-7/`, where `cases.txt` is written by hand. **For the next pages copy this folder**: it is the simplest, and its `write.mjs` knows all objects so far.
- **Look at the walls with `overlay.py`** (same folder, Python from `venv`): it draws the walls of the data files in red over the straightened photos, as `out/o0.jpg` and on.
  Together with the small copy it found the two mistakes that the check only hinted at.

**Lessons from Volume 3** (80 boards in one day, without helpers):

1. **List the missing objects first.** Look at every page and its stamps before writing data, then add all new objects in one go. They have to be live before the import, so
   each batch with new ones costs a push and a wait. Try the closest object first; the last two cases needed none.
2. **Look at the walls three ways:** the check, the red lines of `overlay.py` and the small copy. The check alone gives so many harmless lines on curved pages that two real
   mistakes (cases 70 and 79) were easy to miss among them. “Differs from the small copy” deserves a look every time; “less sure” seldom means anything.
3. **Ask of every clue what it needs from the drawing:** a color, a front or a back, seats, glasses or caps. Then check that the app's drawing shows it. If it can't, turn the
   object, add a type, or write a rule in our own words, and tell the owner about the rule.
4. **A floor must not look like an object in a clue** (carpet, water, path).
5. **Open the boards with new drawings in the app once.** The comparison sheets don't show floor patterns, portraits or how names cover things.
6. **Compare the new `boards.json` with the last one** (`batch-6/same.mjs`, after copying the old file to `out/old-boards.json`). All older boards must be unchanged.
7. **Check the case numbers for gaps** before saying that a book is complete. Three pages had no photo at first.
8. **The trial import:** start Vite from this folder on 5174 and open it by address, because `preview_start` by name may serve another copy of the project.

`book.json` names the book of every page that doesn't say otherwise. Pages of another book get `"book": "Murdoku Volume 3"` in their data
file, spelled the same on each. So one `boards.json` holds all books. Look at the cover, the page headings or the case numbers to tell which
book the photos are from, and ask the owner if that isn't clear.

Never change the name of a book after its boards were imported: the ids would change, and every board would come twice. For the same reason
two photos may not have the same number. If a new `IMG_8110` is another photo, rename it first, such as `IMG_V3-8110`.

## The online puzzles

The 45 puzzles of [murdoku.com/play](https://murdoku.com/play) came as the owner’s own screenshots, not photos. They are the book `Murdoku Online`, with ids
`W01` to `W45` in place of photo numbers. The case number is the number in the owner’s file names, which follow the site’s order. Keep both as they are, because
the boards’ ids are made from them. If the site gets more puzzles, number them on from 46, even if its order changes.

Use this section instead of steps 1 to 6 for screenshots. Steps 7 to 10 are the same.

**How screenshots differ from photos of the book:**

| | Photos | Screenshots |
| --- | --- | --- |
| Shape | Tilted and curved; corners set by hand | Straight; the outer line is found by its color, so no corners to set and nothing to straighten |
| Walls | The small copy, or by eye | Measured from the thickness of the lines. 34 of the 45 maps came out right without a change |
| What blocks | Gray on the small copy (Volume 2), rules pages (Volume 1) | Blocked squares are printed darker on the board itself. There is no small copy and no rules page |
| Hidden words | Under the fold or a finger | Under a tooltip, or a room label that hadn’t faded in |
| Text | Read again, enlarged | Sharp; one look is enough |
| Difficulty | Not in the data files so far | Known from the site’s order, and saved in `difficulty` |

**What gets in the way, and what to do:**

- **Trees, cars, buses, wagons and room labels are drawn over the thick lines.** Nearly every wall difference that `write.mjs` reports is one of these. Look at the picture before changing
  a map. Where a whole row of trees hides a wall (W43), the color of the floor on both sides tells the rooms apart; `hue.mjs` measures it.
- **Squares are blue where the site highlights them**, because the pointer was on a clue. They then look neither dark nor like their floor, so the reports on them mean nothing.
- **A board that was still fading in** has paler colors, and some of its labels are missing or faint.
- **What a tooltip or a missing label hides** can be read on the puzzle’s own page on the site. Give the page 7 to 15 seconds before taking a picture; after 4 it is sometimes empty.
  Only look at the pages as a player does, and leave the site’s data files alone.
- The site’s drawings face other ways than the app’s (beds, for example). That matters only when a clue speaks of a front or a back.
- The only object the catalog lacked was a water puddle (now `waterpuddle`). A second floor inside one room, such as water or stone, is an `F` line.
- Before writing data, look for every object that a clue names and the catalog lacks. A new one has to be deployed before the import, so it is best found early.

**The scripts** are in `test-pages/book/online/` (git-ignored, because the `cases` files hold the puzzles’ words). Run the first three from `test-pages/book`:

| Script | What it does |
| --- | --- |
| `setup.mjs <folder>` | The screenshots into `pages/` and `small/`, and the outer line of each board into `edges.txt` |
| `start.mjs` | Data files that don’t exist yet, the measured areas (`areas.json`), and one sheet a puzzle in `out/online/`: the clues beside the board, with “row,column” in every square |
| `zoom.mjs <id> x y width height scale` | One part of a screenshot, enlarged |
| `cases-1.txt` to `cases-5.txt` | The puzzles as short lines, as in `batch/cases.txt`. An `m` line is needed only where the measured areas are wrong. **Correct a puzzle here, not in `data/`** |
| `write.mjs` | Those lines into data files, always all of them. It reports differences in walls and dark squares, unknown objects, two objects on a square and a wrong number of people |
| `hue.mjs` | Squares whose color fits another room better. Most have an object or a highlight on them |

**For another set, start from the second set’s scripts:** see “For a third set” below.

**An import file with only the new boards** saves the owner questions about boards changed in the app since. Run `boards.mjs` with the new ids, copy `boards.json` to another name, and run it
again without ids. For this batch that is `boards-online.json`.

**Commands:** `npm test`, the build and the format check can run at the same time, in about 20 seconds.

### The second set, and the printables

25 more puzzles from the site are `W46` to `W70` (the owner’s file number + 45), in the same book. The 8 printables of [murdoku.com/print](https://murdoku.com/print) are the book
`Murdoku Printables`, `P01` to `P08`, case numbers 1 to 8. Scripts and `cases-1.txt` to `cases-3.txt` for all 33 are in `test-pages/book/online-2/`; the corners of the printables come from
`prints/start.py`. The import file with only these is `boards-new.json`.

- **More kinds of lines** in this copy of `write.mjs`: `D` difficulty, `d` doors and windows (`door 5,3 left; window 2,1 left`), `s` special rule, `X` no victim, a `*` behind a square for a
  mirrored object, and looks as the third part of a person (`beard=full,glasses=none`). Give every person the part a clue asks about, or the app’s chosen portraits mislead.
- **Large boards (16×16) with doors** have to be read by eye: the measured areas leak through the doors. So do cut-away edges, the board drawn in the dark, and the family pages.
- **Printables have a legend.** What it says goes before the usual rule for what blocks. Family pages have jokes in speech bubbles, which aren’t clues.
- **A printed hint is left out**, because the app never gives hints. A note in the data file says that there was one.
- **A puzzle can be missing on the official site.** One came from the case page on murdoku.fans instead, and its note says so. That site also shows room names that a screenshot lacks. It has
  advertisements that look like download buttons; never press them.
- Two of the site’s puzzles are one board with other names. Both are kept.
- The catalog lacked only crumbs (now `crumbs`).
- **The sheets from `compare.mjs` show no floor patterns**, so compare every floor with the picture separately. Six were wrong in this set, and nothing else reported them.
- **The app’s own portraits are drawn at random.** For a clue about beards, caps or glasses, everybody in the case needs that part in `look`, also as `none`.
- **Check the words once more by script** after writing: every clue, map and list of squares against the first reading. It takes seconds.
- **Try the import once** in the local app (`npm run dev`, Boards, Import) and open the boards that have something new. In the built-in browser, give the file input a `File` made
  from `/test-pages/book/boards-new.json`, which the dev server hands out.

**What the reports mean.** `write.mjs` and `check.mjs` still print many lines when all is well. In this set every one was one of these:

| Report | Harmless when |
| --- | --- |
| `open` line that looks thick | An object is drawn over it (a table, shelf, bed, car or puddle), or two objects touch |
| `WALL` line that looks thin | There is a door in it, a room label or tree covers it, or the board is 16×16, where thick lines are only 3 to 5 pixels |
| `light` blocked square | The object fills the square, or it is a printable: those aren’t darker where blocked |
| `dark … EMPTY` | The floor has a pattern, or a label’s shadow falls on it |
| Everything on one board | It is drawn in the dark, or it is a family page with gray lines |

**For a third set** (screenshots or printables):

1. Copy the folder `online-2` to `online-3`, delete the `cases` files, `areas.json`, `edges.txt` and `lisbon-board.jpg` in the copy, and change `online-2` to `online-3` inside the scripts.
   Never run the scripts of a finished set again except `write.mjs`: `setup.mjs` overwrites `edges.txt`, where two boards were corrected by hand, and the pictures in `pages/`.
2. `setup.mjs`: which files it takes (now all but `puzzle` and `suspects`; it must leave out both finished sets), the number added to the file number (now 45), and the part of
   the picture searched for the board (x from 625 to 1695). Look at `titles.png` to see that every file got the right id.
3. `start.mjs`: `size` for boards that aren’t 9×9, as rows and columns. It leaves data files alone that exist. A size corrected later must be changed in the data file too.
4. `write.mjs`: the numbers of the `cases` files, and the ids, which allow only `P01` to `P09` now. It needs the data file from `start.mjs`, for the corners.
5. For printables, `prints/start.py` has the corners in pixels of the original, found by eye. Run it with the Python in `venv`, from `test-pages/book`. Then `measure.mjs` works as for photos.
6. Run `setup.mjs`, `start.mjs` and `zoom.mjs` from `test-pages/book`, and everything in `scripts/book/` from the top folder.
7. Divide `compare.mjs` into parts of 12 pages and run them at once: 33 boards take well under a minute.

## Done so far

| Photos | Book | Cases | State |
| --- | --- | --- | --- |
| 8110–8194 | Volume 2 | 1–80, complete | 80 boards made and each compared with its photo, 2026-12-24 |
| 8195, 8196 | Volume 2 | 35 and 37 again | Second photos, 2026-12-24. They gave the words a finger had hidden in 8146 and 8148, so no board is a draft now |
| 8197–8218 | Volume 1 | 1–20 | 20 boards made and each compared with its photo, 2026-12-24. 8197 and 8198 are rules pages. |
| 8220–8249 | Volume 1 | 21–50 | 30 boards made and each compared with its photo, 2026-12-24. There is no photo 8219. Imported by the owner the same day. |
| 8250 | Volume 1 | 8 again | Second photo, 2026-12-24. It confirmed the word the fold had hidden in 8206; the board didn’t change |
| 8251–8280 | Volume 1 | 51–80, complete | 30 boards made and each compared with its photo, 2026-12-24. Imported by the owner the same day. |
| 8352–8361 | Volume 3 | 1–5 | 5 boards made and each compared with its photo, 2026-12-28. 8352 to 8355 are rules pages, 8356 is a first photo of case 1 with a finger on it. Imported by the owner the same day |
| 8362–8398 | Volume 3 | 6–34, 36–40 | 34 boards made and each compared with its photo, 2026-12-28. 8390 is a second photo of case 32. There are no photos 8377 and 8393, and none of case 35, which came later as 8441. Imported by the owner the same day |
| 8401–8441 | Volume 3 | 35, 43–80 | 39 boards made and each compared with its photo, 2026-12-28. 8441 is case 35. 8437 and 8439 are the first spreads of cases 79 and 80. Imported by the owner the same day, with cases 1 to 40 |
| 8442, 8443 | Volume 3 | 41, 42, complete | 2 boards made and each compared with its photo, 2026-12-28. No new objects. Imported by the owner the same day |
| W01–W45 | Online | 1–45 | 45 boards made and each compared with its screenshot, 2026-12-24. The app with the water puddle went live with this batch. Imported by the owner |
| W46–W70 | Online | 46–70 | 25 boards made and each compared with its screenshot, 2026-12-24. Imported by the owner |
| P01–P08 | Printables | 1–8 | 8 boards made and each compared with its page, 2026-12-24. The app with crumbs went live with this batch. Imported by the owner |
