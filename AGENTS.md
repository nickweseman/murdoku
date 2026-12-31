# AGENTS.md

Murdoku Board: a web app for building and hand-marking Murdoku boards from the puzzle books,
used on a phone and a computer. React + Vite front end on Cloudflare Pages, with Pages
Functions, D1 (puzzles and attempts) and R2 (pictures), publicly accessible without Cloudflare Access (as of 2026-12-31).

Read `SPEC.md` before starting work. It is the only spec: put changes there, and leave out the private
address and names because the repo is public. One phase at a time; stop at each phase's "Done when" for
the owner's sign-off, except where Status says otherwise. `CLAUDE.md` is the single line `@AGENTS.md`. The owner's conventions for all projects
are in `AGENTS-global.md`, one folder above this repo and not committed; read that too.

## Status (as of 2026-12-31)

Phases 0 to 8 and the visual polish are closed, each approved by the owner. The photographed book pages ("Change 5" in `SPEC.md`) are built and
wait for the owner's look: photo import was corrected against 85 real spreads, and all 80 cases of Volume 1, all 80 of Volume 2, all 80 of Volume 3, 70 online puzzles and the 8 printables are ready-made boards in one import file. Two players ("Change 4" in `SPEC.md`) is built and
published; the owner hasn’t tried it yet. Details and reasons are in `docs/HISTORY.md`.

| Phase | What | Approved | Commits |
| --- | --- | --- | --- |
| 0 | Project, data model, sign-in, live site | 2026-12-23 | `7912577`, `53e9997`, `ac534c9` |
| 1 | Builder core | 2026-12-23 | `c80962a` |
| 2, 3, 3b | Full builder, library, play mode, lists and tries | 2026-12-23 | `c32a7f8` to `7460b6d` |
| 4 | Export and restore, sync, offline | 2026-12-23 | `32a77f0`, `4f8c2e8`, `de1ad68`, `b08ad13` |
| 5 | Page photos: lining up, tracing, crops | 2026-12-24 | `aabeca2`, `27b5512`, `0170926` |
| 6A | Gemini route, questions, measuring walls | 2026-12-24 | `2d172d8` |
| 6B, 6C | Reading a page onto the board, looking it over | 2026-12-24 | `3c769f7` |
| 7 | Settings, clue words, print, help, envelopes, sound | 2026-12-24 | `1d177b3` |
| 8 | Several grids ("Change 2" in `SPEC.md`) | 2026-12-24 | `ae94dff`, `c5ef7a6` |
| – | Second audit list, all its fixes | 2026-12-24 | `71fc3ce`, `c5ef7a6`, `26c2af0` |
| – | Visual polish ("Change 3" in `SPEC.md`) | 2026-12-24 | `5b4664f` |
| – | Two players ("Change 4" in `SPEC.md`) | Plan only, 2026-12-24 | `51e2074` |
| – | Book pages ("Change 5" in `SPEC.md`) | Asked for 2026-12-24, not signed off | – |
| – | A photo finds the board that is there ("Change 6" in `SPEC.md`) | 2026-12-24 | `39c3707` |
| – | Interface polish pass ("Change 7" in `SPEC.md`) | Plan approved 2026-12-25; built, awaiting sign-off | – |
| – | Requests after playing ("Change 8" in `SPEC.md`) | Asked for 2026-12-28; live, awaiting sign-off | `ce04b88` |
| – | Checking the puzzle ("Change 9" in `SPEC.md`) | Asked for 2026-12-28; live, awaiting sign-off | `749475c` to `22b3742` |
| – | Print and Check ("Change 10" in `SPEC.md`) | Asked for 2026-12-30; live, awaiting sign-off | `10a6a7f`, `c64a831`, `5928f53` |
| – | Per-letter style on a square (`SPEC.md` Approved decisions) | Approved 2026-12-30; live, awaiting sign-off | `609eac9` |
| – | Public access (Cloudflare Access removed) | Requested 2026-12-31; live | – |

- The approvals of 6B, 6C and 7, and of Phase 8, the audit fixes, the polish and Change 6, didn't say what was tried or on which device.
- The bug fixes after the full review (`8edcf95`) are live; the owner hasn't commented on them separately.
- Check against murdoku.com (2026-12-24, owner’s request): 84 objects, 16 floors, portrait parts and clue words added. It is live with Phase 8; the sign-off didn't name it.
- `npm test` 493/493. In Phase 8, 8A is the screens, names and shading; 8B is lining up, printed
  headings, eight pages, library and print ("Phase 8 record" in `docs/HISTORY.md`). Still open from its
  "Done when": entering a real Volume 3 case with several grids by hand or by photo. The 14 there are came in as ready-made boards.
- The 40 fixes from the owner’s second audit list (2026-12-24) are in: eight came with Phase 8 (numbers 4,
  5, 9, 16, 19, 20, 25, 33), the rest are in "Second bug fix record" in `docs/HISTORY.md`.
- The last four items of that list (answers after Undo, enlarged clue, board polish, library) are fixed too: "Third bug fix record" in
  `docs/HISTORY.md`.
- The visual polish ("Change 3" in `SPEC.md`) is recorded under "Visual polish record" in `docs/HISTORY.md`.
- Three small layout fixes after the polish: "Layout fixes after the polish" in `docs/HISTORY.md`. The owner hasn't looked at them yet.
- Eight bugs found in a review on 2026-12-25 are fixed, four of them from Change 7: "Fourth bug fix record" in `docs/HISTORY.md`. The owner hasn't looked at them yet.
- Eighteen bugs found in a second review on 2026-12-25 are fixed with regression tests: "Fifth bug fix record" in `docs/HISTORY.md`. The owner hasn't looked at them yet.
- Volume 3 is complete (2026-12-28): 80 boards, all imported by the owner. With them came 56 objects and boards from 2 squares a side: "Volume 3 record" in `docs/HISTORY.md`.
- The live build is the last commit pushed to `master`; no migration came after `0002`. Push to `master` runs pending remote D1 migrations before building the app (`scripts/build.mjs`).

## Where work picks up next

**Public access (2026-12-31):** The `Murdoku Board` Cloudflare Access application was deleted and the Access JWT check was removed from `functions/api/_middleware.ts` (keeping `X-Requested-With` on non-GET/HEAD requests, and leaving `server/access.ts` + `tests/access.test.ts` intact for easy rollback). The custom domain and `/api/*` are now open without login.
**Per-letter style on a square** (`609eac9`) is live and awaiting the owner’s look on Edge, phone/iPad, and paper (tap any possible letter with nobody selected to toggle Bold, Italic, Underline, Small/Normal/Large, or Color, or Reset to default); see “Per-letter style record” in `docs/HISTORY.md`.
**Change 10 (print and Check)** is live, last code commit `5928f53`, and nothing of it is unfinished. The owner said on 2026-12-30 that the print copies look great, but hasn’t
signed it off. Still theirs to try: The Estate printed from the iPhone (how many pages, anything cut), Windmills on the Canal on paper (the sail at the far left reaches into
the margin), and the new Check setting. Records, and how to print all boards again after a change to the layout: “Change 10 record” in `docs/HISTORY.md`.
**Change 8 (requests after playing)** is live, and waits for the owner’s look in Edge, on the phone and on paper; see “Change 8 record” in `docs/HISTORY.md`.
**Change 9 (Check)** is live too and waits for the same (at **100%** person-sentence coverage: 3376/3376 read across all 318/318 boards, **0** impossible, **0** loose/`many`, **316** boards proven unique at 10s and **318/318** at 60s — **0** remaining unsolved; `checkClues` averages **2.5 ms** / worst **56 ms** across all 318 boards; `The Bayou`, `The Spa Resort`, and `The Golf Course` transcripts fixed and the owner re-imported `boards.json` on 2026-12-29 [103 updated, 215 unchanged], so all 318 boards in the live library match the verified set; `The Subway` verified via git-ignored `.clue-check-overrides.json`; crown-rule victim exception removed per Volume 2 p. 12). How it works, how to test it without answers, and what to improve: `docs/CLUE-CHECK.md`. If the owner reports a clue that is wrongly called wrong, start in `clueCheck.ts`.

**Change 7 (interface polish pass)** is built and pushed to `master`, ready for the owner’s look on desktop (Edge) and phone, in light and dark modes; see “Interface polish pass record” in `docs/HISTORY.md`.

**The next batch:** begin at “Starting a new batch” in `docs/BOOK-PAGES.md`. Nothing from earlier batches is unfinished; the next ids are `W71` and `P09`,
and the three books are complete.

**More book pages:** the owner copies photos to `test-pages/book-photos` and says something like “do the next 80 pages”. Follow `docs/BOOK-PAGES.md` from step 1;
it covers the photos, the data format, the checks, the import file and more than one book. Volumes 1 to 3 are complete; the last photo used is 8443. For screenshots start at “The online puzzles” in that file instead. After new pages, the owner imports `test-pages/book/boards.json` in the app, or the file with only the new boards.

**Nothing is waiting to be imported.** The owner has all 318 verified boards in the app (re-imported `boards.json` on 2026-12-29: 103 updated, 215 unchanged).

The first 45 online puzzles are written out too (“The online puzzles” in `docs/BOOK-PAGES.md`), alone in `test-pages/book/boards-online.json`. The next 25 and the 8 printables are
alone in `boards-new.json`; one of them needs the object `crumbs`, which was published with them on 2026-12-24.

`boards-volume-3.json` has the 80 boards of Volume 3 and `boards.json` all 318. Importing them again is harmless: boards that are there are recognized.

**Print on the iPhone:** still to be tried by the owner. Grid, clues and room lines should share one page, with nothing cut.

Waiting: the owner’s look at two players on the phone and the computer ("Two players record" in `docs/HISTORY.md`). New work starts with a plan in `SPEC.md` and the owner's approval.

**Small open ends, none urgent:**

- **Print, seen but left alone:** Twin Islands, The Prison Ship, Uncharted Islands, Smugglers' Cove and The Maelstrom have rooms with the same name (“???” in four of them), so
  their printed note lines look alike. A clue of Swimming with the Fishes says “entirelyinside”; the owner can correct it in the app. The book data has it too.
- **Compare the larger Gemini models** (`gemini-4-hydrogen`, `gemini-3.8-flash`) with `gemini-3.5-flash-lite`, the default. Two or three
  requests each, once the free limit has reset. Use `ask2.mjs` and `score.mjs` in `test-pages/tools`.
- **Signing in as the second player:** the Access policy still allows only the owner’s email. Another email has to be added there by the owner.
- **Never seen working by Claude:** two players on the live site, a real phone, Edge for Phase 7, reading a page on the live site, a photo taken by hand, a real printer, sound
  by ear. If the owner reports trouble, start there.
- **Curved pages:** if lines drift in the middle of a page, add more points along the edges.
- **Limits to watch:** the size of the full export as pages add up, and live processing time (10 ms) with long real histories.

**What the current code assumes:**

- The small copy under a printed board (`worksheet.ts`) outranks the board and Gemini for walls, cut-away squares and who can stand where. Squares under a finger
  (`hidden`) count as unknown. It is only believed when it goes together with the board (`BELIEVED`).
- Two pieces of one room never share a wall. `nameRooms` relies on it, because models often take neighbors for one room.
- `transcript.ts` makes boards from written-out pages. Ids come from the book, the case number, the letters on the map and the names, so don't change how they are made.
- A board without a victim is allowed (family puzzles). Build then lists “The victim” as missing, which blocks nothing.
- `innerWalls` in a page’s data are walls inside one area; `rotation` turns an object of one square. An object type with `arch` may be drawn over squares it doesn't cover.
- Marked squares (tasks, glyphs) are flat objects that people can stand on. `rug` has one drawing for straight and bent carpets, because clues count them.
- An attempt’s `player` is left out for the first player, so older marks and files belong to them. Always read it with `playerOf`. New
  attempts for the same person must carry it along (`createAttempt`, `restart`).
- Boards, assets, settings and opened envelopes don’t depend on the player. The library’s progress, dates and marks do.
- Who is chosen is remembered per device (`murdoku player`). A tab that is already open doesn’t follow another tab’s choice.
- The names are the row `players` in D1’s `settings` table: a list of `{id, name}` in the order shown, which must include `player-1`. To
  rename someone or add a player, change that row; never change an id. The app reads it once each time it is opened.

- `currentGrid`, `commit` and `rememberedRooms` in `draft.ts` use the first grid when no id is given. `commitPuzzle`
  records a step anywhere in the puzzle.
- `reconcileRooms` follows each closed area of a room on its own, so joined areas stay joined. Blank areas
  that a change left alone stay blank.
- `Grid.origin` counts rows added at the top and columns at the left. Player marks must be stored relative
  to it, so resizing never moves them.
- An object type's `stretch` decides its drawing: `box` art is drawn to size, `shape` art per covered square
  (so it can bend), and the rest at one size.
- Marks, placements, margin labels and rule targets are keyed from `Grid.origin` (`markKey`, `gridSquare` in
  `play.ts`), so they can be negative. Never store a plain grid square in an attempt.
- A mark's owner is a person or a custom row. Only people can be placed.
- The open try is wherever the history is now; the others hold their own `at` and `tip`. `switchTry` saves
  the open one's place first.
- Undo covers everything in `board`. Notes, ticked clues, struck people, room codes and time are outside it.
- An attempt that was never touched isn't saved, not even its time. The one shown is the latest that isn't abandoned.
  Start over on a finished case shows a blank one until the page is reloaded; if nothing was marked, the finished one is back then.
- Placements of people who were deleted from the case stay stored, because undo can bring them back. Play mode works on
  `withoutAbsent` and saves through `changePresent`, so they hold no square and shade nothing.
- Marking skips squares that hold a person, because their marks are out of sight.
- A room's name takes a tap only while nobody is chosen or a rule is being written; otherwise the tap goes
  to the square under it.
- Custom objects and portrait pictures live outside the puzzle (`assets.ts`) and are looked up by id. Export
  files carry the ones their boards use. The full export carries every own object, and the pictures that boards or their undo
  steps mention.
- **Paper:** `PrintedCase` measures its text outside the window, so `.print-page` must never be `display: none` and its text styles must also apply on
  screen. `planPage` in `printLayout.ts` then picks letters and square size: 20 mm at most, and below 9 mm the note space
  shrinks (`SPACES`), then room lines and then clues move to the next page.
  It counts on upright paper as small as Letter and A4 both are (`PAPER`), and on margins of an inch on a touch device (`PHONE_PAPER`).
- Room names go to the bottom of a room (`place` in `labels.ts`), never into a single square when there is a wider part. A dragged name stays put.
- Drawings may reach past the grid on paper (`overflow: visible` on the printed board), or windmills are cut off. Letters of a room name never go below `MIN_FONT`
  in `labels.ts`; a longer name crosses the walls. Room lines on a page of their own are higher, so `roomsHeight` in `PrintSheet.tsx` clears `data-apart` before measuring.
- Without the strips for rows and columns, `PLAIN_SPACES` still keeps 8 mm, because the row and column numbers need it.
- A floor pattern with straight joints (`TEXTURES` in `BoardArt.tsx`) needs flaws such as cracks, or it looks like the game's grid lines.
- Faces aren't printed. `printedFacts` puts glasses, beard, cap, man or woman behind a name when a clue in the case needs it.
- With the setting `checkTells` on `verdict`, nothing on the screen may hint at which clue, row or column is wrong, not even a count.
- A floor on a square can carry how it varies: `grass~ds1` is a type, then tone, size and turn (`readFloor`). Never compare `Grid.floors` with a type
  directly. The usual look has no such ending, so older boards are unchanged. Never rename the letters.
- `Room.labelLook` (font, size) is optional. An app from before 2026-12-28 can't read a board that has it, until it is updated.
- `SquareMarks.colors` (optional per-owner hex color override) and `SquareMarks.styles` (optional per-owner `{ bold, italic, underline, size }` override) on a single square are stored in `BoardState.marks`, so they participate in undo/redo, tries, thumbnails, print, export, and sync. Removing or erasing an owner's mark on that square drops its color and style overrides; striking keeps them. Tapping a possible letter when nobody is selected opens `MarkStyleSheet`. An app from before 2026-12-29 can't read an attempt that has `colors`, and one from before 2026-12-30 can't read one that has `styles`, until updated.
- Letters on the board come from `fonts.ts`: two fonts of the app, the rest from the device. Marks are drawn in lowercase and placed people in
  capitals only on screen; the saved initial doesn't change. `placedLook` replaced the setting `placedAs`, so everybody starts with capitals.
- `clueCheck.ts` turns each clue sentence into a test of the placements. Wording it doesn't know must stay unread (`test` missing), never half read. After a
  change there, run `node scripts/clues/check-reading.mjs`: no case may be impossible, and every completely read one must have exactly one arrangement (`docs/CLUE-CHECK.md`).
- `crossLines` in `play.ts` puts X marks on the lines `shadedSquares` shades. The question of "Ask me" waits for the finger to be up (`afterRelease`).
- Printing with the browser's own command prints the same page as Print, through `PrintAnyway`. The dark colors are only for screens.
- Objects may overlap and cross walls. Nothing warns about it.
- **Reading a page:** `readPage.ts` makes pictures and asks, `pageReading.ts` decides what an answer may change, `assemble.ts` draws it,
  `review.ts` holds the open questions (`Puzzle.review`, synced). Walls come from measuring (`walls.ts`); Gemini's rooms only give names
  and break ties. Its "confidence" is worthless, so amber comes from our own checks.
- A reading job notes which undo step put each answer on the board (`placed`). An answer counts as used while that step is behind the
  board, so undo gives it back and redo uses it again. Older jobs have no steps and go by what is on the board.
- **Find by photo:** photos and the answer live only in `FindByPhoto.tsx` until “Use a photo anyway”. `importPhotos` in `App.tsx` stores the photos and the
  job before the new board is shown, because `useReading` loads the job only when the board’s id changes.
- A closed dialog can report `onClose` a second late when a long list is behind it. `Sheet`’s `onShut` comes at once; use it to stop work.
- A press on a dialog's scroll bar or empty space has the dialog as its target, just like the backdrop. Only `isOutside` tells them apart.
- `AddPages` doesn’t store photos. Whoever uses it calls `savePages`.
- Answers stay on the device as `reading <puzzleId>` in the `state` store until the board is deleted.
- `/api/read` always answers 200, because it sends spaces while waiting; a refusal is in `error.code` (`answerText`).
- `gridTitle` ("Grid 2" without a name) is for showing. Clue words use only a grid’s own name. Names with their location come from
  `roomTitle`, `roomLocation` and `whichGrid` in `grids.ts`, and stay short with one grid.
- `plainSegments` keeps the meaning of the printed word and changes only its text. Names in a clue are never rewritten.
- A printed heading names a grid once, in `addHeadings`, only when it has no name and there are several. Pages are made smaller only when
  together they pass `PAGES_LIMIT`. `MAX_PAGES` and `puzzleSchema` must allow the same number.
- `photoImport.ts` and the `photo_imports` table are unused.
- `defaultParts` in `portraits.ts` chooses from the first options only (`slice`). Add new options at the end and leave the slices alone, or
  everybody without a portrait gets another face.
- `tests/official.test.ts` lists what the official boards use, by our ids. A type in it can’t be renamed or removed.
- Settings are one record on the device, `murdoku settings`. For sizes and strengths 50 means as originally drawn (`factor`).
- The dark colors are in `index.css` twice, for the device's choice and the app's own. Change both. New colors go there as variables:
  `--bg`, `--surface` and `--surface-raised` are the three levels, `--on-accent` is text on brass.
- Rules in `index.css` win over Tailwind classes. A button without an outline is `button ghost`; `border-0` does nothing on a `.button`.
- `Mat` in `BoardArt.tsx` is the paper around a board, 22 pixels wide at any zoom. Its shadow is drawn with lines, because a blur over a
  whole board is slow on a phone. Print has no mat, gives `NameBox` no `defs` (so no shadow) and `Floor` `onPaper` (stronger grid lines).
- Which cases were opened (envelopes, opening animation) is remembered per device.

**Decided with the plan (owner, 2026-12-23):**

- Sofa and rug can be occupied by default; stove and lamp can't.
- About 60 objects for the first eight themes, and about five for each later theme.
- The samples on the official book page are enough to recreate the four book boards.

## Layout

- `src/model/`: the data model and board logic, with no DOM or React. `geometry.ts` (square and edge
  keys); `puzzle.ts`, `attempt.ts`, `photoImport.ts` (zod schemas, types, blank-record factories);
  `history.ts` (undo steps, shared by builder and attempts); `rooms.ts` (walls and rooms in step);
  `strokes.ts` (what a drag does); `library.ts` (find, copy, export, restore); `objectTypes.ts` (the palette's data, search,
  suggestions); `customObjects.ts` and `assets.ts` (own objects and pictures); `objects.ts` (placing, turning,
  stretching); `selection.ts` (several things at once); `labels.ts`; `people.ts` (pasting,
  initials, checklist); `play.ts` (marking, placing, shading, filling), `session.ts` (steps, labels, branches,
  tries, restart), `lists.ts`, `rules.ts`, `straighten.ts` (corners, projection, size guess), `tracing.ts` (page photos and where grids are on them), `initials.ts` (typing an initial), `reading.ts` (what Gemini is asked and what is taken from its answer), `walls.ts` (measuring printed walls), `pageReading.ts`, `assemble.ts` and `review.ts` (a page onto the board, and looking it over); `clueWords.ts` (terms, and names in clues); `clueCheck.ts` (whether placements fit the clues); `portraits.ts`; `grids.ts` (grids, and names with their location); `floors.ts`; `lineRows.ts` (a list of clues while it is edited); `players.ts` (who can play, and whose marks they are); `worksheet.ts` (the small printed copy); `printLayout.ts` (how a case is spread over paper); `fonts.ts` (letters to choose from); `transcript.ts` (book pages written out as data, and boards from them); `findCase.ts` (which board a page belongs to, by its names); `draft.ts` (the
  saved board and its history).
- `src/fonts/`: DM Sans and Fraunces (WOFF2, Latin, variable) with their licenses.
- `src/lib/`: `settings.ts` (choices kept on this device), `theme.ts`, `outside.ts` (whether a press was beside a box), `feedback.ts` (sound, vibration), `useHold.ts`, `envelopes.ts`, `readPage.ts` and `useReading.ts` (asking Gemini), `pages.ts` (page photos: shrinking, finding, straightening), `draftStore.ts` (IndexedDB; its header lists the stores), `useDraft.ts` (the open board and
  the library's actions), `useAttempt.ts` (the player's attempt and earlier ones), `useAssets.ts`, `sync.ts` (the sync itself), `syncStore.ts` (its side of the device storage), `syncApi.ts` (requests), `useSync.ts` (when it runs, tabs), `pictures.ts` (crop and shrink), `prefs.ts` (small choices), `players.ts` (names and who is chosen), `files.ts` (share or download), `health.ts` (server and
  sign-in status).
- `src/components/`: `Builder.tsx` (tools, options, shortcuts), `Board.tsx` (pointers and drawing for one
  grid), `useViewport.tsx` (pan and zoom), `BoardArt.tsx` (floors, walls, name boxes, thumbnails),
  `RoomMenu.tsx`, `GridTabs.tsx` (tabs, the All view, and the bar above each grid), `Palette.tsx`, `ObjectArt.tsx` and `art/` (original drawings), `CustomObjectForm.tsx`, `PicturePicker.tsx`, `Library.tsx`, `CaseDetails.tsx`, `PersonForm.tsx`,
  `SettingsSheet.tsx`, `HelpSheet.tsx`, `PrintSheet.tsx`, `FloorPicker.tsx`, `ColorField.tsx`, `ReadPage.tsx` (asking), `FindByPhoto.tsx` (finding a board by a photo, and the last resort), `ReviewBar.tsx` (looking over), `Photos.tsx` (adding pages, the Photos tab), `LineUp.tsx` (corners and size), `PageView.tsx` (a page to pan, zoom and set
  corners on), `PagePanel.tsx` (the page beside the clues), `Portrait.tsx`, `TextField.tsx` (saves when left),
  `play/` (`Player.tsx` holds the tools, panel and keyboard; `PlayBoard.tsx` the strokes and drawing; `ClueText.tsx` clues with words to point at;
  `BoardMarks.tsx` marks on a still board; one file per tab), `NewBoard.tsx`, `WhichCopy.tsx` (which of two copies to use), `Sheet.tsx` (every dialog), `PlayerPicker.tsx` (who is playing), `Icon.tsx`. `src/App.tsx` holds the header, notices and dialogs.
- `functions/api/`: Pages Functions. `_middleware.ts` checks sign-in before every route,
  `health.ts` is the status check, `[[path]].ts` is the 404 for unknown addresses. For sync: `changes.ts`,
  `records/[kind]/[id].ts`, `pictures/[id].ts`, and `sign-in.ts` (only sends the browser back to the app). `read.ts` passes questions to Gemini, `players.ts` tells the names.
- `server/`: code shared by Functions. `access.ts` verifies the Access token, `records.ts` holds the sync rules and
  SQL, `http.ts` the answers, `players.ts` the names of the players, `gemini.ts` the call to Google, `wire.ts` how records travel (also for the browser).
- `pwa/`: `service-worker.js` (keeps the app's files on the device), `plugin.ts` (fills it in at build time and puts the
  home-screen icon in the page). `src/lib/useUpdate.ts` registers it. `scripts/make-icons.mjs` draws the PNG icons.
- `migrations/`: D1 migrations, applied automatically before the app build during Cloudflare Pages `master` deploys by `scripts/build.mjs` (no manual migration step).
- `scripts/build.mjs`: build wrapper wired to `npm run build`; runs remote D1 migrations first when `CF_PAGES=1` and `CF_PAGES_BRANCH=master`, aborting the build if migration fails, then runs `npm run build:app`.
- `scripts/book/`: tools that turn photos of book pages into boards, explained in `docs/BOOK-PAGES.md`. `scripts/book/*.py` needs Pillow.
- `scripts/clues/check-reading.mjs`: finds misread clues by looking for arrangements that fit, explained in `docs/CLUE-CHECK.md`. It is a solver, so it never goes into the app.
- `docs/HISTORY.md`: records of closed phases. A phase that closes gets its record there and one line in Status.
- `tests/`: Vitest. `public/`: icon, manifest, `_headers`.
- `wrangler.jsonc`: D1 commands only. It has no `pages_build_output_dir` on purpose, so the bindings
  set in the Pages dashboard stay in charge.

## Rules (do not regress)

- A question to Gemini is sent once, and only the player can ask again: refused requests count toward the free limit too. A daily limit
  has the same code as the one per minute; only the message says "per day".
- Never put the list of object types in Gemini's answer format; Google refuses it. Ids are in the question and checked here.
- Finding a board by a photo goes by names, never by the case number alone, and never opens, changes or makes a board without a tap.
- Clue words are matched by name only. Only `clueCheck.ts` interprets clues, only when the player taps Check, and never to add a mark or to say where somebody belongs.
- The app never solves or hints, and compares with no stored answers. It adds a mark only through `crossLines`, when the player chose that in Settings. No field may hold a solution; the
  schemas reject unknown fields, so keep them strict.
- The players’ names are never in the repo, not even in tests or commit messages. Choosing a player is no protection; Access is.
- Shading is worked out on screen and never saved.
- Change walls and rooms only through `rooms.ts`, so the two stay in step. The outer border is always a
  wall and is not stored.
- A stroke changes nothing until release; the preview is `applyStroke` on the current grid. Model edits
  return the same grid object when nothing changed, which is how empty undo steps are avoided.
- History only grows. Going back moves `current`; never delete steps, because the path left behind must
  stay reopenable. Labels are stored apart from steps. Notes stay outside `board`, so a jump can't
  change them.
- Notes and rules point to people and rooms by id. Keep ids through renames and wall edits, and don't
  drop entries whose person or room is missing.
- If this device's storage can't be opened, nothing is saved. A board that can't be read is kept and
  counted, never overwritten.
- Before another board is opened, `saver.settled()` must succeed, or the open one could be lost.
- Leave the old `current` record in the `drafts` store alone: it is the backup of the pre-library board.
- Every change by the player is saved through `writing` in `draftStore.ts`, which marks it as waiting to sync. A board
  or attempt on screen is saved with the `View` it was loaded with; a `StaleError` means storage has a newer one, so
  load that. Never save around this, or a synced change can be overwritten.
- Sync never overwrites something that is waiting here. What changed on both sides becomes a question.
- Every tab has its own list of questions. An answer checks the stored entry first (`isStale`), because another tab may have
  answered. What a question depends on must be stored before the cursor moves on (`contested`), or a restart loses it.
- Time played goes through `keepTime` with the attempt's id. The timer reports late, when another attempt may be open.
- Two boards can be on one page, so ids inside an SVG carry the board's own prefix. Memos that use objects also depend on
  the assets, which load after the board.
- Every file in `/assets/` that the service worker keeps must be named in the page, or it refuses to install. `pwa/plugin.ts` adds
  the fonts to the page and stops the build when a file is missing.
- Fonts come from the app itself, never from another site.
- Selections on the board stay blue (`#2f6fb3`). Amber there means lit by a clue or needs checking, and brass would look the same.
- Animations go inside `prefers-reduced-motion: no-preference`. The app's own switch turns them off in one rule in `index.css`; pseudo-elements
  are listed there one by one, because `:is()` can't hold them.
- The service worker must never answer `/api/` or `/cdn-cgi/` (signing in happens there), never keep a redirected
  answer, and never take over without the player's tap.
- An edge is stored once: `h:r:c` is the top of square r,c and `v:r:c` is its left.
- Placements are keyed by person, so placing someone again moves them.
- Requests that change something need the header `X-Requested-With: XMLHttpRequest`, or the middleware refuses them.
- Deleting a board sends `since`, how far the device has looked, and the server refuses while newer marks exist. Only an
  answered question leaves it out.
- A synced change is accepted only on the revision it was made from. Keep every statement of a change in one
  `db.batch`, each checking `push_id`.
- Every `/api` route sits behind `functions/api/_middleware.ts`. Missing Access settings keep the API
  closed. `ACCESS_DEV_BYPASS` works only on localhost; never set it in Cloudflare.
- Free-plan Functions get 10 ms of processing: do picture work in the browser.
- The Gemini key is only ever an encrypted Cloudflare secret.
- No official art, puzzles or test pages in the repo (`test-pages/` is git-ignored).
- Public repo: write "the custom domain", and no names, emails or Access team name.

## Working rules

- Run tests, build and format check before calling work done, and update this file in the same commit.
- Push to `master` = full deploy, including remote D1 migrations (`scripts/build.mjs` runs migrations first on `CF_PAGES=1` && `CF_PAGES_BRANCH=master`, then typecheck and `vite build`; a failed migration aborts the deploy). No manual migration step remains. Report the 7-character build number after each push; the page footer shows it. Rollback: roll back to an earlier Cloudflare Pages deployment (or `git revert` + push to `master`), and see "Bringing back an older database" for D1 Time Travel rollback.
- iPhone and computer are both targets (SPEC overrides the usual iPad default). Emulation is not a
  real-device check.
- A migration that has run remotely is never edited; add a new one.

## Environment

- **Book pages** (`test-pages/book-photos`, `test-pages/book`, git-ignored): photos, data files and the import file. `test-pages/book/ask.mjs` runs the real photo import on written-out
  pages and scores it (`node --env-file=.env test-pages/book/ask.mjs 8116`); each new question counts toward the free limit.
- **Test pages** (`test-pages/`, git-ignored, only on the computer that made them): the 12 free printables in `pdf` and `pages`, reference
  answers in `truth.mjs`, Gemini's answers in `answers`. In `tools`: `ask2.mjs` asks, `score.mjs` scores, `walls.mjs` measures
  walls, `photo.mjs <out> <pages…>` makes board files to import, each clean and like a tilted, shaded photo.
- The Gemini key is `GEMINI_API_KEY` in the git-ignored `.env` and a secret in Cloudflare (Production).
- The merged branch `claude/audit-bugfixes-db80aa` and its worktree in `.claude/worktrees/` can be removed. Everything in it is on `master`.
- The working copy is `C:\dev\murdoku`. `preview_start` by name can read the `launch.json` of the folder the session was opened in, so check that
  the page comes from this copy; otherwise start Vite here on 5174.
- After a rebuild the local site can still show the old build, because of the service worker. Unregister it, clear the caches and reload.
- Node.js 26 at `C:\Program Files\nodejs`. If `node` is missing in an open shell: Git Bash
  `export PATH="/c/Program Files/nodejs:$PATH"`; PowerShell `$env:Path = "C:\Program Files\nodejs;$env:Path"`.
  The laptop got Node on 2026-12-23. It has no `gh` and no Wrangler login.
- Python 3.14 is installed for the user and on the PATH (winget, 2026-12-24). A shell or app that was open before then doesn't find it.
- Stopping `npm run dev:cf` can leave a `workerd` process holding port 8788. If the port is busy, stop
  that process.
- `npm run dev:cf` serves `dist/` on http://localhost:8788 with local D1 and R2 (`.wrangler/state`);
  run `npm run db:local` once first, and `npm run build` after changes.
- For screen work, `npm run dev` alone is enough (http://localhost:5174). `/api/health` then answers 500
  unless `npm run dev:cf` is also running; that is expected.
- Built-in browser: take a screenshot before the first click by coordinates. To imitate touch, dispatch
  `PointerEvent`s with `pointerType: 'touch'` and replace `setPointerCapture` with an empty function
  first, because it rejects made-up pointer ids.
- A new hostname looked up before its DNS record exists stays "not found" on the home router for up to
  30 minutes. Create the record first, or test over cellular.

### Bringing back an older database

Rehearsed once on a temporary database ("Phase 4D record" in `docs/HISTORY.md`). Look up the bookmark with `wrangler d1 time-travel info
murdoku --timestamp=<time>`, restore to it, then run `UPDATE sync_state SET epoch = lower(hex(randomblob(8)))`, or devices won't
notice. They compare everything again and may ask questions.

### Cloudflare setup

Created 2026-12-23 through the Cloudflare connector (free plan). Names and settings:

- D1 database `murdoku`; its id is in `wrangler.jsonc`. `0001_initial.sql` and `0002_sync.sql` are applied and
  recorded in `d1_migrations`. Pending migrations apply automatically during Cloudflare Pages `master` builds
  via `scripts/build.mjs` before the app is built; a migration failure fails the build so code never deploys
  ahead of schema.
- R2 bucket `murdoku-photos`, no public access.
- Pages project `murdoku`, Git integration: production branch `master`, build command
  `npm run build` (`scripts/build.mjs` → remote D1 migrations first on `master`, then `npm run build:app`),
  output `dist`, preview deployments off, fail closed. Production bindings: `DB`,
  `PHOTOS`. Production variables: `ACCESS_TEAM_DOMAIN` (team host name, no `https://`) and
  `ACCESS_AUD` (audience tags, separated by commas). Production secrets: `GEMINI_API_KEY`,
  `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Preview has none of these, so a preview could
  never reach real data. The build log's warning about an invalid Wrangler file is expected.
- One Access app, "Murdoku Board": self-hosted, path blank, owner-only policy, One-time PIN only,
  1-month session, no bypasses. It covers the custom domain, the project's `pages.dev` address and
  `*.` that address.

## Decided: do not raise again

- PC hosting or a tunnel — rejected 2026-12-23 — the spec requires Cloudflare only.
- Solver and hints — rejected 2026-12-23 — the player does it all. (Automatic X marks became a setting, and Check came with Change 9, both 2026-12-28.)
- Claude connector (MCP server) — rejected 2026-12-23 — photo import happens inside the app.

