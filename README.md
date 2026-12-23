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

Then open http://localhost:8788. For live reload while editing, also run `npm run dev` and open the
address it prints; it passes `/api` requests to port 8788.

## Check it

```powershell
npm test
npm run build
npm run format:check
```
