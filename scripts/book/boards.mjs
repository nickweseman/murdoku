// node scripts/book/boards.mjs [ids…] : makes boards from the data files, as one file to import.
import fs from 'node:fs';
import { exportText, planImport } from '../../src/model/library.ts';
import { differsFromMap, toPuzzle } from '../../src/model/transcript.ts';
import { folder, pageIds, readPage } from './pages.mjs';

const { book } = JSON.parse(fs.readFileSync(new URL('book.json', folder), 'utf8'));
const now = new Date();
const boards = [];
const problems = [];
for (const id of pageIds()) {
  const { page, slips } = readPage(id);
  if (slips.length > 0) problems.push(`${id}: ${slips.join(' ')}`);
  else if (page.kind === 'case') {
    try {
      const puzzle = toPuzzle(page, page.book ?? book, now);
      const wrong = differsFromMap(page, puzzle);
      if (wrong.length > 0)
        problems.push(`${id}: the board differs from the map: ${wrong.join(', ')}`);
      boards.push(puzzle);
    } catch (error) {
      problems.push(`${id}: ${error.message}`);
    }
  }
}
const seen = new Map();
for (const { id, title } of boards) {
  if (seen.has(id)) problems.push(`${id} is both “${seen.get(id)}” and “${title}”.`);
  seen.set(id, title);
}
if (problems.length > 0) {
  console.log(`Nothing was written.\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const text = exportText(boards, { customObjects: [], pictures: {} }, now);
// The app's own import has to accept every board.
const plan = planImport(text, []);
if (plan?.added.length !== boards.length) throw new Error('The app would not take every board.');
const file = new URL('boards.json', folder);
fs.writeFileSync(file, text);
const open = boards.filter((board) => board.review);
console.log(
  `${boards.length} boards in test-pages/book/boards.json (${Math.round(text.length / 1024)} KB).`,
);
if (open.length > 0)
  console.log(`To look over in the app: ${open.map((b) => b.title).join(', ')}.`);
