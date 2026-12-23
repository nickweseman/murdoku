# AGENTS.md

Murdoku Board: a private web app for building and hand-marking Murdoku boards from the puzzle books,
used by one person on a phone and a computer. React + Vite front end on Cloudflare Pages, with Pages
Functions, D1 (puzzles and attempts) and R2 (pictures), all behind Cloudflare Access.

Read `SPEC.md` before starting work. One phase at a time; stop at each phase's "Done when" for the
owner's sign-off. `CLAUDE.md` is the single line `@AGENTS.md`. The owner's conventions for all projects
are in `AGENTS-global.md`, one folder above this repo and not committed; read that too.

## Status (as of 2026-12-23)

- **Phase 0: CLOSED / PASS (owner, 2026-12-23).** Shipped: project setup, data model with validation,
  D1 schema, Access token check on every `/api` route, and an empty app with a live status page. Code
  commit `7912577`, setup notes `53e9997`.
  - Tests: `npm test` 29/29; typecheck, build and format check pass.
  - Signed out, every page and `/api` route tried returns 302 to Access on the custom domain, the
    `pages.dev` address, a deployment address and an arbitrary preview address.
  - The owner signed in on the phone and all three status lines show Working. A computer check was not
    separately reported before approval.
  - Full record, with the reasons behind each choice: "History" at the end of this file.
- **Phase 1: plan approved (owner, 2026-12-23), not started.**

## Where work picks up next

1. Phase 1, builder core, in a fresh session. Approved order: SVG grid with pan and zoom; wall pen
   and eraser; rooms worked out from walls, plus room brush and rectangle; a small starter set of
   original objects with drag, stamp and quick actions; undo and redo; autosave on the device.
   Syncing to D1 is Phase 4, so Phase 1 saves in the browser only.
2. Things to know before starting Phase 1:
   - `src/App.tsx` is only the Phase 0 status page, so Phase 1 replaces it. Keep the `Build` footer and
     a way to notice an expired sign-in (`src/lib/health.ts`).
   - Walls (`edges`) and rooms (`squares`) are stored separately and nothing keeps them in step yet.
     Phase 1 has to write that logic: walls to rooms, painted room to walls, and names and colors
     following the largest overlap. Put it in `src/model/` with tests, away from React.
   - The schemas don't check that a square is missing under a room or object, or that the outer border
     has walls. Decide how the builder treats those.
   - Open choice: where autosave lives. `localStorage` is simplest; IndexedDB has room for the photos
     and offline work in later phases. Settle it before writing autosave.
   - Tests run in Node without a browser page. Testing components would need a new dev dependency.
   - `GridSize` in `geometry.ts` has no limits; the 4 to 24 range is in `gridSchema`.
3. Known gap: the icon is SVG only. An iPhone home-screen icon needs a PNG, which may also need to be
   reachable without sign-in; settle this with the installable app work.

## Layout

- `src/`: React app. `src/model/` is the data model with no DOM or React: `geometry.ts` (square and
  edge keys), `puzzle.ts`, `attempt.ts`, `photoImport.ts` (zod schemas, types, and blank-record
  factories). `src/lib/health.ts` asks the server for its status.
- `functions/api/`: Pages Functions. `_middleware.ts` checks sign-in before every route,
  `health.ts` is the status check, `[[path]].ts` is the 404 for unknown addresses.
- `server/`: code shared by Functions. `access.ts` verifies the Access token.
- `migrations/`: D1 migrations, applied by hand (`npm run db:remote`), never by a deploy.
- `tests/`: Vitest. `public/`: icon, manifest, `_headers`.
- `wrangler.jsonc`: D1 commands only. It has no `pages_build_output_dir` on purpose, so the bindings
  set in the Pages dashboard stay in charge.

## Rules (do not regress)

- The app never solves, hints, checks answers, or adds a mark. No field may hold a solution; the
  schemas reject unknown fields, so keep them strict.
- Shading is worked out on screen and never saved.
- An edge is stored once: `h:r:c` is the top of square r,c and `v:r:c` is its left.
- Placements are keyed by person, so placing someone again moves them.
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

- A new hostname looked up before its DNS record exists stays "not found" on the home router for up to
  30 minutes. Create the record first, or test over cellular.

### Cloudflare setup

Created 2026-12-23 through the Cloudflare connector (free plan). Names and settings:

- D1 database `murdoku`; its id is in `wrangler.jsonc`. `0001_initial.sql` is applied and recorded in
  `d1_migrations`, so `npm run db:remote` (needs `wrangler login`) continues from there.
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
- Attempt history stores before and after values for each stroke. Phase 1 needs undo for the builder too;
  the puzzle schema has no history field, so that is still to be designed.
- The Access token is checked with the platform's own crypto, so there is no extra dependency. Signing keys
  are cached for an hour and fetched again when an unknown key appears.
- Only `/api` runs server code. The page files hold nothing private and Access already guards them.
- One Access app covers all three addresses, so there is one audience tag. `ACCESS_AUD` still accepts
  several.
- Preview deployments are off, and the project fails closed. Cloudflare's default would skip the server
  code once the free limit is reached.
- The status page treats a redirect as "signed out", because that is how an expired Access login answers.
- The repo is public (owner's choice), so `SPEC.md` has the private address and names removed. The
  original spec is git-ignored in the project folder.

**How it was set up**

- Cloudflare's dashboard sign-in fails its human check in the Claude desktop app's built-in browser, and
  Wrangler's sign-in has no permission for Access or DNS. The Cloudflare connector in Claude covers
  everything, so use that.
- Order used: database, bucket and Pages project; Access app; settings; tables; domain and DNS; first
  deploy. Locking the addresses before the first deploy meant nothing was ever public.
- The first migration was run through the connector and recorded in `d1_migrations` by hand.
- The custom domain showed "pending", then "error", for about two minutes before turning active.

**Checks:** as listed under Status, plus a fresh clone on 2026-12-23: `npm ci`, tests, build, format
check, `npm run db:local` and `npm run dev:cf` all worked from the README steps, and the live settings
were read back and match "Cloudflare setup".

**Not checked:** the site on the computer, dark and light themes on a real device, an expired sign-in on
the live site, and the API's own token check on the live site with Access out of the way (unit tests and
the local runtime cover it).
