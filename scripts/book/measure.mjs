// node scripts/book/measure.mjs 8136 : straightens the grids of a page and prints what was measured.
// The data file only needs the corners, rows and columns of each grid for this.
import fs from 'node:fs';
import { folder, measureGrid, pageIds, pixels, readRaw, toCanvas } from './pages.mjs';

for (const id of pageIds()) {
  const photo = await pixels(id);
  for (const [i, grid] of readRaw(id).grids.entries()) {
    const { rows, columns } = grid;
    const { flat, size, copy, areaOf } = await measureGrid(photo, grid);
    const canvas = toCanvas(flat);
    const draw = canvas.getContext('2d');
    draw.font = `bold ${size * 0.15}px sans-serif`;
    draw.strokeStyle = '#00e0ff';
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const [x, y] = [(column + 0.5) * size, (row + 0.5) * size];
        draw.strokeRect(x, y, size, size);
        draw.fillStyle = 'rgba(255,255,255,.8)';
        draw.fillRect(x + 2, y + 2, size * 0.36, size * 0.18);
        draw.fillStyle = '#0033cc';
        draw.fillText(`${row + 1},${column + 1}`, x + 4, y + size * 0.15);
      }
    }
    fs.mkdirSync(new URL('out/', folder), { recursive: true });
    fs.writeFileSync(new URL(`out/${id}-${i}.jpg`, folder), canvas.toBuffer('image/jpeg', 85));
    const print = (letter) => {
      for (let row = 0; row < rows; row++) {
        console.log(
          Array.from({ length: columns }, (_, column) => letter(`${row},${column}`)).join(''),
        );
      }
    };
    console.log(`${id} grid ${i + 1}: test-pages/book/out/${id}-${i}.jpg`);
    console.log(
      copy
        ? 'The small copy was found.'
        : 'NO small copy: areas come from the board and are less sure.',
    );
    console.log('Areas (any letters, "." is cut away, a room in two pieces gets two letters):');
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    print((square) => letters[areaOf[square] % 52] ?? '.');
    if (!copy) continue;
    console.log('Gray on the small copy (#), under a finger (?):');
    print((square) =>
      copy.missing.has(square)
        ? '.'
        : copy.hidden.has(square)
          ? '?'
          : copy.blocked.has(square)
            ? '#'
            : '-',
    );
  }
}
