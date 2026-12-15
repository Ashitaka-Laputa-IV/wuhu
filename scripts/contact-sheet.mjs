import sharp from 'sharp';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
const dir = path.join(process.cwd(), 'artifacts', 'shots');
const prefix = process.argv[2] || '';
const cols = Number(process.argv[3] || 3);
const cellW = Number(process.argv[4] || 640);
const cellH = Math.round(cellW * 900 / 1440);
const re = prefix ? new RegExp(prefix) : /.*/;
const files = (await readdir(dir)).filter((f) => f.endsWith('.png') && re.test(f) && !f.startsWith('sheet')).sort();
const rows = Math.ceil(files.length / cols);
const sheet = sharp({ create: { width: cols * cellW, height: rows * cellH, channels: 3, background: '#0b1220' } });
const comps = [];
for (let i = 0; i < files.length; i += 1) {
  const buf = await sharp(path.join(dir, files[i])).resize(cellW, cellH, { fit: 'fill' }).png().toBuffer();
  comps.push({ input: buf, left: (i % cols) * cellW, top: Math.floor(i / cols) * cellH });
  console.log(i, files[i]);
}
const name = path.join(dir, `sheet_${String(prefix || 'all').replace(/[^a-z0-9]/gi, '_')}.jpg`);
await sheet.composite(comps).jpeg({ quality: 80 }).toFile(name);
console.log('sheet', name, cols * cellW, rows * cellH, files.length);
