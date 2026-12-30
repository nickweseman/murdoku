# Murdoku Board

A private board builder and marking sheet for Murdoku puzzles in the books. It replaces pencil and
paper: it never solves a puzzle, gives hints or checks an answer.

Murdoku is a trademark of Digivoid Studios. This is an unofficial personal tool that contains none
of the official site's code, art or puzzles.

- `SPEC.md`: what it does, and the build phases
- `AGENTS.md`: current status, layout, setup and decisions

## Run it locally

```powershell
npm install
npm run db:local
npm run build
npm run dev:cf
```

Then open http://localhost:8788. For live reload while editing, run `npm run dev` and open the
address it prints. It passes `/api` requests to port 8788, so keep `npm run dev:cf` running too if you need
them; the board builder doesn't.

## Deploy

Push to `master` = full production deploy (including remote D1 migrations) via Cloudflare Pages Git
integration; no manual deploy or migration step remains.

- During Cloudflare Pages `master` builds (`CF_PAGES=1` and `CF_PAGES_BRANCH=master`), `npm run build`
  (`scripts/build.mjs`) runs `npx --yes wrangler@4 d1 migrations apply DB --remote --force` **before**
  typecheck and `vite build`. If a migration fails, the build exits non-zero and aborts the deploy so
  new code never ships ahead of its schema.
- Local builds and non-`master` builds skip remote migrations and run `npm run build:app` only.
- **Rollback:** Roll back application code from Cloudflare Pages Deployments (or `git revert` and
  push to `master`). For database rollback, restore a D1 Time Travel bookmark and bump
  `sync_state.epoch` (see `AGENTS.md` → *Bringing back an older database*).
- **Required Cloudflare Pages Production variables & secrets (names only):**
  - `ACCESS_TEAM_DOMAIN` (plain text)
  - `ACCESS_AUD` (plain text)
  - `GEMINI_API_KEY` (secret)
  - `CLOUDFLARE_API_TOKEN` (secret — D1 migrations during Pages `master` builds)
  - `CLOUDFLARE_ACCOUNT_ID` (secret — D1 migrations during Pages `master` builds)

## Check it

```powershell
npm test
npm run build
npm run format:check
```
