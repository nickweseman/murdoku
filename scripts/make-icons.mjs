// Draws the PNG icons from the same shapes as public/icon.svg. Run it after changing the icon:
//   node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const INK = '#2b2733';
/** left, top, right, bottom and color on a 64 by 64 drawing. Later ones lie on top. */
const shapes = [
  [0, 0, 64, 64, '#f4efe4'],
  [12, 12, 36, 36, '#d9a98c'],
  [36, 12, 52, 36, '#9dbfae'],
  [12, 36, 52, 52, '#a9b7d6'],
  [10, 10, 54, 14, INK],
  [10, 50, 54, 54, INK],
  [10, 10, 14, 54, INK],
  [50, 10, 54, 54, INK],
  [34, 10, 38, 28, INK],
  [34, 30, 38, 38, INK],
  [10, 34, 26, 38, INK],
  [30, 34, 54, 38, INK],
];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** How much of pixel `i` lies between two edges, so edges between pixels look smooth. */
const cover = (i, scale, from, to) =>
  Math.max(0, Math.min((i + 1) * scale, to) - Math.max(i * scale, from)) / scale;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      let pixel = [0, 0, 0];
      for (const [left, top, right, bottom, color] of shapes) {
        const part = cover(x, 64 / size, left, right) * cover(y, 64 / size, top, bottom);
        if (part > 0) pixel = rgb(color).map((c, i) => c * part + pixel[i] * (1 - part));
      }
      pixel.forEach((c, i) => (row[1 + x * 3 + i] = Math.round(c)));
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('pwa', { recursive: true });
writeFileSync('pwa/home-screen-icon.png', png(180));
writeFileSync('public/icon-192.png', png(192));
writeFileSync('public/icon-512.png', png(512));
