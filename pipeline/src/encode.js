// Encode a built tile into the compact binary format the Unity client reads (HYD3 v1).
//
// Coordinates are converted to Unity's left-handed frame: X = east, Y = up, Z = north (Z = -z of the web build).
// Mirroring the Z axis flips handedness, so the 2nd and 3rd vertex of every triangle are swapped to keep
// Unity's front face (Vector3.Cross(b - a, c - a)) pointing the same way as the stored normal.
//
// Layout (little-endian):
//   char[4] "HYD3" | u16 version=1 | u16 flags=0 | i32 ix | i32 iy | f32 originX | f32 originZ
//   u8 groupCount, then per group:
//     u8 id | u8 hasUV | u32 vertexCount
//     i16[3*n] position (metres * 16, relative to origin) | i8[4*n] normal (xyz*127, pad)
//     u8[4*n] colour RGBA | f32[2*n] uv (only if hasUV)
//   u32 collisionSegCount, f32[4*n] (x1,z1,x2,z2 world)
//   u32 roadSegCount, f32[7*n] (x1,z1,x2,z2,y1,y2,width world) | u8[n] rank | u16[n] nameIndex
//   u16 nameCount, then per name: u16 byteLength + UTF-8 bytes
// Triangles are unindexed: vertices 0,1,2 form the first triangle, and so on.
import { gzipSync } from 'node:zlib';

export const GROUP_IDS = { walls: 0, solid: 1, roadM: 2, roadP: 3, deck: 4, water: 5, green: 6 };
const Q = 16;

export function encodeTile(out, ix, iy) {
  const R = out.R;
  const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2; // web frame
  const parts = [];
  let warn = 0;
  const hdr = Buffer.alloc(4 + 2 + 2 + 4 + 4 + 4 + 4 + 1);
  hdr.write('HYD3', 0, 'ascii'); hdr.writeUInt16LE(1, 4); hdr.writeUInt16LE(0, 6);
  hdr.writeInt32LE(ix, 8); hdr.writeInt32LE(iy, 12);
  hdr.writeFloatLE(cx, 16); hdr.writeFloatLE(-cz, 20);
  const groups = Object.entries(out.groups).filter(([, g]) => g && g.p.length);
  hdr.writeUInt8(groups.length, 24);
  parts.push(hdr);
  for (const [name, g] of groups) {
    const n = g.p.length / 3, hasUV = g.uv ? 1 : 0;
    const gh = Buffer.alloc(6);
    gh.writeUInt8(GROUP_IDS[name], 0); gh.writeUInt8(hasUV, 1); gh.writeUInt32LE(n, 2);
    const pos = new Int16Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4);
    const src = i => i - (i % 3) + [0, 2, 1][i % 3]; // winding swap
    const uvOut = hasUV ? new Float32Array(n * 2) : null;
    for (let d = 0; d < n; d++) {
      const i = src(d);
      if (uvOut) { uvOut[d * 2] = g.uv[i * 2]; uvOut[d * 2 + 1] = g.uv[i * 2 + 1]; }
      const x = (g.p[i * 3] - cx) * Q, y = g.p[i * 3 + 1] * Q, z = -(g.p[i * 3 + 2] - cz) * Q;
      if (Math.abs(x) > 32767 || Math.abs(z) > 32767 || Math.abs(y) > 32767) warn++;
      pos[d * 3] = clamp16(x); pos[d * 3 + 1] = clamp16(y); pos[d * 3 + 2] = clamp16(z);
      nor[d * 4] = Math.round(g.n[i * 3] * 127); nor[d * 4 + 1] = Math.round(g.n[i * 3 + 1] * 127); nor[d * 4 + 2] = Math.round(-g.n[i * 3 + 2] * 127);
      col[d * 4] = to8(g.c[i * 3]); col[d * 4 + 1] = to8(g.c[i * 3 + 1]); col[d * 4 + 2] = to8(g.c[i * 3 + 2]); col[d * 4 + 3] = 255;
    }
    parts.push(gh, Buffer.from(pos.buffer), Buffer.from(nor.buffer), Buffer.from(col.buffer));
    if (hasUV) parts.push(Buffer.from(uvOut.buffer));
  }
  // collision segments
  const c = out.coll, nc = c.length / 4, cb = new Float32Array(nc * 4);
  for (let i = 0; i < nc; i++) { cb[i * 4] = c[i * 4]; cb[i * 4 + 1] = -c[i * 4 + 1]; cb[i * 4 + 2] = c[i * 4 + 2]; cb[i * 4 + 3] = -c[i * 4 + 3]; }
  parts.push(u32(nc), Buffer.from(cb.buffer));
  // road segments
  const s = out.segs, ns = s.length / 7, sb = new Float32Array(ns * 7);
  for (let i = 0; i < ns; i++) {
    const o = i * 7;
    sb[o] = s[o]; sb[o + 1] = -s[o + 1]; sb[o + 2] = s[o + 2]; sb[o + 3] = -s[o + 3]; sb[o + 4] = s[o + 4]; sb[o + 5] = s[o + 5]; sb[o + 6] = s[o + 6];
  }
  parts.push(u32(ns), Buffer.from(sb.buffer), Buffer.from(out.segRank.buffer, out.segRank.byteOffset, ns), Buffer.from(new Uint16Array(out.segName).buffer));
  // names
  const nb = Buffer.alloc(2); nb.writeUInt16LE(out.names.length); parts.push(nb);
  for (const nm of out.names) { const b = Buffer.from(nm, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); parts.push(l, b); }
  const raw = Buffer.concat(parts);
  return { raw, gz: gzipSync(raw, { level: 9 }), warn };
}
const clamp16 = v => Math.max(-32767, Math.min(32767, Math.round(v)));
const to8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; }
