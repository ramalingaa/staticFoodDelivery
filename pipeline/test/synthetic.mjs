// Synthetic Overpass responses for local testing only (NOT real map data).
import { tileBBox, slim, tkey } from '../../web/js/geo.js';
import fs from 'fs';
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
let id = 1, nid = 1;
const keys = [];
function tile(ix, iy) {
  const b = tileBBox(ix, iy), els = [];
  const L = (lat, lon) => ({ lat, lon });
  const way = (tags, pts, nodes) => els.push({ type: 'way', id: id++, tags, nodes: nodes || pts.map(() => nid++), geometry: pts });
  // road grid
  for (let i = 1; i < 10; i++) {
    const lat = b.s + i * 0.001, lon = b.w + i * 0.001;
    const cls = i === 5 ? 'primary' : i % 3 === 0 ? 'secondary' : 'residential';
    way({ highway: cls, name: `Test ${cls} ${i}` }, [L(lat, b.w - 0.0005), L(lat + 0.0002, b.w + 0.005), L(lat, b.e + 0.0005)]);
    way({ highway: i === 5 ? 'trunk' : 'residential', name: `Avenue ${i}` }, [L(b.s - 0.0005, lon), L(b.n + 0.0005, lon)]);
  }
  // buildings in blocks
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) for (let k = 0; k < 4; k++) {
    const la = b.s + i * 0.001 + 0.00015 + (k >> 1) * 0.00038, lo = b.w + j * 0.001 + 0.00015 + (k & 1) * 0.00038;
    const d = 0.00028, tags = { building: (i + j + k) % 7 === 0 ? 'apartments' : 'yes' };
    if ((i * 9 + j + k) % 23 === 0) tags['building:levels'] = String(10 + (i + j) % 15);
    way(tags, [L(la, lo), L(la, lo + d), L(la + d, lo + d), L(la + d * 0.5, lo + d * 0.3), L(la + d, lo), L(la, lo)]);
  }
  // flyover: two bridge pieces joined + ramps
  const n1 = nid++, n2 = nid++, n3 = nid++, n4 = nid++;
  const fl = b.s + 0.0055;
  way({ highway: 'primary', bridge: 'yes', layer: '1', name: 'Test Flyover' }, [L(fl, b.w + 0.0005), L(fl, b.w + 0.0045)], [n1, n2]);
  way({ highway: 'primary', bridge: 'yes', layer: '1', name: 'Test Flyover' }, [L(fl, b.w + 0.0045), L(fl, b.w + 0.0085)], [n2, n3]);
  way({ railway: 'subway', bridge: 'yes', layer: '2', name: 'Metro' }, [L(b.s + 0.0001, b.w + 0.0075), L(b.n - 0.0001, b.w + 0.0076)], [n4, nid++]);
  // lake (relation) + park
  const lk = [L(b.s + 0.0062, b.w + 0.0012), L(b.s + 0.0062, b.w + 0.0035), L(b.s + 0.0085, b.w + 0.0035), L(b.s + 0.0085, b.w + 0.0012)];
  els.push({ type: 'relation', id: id++, tags: { natural: 'water', type: 'multipolygon' }, members: [
    { type: 'way', ref: 1, role: 'outer', geometry: lk.slice(0, 3) }, { type: 'way', ref: 2, role: 'outer', geometry: [lk[2], lk[3], lk[0]] }] });
  way({ leisure: 'park' }, [L(b.s + 0.0012, b.w + 0.0062), L(b.s + 0.0012, b.w + 0.0088), L(b.s + 0.0038, b.w + 0.0088), L(b.s + 0.0038, b.w + 0.0062), L(b.s + 0.0012, b.w + 0.0062)]);
  way({ waterway: 'river', name: 'Test river' }, [L(b.s + 0.0003, b.w), L(b.s + 0.0009, b.e)]);
  const s = slim({ elements: els }, tkey(ix, iy));
  fs.writeFileSync(`${out}/${tkey(ix, iy)}.json`, JSON.stringify(s));
  keys.push(tkey(ix, iy));
}
for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) tile(7847 + dx, 1736 + dy);

console.log('wrote', keys.length, 'tiles');
