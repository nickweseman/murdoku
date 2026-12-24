# AGENTS.md

Murdoku Board: a private web app for building and hand-marking Murdoku boards from the puzzle books,
used by one person on a phone and a computer. React + Vite front end on Cloudflare Pages, with Pages
Functions, D1 (puzzles and attempts) and R2 (pictures), all behind Cloudflare Access.

Read `SPEC.md` before starting work. It is the only spec: put changes there, and leave out the private
address and names because the repo is public. One phase at a time; stop at each phase's "Done when" for
the owner's sign-off, except where Status says otherwise. `CLAUDE.md` is the single line `@AGENTS.md`. The owner's conventions for all projects
are in `AGENTS-global.md`, one folder above this repo and not committed; read that too.

## Status (as of 2026-12-24)

- **Phase 0: CLOSED / PASS (owner, 2026-12-23).** Project setup, data model, D1 schema, sign-in checks
  on every `/api` route, and the live site behind Access. Commits `7912577`, `53e9997`, `ac534c9`.
- **Phase 1: CLOSED / approved (owner, 2026-12-23).** Builder core: SVG board with pan and zoom, wall
  pen and eraser, rooms worked out from walls, room brush and box, room names, 12 original objects with
  drag, stamp and quick actions, undo and redo, autosave on the device. The data model also covers the
  updated spec's notes, rules, labels and history branches, with no screens for them.
  - Commit `c80962a`, live since 2026-12-23. The owner confirmed that build on their phone and reported
    that everything works. No check in Edge on the computer has been reported.
- **Phases 2, 3 and 3b: CLOSED / approved together (owner, 2026-12-23).** Full builder and library; play mode
  with notes, rules and labeled history; solving lists, custom rows, margin labels and tries. Live as `7460b6d`.
  The approval didn't say which devices were tried.
- **Phase 4: CLOSED / approved (owner, 2026-12-23).** Export and restore of everything (`32a77f0`), server side of
  sync with migration `0002` (`4f8c2e8`), sync in the app (`de1ad68`), offline opening, updates and home-screen icon
  (`b08ad13`). The approval didn't say which devices or steps were tried. At sign-off the live database held 3 boards,
  each uploaded once, and no marks: a change or marks going between real devices had not been seen there.
- **Phase 5: CLOSED / approved (owner, 2026-12-24).** Page photos: capture, lining up, tracing, page viewer and crops from a
  page (`aabeca2`, `27b5512`, `0170926`). Asked whether a real page lined up on the phone and the computer, the owner said yes.
  They didn't mention the size guess, HEIC files or a photo syncing between devices.
- **Bug fixes after a full review (2026-12-24):** done; waiting for the owner to try them. See "Bug fix record".
- **Phase 6A: CLOSED / approved (owner, 2026-12-24).** The Gemini route, the questions, measuring walls.
- **Phases 6B, 6C and 7: built, waiting for the owner's one sign-off (plan approved by the owner, 2026-12-24).** See "Phase 6
  plan and record" and "Phase 7 record".
- `npm test` 281/281.
- Details and reasons for the closed phases: "History" at the end of this file.

## Where work picks up next

The owner tries 6B, 6C and 7 together; nothing is left to build. The two larger Gemini models still have to be compared: their
free requests ran out on 2026-12-24. Two or three requests each are enough.

Still open from Phase 5: if lines ever drift in the middle of a curved page, add more points along the edges. Watch the size
of the full export as pages add up.

Still open from Phase 4: once real marks have synced, look at the live processing time (10 ms limit) and errors.

**What the current code assumes:**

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
  files carry the ones their boards use.
- Objects may overlap and cross walls. Nothing warns about it.

**Decided with the plan (owner, 2026-12-23):**

- Sofa and rug can be occupied by default; stove and lamp can't.
- About 60 objects for the first eight themes, and about five for each later theme.
- The samples on the official book page are enough to recreate the four book boards.

### Phase 6 plan and record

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
  corner, counted from 1. `test-pages/tools/ask2.mjs` shows how; the app's own version belongs to 6B.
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

**Checks:** Vitest, typecheck, build, format. On the local runtime: 3 MB through the route, a real answer, a refusal, a missing header.
**Not checked:** the route on the live site, photos taken by hand (all pages were clean pictures), black and white pages.

### Phase 7 record (2026-12-24)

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

### Notes for later phases

- **Phase 3b storage:** the spec asks for a migration, but attempts are stored whole as JSON, so none was needed.
- **Phase 4:** history has no step limit, but a D1 row has a size limit. Check it before syncing history
  inside `doc`; steps are only ever added, so they can go in rows of their own. Attempts have the same limit and the
  same history. (Done in 4B and 4C.)
## Layout

- `src/model/`: the data model and board logic, with no DOM or React. `geometry.ts` (square and edge
  keys); `puzzle.ts`, `attempt.ts`, `photoImport.ts` (zod schemas, types, blank-record factories);
  `history.ts` (undo steps, shared by builder and attempts); `rooms.ts` (walls and rooms in step);
  `strokes.ts` (what a drag does); `library.ts` (find, copy, export, restore); `objectTypes.ts` (the palette's data, search,
  suggestions); `customObjects.ts` and `assets.ts` (own objects and pictures); `objects.ts` (placing, turning,
  stretching); `selection.ts` (several things at once); `labels.ts`; `people.ts` (pasting,
  initials, checklist); `play.ts` (marking, placing, shading, filling), `session.ts` (steps, labels, branches,
  tries, restart), `lists.ts`, `rules.ts`, `straighten.ts` (corners, projection, size guess), `tracing.ts` (page photos and where grids are on them), `initials.ts` (typing an initial), `reading.ts` (what Gemini is asked and what is taken from its answer), `walls.ts` (measuring printed walls), `pageReading.ts`, `assemble.ts` and `review.ts` (a page onto the board, and looking it over); `clueWords.ts` (terms, and names in clues); `portraits.ts`; `grids.ts`; `floors.ts`; `draft.ts` (the
  saved board and its history).
- `src/lib/`: `settings.ts` (choices kept on this device), `theme.ts`, `feedback.ts` (sound, vibration), `useHold.ts`, `envelopes.ts`, `readPage.ts` and `useReading.ts` (asking Gemini), `pages.ts` (page photos: shrinking, finding, straightening), `draftStore.ts` (IndexedDB; its header lists the stores), `useDraft.ts` (the open board and
  the library's actions), `useAttempt.ts` (the player's attempt and earlier ones), `useAssets.ts`, `sync.ts` (the sync itself), `syncStore.ts` (its side of the device storage), `syncApi.ts` (requests), `useSync.ts` (when it runs, tabs), `pictures.ts` (crop and shrink), `prefs.ts` (small choices), `files.ts` (share or download), `health.ts` (server and
  sign-in status).
- `src/components/`: `Builder.tsx` (tools, options, shortcuts), `Board.tsx` (pointers and drawing for one
  grid), `useViewport.tsx` (pan and zoom), `BoardArt.tsx` (floors, walls, name boxes, thumbnails),
  `RoomMenu.tsx`, `GridTabs.tsx`, `Palette.tsx`, `ObjectArt.tsx` and `art/` (original drawings), `CustomObjectForm.tsx`, `PicturePicker.tsx`, `Library.tsx`, `CaseDetails.tsx`, `PersonForm.tsx`,
  `SettingsSheet.tsx`, `HelpSheet.tsx`, `PrintSheet.tsx`, `ReadPage.tsx` (asking), `ReviewBar.tsx` (looking over), `Photos.tsx` (adding pages, the Photos tab), `LineUp.tsx` (corners and size), `PageView.tsx` (a page to pan, zoom and set
  corners on), `PagePanel.tsx` (the page beside the clues), `Portrait.tsx`, `TextField.tsx` (saves when left),
  `play/` (`Player.tsx` holds the tools, panel and keyboard; `PlayBoard.tsx` the strokes and drawing; `ClueText.tsx` clues with words to point at;
  `BoardMarks.tsx` marks on a still board; one file per tab), `NewBoard.tsx`, `WhichCopy.tsx` (which of two copies to use), `Sheet.tsx` (every dialog), `Icon.tsx`. `src/App.tsx` holds the header, notices and dialogs.
- `functions/api/`: Pages Functions. `_middleware.ts` checks sign-in before every route,
  `health.ts` is the status check, `[[path]].ts` is the 404 for unknown addresses. For sync: `changes.ts`,
  `records/[kind]/[id].ts`, `pictures/[id].ts`, and `sign-in.ts` (only sends the browser back to the app). `read.ts` passes questions to Gemini.
- `server/`: code shared by Functions. `access.ts` verifies the Access token, `records.ts` holds the sync rules and
  SQL, `http.ts` the answers, `gemini.ts` the call to Google, `wire.ts` how records travel (also for the browser).
- `pwa/`: `service-worker.js` (keeps the app's files on the device), `plugin.ts` (fills it in at build time and puts the
  home-screen icon in the page). `src/lib/useUpdate.ts` registers it. `scripts/make-icons.mjs` draws the PNG icons.
- `migrations/`: D1 migrations, applied by hand (`npm run db:remote`), never by a deploy.
- `tests/`: Vitest. `public/`: icon, manifest, `_headers`.
- `wrangler.jsonc`: D1 commands only. It has no `pages_build_output_dir` on purpose, so the bindings
  set in the Pages dashboard stay in charge.

## Rules (do not regress)

- The app never solves, hints, checks answers, or adds a mark. No field may hold a solution; the
  schemas reject unknown fields, so keep them strict.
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
- The service worker must never answer `/api/` or `/cdn-cgi/` (signing in happens there), never keep a redirected
  answer, and never take over without the player's tap.
- An edge is stored once: `h:r:c` is the top of square r,c and `v:r:c` is its left.
- Placements are keyed by person, so placing someone again moves them.
- Requests that change something need the header `X-Requested-With: XMLHttpRequest`, or the middleware refuses them.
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
- Every push to `master` deploys. Report the 7-character build number after each push; the page
  footer shows it.
- iPhone and computer are both targets (SPEC overrides the usual iPad default). Emulation is not a
  real-device check.
- A migration that has run remotely is never edited; add a new one.

## Environment

- Node.js 26 at `C:\Program Files\nodejs`. If `node` is missing in an open shell: Git Bash
  `export PATH="/c/Program Files/nodejs:$PATH"`; PowerShell `$env:Path = "C:\Program Files\nodejs;$env:Path"`.
  The laptop got Node on 2026-12-23. It has no `gh` and no Wrangler login.
- Stopping `npm run dev:cf` can leave a `workerd` process holding port 8788. If the port is busy, stop
  that process.
- `npm run dev:cf` serves `dist/` on http://localhost:8788 with local D1 and R2 (`.wrangler/state`);
  run `npm run db:local` once first, and `npm run build` after changes.
- For screen work, `npm run dev` alone is enough (http://localhost:5173). `/api/health` then answers 500
  unless `npm run dev:cf` is also running; that is expected.
- Built-in browser: take a screenshot before the first click by coordinates. To imitate touch, dispatch
  `PointerEvent`s with `pointerType: 'touch'` and replace `setPointerCapture` with an empty function
  first, because it rejects made-up pointer ids.
- A new hostname looked up before its DNS record exists stays "not found" on the home router for up to
  30 minutes. Create the record first, or test over cellular.

### Cloudflare setup

Created 2026-12-23 through the Cloudflare connector (free plan). Names and settings:

- D1 database `murdoku`; its id is in `wrangler.jsonc`. `0001_initial.sql` and `0002_sync.sql` are applied and
  recorded in `d1_migrations`, so `npm run db:remote` (needs `wrangler login`) continues from there.
- R2 bucket `murdoku-photos`, no public access.
- Pages project `murdoku`, Git integration: production branch `master`, build command
  `npm run build`, output `dist`, preview deployments off, fail closed. Production bindings: `DB`,
  `PHOTOS`. Production variables: `ACCESS_TEAM_DOMAIN` (team host name, no `https://`) and
  `ACCESS_AUD` (audience tags, separated by commas). Preview has none of these, so a preview could
  never reach real data. The build log's warning about an invalid Wrangler file is expected.
- One Access app, "Murdoku Board": self-hosted, path blank, owner-only policy, One-time PIN only,
  1-month session, no bypasses. It covers the custom domain, the project's `pages.dev` address and
  `*.` that address.

## Decided: do not raise again

- PC hosting or a tunnel — rejected 2026-12-23 — the spec requires Cloudflare only.
- Solver, hints, answer checking, automatic X marks — rejected 2026-12-23 — the player does it all.
- Claude connector (MCP server) — rejected 2026-12-23 — photo import happens inside the app.

## History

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
