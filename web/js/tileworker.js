// Tile worker: fetch (IndexedDB cache -> baked static tile -> Overpass) and turn OSM into game geometry.
import { tileBBox, overpassQuery, slim, FORMAT } from './geo.js';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
let epIdx = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- IndexedDB cache ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise(res => {
    try {
      const r = indexedDB.open('hyd3d', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('tiles');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  return dbp;
}
async function idb(mode, key, val) {
  const d = await db();
  if (!d) return null;
  return new Promise(res => {
    try {
      const st = d.transaction('tiles', mode).objectStore('tiles');
      const q = mode === 'readonly' ? st.get(key) : st.put(val, key);
      q.onsuccess = () => res(mode === 'readonly' ? q.result || null : true);
      q.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}

async function getTile(key, ix, iy, base, baked) {
  const c = await idb('readonly', key);
  if (c && c.v === FORMAT) return [c, 'cache'];
  if (baked) {
    try {
      const r = await fetch(base + 'tiles/' + key + '.json');
      if (r.ok) { const j = await r.json(); if (j.v === FORMAT) { idb('readwrite', key, j); return [j, 'baked']; } }
    } catch (e) { /* fall through to Overpass */ }
  }
  const q = overpassQuery(tileBBox(ix, iy));
  let last = 'unknown error';
  for (let a = 0; a < 8; a++) {
    const i = (epIdx + a) % ENDPOINTS.length;
    postMessage({ type: 'status', key, msg: a ? `retry ${a} (${last})` : 'downloading' });
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 140000);
      const r = await fetch(ENDPOINTS[i], {
        method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ctl.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      clearTimeout(to);
      if (!r.ok) { last = 'HTTP ' + r.status; await sleep(r.status === 429 ? 4000 + a * 3000 : 1500 + a * 1500); continue; }
      const j = await r.json();
      if (j.remark && /error|timed out|memory/i.test(j.remark)) { last = 'server busy'; await sleep(3000); continue; }
      const s = slim(j, key);
      epIdx = i;
      idb('readwrite', key, s);
      return [s, 'overpass'];
    } catch (e) { last = e.name === 'AbortError' ? 'timeout' : 'network'; await sleep(1500 + a * 1500); }
  }
  throw new Error(last);
}

import { build } from './build.js';

// ---------- minimap tile image ----------
function drawMini(m, R, size) {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const cv = new OffscreenCanvas(size, size), g = cv.getContext('2d');
  const sx = size / (R.x1 - R.x0), sz = size / (R.z1 - R.z0);
  const X = x => (x - R.x0) * sx, Z = z => (z - R.z0) * sz;
  g.fillStyle = '#e7dcc6'; g.fillRect(0, 0, size, size);
  const poly = (ring, holes) => {
    g.beginPath();
    for (const r of [ring, ...(holes || [])]) { r.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.closePath(); }
    g.fill('evenodd');
  };
  const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`;
  for (const a of m.green) { g.fillStyle = css(a.c); poly(a.poly, a.holes); }
  g.fillStyle = '#7fb9d8'; g.strokeStyle = '#7fb9d8'; g.lineCap = 'round';
  for (const a of m.water) {
    if (a.poly) poly(a.poly, a.holes);
    else { g.lineWidth = Math.max(1, a.w * sx); g.beginPath(); for (let i = 0; i < a.line.length; i += 3) i ? g.lineTo(X(a.line[i]), Z(a.line[i + 1])) : g.moveTo(X(a.line[i]), Z(a.line[i + 1])); g.stroke(); }
  }
  g.fillStyle = '#cfc2ab';
  for (const b of m.bld) poly(b);
  g.strokeStyle = '#8a8178'; g.lineWidth = 1; g.setLineDash([3, 3]);
  for (const run of m.rail) { g.beginPath(); for (let i = 0; i < run.length; i += 3) i ? g.lineTo(X(run[i]), Z(run[i + 1])) : g.moveTo(X(run[i]), Z(run[i + 1])); g.stroke(); }
  g.setLineDash([]);
  m.roads.sort((a, b) => a[2] - b[2]);
  for (const [run, w, rank] of m.roads) {
    g.strokeStyle = rank >= 8 ? '#f0a04b' : rank >= 5 ? '#f6d36b' : '#ffffff';
    g.lineWidth = Math.max(rank >= 5 ? 2 : 1, w * sx * 1.2);
    g.beginPath();
    for (let i = 0; i < run.length; i += 3) i ? g.lineTo(X(run[i]), Z(run[i + 1])) : g.moveTo(X(run[i]), Z(run[i + 1]));
    g.stroke();
  }
  return cv.transferToImageBitmap();
}

// ---------- message loop ----------
onmessage = async ev => {
  const { key, ix, iy, base, baked } = ev.data;
  try {
    const [data, src] = await getTile(key, ix, iy, base, baked);
    postMessage({ type: 'status', key, msg: 'building' });
    const t0 = performance.now();
    const out = build(data, ix, iy);
    const bmp = drawMini(out.mini, out.R, 256);
    delete out.mini;
    const tr = [out.pillars.buffer, out.coll.buffer, out.segs.buffer, out.segRank.buffer, out.segName.buffer];
    for (const g of Object.values(out.groups)) if (g) for (const a of [g.p, g.n, g.c, g.uv]) if (a) tr.push(a.buffer);
    if (bmp) tr.push(bmp);
    postMessage({ type: 'tile', key, src, ms: Math.round(performance.now() - t0), out, bmp }, tr);
  } catch (err) {
    postMessage({ type: 'error', key, msg: String(err && err.message || err) });
  }
};
