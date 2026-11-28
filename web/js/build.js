// Shared OSM -> game geometry builder. Used by the browser tile worker AND the Node bake pipeline.
import earcut from '../vendor/earcut.js';
import { toXZ, tileRect } from './geo.js';
const CHARMINAR = toXZ(17.36156, 78.47466);

// ---------- geometry buffers ----------
class Buf {
  constructor(uv) { this.p = []; this.n = []; this.c = []; this.uv = uv ? [] : null; }
  out() {
    if (!this.p.length) return null;
    return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), uv: this.uv ? new Float32Array(this.uv) : null };
  }
}
const UP = [0, 1, 0];
function tri(B, a, b, c, ua, ub, uc, col, want) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { let t = b; b = c; c = t; t = ub; ub = uc; uc = t; nx = -nx; ny = -ny; nz = -nz; }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9) return;
  nx /= l; ny /= l; nz /= l;
  B.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  B.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  B.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  if (B.uv) B.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
}
const Z2 = [0, 0];
function quad(B, a, b, c, d, ua, ub, uc, ud, col, want) {
  tri(B, a, b, c, ua || Z2, ub || Z2, uc || Z2, col, want);
  tri(B, a, c, d, ua || Z2, uc || Z2, ud || Z2, col, want);
}
const hex = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
function hash(id, salt = 0) {
  let h = (Number(id % 2147483647) ^ (salt * 374761393)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------- 2D helpers ----------
function toPts(c) { const p = []; for (let i = 0; i < c.length; i += 2) p.push(toXZ(c[i], c[i + 1])); return p; }
function area(r) { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function openRing(r) { const a = r[0], b = r[r.length - 1]; if (r.length > 1 && Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3) r = r.slice(0, -1); return r; }
function inPoly(pt, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < (r[j][0] - r[i][0]) * (pt[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
}
// Join relation member ways into closed rings
function assemble(lines) {
  const segs = lines.map(toPts), rings = [];
  const eq = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
  while (segs.length) {
    let ring = segs.pop();
    let guard = 0;
    while (!eq(ring[0], ring[ring.length - 1]) && guard++ < 500) {
      const end = ring[ring.length - 1];
      let k = segs.findIndex(s => eq(s[0], end) || eq(s[s.length - 1], end));
      if (k < 0) break;
      let s = segs.splice(k, 1)[0];
      if (!eq(s[0], end)) s = s.slice().reverse();
      ring = ring.concat(s.slice(1));
    }
    ring = openRing(ring);
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}
function polygonsOf(e) {
  if (e.k === 'w') {
    const r = toPts(e.c);
    const a = r[0], b = r[r.length - 1];
    if (r.length < 4 || Math.abs(a[0] - b[0]) > 0.05 || Math.abs(a[1] - b[1]) > 0.05) return [];
    return [{ outer: openRing(r), holes: [] }];
  }
  const outers = assemble(e.m.filter(m => m.r === 'outer').map(m => m.c));
  const inners = assemble(e.m.filter(m => m.r === 'inner').map(m => m.c));
  const polys = outers.map(o => ({ outer: o, holes: [] }));
  for (const h of inners) { const p = polys.find(pl => inPoly(h[0], pl.outer)); if (p) p.holes.push(h); }
  return polys;
}
// Sutherland-Hodgman clip of a ring against the tile rectangle
function clipRing(ring, R) {
  let out = ring;
  const edges = [[0, R.x0, 1], [0, R.x1, -1], [1, R.z0, 1], [1, R.z1, -1]];
  for (const [ax, v, sgn] of edges) {
    const inp = out; out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const p = inp[i], q = inp[(i + 1) % inp.length];
      const pin = (p[ax] - v) * sgn >= 0, qin = (q[ax] - v) * sgn >= 0;
      if (pin) out.push(p);
      if (pin !== qin) {
        const t = (v - p[ax]) / (q[ax] - p[ax]);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out.length >= 3 ? out : null;
}
// Liang-Barsky clip of a polyline [x,z,s,...] into runs inside the rectangle
function clipLine(P, R) {
  const runs = []; let cur = null;
  for (let i = 0; i + 3 < P.length; i += 3) {
    const x0 = P[i], z0 = P[i + 1], s0 = P[i + 2], x1 = P[i + 3], z1 = P[i + 4], s1 = P[i + 5];
    const dx = x1 - x0, dz = z1 - z0;
    const p = [-dx, dx, -dz, dz], q = [x0 - R.x0, R.x1 - x0, z0 - R.z0, R.z1 - z0];
    let t0 = 0, t1 = 1, ok = true;
    for (let k = 0; k < 4; k++) {
      if (p[k] === 0) { if (q[k] < 0) { ok = false; break; } }
      else {
        const t = q[k] / p[k];
        if (p[k] < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
        else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
      }
    }
    if (!ok) { cur = null; continue; }
    if (!cur || t0 > 0) { cur = []; runs.push(cur); cur.push(x0 + dx * t0, z0 + dz * t0, s0 + (s1 - s0) * t0); }
    cur.push(x0 + dx * t1, z0 + dz * t1, s0 + (s1 - s0) * t1);
    if (t1 < 1) cur = null;
  }
  return runs.filter(r => r.length >= 6);
}
function lineWithS(c) {
  const P = []; let s = 0, px = 0, pz = 0;
  for (let i = 0; i < c.length; i += 2) {
    const [x, z] = toXZ(c[i], c[i + 1]);
    if (i) { const d = Math.hypot(x - px, z - pz); if (d < 0.05) continue; s += d; }
    P.push(x, z, s); px = x; pz = z;
  }
  return P;
}

// Ribbon along a run. Returns edge arrays for skirts.
function ribbon(B, run, w, yf, col, vScale, cross) {
  const n = run.length / 3, L = [], Rr = [];
  for (let i = 0; i < n; i++) {
    const x = run[i * 3], z = run[i * 3 + 1], s = run[i * 3 + 2];
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let tx, tz, m = 1;
    if (i > 0 && i < n - 1) {
      let ax = x - run[a * 3], az = z - run[a * 3 + 1]; const la = Math.hypot(ax, az) || 1; ax /= la; az /= la;
      let bx = run[b * 3] - x, bz = run[b * 3 + 1] - z; const lb = Math.hypot(bx, bz) || 1; bx /= lb; bz /= lb;
      tx = ax + bx; tz = az + bz;
      const lt = Math.hypot(tx, tz);
      if (lt < 1e-3) { tx = ax; tz = az; } else { tx /= lt; tz /= lt; }
      m = 1 / Math.max(0.4, -az * -tz + ax * tx);
    } else {
      tx = run[b * 3] - run[a * 3]; tz = run[b * 3 + 1] - run[a * 3 + 1];
      const lt = Math.hypot(tx, tz) || 1; tx /= lt; tz /= lt;
    }
    const nx = -tz, nz = tx, h = (w / 2) * Math.min(m, 2.5), y = yf(s);
    L.push([x + nx * h, y, z + nz * h, s]); Rr.push([x - nx * h, y, z - nz * h, s]);
  }
  for (let i = 0; i < n - 1; i++) {
    const v0 = L[i][3] * vScale, v1 = L[i + 1][3] * vScale;
    quad(B, L[i], Rr[i], Rr[i + 1], L[i + 1], [0, v0], [1, v0], [1, v1], [0, v1], col, UP);
  }
  if (cross) { // skirts + parapets for elevated decks
    const conc = hex(0xb9b3a7), under = hex(0x8d877d);
    for (const [E, sgn] of [[L, 1], [Rr, -1]]) {
      for (let i = 0; i < n - 1; i++) {
        const a = E[i], b = E[i + 1];
        if (a[1] < 0.6 && b[1] < 0.6) continue;
        const dx = b[0] - a[0], dz = b[2] - a[2];
        const ox = -dz * sgn, oz = dx * sgn; // outward (left side for L)
        const lo = Math.hypot(ox, oz) || 1, want = [ox / lo, 0, oz / lo];
        quad(B, [a[0], a[1] - 1.3, a[2]], [b[0], b[1] - 1.3, b[2]], [b[0], b[1] + 0.9, b[2]], [a[0], a[1] + 0.9, a[2]], 0, 0, 0, 0, conc, want);
        quad(B, [a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1] + 0.9, b[2]], [a[0], a[1] + 0.9, a[2]], 0, 0, 0, 0, conc, [-want[0], 0, -want[2]]);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      if (L[i][1] < 0.6 && L[i + 1][1] < 0.6) continue;
      const d = p => [p[0], p[1] - 1.3, p[2]];
      quad(B, d(L[i]), d(Rr[i]), d(Rr[i + 1]), d(L[i + 1]), 0, 0, 0, 0, under, [0, -1, 0]);
    }
  }
  return L;
}

function flatPoly(B, outer, holes, y, col) {
  const data = [], hi = [];
  for (const p of outer) data.push(p[0], p[1]);
  for (const h of holes) { hi.push(data.length / 2); for (const p of h) data.push(p[0], p[1]); }
  const idx = earcut(data, hi.length ? hi : null);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 2, b = idx[i + 1] * 2, c = idx[i + 2] * 2;
    tri(B, [data[a], y, data[a + 1]], [data[b], y, data[b + 1]], [data[c], y, data[c + 1]], Z2, Z2, Z2, col, UP);
  }
  return { data, hi };
}

// ---------- classification ----------
const ROAD = { // width, y, rank, marked, colour
  motorway: [15, 0.42, 9, 1], trunk: [13, 0.4, 8, 1], primary: [11, 0.38, 7, 1], secondary: [9, 0.36, 6, 1], tertiary: [7.5, 0.34, 5, 1],
  motorway_link: [7, 0.32, 4, 0], trunk_link: [7, 0.32, 4, 0], primary_link: [6.5, 0.31, 4, 0], secondary_link: [6, 0.31, 4, 0], tertiary_link: [6, 0.31, 4, 0],
  unclassified: [6, 0.3, 3, 0], residential: [5.5, 0.28, 3, 0], living_street: [4.5, 0.27, 2, 0], road: [5, 0.27, 2, 0],
  service: [3.6, 0.24, 2, 0], pedestrian: [4, 0.23, 1, 0], track: [3, 0.22, 1, 0],
};
const C_ASPH = hex(0x55575c), C_SERV = hex(0x605f61), C_TRACK = hex(0x9c8461), C_PED = hex(0x8c857c), C_MARK = hex(0xffffff);
const WALLS = [0xf1e8d3, 0xe9dcc0, 0xf6f3ec, 0xeedca6, 0xf1cda5, 0xdbe5ea, 0xcbc5ba, 0xe9bfaa, 0xd9cbb1, 0xbfccd1, 0xe4d8c4, 0xf4e3c8].map(hex);
const GLASS = [0x8aa6b6, 0x9db3bf, 0x7e98a9, 0xa9b8c2, 0x6f8fa3].map(hex);
const ROOFS = [0xcfc8bb, 0xbdb6a9, 0xd9d3c7, 0xaaa49b, 0xc4bcae].map(hex);
const C_TANK = hex(0x1e1f22), C_WATER = hex(0x5d9fc4), C_PARK = hex(0x86ad62), C_FOREST = hex(0x5f8a46), C_GRASS = hex(0x9cbc72), C_PITCH = hex(0x7fb35c), C_CEM = hex(0x9aa98a);

function bHeight(t, h, a) {
  const f = v => parseFloat(String(v).replace(',', '.'));
  if (t.height) { const v = f(t.height); if (v > 1 && v < 400) return v; }
  if (t['building:levels']) { const l = f(t['building:levels']); if (l > 0 && l < 130) return l * 3.3 + 0.8; }
  let H;
  switch (t.building) {
    case 'house': case 'detached': case 'semidetached_house': case 'terrace': H = 6 + h * 5; break;
    case 'residential': H = 7 + h * 8; break;
    case 'apartments': H = 13 + h * 14; break;
    case 'commercial': case 'office': case 'retail': case 'hotel': H = 10 + h * 14; break;
    case 'industrial': case 'warehouse': case 'factory': H = 7 + h * 5; break;
    case 'hut': case 'shed': case 'garage': case 'garages': case 'roof': case 'kiosk': case 'carport': return 3 + h * 1.5;
    case 'temple': case 'mosque': case 'church': case 'religious': H = 9 + h * 7; break;
    case 'hospital': case 'university': case 'college': case 'school': case 'public': case 'government': H = 10 + h * 9; break;
    default: H = 5.5 + h * 8;
  }
  if (a < 30) H = Math.min(H, 4.5);
  else if (a < 90) H = Math.min(H, 10);
  return H;
}

// ---------- build a tile ----------
export function build(data, ix, iy, opts = {}) {
  const R = tileRect(ix, iy);
  const walls = new Buf(true), solid = new Buf(false), roadM = new Buf(true), roadP = new Buf(false);
  const deck = new Buf(false), water = new Buf(false), green = new Buf(false);
  const coll = [], segs = [], segRank = [], segName = [], names = [''], nameIdx = new Map([['', 0]]);
  const pillars = [];
  const mini = { green: [], water: [], bld: [], roads: [], rail: [] };
  let nB = 0, nR = 0;
  const inRect = (x, z) => x >= R.x0 && x < R.x1 && z >= R.z0 && z < R.z1;

  // pass 1: elevated way endpoints (for ramp detection)
  const elevEnds = new Map();
  const elevated = e => {
    const t = e.t;
    if (!(t.highway || t.railway) || !t.bridge || t.bridge === 'no') return 0;
    if (e._len == null) { const P = lineWithS(e.c); e._P = P; e._len = P.length ? P[P.length - 1] : 0; }
    return e._len >= 80 ? 1 : 0;
  };
  for (const e of data.e) if (e.k === 'w' && e.n && elevated(e)) for (const nd of e.n) elevEnds.set(nd, (elevEnds.get(nd) || 0) + 1);

  for (const e of data.e) {
    const t = e.t;
    // ---- buildings (assigned by centroid, not clipped) ----
    if (t.building && t.building !== 'no') {
      for (const pl of polygonsOf(e)) {
        let o = pl.outer, cx = 0, cz = 0;
        for (const p of o) { cx += p[0]; cz += p[1]; }
        cx /= o.length; cz /= o.length;
        if (!inRect(cx, cz)) continue;
        if ((/charminar/i.test(t.name || '') || Math.hypot(cx - CHARMINAR[0], cz - CHARMINAR[1]) < 22)) continue;
        let A = area(o);
        if (A < 0) { o = o.slice().reverse(); A = -A; }
        const holes = pl.holes.map(h => area(h) > 0 ? h.slice().reverse() : h);
        const hr = hash(e.id), H = bHeight(t, hr, A);
        let minH = 0;
        if (t.min_height) minH = Math.min(parseFloat(t.min_height) || 0, H - 1);
        else if (t['building:min_level']) minH = Math.min((parseFloat(t['building:min_level']) || 0) * 3.3, H - 1);
        const tall = H > 34;
        const wc = tall ? GLASS[Math.floor(hash(e.id, 2) * GLASS.length)] : WALLS[Math.floor(hash(e.id, 3) * WALLS.length)];
        const rc = ROOFS[Math.floor(hash(e.id, 4) * ROOFS.length)];
        for (const ring of [o, ...holes]) {
          let per = 0;
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length];
            const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
            if (len < 0.05) continue;
            const u0 = per / 28, u1 = (per + len) / 28, v0 = minH / 25.6, v1 = H / 25.6;
            quad(walls, [a[0], minH, a[1]], [b[0], minH, b[1]], [b[0], H, b[1]], [a[0], H, a[1]],
              [u0, v0], [u1, v0], [u1, v1], [u0, v1], wc, [dz / len, 0, -dx / len]);
            per += len;
            if (minH < 2.5) coll.push(a[0], a[1], b[0], b[1]);
          }
        }
        flatPoly(solid, o, holes, H, rc);
        if (H < 26 && A > 60 && hash(e.id, 5) < 0.45) box(solid, cx + (hash(e.id, 6) - 0.5) * 3, cz + (hash(e.id, 7) - 0.5) * 3, H, 0.75, 1.5, C_TANK);
        mini.bld.push(o);
        nB++;
      }
      continue;
    }
    // ---- roads & rail ----
    if (e.k === 'w' && (t.highway || t.railway)) {
      if (t.area === 'yes') continue;
      const isRail = !!t.railway;
      const spec = isRail ? null : ROAD[t.highway];
      if (!isRail && !spec) continue;
      const P = e._P || lineWithS(e.c);
      if (P.length < 6) continue;
      const len = P[P.length - 1];
      const elev = elevated(e);
      const metro = isRail && /subway|light_rail|monorail/.test(t.railway);
      let w = isRail ? (elev && metro ? 9 : 3.2) : spec[0];
      if (!isRail && t.lanes) { const l = parseInt(t.lanes); if (l > 0 && l < 12) w = Math.max(w * 0.6, l * 3.3); }
      let yf;
      const baseY = isRail ? 0.2 : spec[1];
      if (elev) {
        const layer = Math.max(1, Math.min(3, parseInt(t.layer) || 1));
        const H = (isRail ? 10.5 : 6.8) * layer;
        const rs = !(e.n && (elevEnds.get(e.n[0]) || 0) > 1), re = !(e.n && (elevEnds.get(e.n[1]) || 0) > 1);
        const k = 0.065;
        yf = s => Math.max(baseY + 0.02, Math.min(H, rs ? s * k : 1e9, re ? (len - s) * k : 1e9) + 0.42);
      } else yf = () => baseY;
      const runs = clipLine(P, R);
      for (const run of runs) {
        if (elev) {
          const col = isRail ? hex(0xa7a196) : hex(0x4d4f53);
          ribbon(deck, run, w + 1.2, yf, col, 0, true);
          // pillars every ~32 m
          const s0 = run[2], s1 = run[run.length - 1];
          for (let s = Math.ceil(s0 / 32) * 32; s < s1; s += 32) {
            const y = yf(s);
            if (y < 3) continue;
            for (let i = 0; i + 3 < run.length; i += 3) {
              if (run[i + 2] <= s && run[i + 5] >= s) {
                const f = (s - run[i + 2]) / Math.max(1e-6, run[i + 5] - run[i + 2]);
                pillars.push(run[i] + (run[i + 3] - run[i]) * f, run[i + 1] + (run[i + 4] - run[i + 1]) * f, y - 1.3, isRail ? 2.2 : 1.8);
                break;
              }
            }
          }
        } else if (isRail) {
          ribbon(solid, run, w, yf, hex(0x5b5149), 0, false);
        } else if (spec[3]) {
          ribbon(roadM, run, w, yf, C_MARK, 1 / 12, false);
        } else {
          const col = t.highway === 'track' ? C_TRACK : t.highway === 'pedestrian' ? C_PED : t.highway === 'service' ? C_SERV : C_ASPH;
          ribbon(roadP, run, w, yf, col, 0, false);
        }
        if (isRail) { mini.rail.push(run); continue; }
        mini.roads.push([run, w, spec[2]]);
        const nm = t.name || t.ref || '';
        if (!nameIdx.has(nm)) { nameIdx.set(nm, names.length); names.push(nm); }
        for (let i = 0; i + 3 < run.length; i += 3) {
          segs.push(run[i], run[i + 1], run[i + 3], run[i + 4], yf(run[i + 2]), yf(run[i + 5]), w);
          segRank.push(spec[2]); segName.push(nameIdx.get(nm));
        }
        nR++;
      }
      continue;
    }
    // ---- waterway lines ----
    if (e.k === 'w' && t.waterway && t.waterway !== 'riverbank') {
      const ww = { river: 16, canal: 6, stream: 3, drain: 2.5 }[t.waterway];
      if (!ww || t.tunnel) continue;
      for (const run of clipLine(lineWithS(e.c), R)) { ribbon(water, run, ww, () => 0.07, C_WATER, 0, false); mini.water.push({ line: run, w: ww }); }
      continue;
    }
    // ---- areas ----
    const isWater = t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
    let gc = null;
    if (!isWater) {
      if (t.landuse === 'forest' || t.leisure === 'nature_reserve') gc = C_FOREST;
      else if (t.leisure === 'pitch' || t.leisure === 'stadium' || t.leisure === 'golf_course') gc = C_PITCH;
      else if (t.landuse === 'cemetery') gc = C_CEM;
      else if (t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'village_green') gc = C_GRASS;
      else if (t.leisure || t.landuse) gc = C_PARK;
      else continue;
    }
    for (const pl of polygonsOf(e)) {
      const o = clipRing(pl.outer, R);
      if (!o) continue;
      const holes = pl.holes.map(h => clipRing(h, R)).filter(Boolean);
      if (isWater) { flatPoly(water, o, holes, 0.06, C_WATER); mini.water.push({ poly: o, holes }); }
      else { flatPoly(green, o, holes, gc === C_FOREST ? 0.05 : 0.045, gc); mini.green.push({ poly: o, holes, c: gc }); }
    }
  }

  if (opts.pillarMesh) {
    const conc = hex(0xb2ac9f);
    for (let i = 0; i < pillars.length; i += 4) box(deck, pillars[i], pillars[i + 1], 0, pillars[i + 3] / 2, pillars[i + 2], conc);
  }
  return {
    R, nB, nR,
    groups: { walls: walls.out(), solid: solid.out(), roadM: roadM.out(), roadP: roadP.out(), deck: deck.out(), water: water.out(), green: green.out() },
    pillars: new Float32Array(pillars), coll: new Float32Array(coll),
    segs: new Float32Array(segs), segRank: new Uint8Array(segRank), segName: new Uint16Array(segName), names,
    mini,
  };
}

function box(B, x, z, y0, hw, h, col) {
  const y1 = y0 + h, c = [[x - hw, z - hw], [x + hw, z - hw], [x + hw, z + hw], [x - hw, z + hw]];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    quad(B, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], 0, 0, 0, 0, col, [-dz / l, 0, dx / l]);
  }
  quad(B, [c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]], 0, 0, 0, 0, mul(col, 1.3), UP);
}

