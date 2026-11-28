#!/usr/bin/env node
// Bake Hyderabad (GHMC) map tiles for the game.
//
//   node bake.mjs                                   # whole GHMC grid (~1,560 tiles), resumable
//   node bake.mjs --place 17.3616,78.4747 --radius 2
//   node bake.mjs --raw ./raw --out ./out --concurrency 2 --endpoint https://overpass-api.de/api/interpreter
//   node bake.mjs --offline                         # rebuild outputs from ./raw only (no network)
//
// Per tile it writes:
//   raw/<key>.json          compact OSM extract (cache, lets you rebuild without re-downloading)
//   out/v1/t/<key>.bin.gz   Unity mesh tile (see src/encode.js)
//   out/v1/m/<key>.png      256px minimap image, north up
//   out/v1/j/<key>.json     same compact OSM extract for the web prototype
//   out/v1/manifest.json    list of baked tiles
import fs from 'node:fs';
import path from 'node:path';
import { BOUNDS, TILE, tileBBox, tileOf, tileInBounds, tkey, overpassQuery, slim, FORMAT } from '../web/js/geo.js';
import { build } from '../web/js/build.js';
import { encodeTile } from './src/encode.js';
import { miniPng } from './src/minimap.js';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const has = n => process.argv.includes('--' + n);
const rawDir = path.resolve(arg('raw', 'raw')), outDir = path.resolve(arg('out', 'out'), 'v1');
const endpoint = arg('endpoint', 'https://overpass-api.de/api/interpreter');
const conc = Math.max(1, +arg('concurrency', 2));
const offline = has('offline'), force = has('force');
for (const d of [rawDir, outDir + '/t', outDir + '/m', outDir + '/j']) fs.mkdirSync(d, { recursive: true });

let list = [];
if (arg('place')) {
  const [lat, lon] = arg('place').split(',').map(Number), r = +arg('radius', 2), [cx, cy] = tileOf(lat, lon);
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (tileInBounds(cx + dx, cy + dy)) list.push([cx + dx, cy + dy]);
} else {
  const [x0, y0] = tileOf(BOUNDS.s, BOUNDS.w), [x1, y1] = tileOf(BOUNDS.n - TILE / 2, BOUNDS.e - TILE / 2);
  for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) list.push([ix, iy]);
}
if (offline) list = list.filter(([ix, iy]) => fs.existsSync(path.join(rawDir, tkey(ix, iy) + '.json')));
const todo = force ? list : list.filter(([ix, iy]) => !fs.existsSync(path.join(outDir, 't', tkey(ix, iy) + '.bin.gz')));
console.log(`${list.length} tiles in range, ${todo.length} to bake${offline ? ' (offline)' : ' via ' + endpoint}`);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchRaw(ix, iy, key) {
  const f = path.join(rawDir, key + '.json');
  if (fs.existsSync(f)) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j.v === FORMAT) return j; }
  if (offline) throw new Error('missing raw ' + key);
  const q = overpassQuery(tileBBox(ix, iy));
  let last = '';
  for (let a = 0; a < 7; a++) {
    try {
      const r = await fetch(endpoint, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'hyderabad3d-baker/1.0' } });
      if (r.status === 429 || r.status >= 500) { last = 'HTTP ' + r.status; await sleep(6000 * (a + 1)); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.remark && /error|timed out|memory/i.test(j.remark)) { last = j.remark.slice(0, 80); await sleep(6000 * (a + 1)); continue; }
      const s = slim(j, key);
      fs.writeFileSync(f, JSON.stringify(s));
      return s;
    } catch (e) { last = e.message; await sleep(4000 * (a + 1)); }
  }
  throw new Error(last);
}

let done = 0, failed = 0, bytes = 0;
const fails = [];
async function one([ix, iy]) {
  const key = tkey(ix, iy);
  try {
    const raw = await fetchRaw(ix, iy, key);
    const out = build(raw, ix, iy, { pillarMesh: true });
    const enc = encodeTile(out, ix, iy);
    fs.writeFileSync(path.join(outDir, 't', key + '.bin.gz'), enc.gz);
    fs.writeFileSync(path.join(outDir, 'm', key + '.png'), await miniPng(out.mini, out.R));
    fs.writeFileSync(path.join(outDir, 'j', key + '.json'), JSON.stringify(raw));
    bytes += enc.gz.length; done++;
    process.stdout.write(`${process.stdout.isTTY ? '\r' : '\n'}${done}/${todo.length} baked, ${failed} failed, ${(bytes / 1048576).toFixed(1)} MB  (${key}: ${out.nB} bldg, ${out.nR} roads${enc.warn ? ', ' + enc.warn + ' clamped' : ''})      `);
  } catch (e) { failed++; fails.push(key + ': ' + e.message); }
}
const queue = todo.slice();
await Promise.all(Array.from({ length: conc }, async () => { while (queue.length) { await one(queue.shift()); if (!offline) await sleep(800); } }));

const tiles = fs.readdirSync(path.join(outDir, 't')).filter(f => f.endsWith('.bin.gz')).map(f => f.replace('.bin.gz', '')).sort();
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ v: 1, format: 'HYD3', built: new Date().toISOString(), tiles }));
console.log(`\nmanifest: ${tiles.length} tiles. Failed: ${failed}${fails.length ? '\n  ' + fails.slice(0, 20).join('\n  ') : ''}`);
if (failed && !has('allow-fail')) process.exitCode = 1;
