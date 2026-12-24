// node scripts/book/compare.mjs [ids…] : puts every finished board beside its photo, six to a sheet.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  createCanvas,
  loadImage,
} from '../../test-pages/tools/node_modules/@napi-rs/canvas/index.js';
import { toPuzzle } from '../../src/model/transcript.ts';
import { folder, measureGrid, pageIds, pixels, readPage, toCanvas } from './pages.mjs';

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  logLevel: 'error',
});
const { Thumbnail } = await vite.ssrLoadModule('/src/components/BoardArt.tsx');
const SIDE = 480;
const pairs = [];
for (const id of pageIds()) {
  const { page, slips } = readPage(id);
  if (slips.length > 0 || page.kind !== 'case') continue;
  const photo = await pixels(id);
  const puzzle = toPuzzle(page, 'Compare', new Date());
  for (const [i, grid] of puzzle.grids.entries()) {
    const { flat } = await measureGrid(photo, page.grids[i]);
    const svg = renderToStaticMarkup(createElement(Thumbnail, { grid })).replace(
      '<svg ',
      `<svg xmlns="http://www.w3.org/2000/svg" width="${grid.columns * 60}" height="${grid.rows * 60}" `,
    );
    pairs.push([
      `${id}${puzzle.grids.length > 1 ? `-${i + 1}` : ''}`,
      toCanvas(flat),
      await loadImage(Buffer.from(svg)),
    ]);
  }
}
await vite.close();
fs.mkdirSync(new URL('out/', folder), { recursive: true });
for (let at = 0; at < pairs.length; at += 6) {
  const canvas = createCanvas(SIDE * 4 + 40, (SIDE + 10) * 3);
  const draw = canvas.getContext('2d');
  pairs.slice(at, at + 6).forEach(([name, ...pictures], n) => {
    pictures.forEach((picture, p) => {
      const scale = SIDE / Math.max(picture.width, picture.height);
      const x = (n % 2) * (SIDE * 2 + 20) + p * (SIDE + 5);
      draw.drawImage(
        picture,
        x,
        Math.floor(n / 2) * (SIDE + 10),
        picture.width * scale,
        picture.height * scale,
      );
    });
    draw.font = 'bold 26px sans-serif';
    draw.fillStyle = 'red';
    draw.fillText(name, (n % 2) * (SIDE * 2 + 20) + 4, Math.floor(n / 2) * (SIDE + 10) + 24);
  });
  const file = `out/compare-${pairs[at][0]}.jpg`;
  fs.writeFileSync(new URL(file, folder), canvas.toBuffer('image/jpeg', 88));
  console.log(`test-pages/book/${file}`);
}
