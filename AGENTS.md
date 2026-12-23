# AGENTS.md

Murdoku Board: a private web app for building and hand-marking Murdoku boards from the puzzle books,
used by one person on a phone and a computer. React + Vite front end on Cloudflare Pages, with Pages
Functions, D1 (puzzles and attempts) and R2 (pictures), all behind Cloudflare Access.

Read `SPEC.md` before starting work. One phase at a time; stop at each phase's "Done when" for the
owner's sign-off. `CLAUDE.md` is the single line `@AGENTS.md`.

## Status (as of 2026-12-23)

- **Phase 0: built and deployed; waiting for the owner's sign-off.** First deploy: commit `7912577`.
  - Built: project setup, data model with validation, D1 schema, Access token check on every `/api`
    route, and an empty app that shows whether sign-in, database and picture storage work.
  - Checked locally: `npm test` 29/29, typecheck, build, format check. In the local Workers runtime,
    `/api/health` reports both services working, unknown `/api` addresses return 404, and with no
    Access settings every `/api` route returns 503.
  - Checked from outside, signed out: `/`, `/index.html`, `/api/health`, `/api/nope`, the manifest and
    `/assets/*` all return 302 to Access on the custom domain, the `pages.dev` address, a deployment
    address and an arbitrary preview address. A forged token also gets 302.
  - Checked by the owner on the phone, 2026-12-23: signed in on the custom domain, and all three status
    lines show Working. Not reported yet: the computer.

## Where work picks up next

1. The owner checks the custom domain on the computer, then approves Phase 0 and the plan below.
2. Phase 1, builder core, in a fresh session. Proposed order: SVG grid with pan and zoom; wall pen
   and eraser; rooms worked out from walls, plus room brush and rectangle; a small starter set of
   original objects with drag, stamp and quick actions; undo and redo; autosave on the device.
   Syncing to D1 is Phase 4, so Phase 1 saves in the browser only.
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
