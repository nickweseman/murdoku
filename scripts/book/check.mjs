// node scripts/book/check.mjs [ids…] : finds slips in the data files and compares them with the photo.
import { edgeKey, parseSquare } from '../../src/model/geometry.ts';
import { edgeSquares } from '../../src/model/rooms.ts';
import { measureGrid, pageIds, pixels, readPage } from './pages.mjs';

const fromOne = (square) => {
  const { row, column } = parseSquare(square);
  return `${row + 1},${column + 1}`;
};
let bad = 0;
for (const id of pageIds()) {
  const { page, slips } = readPage(id);
  const look = [];
  const photo = page?.grids.length && slips.length === 0 && (await pixels(id));
  for (const [i, grid] of (photo ? page.grids : []).entries()) {
    const { lines, copy } = await measureGrid(photo, grid);
    const say = (text) => look.push(`grid ${i + 1}: ${text}`);
    const letter = (square) => {
      const { row, column } = parseSquare(square);
      return grid.map[row]?.[column] ?? '.';
    };
    const inner = new Set(
      grid.innerWalls.map(({ square, side }) => {
        const { row, column } = parseSquare(square);
        return edgeKey(row - 1, column - 1, side);
      }),
    );
    const wrong = [...(copy?.lines ?? lines)].flatMap(([edge, share]) => {
      const [a, b] = edgeSquares(edge);
      if (letter(a) === '.' && letter(b) === '.') return [];
      const isWall = letter(a) !== letter(b) || inner.has(edge);
      if (isWall === share > 0.5 || copy?.hidden.has(a) || copy?.hidden.has(b)) return [];
      return [`${fromOne(a)}|${fromOne(b)} ${isWall ? 'wall' : 'open'} in the file`];
    });
    const source = copy ? 'the small copy' : 'the board (less sure)';
    if (wrong.length > 0)
      say(`${wrong.length} lines differ from ${source}: ${wrong.slice(0, 12).join('; ')}`);
    if (!copy) continue;
    const blocked = new Set(grid.objects.filter((o) => !o.canBeOccupied).flatMap((o) => o.squares));
    const gray = [...copy.blocked].map(fromOne);
    const extra = gray.filter((square) => !blocked.has(square));
    const hidden = new Set([...copy.hidden].map(fromOne));
    const white = [...blocked].filter((square) => !gray.includes(square) && !hidden.has(square));
    if (extra.length > 0) say(`gray, but nothing blocks: ${extra.join(' ')}`);
    if (white.length > 0) say(`blocked, but not gray: ${white.join(' ')}`);
  }
  if (slips.length > 0) bad++;
  const lines = [
    ...slips.map((slip) => `FIX ${slip}`),
    ...look.map((text) => `look again: ${text}`),
  ];
  console.log(id, lines.length > 0 ? `\n  ${lines.join('\n  ')}` : 'ok');
}
console.log(bad > 0 ? `${bad} pages can't become boards yet.` : 'Every page can become a board.');
process.exitCode = bad > 0 ? 1 : 0;
