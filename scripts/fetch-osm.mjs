import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, '.cache-osm');
const API = 'https://api.openstreetmap.org/api/0.6/map';
const USER_AGENT = 'wuhu-city-landscape/1.0 (Three.js city diorama; OSM data bake)';

// 覆盖芜湖轨道交通 1 号线（保顺路—白马山）与 2 号线（鸠兹广场—万春湖路）全线及沿线建成区
export const BBOX = { west: 118.3, south: 31.24, east: 118.496, north: 31.486 };
const TILE = 0.02;
const EXTRA_DIR = path.join(__dirname, '.cache-osm-extra');
const EXTRA_RELATIONS = [28656, 12567213];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function fetchTile(bbox, name, depth = 0) {
  const file = path.join(CACHE_DIR, `${name}.osm`);
  if (await exists(file)) {
    console.log(`cache ${name}`);
    return [file];
  }
  const url = `${API}?bbox=${bbox.west.toFixed(6)},${bbox.south.toFixed(6)},${bbox.east.toFixed(6)},${bbox.north.toFixed(6)}`;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      const text = await res.text();
      if (res.ok && text.includes('<osm') && !text.includes('too many nodes')) {
        await writeFile(file, text, 'utf8');
        const nodes = (text.match(/<node /g) || []).length;
        console.log(`ok    ${name}  ${(text.length / 1024).toFixed(0)} KB  ${nodes} nodes`);
        await sleep(900);
        return [file];
      }
      console.log(`retry ${name}: HTTP ${res.status} ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
      if (depth < 2 && (res.status === 400 || text.includes('too many nodes'))) {
        const midLon = (bbox.west + bbox.east) / 2;
        const midLat = (bbox.south + bbox.north) / 2;
        await sleep(1200);
        const parts = [
          { west: bbox.west, south: bbox.south, east: midLon, north: midLat },
          { west: midLon, south: bbox.south, east: bbox.east, north: midLat },
          { west: bbox.west, south: midLat, east: midLon, north: bbox.north },
          { west: midLon, south: midLat, east: bbox.east, north: bbox.north },
        ];
        const out = [];
        for (let i = 0; i < parts.length; i += 1) {
          out.push(...(await fetchTile(parts[i], `${name}_${i}`, depth + 1)));
        }
        return out;
      }
    } catch (error) {
      console.log(`retry ${name}: ${error.message}`);
    }
    await sleep(2500 * attempt);
  }
  throw new Error(`Could not fetch tile ${name}`);
}

await mkdir(CACHE_DIR, { recursive: true });
await mkdir(EXTRA_DIR, { recursive: true });

async function fetchExtraRelation(id) {
  const file = path.join(EXTRA_DIR, `rel_${id}.xml`);
  if (await exists(file)) {
    console.log(`cache rel_${id}`);
    return;
  }
  const url = `https://api.openstreetmap.org/api/0.6/relation/${id}/full`;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      const text = await res.text();
      if (res.ok && text.includes('<osm')) {
        await writeFile(file, text, 'utf8');
        console.log(`ok    rel_${id}  ${(text.length / 1024).toFixed(0)} KB`);
        await sleep(900);
        return;
      }
      console.log(`retry rel_${id}: HTTP ${res.status}`);
    } catch (error) {
      console.log(`retry rel_${id}: ${error.message}`);
    }
    await sleep(2500 * attempt);
  }
  throw new Error(`Could not fetch relation ${id}`);
}

for (const id of EXTRA_RELATIONS) await fetchExtraRelation(id);

const manifest = [];
for (let lon = BBOX.west; lon < BBOX.east - 1e-6; lon += TILE) {
  for (let lat = BBOX.south; lat < BBOX.north - 1e-6; lat += TILE) {
    const tile = {
      west: lon,
      south: lat,
      east: Math.min(lon + TILE, BBOX.east),
      north: Math.min(lat + TILE, BBOX.north),
    };
    const name = `tile_${lon.toFixed(2)}_${lat.toFixed(2)}`.replace(/\./g, '_');
    manifest.push(...(await fetchTile(tile, name)));
  }
}
const manifestFile = path.join(CACHE_DIR, 'manifest.json');
let previous = [];
try {
  previous = JSON.parse(await (await import('node:fs/promises')).readFile(manifestFile, 'utf8'));
} catch {}
await writeFile(manifestFile, JSON.stringify([...new Set([...previous, ...manifest])], null, 2));
console.log(`Fetched ${manifest.length} tiles into ${CACHE_DIR}`);
