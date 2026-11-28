// Pipeline test: synthetic OSM -> bake -> decode exactly like TileParser.cs and verify the result.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync('/tmp/hyd3d-test-');
execFileSync('node', [path.join(here, 'synthetic.mjs'), tmp + '/raw'], { stdio: 'inherit' });
execFileSync('node', [path.join(here, '..', 'bake.mjs'), '--offline', '--raw', tmp + '/raw', '--out', tmp + '/out', '--place', '17.3616,78.4747', '--radius', '1'], { stdio: 'inherit' });

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } };

function decode(buf) {
  const b = zlib.gunzipSync(buf);
  let o = 0;
  const u8 = () => b.readUInt8(o++), u16 = () => { const v = b.readUInt16LE(o); o += 2; return v; }, u32 = () => { const v = b.readUInt32LE(o); o += 4; return v; };
  const i32 = () => { const v = b.readInt32LE(o); o += 4; return v; }, f32 = () => { const v = b.readFloatLE(o); o += 4; return v; };
  const t = { magic: b.toString('ascii', 0, 4) }; o = 4;
  t.ver = u16(); u16(); t.ix = i32(); t.iy = i32(); t.ox = f32(); t.oz = f32();
  const ng = u8(); t.groups = [];
  for (let g = 0; g < ng; g++) {
    const id = u8(), hasUV = u8(), n = u32();
    const pos = new Int16Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + n * 6)); o += n * 6;
    const nor = new Int8Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + n * 4)); o += n * 4;
    const col = b.subarray(o, o + n * 4); o += n * 4;
    let uv = null; if (hasUV) { uv = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + n * 8)); o += n * 8; }
    t.groups.push({ id, n, pos, nor, col, uv });
  }
  const nc = u32(); t.coll = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + nc * 16)); o += nc * 16;
  const ns = u32(); t.segs = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + ns * 28)); o += ns * 28;
  t.rank = b.subarray(o, o + ns); o += ns;
  t.nameIdx = new Uint16Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + ns * 2)); o += ns * 2;
  const nn = u16(); t.names = [];
  for (let i = 0; i < nn; i++) { const l = u16(); t.names.push(b.toString('utf8', o, o + l)); o += l; }
  t.rest = b.length - o;
  return t;
}

const dir = tmp + '/out/v1';
const man = JSON.parse(fs.readFileSync(dir + '/manifest.json'));
ok(man.tiles.length === 9, 'manifest has 9 tiles');
for (const key of man.tiles) {
  const t = decode(fs.readFileSync(`${dir}/t/${key}.bin.gz`));
  ok(t.magic === 'HYD3' && t.ver === 1, key + ' header');
  ok(t.rest === 0, key + ' consumed all bytes (' + t.rest + ' left)');
  ok(`${t.ix}_${t.iy}` === key, key + ' ix/iy');
  let bad = 0, tris = 0, up = 0, maxR = 0;
  for (const g of t.groups) {
    ok(g.n % 3 === 0, key + ' group ' + g.id + ' vertex count multiple of 3');
    for (let i = 0; i < g.n; i += 3) {
      const P = k => [g.pos[(i + k) * 3] / 16, g.pos[(i + k) * 3 + 1] / 16, g.pos[(i + k) * 3 + 2] / 16];
      const a = P(0), bb = P(1), c = P(2);
      const u = [bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; // Unity: Vector3.Cross(b-a, c-a) = front normal
      const n = [g.nor[i * 4] / 127, g.nor[i * 4 + 1] / 127, g.nor[i * 4 + 2] / 127];
      const L = Math.hypot(...cr);
      if (L < 1e-4) continue; // quantised sliver
      tris++;
      if ((cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2]) / L < 0.5) bad++;
      if (n[1] > 0.9) up++;
      maxR = Math.max(maxR, Math.abs(a[0]), Math.abs(a[2]));
    }
  }
  ok(bad === 0, `${key}: ${bad}/${tris} triangles face the wrong way for Unity`);
  ok(maxR < 2000, key + ' positions in range');
  // collision + roads sanity: world coords near tile origin, north positive
  let far = 0;
  for (let i = 0; i < t.coll.length; i += 2) if (Math.hypot(t.coll[i] - t.ox, t.coll[i + 1] - t.oz) > 1700) far++;
  ok(far === 0, key + ' collision segments near tile');
  ok(t.segs.length / 7 === t.rank.length && t.rank.length === t.nameIdx.length, key + ' road arrays aligned');
  ok(Math.max(...t.nameIdx) < t.names.length, key + ' name indices valid');
  if (key === '7847_1736') {
    const fly = t.names.indexOf('Test Flyover');
    let maxY = 0; for (let j = 0; j < t.nameIdx.length; j++) if (t.nameIdx[j] === fly) maxY = Math.max(maxY, t.segs[j * 7 + 4], t.segs[j * 7 + 5]);
    ok(fly > 0 && maxY > 6, 'flyover elevated (max y ' + maxY.toFixed(1) + ')');
    // north check: tile 7847_1737 is north of 7847_1736 -> larger Z
    const tn = decode(fs.readFileSync(`${dir}/t/7847_1737.bin.gz`));
    ok(tn.oz > t.oz, 'north tile has larger Z (Unity north = +Z)');
    console.log(`${key}: groups ${t.groups.map(g => g.id + ':' + g.n).join(' ')}, coll ${t.coll.length / 4}, roads ${t.rank.length}, names ${t.names.length}, upward tris ${up}`);
  }
  ok(fs.statSync(`${dir}/m/${key}.png`).size > 500, key + ' minimap png');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll pipeline checks passed');
process.exitCode = fails ? 1 : 0;
