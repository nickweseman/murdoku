# History

Records of closed phases, newest first: what was built, why, what was checked and what wasn't. The current state, rules and layout
are in `AGENTS.md`. Read this only when a reason or an old decision matters. Test counts here are from their own time.

### What the owner said at each sign-off

- **Phase 1 (2026-12-23):** confirmed build `c80962a` on their phone; everything works. No check in Edge was reported.
- **Phases 2, 3 and 3b (2026-12-23):** approved together, without saying which devices were tried.
- **Phase 4 (2026-12-23):** approved, without saying which devices or steps were tried. The live database then held 3 boards, each uploaded
  once, and no marks: a change or marks going between real devices had not been seen there.
- **Phase 5 (2026-12-24):** yes, a real page lined up on the phone and the computer. The size guess, HEIC files and a photo syncing
  between devices weren't mentioned.
- **Phase 6A (2026-12-24):** approved; it had nothing visible.
- **Phases 6B, 6C and 7 (2026-12-24):** approved together, shortly after build `1d177b3` went live, without saying what was tried.
- **Phase 8, the second audit list and the visual polish (2026-12-24):** approved together, shortly after build `5b4664f` went live, without
  saying what was tried.

### Per-letter style record (2026-12-30)

**Commit:** `609eac9`.

- **What was built:** Extended the per-letter color sheet (`MarkColorSheet` → `MarkStyleSheet` in `src/components/play/Player.tsx`) so tapping any possible letter while nobody is selected also lets the player toggle **Bold**, **Italic**, **Underline**, and **Size** (`Small` / `Normal` / `Large`) alongside the existing per-letter color picker, with **Reset to default** clearing both style and color in one undo step.
- **Data model & logic:** Added optional `SquareMarks.styles` (`markStyleSchema` in `src/model/attempt.ts`) and `setMarkStyle` in `src/model/play.ts`. Lives in `BoardState.marks` so undo/redo, tries, thumbnails, print, export, and sync handle it automatically. Striking/restoring preserves styles; removing or erasing an owner's mark drops both color and style overrides.
- **Rendering:** `Marks` in `src/components/play/PlayBoard.tsx` renders bold weight (`800`/`900`), `fontStyle="italic"`, size scaling (`0.78×` small, `1.28×` large), and an SVG `<line>` underline with a white halo beneath the letter (drawn before `<text>` so descenders stay clean across Edge, Safari, and print). `BoardMarks` inherits this for thumbnails and print.
- **Help:** Added a "Style a letter" entry under Marking in `src/components/HelpSheet.tsx`.
- **How it was checked:** `npm test` (493/493 passed, including new unit tests in `tests/play.test.ts`), `npm run typecheck` (app + functions), `npm run build`, Prettier formatting check, and live UI verification in built-in Chromium against `localhost:5179` (toggling all styles + color, inspecting SVG `<text>` and `<line>` elements, and resetting to default).
- **Not checked:** Microsoft Edge on Windows, real phone/iPad Safari, and printed paper.

### Change 10 record: print and Check (2026-12-30)

What was asked for is "Change 10" in `SPEC.md`. Nothing saved has changed, so no board has to be imported again.

- **Print** measures the text outside the window in six ways (11, 10 and 9 pt, two or three columns), and `planPage` in `printLayout.ts` gives the
  grids what is left. `.print-page` is therefore no longer `display: none` on the screen. The page is always upright.
- **Carpets:** the data was right. A rug had one drawing for boxes and another for bent shapes; the first is gone, and the other follows the edge with a line.
- **Faces:** 12 cases mention glasses, beards, caps and the like, so `printedFacts` says in words what a clue asks for.
- **Check:** the setting `checkTells`, with `checkVerdict` in `clueCheck.ts`. A shared row or column counts as wrong there; no book case allows one.

**How it was checked:** tests, typecheck and build. All 318 boards were laid out in Chromium: with everything switched on, 314 take one page. The Zoo, The CEO's Office and
Solitary Confinement (16×16) have their room lines on a second page, and Chunnel Vision (two 12×12) its clues and room lines. Real PDFs of nine cases from headless Edge had the
expected number of pages. In the built-in Chromium, dark, computer size: The Estate in Play, Check with "Only right or wrong", and the Print dialog.

**Second round, the same day:** the owner asked for strips where rows and columns run on, an inch more below the grid, and paper beside each person. `SPACES` in
`printLayout.ts` holds the wanted sizes and smaller ones for tight cases; lines for rooms can stand beside the grids. Laid out again in Chromium: 310 of 318 boards take one page and
266 have the full strips. A 9×9 board has squares of about 12 mm, where the first round had about 16. Now on a second page: the clues of Chunnel Vision and five 16×16 cases,
and the room lines of Area 51 and The Movie Studio. PDFs of five cases from headless Edge were looked at.

**Third round, the same day:** the owner liked the copies. A line between people, and a checkbox for the strips; the one for rooms was there already. With both off, squares
average about 16 mm instead of 13, and 312 of 318 boards take one page. Tile and Small tiles got cracks and chips, because their joints looked like grid lines.

**All 318 boards printed, the same day** (`c64a831` was live; the fixes are `5928f53`): every board went to PDF through headless Edge, 326 pages, and each page was looked at and measured.
Three things were fixed: drawings that reach past the grid were cut off (windmills, the Eiffel Tower), one room name in The Ski Resort printed at 2.7 points
(`MIN_FONT` in `labels.ts`, also on screen), and room lines on a page of their own (Area 51, the online Movie Studio) are now 18 mm high. A comparison of all pages
before and after showed no other visible change. With both note spaces off the boards were only measured: 6 need a second page.

**To repeat it** after a change to the layout (about two minutes; the temporary page isn't kept):

1. In the git-ignored `test-pages`, make a page for Vite that loads `src/index.css`, waits for the fonts, fetches `test-pages/book/boards.json` and renders one `PrintSheet` per
   board, with `break-after: page` on `.print-page` when printing. Give every board its own React root and yield between boards. Switching one root in a loop hits React's limit
   on nested updates, and every board then silently reports the first layout.
2. Print it with headless Edge (`--print-to-pdf`, `--virtual-time-budget=60000`), four runs of 80 boards at once, each with its own `--user-data-dir`.
3. Expect 326 pages with everything switched on. A second page have Chunnel Vision, The Mystery Islands, The CEO's Office, The Golf Course, The Zoo and Solitary Confinement
   (clues), and Area 51 and the online Movie Studio (room lines).
4. Draw the pages with `pdfjs-dist` and `@napi-rs/canvas` from `test-pages/tools`, eight to a sheet, and look at them all. Comparing pixels with an earlier run also reports
   water and grass that look the same.

**Not checked:** a real iPhone, and the final version on paper and in the owner's Edge. The live site wasn't opened after the pushes; Cloudflare reported each deploy as successful.

### Change 9 record: checking the puzzle (2026-12-28)

What was asked for is "Change 9" in `SPEC.md`. Nothing new is saved. `checkBasics` is in `play.ts`, the clues are in `clueCheck.ts`.

- A sentence becomes a test only when all of its words are understood. A test answers yes, no, "waiting" (somebody isn't placed) or "unclear".
- **How the reading was checked:** without answers to compare with, a script (`scripts/clues/check-reading.mjs`, explained in `docs/CLUE-CHECK.md`) looked for arrangements in which all clues that were read are
  true, in all 318 boards. A case with none has a misread clue. That found four mistakes, all fixed. Now 63 cases are read completely and each has exactly one arrangement.
  In the other cases no contradiction was found; for 14 the search ran out of time. About three quarters of the sentences about people are read.
- **Royal areas:** three cases of Volume 2 had several arrangements until nobles were kept in areas with a crown and villagers out. With that each has one, and
  none of the 17 boards with such areas has a contradiction. One case prints the rule.
  Each part was then left out in turn: cases 1, 2 and 5 need the part about nobles, and case 5 also the part about villagers. No case shows whether it holds for a
  victim who is a noble or a villager (cases 1, 8, 10, 11 and 14), so there the rule is listed as not checked instead of broken.
- **Not read:** roles that aren't on the board (outlaws, tasks), clues about what another person did, "it", and rules in free text.

**Not checked:** the owner’s Edge and a real phone. Wordings that only appear in cases that aren't read completely are less certain.

### Change 8 record: requests after playing (2026-12-28)

What was asked for is "Change 8" in `SPEC.md`. No migration; `Room.labelLook` is new and optional, and a varied floor is still one text.

- **X on furniture:** the setting "Allow X on objects" is gone, because it is always allowed. Squares can also choose furniture, for "X them".
- **Print:** a 9×9 board is 203 mm wide on Letter instead of about 122. `phoneBoardHeight`, the tighter text and the half pages are gone.
- **Marks:** the usual size of possible letters is smaller, and struck ones are still faded.
- **Clues tab:** progress and Mark complete at the top, then the case note and room notes. Each card shows that person’s note under the clue.
- "Finished" is now called "Complete" where the player reads it. The stored status is still `finished`.

**How it was checked:** 415/415 tests, typecheck, build, format. PDFs of all 318 boards on Letter in headless Edge: with one grid, 25 take one
page and 278 take two; with several, two to five. In the built-in Chromium at computer size, dark: X on furniture, Ask me with Yes and No, On with one
undo, holding to place, notes, Mark complete, a varied floor, a room name in another font, Settings. At phone size only the Play screen.

**Not checked:** the owner’s Edge, a real iPhone, real paper, light mode, iPhone fonts, and syncing a varied board between devices.

### Print check record (2026-12-28)

The owner asked for examples to be printed and checked for the computer and the iPhone.

- **Groups were missing on paper.** 21 boards have clues about knights, guards and so on, but print didn't say who is one. A person's group
  and traits now stand behind the name (`printedFacts`).
- **One or two people alone on a second page.** At 10 mm margins 26 of the 238 boards ran over a Letter page. From nine people on, the board
  is at most 122 mm high instead of 135 and the text is 10 pt instead of 11. Every board with up to 13 people and one grid now fits.
- **16×16 boards** need two pages anyway: the board now fills the first, and all clues are on the second. The train case with four grids
  keeps its clues together on the third page.
- `@page` sets margins of 10 mm, so they don't depend on the device where the browser follows it.
- **The phone often printed two pages** (owner, 2026-12-28). The likely cause is wide margins of Safari's own: at 0.75 inch 76 boards ran over
  before these fixes, at 10 mm 26. The first fixes (`e07cd36`) were the same for every device. After them, on a device used by touch,
  `phoneBoardHeight` estimates the height of the clues and gives the board what is left of a Letter page inside margins of an inch, between
  90 and 135 mm. Pairs of small boards and boards without clues are smaller there too. The computer's page doesn't change.

**How it was checked:** the printed height of all 238 boards in headless Edge on Letter (10 mm, 0.5 and 0.75 inch) and A4 (10 mm); PDFs of
hard cases; the Print dialog at 390×844 in dark mode, in color, black and white, and without clues. As a phone, also at an inch: every board
with one grid and up to 13 people fits one page. The six 16×16 boards take two pages and the train case three, on purpose.

**Not checked:** a real iPhone (that its margins are the cause is a guess, and Safari lays out pages by itself), a real printer, and a marked board.

### Interface polish pass record (2026-12-25)

"Change 7" in `SPEC.md`, plan approved 2026-12-25 before code changes. No saved data, sync, print output or game rules changed.

**What changed for the player**

- *Form controls:* custom-styled dropdowns (`appearance: none`, `::picker-icon { display: none }`, single custom chevron via `--chevron` in both light and dark themes, true vertical centering via padding); tactile brass pill switches (`role="switch"`) for Settings booleans; custom range sliders with midpoint tick and tabular value readouts.
- *Dialogs and Settings:* sticky dialog headers (`.sheet-header`) with a bottom divider while scrolling; grouped Settings sections in raised cards (`.settings-card`) with hairline dividers and uppercase section headings; duplicate Settings and Help buttons hidden in the Boards toolbar on desktop (`narrow-only`), kept on phones.
- *Headers:* pill-shaped player picker and subtle vertical group dividers on desktop, plus a visible `Boards` label beside its icon; tighter phone header spacing (preserving 44px touch targets) and a dropdown chevron on the compact phone player badge.
- *Workspaces:* 2-line clamped object labels in the Build palette (`.palette-label`), uppercase section micro-headers, wider sidebars at `>= 72rem`, docked 4-column action bar (`.clue-actions`) on selected Play clue cards, and subtle depth/hover polish on the owner strip and Play tabs.
- *Board framing:* frosted status pill (`backdrop-filter: blur(8px)`) and 52px bottom fit clearance on narrow viewports in `useViewport.tsx` so the fitted board mat sits clear of the status pill and zoom buttons.

**Checks:** 388/388 Vitest tests, typecheck, production build, Prettier format check. Visual verification in the built-in Chromium at `1440×900` and `390×844` in light and dark modes (Build, Play, Boards, Settings scrolled and unscrolled).

**Not checked:** Edge on Windows, a real iPhone/Safari, or a real printer.

### Phase 8 record: several grids, and the check against murdoku.com (2026-12-24)

Live since build `c5ef7a6`, signed off 2026-12-24. The plan, with its two changes to saved data, is "Change 2" in `SPEC.md`; the owner approved it
before any code was written. Commits: `ae94dff` (Phase 8 and the murdoku.com check), `71fc3ce` (32 audit fixes), `c5ef7a6` (their merge), `c7e4681`
(the list for the next round).

**How it went**

- Three Claude sessions worked at the same time: Phase 8 and the check against murdoku.com in this folder, the audit fixes in a worktree. The
  owner wanted one commit for the first two, and one push for everything.
- The merge had two small conflicts, in the imports of `PrintSheet.tsx` and the Status in `AGENTS.md`.

**What changed for the player**

- *8A, screens:* a bar with its name above every grid; All or one grid on a computer; `[` and `]`; both tries side by side show the same grid.
- *8A, names:* "Hallway (Paddock)" where a name isn't unique; Notes, Lists and room choices grouped by location; "Placed · Paddock"; a filter by
  printed heading; a grid's own name is a clue word.
- *8A, shading:* rows, columns, both or neither run across all grids.
- *8B:* a name field in Line up; the printed heading fills an empty name; eight pages instead of four; "2 grids" on library cards; names in
  print, and two small grids on one page.
- *From the audit list:* 4 grid names on a computer, 5 pinned clues, 9 "Only one person" without a person, 16 swiping the tabs, 19 the
  room window, 20 highlights while a rule is written, 25 plain directions, 33 rules about a removed row, column or square.
- *Check against murdoku.com:* 84 objects, 16 floors, portrait parts, clue words and room suggestions. What was compared is under "What stands
  on their boards" in `SPEC.md`.

**Decisions**

- Clues for one location and a location per person weren't added to the saved data: `group` is enough until a real page shows otherwise.
- In a narrow space All stacks the grids. The first version hid all but one, while All still looked chosen.
- With several grids in view, only the active one has zoom buttons, and small ones, because they covered squares.
- The question about rooms sends only the page of its own board. The others send all pages, made smaller above `PAGES_LIMIT`.
- Plain directions are worked out from the printed words (`plainSegments`), so the help still explains the printed one.

**Found on the way:** an effect returned the result of `scrollIntoView`, which is a promise in newer browsers, and the app went blank. Neither the
tests nor the types catch that: keep effects in braces.

**Checks:** 343 tests, typecheck, build, format check. In the built-in browser: made-up cases with 2, 3 and 6 grids, six at phone width; eight large
pages read with a stand-in for Gemini (largest request 8.2 MB); one real Gemini question, which showed that Google takes the new answer
format; print styles shown on screen. After the merge, with the local server and database: older boards opened and synced, a new board synced,
the server refused to delete one with newer marks, and a normal deletion went through. Cloudflare reported a successful deploy.

**Not checked:** a real Volume 3 page, so no printed heading has been read; a real phone; a real printer; the live site after signing in; on screen
fixes 19 and 20.

### Layout fixes after the polish (2026-12-24)

Three small ones from an inspection the owner passed on. All in `index.css`.

- *Lists to choose from* (`select.field`) have a fixed height. The report saw their text at the top of the box; the built-in browser
  (Chromium 156) had it in the middle before and after, so this is a precaution.
- *Clues as a list:* a placed person's line keeps room for the check mark, which covered the note dot.
- *Tools on a computer:* an empty row of options no longer takes up a gap. With the guides off as well, the second line under the tools
  is gone. It can't be done with `.tool-row + .tool-secondary`: those two are always neighbors, so the line would never show.

Left alone, as optional in the report: on a phone in Play a long title is cut off early, and the footer's message covers the
lower edge of the mat.

**Checks:** 347 tests, typecheck, build, format check. In the built-in browser at 1280 × 850, dark, and the list of clues also at 390 × 844.
**Not checked:** Edge, a real phone, the light colors.

### Visual polish record (2026-12-24)

"Change 3" in `SPEC.md`, which the owner approved together with the two fonts before any of it was built.

**Decisions**

- Brass is only for the app's own controls. On the board amber already has a meaning, so selections stay blue; people lit by a clue
  got a dashed outline, because their amber ring looked like the brass one of whoever is chosen.
- The mat's shadow is made of wide, faint lines instead of a filter, for speed on a phone.
- On a phone the footer's message takes two lines beside the zoom buttons instead of being cut off or running under them.
- `Walls`, `Floor` and `NameBox` are shared with print, so what paper needs is passed to them.

**Found on the way**

- The service worker refuses to install when a file in `/assets/` isn't named in the page, which the new fonts weren't. The build now adds
  them and stops if one is missing.
- The rule for the Animations setting never reached pseudo-elements, such as the background of a dialog.
- The floors of the printed page faded in, so a printer could have caught them pale. Nothing on that page moves now.

**Checks:** 347 tests, typecheck, build, format check. The contrast of the new colors was calculated. In the built-in browser (Chromium), with
made-up cases, over light and dark and widths 375, 390, 1024 and 1440: Build, Play with cards and with the list, the library with sealed and
open envelopes, Settings, Help, and the print styles shown on screen while the device was dark. Not every page was seen in every combination.

**Not checked:** a real phone, Safari, Edge, a real printer, the installed app offline with the new fonts (only that the page and the service
worker list them), and the device's setting for less motion (the app's own switch was tried).

### Third bug fix record (2026-12-24)

The last four items of the second audit list.

- *Answers after Undo:* the job now keeps the undo step that put each answer on the board, instead of guessing from what the board
  holds. A page with only a title or a legend counts as used, and Undo makes answers usable again when a board was drawn before. A
  grid name that the player cleared stays cleared when the grid is wiped by hand and drawn again; after Undo it is named again,
  because then it never had the name.
- *Enlarged clue:* words with an explanation show it, inside the box. Names of rooms and people aren't underlined there, because the
  board they would light up is covered.
- *Board:* the note dot follows the size of the room names; the builder's grips move outside the line numbers; the X and the eraser
  show where they work, blocking objects and placed people included.
- *Library:* closing it while an envelope opens leaves the case sealed. The check asks the dialog itself, because Chromium can send its
  `close` event 300 ms late. Thumbnails wait for the latest stroke.

**Checks:** four new tests for the first item. The rest was tried in the built-in browser (Chromium) at computer size.

### Second bug fix record (2026-12-24)

A second audit of Phases 1 to 7 listed 40 items. These are 32 of them; the other 8 (grid names and tabs, pinned clues, clue words,
rule targets, and parts of the player) were done apart from this.

**What changed for the player**

- *Syncing:* a board isn't deleted while another device has newer marks on it, or marks that can't be read: that is a question
  now. A new record that can't be read stays in the notice. A board deleted in another tab doesn't come back. One damaged
  picture no longer holds up the rest.
- *Reading a page:* questions about the whole case show up (`[?]` in a rule, no victim); an unknown object asks whether it can be
  occupied; parts that arrive after the board was resized land in the right squares; nothing more is sent after a fatal error.
- *Building:* nothing can be dropped or moved onto a cut-away square, and stretching stops there; "Guides" also hides the drawing
  guides; sizes are rows × columns everywhere; an empty new clue closes when it is left; a pasted clue may start on the next line.
- *Playing:* Shift counts from the moment of pressing; "Labels only" hides paths without labels.
- *Printing:* always light; black and white keeps water, grass and other floors; line numbers, portraits and X on objects follow
  the settings; the browser's own Print gives the same page.
- *Other:* sound comes back after a call and is right at low volume; the sign-in notice goes away once syncing works; a case out
  of its envelope stays in play mode after a reload.

**Decisions**

- Deleting needed no migration: `attempts.change` was already there. Older versions of the app don't send `since` and work as before.
- The full export keeps the pictures that undo steps mention, because it restores undo too, and every own object.
- A crop's picture address is released when it is replaced or closed, not when it loads: the preview is still showing it.

**Checks:** Vitest (32 of the new tests fail on the old code), typecheck, build, format check. In the built-in Chromium: both kinds
of print through emulated print styles, moving and dropping onto a cut-away square, the guides, the new clue box, Shift,
"Labels only" and an envelope.

**Not checked:** a real phone, a real printer, sound by ear, the live site, two real devices, reading a page with Gemini, and on
screen the portrait crop, the hold menu and the sign-in notice.

### Phase 7 record (2026-12-24)

Commit `1d177b3`.

- **7A, settings:** one record on the device, `murdoku settings` (`settings.ts`); nonsense in it is ignored. Sizes and strengths run
  from 0 to 100, and 50 draws things as before (`factor`). The theme and the animation switch are attributes on `<html>`
  (`theme.ts`); the dark colors are in `index.css` twice, so change both.
- **Clue words** (`clueWords.ts`): plain name matching, longest name first; people only with a capital letter. A word lights up
  rooms, objects, people, numbered lines, corners, doors, windows and water. Names of rooms keep their compass words.
- **Holding** (`useHold.ts`): a person to strike them off, a clue on a touch screen for large text.
- **7B:** `PrintSheet.tsx` puts the page in `document.body`, visible only to the printer. `HelpSheet.tsx` is original text.
- **7C:** pictures in the library show the marks of the attempt a board opens with (`listMarks`). Sounds are made in the browser
  (`feedback.ts`). Envelopes and the opening animation remember on each device which cases were opened (`envelopes.ts`).
- **Choices:** the Symbols tool is off by default, as the spec says. "Accept board" also marks a board as finished building. An
  envelope is only for a finished board that was never played. An X that is on an object stays stored, but shows only
  while X on objects is allowed.
- **Checks:** Vitest, typecheck, build, format. In the built-in Chromium at 1280×800 and an emulated 375×812: clue words by mouse and
  touch, both holds, sizes, theme, letters, list, numbers, X on objects, timer, envelope, both openings, thumbnails, finishing, help,
  and the print page shown on screen in color and black and white. Both parity tables were gone through row by row.
- **Not checked:** a real phone, Edge, sound by ear, real vibration, and a page from a real printer.

### Phase 6 plan and record (2026-12-24)

Commits: `2d172d8` 6A, `3c769f7` 6B and 6C.

Approved by the owner on 2026-12-24. Approval covers pushing each step, the 12 free color printables in `test-pages/`, and sending
them to Gemini. The key is a Cloudflare secret (Production) and is in the git-ignored `.env` for local work. The owner
also approved cropping portraits from the page automatically.

- **6A, built:** the route, the questions and answers, measuring walls, and a comparison on test pages. Nothing visible.
- **6B, built:** answers become rooms, walls, doors, windows, floors, objects, people, portraits and clues, as one undo step. The
  box says so first when something is drawn. A printed legend overrides occupancy. Unknown objects become custom objects
  cropped from the page.
- **6C, built:** amber outlines, "Next uncertain item" (key N), "Looks right", "Accept board", Play locked until then, and messages
  for limits, no connection and failed reads. What is left to review is `Puzzle.review`, so it syncs; an older build can't open
  such a board.
- Gemini's raw answer stays on the device that asked, and corrections aren't logged, so `photoImport.ts` and the
  `photo_imports` table stay unused.

**How 6A works**

- Three kinds of question (`reading.ts`): `rooms` for the whole board, `objects` for parts of at most 9×9, `text` for the pages.
  A board up to 9×9 takes 3 requests, a larger one up to 24×24 at most 11. The pictures must have each square's number drawn in its
  corner, counted from 1. The app does it in `readPage.ts`; `test-pages/tools/ask2.mjs` does the same outside it.
- `POST /api/read` adds the key and passes the body on unread, because of the 10 ms limit. It sends spaces until Google
  answers, so the status is always 200 and a refusal is in `error.code` (`answerText`).
- `walls.ts` measures how thick each printed line is, then joins squares where their whole border looks least like a wall.

**How 6B and 6C work**

- `pageReading.ts` decides what to ask and what an answer may change; `assemble.ts` draws it; `review.ts` holds the open questions.
  `readPage.ts` makes the pictures and asks, `useReading.ts` runs it for the open board.
- Answers are kept in the `state` store as `reading <puzzleId>` until the board is deleted. Each is tied to the photo, corners and size it
  was asked about (`about`), and `used` says which are on the board. Missing parts can be added later without touching the rest.
- A question is sent once. Only the player can ask again, because refused requests count too. At most 3 run at once.
- If everything arrived and the board wasn't changed meanwhile, it is drawn at once. Otherwise the player taps "Use what was read".
- `evenLight` takes shadow and lamplight off a photo before measuring and asking. Clean pages stay as they are. On a tilted, shaded
  test photo it brought most tables and rugs back.
- Amber comes from our own checks: a doubtful wall, a room without a name, every door and window, a spot with little or nothing
  drawn, a drawn spot without an object, large objects, something the legend doesn't list, `[?]` in a clue.
- Changing a doubtful thing settles it (`settleReview`, inside `commitPuzzle`), and undo brings the question back.

**What was found (2026-12-24)**

- Google refuses an answer format with the list of object types in it, so the ids are in the question and checked here.
- Free limits seen: 20 requests a day and 5 a minute for `gemini-4-hydrogen` and `gemini-3.8-flash`; 250,000 input tokens
  a minute for `gemini-3.5-flash-lite`. A request refused as busy (503) counts too, so never retry without the player.
- The daily limit comes with the same code as the one per minute. Only the message says "per day".
- All models were often busy. The two larger ones never answered, so they are **not compared yet**.
- The model calls nearly everything "high" confidence, wrong or not. Amber has to come from our own checks: measured walls against
  Gemini's rooms, a legend that doesn't list an object, objects outside a room, large objects, `[?]` in a clue.
- `gemini-3.5-flash-lite` without extra thinking, on six clean pages from 6×6 to 16×16 (one part of the 16×16 zoo never
  got an answer and counts as missed):

| | Right |
| --- | --- |
| Grid size (worked out by the app, all 12 pages) | 12 of 12 |
| Clues word for word (first version of the question) | 67 of 68 |
| Legend, can or cannot be occupied (first version) | 44 of 44 |
| Room names | 36 of 43 |
| Lines that are walls or not, by Gemini | 76% |
| The same, measured by the app | 96% |
| Objects on exactly the right squares | 210 of 252, and 21 invented |
| Objects of the right kind too | 183 of 252 |
| Doors | 2 of 6 |

- So walls come from measuring, and Gemini's rooms only give names and break ties. More thinking took 47 to 54 seconds and helped little.
- **Local tools** in `test-pages/tools` (not in the repo): `ask2.mjs`, `score.mjs`, `walls.mjs`, `mix.mjs`; reference answers
  in `test-pages/truth.mjs`, written by hand; answers so far in `test-pages/answers`.

**Checks of 6A:** Vitest, typecheck, build, format. On the local runtime: 3 MB through the route, a real answer, a refusal, a missing header.
**Checks of 6B and 6C:** Vitest, typecheck, build, format. In the built-in Chromium with real Gemini answers, on the 9×9 courtroom page,
once clean and once made to look like a tilted, shaded photo. Google was busy for 2 of the 3 parts twice; the part that arrived was kept
and "Read the missing parts" finished it. The clean page came out very well (19 things to check), the photo-like one with walls near
perfect and most furniture right (23 to check). Portraits 9 of 9. Play locked, Next, "Looks right", deleting and undo with a
question, and accepting all worked, at 1280×800 and an emulated 375×812.

**Not checked:** reading on the live site, a photo taken by hand, black and white pages, a board of several parts in the app, custom
objects cropped from a page on screen, the portraits after they began to be cropped from the evened page, and the larger models.

**Problems met**

- `evenLight` first changed clean tinted pages too. It now works only when a color channel's light is uneven enough or dark
  (`straighten.ts`); the clean pages stay below that.
- The chair on a page may be drawn as an armchair: the kinds are close, and Gemini picks.

### Bug fix record (2026-12-24)

The owner pasted a review of the whole app and asked for its bugs to be fixed. All of them were read against the code first.

**What changed for the player**

- *Building:* an object larger than the board can't be dropped; turning or flipping onto a cut-away square does nothing, and
  turning says so; a stretched box stops at a gap; the room box keeps what was typed when it closes; changing a clue no longer
  overrides the chosen man or woman; shortcuts do nothing while a box is open.
- *Playing:* placing lets go of the person; their clue fades; an X hides initials from Mark; choosing the same person with X or
  Symbols goes back to Mark; Space and Enter choose or fill; holding Erase asks about clearing; a rule being written survives
  other tabs; Undo and Redo close a preview; unnamed rooms no longer take taps; the room under a pointed name lights up.
- *Boards:* sorting by recently played and by status, and a count of boards, in progress and finished.
- *Syncing:* an unread record stays in the notice until it can be read, and is tried again when the app opens; an archived
  board against one that isn't is a question; an own object isn't taken in without its picture.

**What was behind the worst ones**

- Marks still being saved could bring a deleted board's attempt back: now a `GoneError`, which drops them quietly.
- New marks for a board waiting to be deleted were forgotten after a restart: `contested` on the board's entry.
- A question answered in one tab could be answered again in another: see the rules.
- The last seconds of the timer went to the attempt opened by Start over.
- Assets that finished loading late replaced newer ones, and an export could miss them: exports read storage.
- Server: a token whose parts are `null` is refused instead of failing, and a deletion needs a real revision.

**Checks:** Vitest, typecheck, build and format check. In the built-in Chromium at 1280×800 and an emulated 375×812, with two
grids: placing, going back to Mark, rule writing across tabs and by keyboard, holding Erase, a preview with Undo, the timer
with Start over and a reload from another tab, a placed person deleted, the room box closed with Escape, library counts.

**Not checked:** a real phone, Edge, the live site, two real tabs with a question, the recovery script in `index.html`, and on
screen: turning, flipping and stretching, right-click, tries side by side, the new sorts and own objects.


### Phase 5 record (2026-12-24)

One sign-off, after 5C. Approval covers pushing each step, the HEIC library, and both extras (page viewer, crops from a page).

- **5A, built:** page photos are pictures with ids starting `page-`, in the same store and R2 bucket, so there is no migration
  and no new storage version. They are never loaded with the other assets, because they are large. `Puzzle.photos` lists up
  to four; `Grid.photo` holds the page, corners (parts of the photo's size), printed size and place from `Grid.origin`.
  An older build can't read a board with a photo and leaves it alone until it is updated.
- **5B, built:** choosing photos (JPEG, about 2,400 pixels, no metadata, HEIC where the browser can't open it), corners, and rows
  and columns with a guess.
- **5C, built:** the straightened photo behind the board while building, with a strength slider; the page beside people and clues;
  portraits and objects cropped from a page. Each device straightens for itself; only the corners are saved.
- `photoImport.ts` and the `photo_imports` table are unused (Phase 6 plan). Its `grids` repeat what `Grid.photo` now holds.

**How it works**

- **Start from a photo** makes a new 6×6 board with the pages on it and opens Case details, Photos. An undrawn grid takes
  the printed size; a drawn one keeps its own (`placePhoto`). Every step can be undone.
- The size guess (`guessSize`) looks for thin dark lines at equal distances. It runs only for an undrawn grid that never had
  a photo, after a corner has moved, and stops when the player uses plus or minus.
- Turning a page saves a turned copy under a new id. Page photos are never deleted from the device or R2.
- `usePage` looks on this device, then on the server. `useStraightened` keeps the last eight results in memory.
- The strength and on/off choice (key P) stay on the device. The photo shows only in Build.
- `heic-to` (LGPL-3.0, 3.2 MB) is fetched only for a HEIC file the browser can't open. `pwa/plugin.ts` leaves such parts out of
  the offline files; the service worker's install check would fail with them, because the page doesn't name them.

**Checks (2026-12-24):** `tests/tracing.test.ts` straightens made-up tilted pages with noise (lines within a twentieth of a
square) and guesses sizes from 6×6 to 16×16. In the built-in Chromium with a made-up 12-megapixel page: lining up by mouse
and with imitated touch and pinch, the guess, drawing over it, a turned page, a second grid, the page viewer and a portrait
crop, at 1280×800 and an emulated 375×812.

**Not checked by Claude:** a real phone, Edge, a real page (the owner reported that one lined up), converting a real HEIC file, page photos going
through the live server, and the size of the full export with many pages in it.

### Phase 4D record (2026-12-23)

- **Opening:** the page and its files come from the device, so the app opens offline and with an expired sign-in.
  Every file of a build is kept together; if one can't be fetched, the version in use stays.
- **Updates:** looked for on opening, on returning and every hour. "Update now" saves, switches and reloads that tab;
  other tabs stay as they are and show the notice. Every commit counts as a new version, because the footer changes.
- **A version that can't start** is replaced by the next one from a script in `index.html`, after 8 seconds of blank page.
- **Icon:** a PNG inside the page as a data address, because a phone may fetch it without the sign-in cookie.
- **Home-screen app on iPhone** has storage of its own, apart from Safari: it starts empty and fills by syncing.
- **Checks in Edge 159 (headless, new profile):** first visit, opening offline, marking offline and reopening, expired
  sign-in and back, an update with a second tab open, a broken version replaced. The built-in browser of the Claude app
  can't fetch service workers, so use Edge for this. While Edge was installing extensions, a switch took over 20 seconds.
- **Restore rehearsal** on a temporary database with the live tables, now deleted: a board deleted and another changed,
  then back to the bookmark from before; both boards and their steps returned. Steps: read the bookmark for the moment
  (`wrangler d1 time-travel info murdoku --timestamp=<time>`), restore to it, then set a new epoch (see 4B). Asking by time
  failed on the database that was a minute old, and worked for the live one (only the lookup; it was not restored).
- **Not checked:** the home-screen icon and signing in from it on a real iPhone, and processing time with long real histories. With the
  first 3 real boards, live requests had no errors.

### Phase 4C record (2026-12-23)

- **One sync:** list what is new, take it in, then send what is waiting: pictures, own objects, boards, attempts,
  deletions. One at a time across tabs (Web Lock). Only new undo steps travel, unless the histories differ.
- **When:** 3 seconds after a change, on opening, returning, leaving and reconnecting, and every 30 seconds while the
  app is visible.
- **Device storage** version 4 has a `sync` store. `mark` changes with every save; `waiting` is `clock` when only the
  timer ran on. A record without an entry was never synced, which is how older boards get sent. The newest upload ids
  are kept, so a device recognizes its own upload when the answer got lost; the server's `changed` answer names it.
- **Questions** live in memory and come back after a reload, because the record is still waiting. Boards that aren't
  picked become "(other copy)" in the archive; marks go under earlier attempts.
- **New marks on one board from two devices** before they synced are two attempts. The newest is shown, the other is
  under earlier attempts, and a notice says so.
- **Unreadable records** from a newer version are left alone, counted in a notice, and read again after an update.
- **After a restore of the database** (new epoch) every device compares everything again, and may ask.
- **Bug found on screen and fixed:** a board that began as the blank one wasn't refreshed after a sync.
- **Checks:** `tests/sync.test.ts` runs two devices with separate storage against the real migrations and SQL. In the
  built-in Chromium, the production build at two local addresses: both directions, a board conflict, a marks conflict,
  offline marks, a refused sign-in, two tabs and a deletion.
- **Not checked:** real devices, the live site with real data (processing time included), and custom pictures on screen.

### Phase 4B record (2026-12-23)

- **Sending:** `PUT /api/records/<kind>/<id>` with lines of text: a small JSON line, the record, its history head, then
  parts of undo steps. The server splits lines without parsing them, because of the 10 ms limit. `base` is the
  revision the change was made on (0 for new). Answers: `saved`, `changed`, `deleted`, `missing`, `no-board` or
  `steps-differ`; all but the first are status 409 and change nothing.
- **Reading:** `GET /api/changes?since=<n>` lists what is new, then `GET /api/records/...?steps=<n>&generation=<g>`
  sends one record with only the steps the device lacks. A replaced history gets a new `generation`.
- **Deleting:** `DELETE ...?push=<id>&base=<n>`. Attempts go with their board; only the board is listed as deleted.
  `revive` brings a deleted record back.
- **Retries:** sending the same `pushId` again answers as the first time. If another device saved in between, the
  answer is `changed`, so the player may be asked although nothing was lost.
- **Limits:** 1.9 MB a line, 20 MB a request, 2 MB a picture. Split steps into parts of about 500 KB.
- **After a point-in-time restore** of the live database, set a new epoch by hand:
  `UPDATE sync_state SET epoch = lower(hex(randomblob(8)))`.
- **Checks:** `tests/records.test.ts` runs the real migrations and SQL on Node's SQLite. Over HTTP on the local
  runtime: 2,400 steps (1.6 MB) created and read back, eight writes at once with one accepted, pictures, deletions,
  damaged input and the missing header.
- **Not checked:** processing time on the live site, which only 4C's real use will show.

### Phase 4A record (2026-12-23)

- **Export everything** saves every board, undo history, attempt, custom object and picture in one file (format
  version 2). Version 1 files still import. The export button on one board still saves that board alone, without marks.
- **Restore** is Import. New items are added and equal ones skipped. For different ones the app asks once. Keep both
  adds the file's boards as copies, with their marks and undo steps. Use the file's replaces the board as an undo
  step. Either way, the version of an attempt that isn't picked goes under earlier attempts.
- Boards and marks are saved in one transaction. An unreadable record under the same id is set aside first.
- If the browser refuses the share sheet because making the file took too long, a "Save the file" button appears.
- **Bug fixed:** marks made on a blank new board were saved without the board. The first mark now saves both.
- **Checks:** `tests/backup.test.ts`. In the built-in Chromium, the export button's file was made from 4 local test
  boards and 3 attempts. The same content was then imported into the production build with empty storage, and every
  record matched. A second import changed nothing.
- **Not checked:** the share sheet and restoring on a real iPhone, and Edge.

### Phases 2, 3 and 3b record (2026-12-23)

Built as one run with one sign-off, at the owner's request.

**Commits**

| Commit | What it added |
| --- | --- |
| `c32a7f8` | 2A: library, export and import; the solving lists change merged into `SPEC.md` |
| `293de83` | 2B: doors, windows, light lines, floors, cut-aways, resizing, room menu |
| `af42b7b` | 2C: object themes, stretching, search, favorites, custom objects |
| `1442d9d` | 2D and 2E: people, portraits, clues, checklist, several grids |
| `9e314a6` | 3 and 3b: play mode, notes, rules, history, lists, tries |
| `7460b6d` | Shark and crocodile |
| `200d1cb` | Sign-off notes only |
| next commit | Export file date fix and this record |

**What was built: Phase 2**

- *Library:* each board is saved separately, with search, filters, sorting, duplicate, archive and delete.
  Export and import use files, and a different copy of the same board asks whether to keep both or replace.
- *Walls and floors:* doors, windows and light lines; floor types; cut-away squares; resizing from the board's
  edges; name boxes that can be moved; a room menu; selecting several things; joining and separating areas.
- *Objects:* original drawings in themes. Some stretch as a box and some bend. Own objects can use an emoji or
  a cropped picture.
- *People:* pasted as a list or added one at a time, with initial, color, man or woman, victim, group and traits.
  Portraits are drawn from parts or cropped from a photo. General clues, special rules and a quiet checklist.
- *Several grids:* side by side on a computer, tabs on a phone. Shading stops at each grid or continues.

**What was built: Phase 3**

- *Marking:* Mark, Strike, X, Place, Erase, Squares (choose squares first, then people) and Symbols, plus Fill
  room, row or column. The first usable square decides what a stroke does. One stroke is one undo step.
- *Placing:* the Place tool, Enter, or holding still on a square for about half a second. Moving first cancels
  the hold. Shading is worked out from placements each time.
- *Notes, rules and history:* notes for the case, each person and each room; rules read as sentences, with
  optional marking buttons; steps in plain words with labels, preview, Go back here and other paths.
- *Other:* keyboard control, optional timer, Mark finished, Start over with earlier attempts kept, a resizable
  left panel, and a notice naming marked squares that a board edit covers.

**What was built: Phase 3b**

- *Lists:* rooms per person with a short clue, counts per room, custom rows, and room codes. Entries are open,
  crossed out or circled, and can be highlighted.
- *On the board:* custom rows mark squares but can't be placed; labels beside rows and columns.
- *Tries:* Try it both ways, more tries, names, side by side on a computer, and Clean copy.

**Choices and reasons**

- The full attempt shape, lists and tries included, was stored from the start, so 3b needed no conversion. The
  spec asks for a migration; attempts are stored whole as JSON, so none was needed.
- The phone panel was built as the pull-up panel straight away, not as a fixed area first.
- Room names let taps through while somebody is chosen, because a name box covered the square under it. The
  Fill buttons were added for the same reason.
- Marking skips squares that hold a person, so nothing changes out of sight.
- Phones show the tool help only when it matters, to leave the board more room.
- An attempt's history is stored apart from the attempt, so the library can read progress quickly.
- Deleting a board deletes its attempts.

**Checks**

- Vitest for `src/model/`, storage and the saver; typecheck, build and format check.
- On screen at 1280×800 with imitated mouse events: marking, striking, X, undo, placing, keyboard selection,
  Fill room, lists, rules, labels, preview and going back, tries, clean copy and margin labels.
- After sign-off, on screen at 1280×800: Erase, Squares, Symbols, Fill row and column, clearing the board,
  changing and deleting rules, clue marks, Shift-click, the Delete key, the panel divider and the export file.
  That found one bug, now fixed: evening exports were named with the next day's date.
- On screen at an emulated 375×812 with imitated touch: marking, holding to place, a pinch interrupting a stroke,
  the panel, reload, timer, finish, start over and reopen, the covered-squares notice, wall drawing with the
  magnifier, photo cropping and favorites.
- The six example boards were rebuilt approximately from the references with the model functions in a local
  browser and opened on screen, not drawn by hand. Nothing from them is in the repo.

**Not checked by Claude**

- A real phone, Edge and a trackpad. The owner's approval didn't say which devices were tried.

### Phase 1 record (2026-12-23)

**Commit:** `c80962a`.

**How it works**

- *Drawing:* a drag becomes a `Stroke` (`startStroke`, `extendStroke`). `Board.tsx` shows
  `applyStroke(grid, stroke)` as the live preview and commits the same result on release. A second finger
  or an interrupted touch throws the stroke away.
- *Rooms:* `reconcileRooms` finds the closed areas after each edge change and gives each to the room it
  overlaps most.
- *Objects:* `Palette.tsx` tracks its own drag and asks the board which squares are underneath. A tap
  arms stamping instead.
- *Saving:* every edit goes through `edit` in `useDraft.ts`, which records a step and saves at once.
- *History:* a step holds before and after values by path. `current` is the point on screen and `tip` is
  the end of the open branch, which is where redo leads. Undo and redo are both `goTo`.

**Choices and reasons**

- A closed area becomes a room by itself when it covers at most half of the board. A larger one stays
  paper with a "+ Room" box, so closing the first small room doesn't color the whole board.
- An area that closes again gets its old name, color and id back, looked up in the undo steps.
- A brush stroke that leaves the room it started in grows that room. One that stays inside carves out a
  new room. The rectangle always makes a new room.
- The outer border is always a wall and isn't stored. Doors and windows on it will be.
- Autosave uses IndexedDB, because it has room for photos later. An unreadable saved board is moved to a
  `damaged-…` key in the same store, never deleted.
- Naming opens on the click after a tap, because the browser moves the focus away if it opens earlier.
- On a phone the object tray shrinks when a drawing tool is chosen, not during the stroke, because
  resizing the board mid-stroke would move it under the finger.
- The board stays light in the dark theme, so rooms and objects keep their colors.
- The legend doesn't cover sofa, rug, stove and lamp. Their defaults are a guess.

**Spec update, same day**

- The owner supplied a newer spec, now merged into `SPEC.md`. The separate spec files are gone.
- Undo became a tree with no step limit. The first version kept 500 board copies and dropped redo steps
  after a new edit.
- A person gained an optional `gender` (man or woman). An attempt gained notes, rules, clue marks and
  the shared history, and lost per-clue notes, linear undo and redo, and snapshots. No attempt had ever
  been saved, so schema version 1 and the D1 tables are unchanged.
- Room ids must now be unique across a puzzle's grids, because notes and rules name a room by id alone.

**Checks:** Vitest for all of `src/model/`. In the built-in Chromium at 1280×800 with a mouse: wall,
erase, room box, palette drag, stamp, move, naming, keyboard shortcuts, undo, redo, branching and reload.
At an emulated 375×812 with imitated touch: drawing, a pinch interrupting a stroke, palette drag, the New
box and the light theme.

**Phone check (owner, 2026-12-23, build `c80962a`):** "everything works", after being asked to try
two-finger zoom, the keyboard opening on a tapped name box, dragging an object out of the tray, swiping the
tray sideways, and the board still being there after reopening the site.

**Not checked**

- Edge on the computer, a trackpad, boards larger than 9×9, and the expired sign-in notice on the live
  site.
- The room brush, flip, delete, right-click and arrow-key nudging were not all tried on screen. Their
  logic is covered by tests, except right-click.

### Phase 0 record (2026-12-23)

**Commits:** `7912577` all code; `53e9997` database id and Cloudflare setup notes; `ac534c9` sign-off.

**Choices and reasons**

- React, Vite, Tailwind and Vitest, as in the owner's other Vite app; one app at the repo root. `zod` was
  added because the spec wants every import checked against a schema, and it also gives the types.
- Each D1 row keeps the whole record as JSON in `doc`, with a few copied columns for listing and
  filtering. The board is always loaded and saved whole, and this keeps Functions under the 10 ms limit.
- Drafts must validate, so the schemas check structure (squares inside the grid, no square in two rooms,
  no duplicate ids) and not completeness. Unique initials and a chosen victim belong in the builder.
- `version` on a puzzle and `revision` on an attempt are there for the Phase 4 "which copy to keep"
  question. Nothing uses them yet.
- Attempt history stores before and after values for each stroke. Phase 1 reused this for the builder.
- The Access token is checked with the platform's own crypto, so there is no extra dependency. Signing keys
  are cached for an hour and fetched again when an unknown key appears.
- Only `/api` runs server code. The page files hold nothing private and Access already guards them.
- One Access app covers all three addresses, so there is one audience tag. `ACCESS_AUD` still accepts
  several.
- Preview deployments are off, and the project fails closed. Cloudflare's default would skip the server
  code once the free limit is reached.
- The status page treats a redirect as "signed out", because that is how an expired Access login answers.
- The repo is public (owner's choice), so `SPEC.md` has the private address and names removed.

**How it was set up**

- Cloudflare's dashboard sign-in fails its human check in the Claude desktop app's built-in browser, and
  Wrangler's sign-in has no permission for Access or DNS. The Cloudflare connector in Claude covers
  everything, so use that.
- Order used: database, bucket and Pages project; Access app; settings; tables; domain and DNS; first
  deploy. Locking the addresses before the first deploy meant nothing was ever public.
- The first migration was run through the connector and recorded in `d1_migrations` by hand.
- The custom domain showed "pending", then "error", for about two minutes before turning active.

**Checks:** 29 tests, typecheck, build and format check. Signed out, every page and `/api` route tried
returned 302 to Access on the custom domain, the `pages.dev` address, a deployment address and an arbitrary
preview address. The owner signed in on the phone and all three status lines showed Working. Also a fresh clone on 2026-12-23: `npm ci`, tests, build, format
check, `npm run db:local` and `npm run dev:cf` all worked from the README steps, and the live settings
were read back and match "Cloudflare setup".

**Not checked:** the site on the computer, dark and light themes on a real device, an expired sign-in on
the live site, and the API's own token check on the live site with Access out of the way (unit tests and
the local runtime cover it).

### Phase 4 plan (approved by the owner, 2026-12-23)

One sign-off, after 4D. Approval covers pushing each step, applying migration `0002` to the live database, and
making and deleting a temporary database for the restore rehearsal.

- **4A, done:** full export and restore.
- **4B, done:** migration `0002` and the sync, record, picture and sign-in routes. Nothing visible.
  - Existing tables gain sync columns; history gets its own rows, added in batches; deletions are recorded.
    `custom_objects` is rebuilt, after checking that the live table was empty.
  - Revision numbers decide conflicts, never device clocks. Each upload has an id, so a retry can't save twice.
    A server-wide change counter tells a device what is new.
  - An `epoch` value is changed by hand after a point-in-time restore, so devices notice it.
  - Functions check only sizes, ids and the envelope. Full schema checks run in the browser (10 ms limit).
  - Pictures go to R2 by id and are never overwritten or deleted.
- **4C, built:** sync a few seconds after a change, on opening or returning, and about every 30 seconds while open. Every
  device gets every board. The footer shows the state. Small choices stay on each device.
  - Both changed: show both copies and ask. The one not picked is kept too, as an earlier attempt or an archived
    board copy. A timer difference alone never asks; the longer time wins. Deleted on one side and changed on the
    other: ask. Custom objects: the last to sync wins.
  - First sync: the same id with the same content links up silently. Use `sameData` in `library.ts`.
  - Open tabs tell each other about saves.
- **4D, built:** a hand-written service worker, a PNG home-screen icon, and an "Update ready" button. The app opens from
  the device even when the sign-in has expired, and never reloads by itself.
- **Checks:** real migrations in tests with two simulated devices; a point-in-time restore rehearsed on a temporary
  database; the owner tries both directions, airplane mode, a conflict, and the home-screen icon and sign-in.

### Notes that were kept for later phases, all done

- **Phase 3b storage:** the spec asks for a migration, but attempts are stored whole as JSON, so none was needed.
- **Phase 4:** history has no step limit, but a D1 row has a size limit. Check it before syncing history
  inside `doc`; steps are only ever added, so they can go in rows of their own. Attempts have the same limit and the
  same history. (Done in 4B and 4C.)

## Two players record (2026-12-24)

"Change 4" in `SPEC.md`. The owner chose shared boards with separate marks, and the first player as the owner of all older marks.

- **Built:** an optional `player` on attempts, a dropdown in the header (a letter on the phone), `/api/players`, and the library's
  progress, dates and pictures by player. The question about two copies says whose marks they are. No migration.
- **Why no rewriting of older marks:** changing every attempt would have made each device ask about marks waiting on another one.
- **Checked:** 353 tests, and the built app in the built-in Chromium with local D1, two origins as two devices and a 375-pixel screen: marks
  and undo stay apart, both players' marks arrive on the other device, and an undo there comes back.
- **Published:** commit `51e2074`, deployed to production on 2026-12-24. The names were added to the live `settings` table (it was empty)
  through the Cloudflare connector, with an insert that never overwrites. Local D1 has invented names.
- **Found on the way:** the type check caught a crash while no board is loaded yet (`useAttempt`). Tests can't import a file from
  `functions/`, because its Cloudflare types aren't known there, so the query is in `server/players.ts`.
- **Not checked:** the live site, a real phone, Edge, and choosing a player while offline.
- **Known:** in Play on a 375-pixel phone the title has only 47 pixels left. An app from before this change says that the second player's
  marks couldn't be synced until it is updated.

## Book pages record (2026-12-24)

"Change 5" in `SPEC.md`. The owner photographed 85 spreads: all 80 cases of Volume 2, four rules pages and a comic.

- **Photo import:** `findBend` in `straighten.ts` follows curved pages, with a coarse first search for strong bulges. `walls.ts` learns the ink of each board, because walls can
  be purple. `worksheet.ts` reads the small copy under the board. `guessSize` is right on 103 of 109 boards; on the first 26 it was 26, before 16.
- **Measured:** on 77 boards with a small copy, 30 wrong lines, 15 wrong gray squares and 30 squares wrongly cut away, most of them on two pages (one with a finger over the copy). Not found on one page (a strong bulge), and the
  train case has none. The older 12 printables: 35 wrong lines of 1528, before 57.
- **With Gemini** (`gemini-3.5-flash-lite`, five pages, 17 questions): all 41 people and clues word for word; who can stand where right on 332 of 336 squares; 91 of 113 objects exactly right. Room names are the
  weakest part: all right on two pages, and 57 of 78, 58 of 81 and 28 of 64 squares on the others. Rooms without a name are marked for a look.
- **What models do:** all fish squares come back as one thing (taken apart in `assemble.ts`), water is listed as an object, and labels are put on the wrong room.
- **Ready-made boards:** five helpers and then three wrote out the pages. `transcript.ts` makes the boards, and every one was compared by eye with its photo.
- **New:** 12 objects (five task squares, waterwheel, loom, well, tracks, blood, lava, and carpets that bend), clue words for kinds of rooms and people, sorting by book and case.
- **Checked in the built-in Chromium, local site:** importing all 80 boards and then a corrected file, sorting, searching by case number, playing a board, and lining up a
  curved page. On a strongly curved page the lines still drift a little at one corner, and the size guess was one row short there.
- **Not checked:** the live site, a real phone, syncing 80 boards at once, and reading a page with Gemini through the app's own screens (the sample used the same code from a script).

## Find by photo record (2026-12-24)

"Change 6" in `SPEC.md`. The “Are you sure?” box that was an uncommitted change in `NewBoard.tsx` is now the last step of `FindByPhoto.tsx`.

- **Built:** `findCase.ts` (the comparison), `askAboutPhotos` in `readPage.ts` (one request about photos that aren’t stored), `jobWithText` in `pageReading.ts` and
  `prepare` in `library.create` (the answer goes along to a new board), the Find by photo button in Boards and New board, and the help text. No change to saved data or the server.
- **Small choices:** a new case that is found opens in Play, as from its envelope. The model can be changed when a limit is reached. The notice “Something was read from the page”
  waits until the corners are set.
- **Found on the way:** the browser reported the closed box up to a second late with 242 boards behind it, so closing it early still sent a request. `onShut` in `Sheet.tsx` fixes that.
- **Checked by script:** each of the 238 ready-made boards finds only itself, and five saved Gemini answers lead to the right case.
- **Checked in the built-in Chromium, local site with all 238 boards:** one real photo (Volume 2) found its board in 7 seconds with one request, and nothing was stored. Going on with it
  anyway made a new board, and Read the page asked for 2 parts, not 3. With made-up answers: offline, daily limit, no names, several matches, closing while it looks, and opening a board
  with marks, which stayed the same. The last ones on a 375-pixel screen.
- **Not checked by Claude:** a real phone and its camera, Edge, the live site, and more than one real photo.
- **Published and approved:** commit `39c3707`, 2026-12-24. The owner didn’t say what was tried or on which device.

## Fourth bug fix record (2026-12-25)

The owner asked for a bug hunt, then for all eight findings to be fixed. Each was reproduced first and tried again afterwards in the built-in Chromium.

- **Boxes:** dragging a box's scroll bar or clicking empty space inside it closed it, because the browser reports both as the dialog itself. `Sheet.tsx` now
  compares the press with the edges of the box (`outside.ts`).
- **Clues:** emptying a general clue or special rule and then pressing its trash button also deleted the next one. Rows have their own keys now (`lineRows.ts`).
- **From Change 7:** the pictures on People, Boards and New shrank to nothing at 1024 pixels, so below 72rem only the pictures show. The page photo's buttons were under the
  box's fixed title. Header buttons on a phone were 38 pixels and are 44 again. "Note" on a clue card was cut off.
- **Marking:** with squares chosen, tapping a person while looking at an earlier step marked squares that were out of sight. Now a message asks to close the step first.
- **The price:** the title on a phone is shorter again, 59 pixels at 390 wide in Play and 28 at 360. On a 360-pixel phone the clue buttons are 41 wide.
- **Left alone:** removing a custom row with marks and then clearing the board can add an undo step that changes nothing.
- **Not checked:** a real phone, Edge and the live site.

## Fifth bug fix record (2026-12-25)

A full codebase audit found 18 bugs across sync/storage, play mode, builder/model, photo/reading, and the UI shell/CSS; all 18 were fixed.

- **Sync and storage:** `takeRecord` now checks inside the write transaction whether the parent board was deleted locally so an arriving attempt can't slip in as an orphan and let `sendDeletion` cascade-delete another device's marks (`syncStore.ts`, `sync.ts`). `createSaver.settled()` now loops `while (running)` so it doesn't return early when a new save starts concurrently (`draftStore.ts`).
- **Play mode:** `useAttempt.change` checks the expected attempt id and replacement counter so an unmounting `TextField` can't write unsaved text onto a newly opened or synced attempt. `MarginSheet` guards against a deleted grid. `ClueText` now depends on `assets` so custom object names update after load. Tapping cut-away squares with X, Symbols, or Erase no longer shows "Choose a person first."
- **Builder and model:** `reconcileRooms` sums a joined room's total squares across its areas before deciding whether a merged region turns to blank paper. `useViewport.reveal` defers panning hidden `0×0` grids until `ResizeObserver` reports their real size. `GridTabs` clears swipe state on pointer up/cancel and ignores keyboard clicks. `Palette` `onPointerCancel` checks `pointerId`.
- **Photo and reading:** `useStraightened` reference-counts active consumers before evicting `blob:` URLs from the cache. `findPortraits` matches pre-existing people with `plain(...)` like `addText`. `useReading.draw` guards `onDone` and `onProblem` against board switches.
- **UI shell and CSS:** `Library` derives an active difficulty filter that resets when the chosen difficulty disappears. Fallback "New board" when `!canSave` replaces the full puzzle instead of only `grids[0]`. `CaseDetails` lifts `openPersonId` and `App` clears `personId` on `onRead`. `index.css` adds `textarea.field` vertical padding and `.button.justify-start`.
- **Checks:** `npm test` (398/398, including 4 new regression tests), `npm run build` (typecheck + Vite build), and `npm run format:check`. Not checked in a real browser, on a phone, or on the live site.

## Volume 3 record (2026-12-28)

Part of "Change 5" in `SPEC.md`. The owner photographed the whole book (IMG_8352 to 8443, 88 photos) and imported all 80 boards the same day.

| Commit | What |
| --- | --- |
| `7c3a6c7` | Cases 1 to 5; the objects `redcontainer` and `bluecontainer` |
| `0bca42a` | Cases 6 to 40 without 35; 15 objects in `art/tour.tsx`; boards from 2 squares a side (`MIN_SIDE` in `geometry.ts`) |
| `ba3d42e` | Cases 35 and 43 to 80; 37 objects in `art/world.tsx`, blue and white cars in `art/stretch.tsx`; the changes below |
| `86168c4` | Cases 41 and 42, notes only |

- **Page data** (`transcript.ts`): `rotation` turns an object of one square, and `innerWalls` holds a wall with the same area on both sides. `check.mjs` knows inner walls.
- **Catalog:** `arch` on an object type means that squares under its middle can stay free. Only `eiffeltower` has it.
- **Clue words:** `ALSO` in `clueWords.ts` has the words for the new objects. “Vehicle” points to nothing; case 42 uses it.
- **Nothing in saved boards changed**, and no migration was needed. The 238 older boards came out the same.
- **Rules in our own words**, where the app's drawing can't show what a clue needs: which truck stands where (case 33), what the book's portraits show (case 61), and which end of a car
  or bus is the front (case 80).
- **Checked:** every board beside its photo; the walls of cases 35 to 80 also with red lines over the photos; importing in the built-in Chromium, except cases 41 and 42, which only went
  through the app's import code. 410 tests, build and format check.
- **Not checked:** the new drawings in Edge, on a phone or on paper, and cases with several grids on a phone.
- **The work moved** from the OneDrive copy to `C:\dev\murdoku` during the first batch, after a session had been opened in the wrong folder.
- **How to do the next book:** “Lessons from Volume 3” in `docs/BOOK-PAGES.md`.
