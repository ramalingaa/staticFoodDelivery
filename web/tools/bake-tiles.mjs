#!/usr/bin/env node
// Pre-bake Hyderabad OSM tiles into static JSON so the game doesn't depend on the public Overpass API.
//
//   node tools/bake-tiles.mjs                     # whole GHMC grid (~1,500 tiles), resumable
//   node tools/bake-tiles.mjs --place 17.3616,78.4747 --radius 3   # 7x7 tiles around a point
//   node tools/bake-tiles.mjs --endpoint https://your-overpass/api/interpreter --concurrency 4
//
// Writes tiles/<ix>_<iy>.json + tiles/manifest.json next to index.html. Deploy them with the site;
// the game loads baked tiles first and only falls back to Overpass for tiles that are missing.
// Be polite to the public Overpass servers: keep concurrency at 1-2, or run your own Overpass
// (docker: wiktorn/overpass-api) loaded with the Geofabrik "southern-zone" India extract.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOUNDS, TILE, tileBBox, tileOf, tileInBounds, tkey, overpassQuery, slim } from '../js/geo.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'tiles');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const endpoint = arg('endpoint', 'https://overpass-api.de/api/interpreter');
const conc = Math.max(1, +arg('concurrency', 1));
fs.mkdirSync(outDir, { recursive: true });

let list = [];
if (arg('place')) {
  const [lat, lon] = arg('place').split(',').map(Number), r = +arg('radius', 2), [cx, cy] = tileOf(lat, lon);
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (tileInBounds(cx + dx, cy + dy)) list.push([cx + dx, cy + dy]);
} else {
  const [x0, y0] = tileOf(BOUNDS.s, BOUNDS.w), [x1, y1] = tileOf(BOUNDS.n - TILE / 2, BOUNDS.e - TILE / 2);
  for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) list.push([ix, iy]);
}
const todo = list.filter(([ix, iy]) => !fs.existsSync(path.join(outDir, tkey(ix, iy) + '.json')));
console.log(`${list.length} tiles in range, ${todo.length} to fetch from ${endpoint}`);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let done = 0, failed = 0;
async function one([ix, iy]) {
  const key = tkey(ix, iy), q = overpassQuery(tileBBox(ix, iy));
  for (let a = 0; a < 6; a++) {
    try {
      const r = await fetch(endpoint, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'hyd3d-tile-baker' } });
      if (r.status === 429 || r.status >= 500) { await sleep(5000 * (a + 1)); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.remark && /error|timed out|memory/i.test(j.remark)) { await sleep(5000 * (a + 1)); continue; }
      const s = slim(j, key);
      fs.writeFileSync(path.join(outDir, key + '.json'), JSON.stringify(s));
      done++;
      process.stdout.write(`\r${done}/${todo.length} baked, ${failed} failed  (${key}: ${s.e.length} features)   `);
      return;
    } catch (e) { await sleep(3000 * (a + 1)); }
  }
  failed++;
}
const queue = todo.slice();
await Promise.all(Array.from({ length: conc }, async () => { while (queue.length) { await one(queue.shift()); await sleep(1000); } }));

const manifest = fs.readdirSync(outDir).filter(f => /^\d+_\d+\.json$/.test(f)).map(f => f.replace('.json', ''));
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
console.log(`\nmanifest: ${manifest.length} tiles. Failed: ${failed} (re-run to retry).`);
