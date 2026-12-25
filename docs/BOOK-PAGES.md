# Book pages to ready-made boards

How photos of book pages become boards that can be played right away. Written for a new session that is told something like
**“Do the next 80 pages that I copied to `test-pages/book-photos`.”** Everything needed is here; read `AGENTS.md` too.

The boards are ordinary boards. They go through the app’s own **Import**, are saved on the device and sync into the D1 database, so
there is no second format and no separate catalog. A board’s id comes from its book and case number, so importing a page again finds the
board that is already there and never makes a double.

## Where things are

Everything about real pages is in `test-pages/`, which git ignores. **No photo, clue, title or board of the book may get into the repo**,
not in tests, documents or commit messages either.

| Path | What |
| --- | --- |
| `test-pages/book-photos/` | The photos as they came, `IMG_8110.HEIC` and so on. Never changed |
| `test-pages/book/book.json` | The name of the book, as it should be shown |
| `test-pages/book/pages/`, `small/` | The photos as JPEG, 2400 and 1500 pixels on the longest side |
| `test-pages/book/data/8110.json` | One page written out. **This is the source**; boards are made from it |
| `test-pages/book/boards.json` | All boards in one file, to import. Made again at any time |
| `test-pages/book/out/` | Pictures for checking. Can be deleted |
| `scripts/book/` | The tools, and `src/model/transcript.ts` the data format and the conversion |

`data/` exists only on this computer and in its OneDrive. It is the result of the work, so never delete it.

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
- When a clue speaks of the back or front of a car, compare which way it faces. The app's cars face right, like those in the book so far.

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
- **squareMarks:** `hunter`, `fisher`, `toolmaker`, `gatherer`, `wolftamer`, `anubis`, `ra`. They belong to the framed square, not to the one the symbol sticks out to.
- **openings:** doors and windows on a line. The line has to be a wall or the outside.
- **people:** in the printed order, clues word for word. `group` is the word clues use for that kind of card, or empty. `look` only when a clue depends on how somebody
  looks, with parts from `src/model/portraits.ts`: `"look": { "beard": "full" }`.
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

`book.json` names the book of every page that doesn't say otherwise. Pages of another book get `"book": "Murdoku Volume 3"` in their data
file, spelled the same on each. So one `boards.json` holds all books. Look at the cover, the page headings or the case numbers to tell which
book the photos are from, and ask the owner if that isn't clear.

Never change the name of a book after its boards were imported: the ids would change, and every board would come twice. For the same reason
two photos may not have the same number. If a new `IMG_8110` is another photo, rename it first, such as `IMG_V3-8110`.

## Done so far

| Photos | Book | Cases | State |
| --- | --- | --- | --- |
| 8110–8194 | Volume 2 | 1–80, complete | 80 boards made and each compared with its photo, 2026-12-24 |
| 8195, 8196 | Volume 2 | 35 and 37 again | Second photos, 2026-12-24. They gave the words a finger had hidden in 8146 and 8148, so no board is a draft now |
| 8197–8218 | Volume 1 | 1–20 | 20 boards made and each compared with its photo, 2026-12-24. 8197 and 8198 are rules pages. |
| 8220–8249 | Volume 1 | 21–50 | 30 boards made and each compared with its photo, 2026-12-24. There is no photo 8219. Imported by the owner the same day. |
| 8250 | Volume 1 | 8 again | Second photo, 2026-12-24. It confirmed the word the fold had hidden in 8206; the board didn’t change |
| 8251–8280 | Volume 1 | 51–80, complete | 30 boards made and each compared with its photo, 2026-12-24. Imported by the owner the same day. |
