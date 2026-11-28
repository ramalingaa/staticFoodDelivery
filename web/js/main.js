import * as THREE from '../vendor/three.module.min.js';
import { toXZ, toLatLon, tileOf, tkey, tileRect, tileInBounds, BOUNDS, PLACES } from './geo.js';

const $ = s => document.querySelector(s);
const touch = matchMedia('(pointer: coarse)').matches;
const store = { get(k, d) { try { const v = localStorage.getItem('hyd3d.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hyd3d.' + k, JSON.stringify(v)); } catch (e) { } } };

// ---------------- settings ----------------
const QUALITY = { low: { r: 1, fog: 950, shadow: 0, dpr: 1 }, med: { r: 2, fog: 1700, shadow: 1024, dpr: 1.5 }, high: { r: 3, fog: 2500, shadow: 2048, dpr: 2 } };
const S = { quality: store.get('quality', touch ? 'low' : 'med'), vehicle: store.get('vehicle', 'car'), start: store.get('start', 'Charminar'), time: store.get('time', 0) };
let Q = QUALITY[S.quality];

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.dpr));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !!Q.shadow;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('#view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 6000);
scene.fog = new THREE.Fog(0xb9d6ec, 250, Q.fog);

const hemi = new THREE.HemisphereLight(0xd6e6ff, 0xb39b7a, 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
sun.castShadow = !!Q.shadow;
if (Q.shadow) {
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 10, far: 900 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
}
scene.add(sun, sun.target);

// sky dome
const skyU = { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 12), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform vec3 top;uniform vec3 bot;varying float h;void main(){gl_FragColor=vec4(mix(bot,top,pow(clamp(h,0.,1.),.55)),1.);}',
}));
sky.renderOrder = -1;
scene.add(sky);

// ---------------- procedural textures ----------------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// 8x8 window cells; one cell = 3.5 m x 3.2 m
const winTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const x = i * 64, y = j * 64;
    g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(x, y + 58, 64, 6);
    g.fillStyle = '#5f6f7c'; g.fillRect(x + 16, y + 14, 32, 30);
    g.fillStyle = '#8ea1ae'; g.fillRect(x + 16, y + 14, 32, 6);
  }
});
const litTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    if (Math.random() < 0.42) { g.fillStyle = Math.random() < 0.7 ? '#ffd58a' : '#cfe4ff'; g.fillRect(i * 64 + 16, j * 64 + 14, 32, 30); }
  }
});
const roadTex = canvasTex(64, 256, (g, w, h) => {
  g.fillStyle = '#5a5c61'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},0.06)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.fillStyle = '#e8e6df'; g.fillRect(2, 0, 2, h); g.fillRect(w - 4, 0, 2, h);
  g.fillRect(w / 2 - 1, 0, 2, h * 0.5);
});
const groundTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#cbb894'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++) {
    const r = Math.random(); g.fillStyle = r < .33 ? 'rgba(120,100,70,.10)' : r < .66 ? 'rgba(255,245,220,.10)' : 'rgba(110,130,80,.08)';
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 5);
  }
});

// ---------------- materials ----------------
const M = {
  walls: new THREE.MeshLambertMaterial({ vertexColors: true, map: winTex, emissive: 0xffffff, emissiveMap: litTex, emissiveIntensity: 0 }),
  solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
  roadM: new THREE.MeshLambertMaterial({ vertexColors: true, map: roadTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  roadP: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
  deck: new THREE.MeshLambertMaterial({ vertexColors: true }),
  water: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x9ec9e8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  green: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -1 }),
  pillar: new THREE.MeshLambertMaterial({ color: 0xb2ac9f }),
};
groundTex.repeat.set(12000 / 64, 12000 / 64);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshLambertMaterial({ map: groundTex }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const pillarGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

// ---------------- Charminar (hand-built landmark) ----------------
function buildCharminar() {
  const g = new THREE.Group(), stone = new THREE.MeshLambertMaterial({ color: 0xdccbaa }), dark = new THREE.MeshLambertMaterial({ color: 0x6e5d4a });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(20, 21, 20), stone, 0, 10.5, 0);
  add(new THREE.BoxGeometry(18.6, 5, 18.6), stone, 0, 23.5, 0);
  for (const r of [0, 1, 2, 3]) { // arches on each face
    const a = r * Math.PI / 2, sx = Math.sin(a), sz = Math.cos(a);
    const p = add(new THREE.PlaneGeometry(11, 15), dark, sx * 10.03, 7.5, sz * 10.03); p.rotation.y = a;
    const t = add(new THREE.CircleGeometry(5.5, 20, 0, Math.PI), dark, sx * 10.03, 15, sz * 10.03); t.rotation.y = a;
  }
  for (const [x, z] of [[-10, -10], [10, -10], [10, 10], [-10, 10]]) {
    add(new THREE.CylinderGeometry(1.5, 1.9, 49, 12), stone, x, 24.5, z);
    for (const y of [21, 31, 41]) add(new THREE.CylinderGeometry(2.6, 2.2, 1.2, 12), stone, x, y, z);
    add(new THREE.SphereGeometry(1.9, 12, 8), stone, x, 50.5, z);
    add(new THREE.ConeGeometry(0.5, 4.5, 8), stone, x, 54.5, z);
  }
  const [x, z] = toXZ(17.36156, 78.47466);
  g.position.set(x, 0, z);
  return g;
}
scene.add(buildCharminar());

// ---------------- vehicles ----------------
function mat(c, e) { return new THREE.MeshLambertMaterial({ color: c, emissive: e || 0 }); }
function wheel(r, w) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2), mat(0x1b1b1b)); m.castShadow = true; return m; }
function buildCar() {
  const g = new THREE.Group(), body = new THREE.Group();
  const paint = mat(0xc4222e);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.62, 4.3), paint); b1.position.y = 0.72;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 2.1), mat(0x23303a)); b2.position.set(0, 1.3, 0.25);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.08, 1.9), paint); roof.position.set(0, 1.6, 0.3);
  const hl = mat(0xfff6d8, 0xfff2c0);
  for (const s of [-0.65, 0.65]) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.05), hl); h.position.set(s, 0.82, -2.16); body.add(h); const t = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.05), mat(0x7a0d0d, 0x550000)); t.position.set(s, 0.85, 2.16); body.add(t); }
  for (const m of [b1, b2, roof]) { m.castShadow = true; body.add(m); }
  g.add(body);
  const wheels = [];
  for (const [x, z, f] of [[-0.92, -1.35, 1], [0.92, -1.35, 1], [-0.92, 1.35, 0], [0.92, 1.35, 0]]) { const w = wheel(0.36, 0.26); const p = new THREE.Group(); p.position.set(x, 0.36, z); p.add(w); g.add(p); wheels.push({ p, w, f }); }
  return { g, body, wheels, spec: { name: 'Car', acc: 17, brake: 32, max: 46, rev: 9, boost: 1.35, grip: 7, steer: 0.6, wb: 2.7, r: 1.7, roll: 0.035 } };
}
function buildAuto() {
  const g = new THREE.Group(), body = new THREE.Group();
  const green = mat(0x2f7d32), yellow = mat(0xf2c40c), black = mat(0x1d1d1d);
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.55, 2.6), green); base.position.y = 0.62;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.5), green); nose.position.set(0, 0.95, -1.25);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 2.3), black); canopy.position.set(0, 1.82, 0.15);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.95, 0.1), black); back.position.set(0, 1.35, 1.25);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.37, 0.18, 2.62), yellow); stripe.position.y = 0.95;
  for (const [x, z] of [[-0.68, -0.95], [0.68, -0.95], [-0.68, 1.2], [0.68, 1.2]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 0.06), black); p.position.set(x, 1.35, z); body.add(p); }
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 10).rotateX(Math.PI / 2), mat(0xfff6d8, 0xfff2c0)); hl.position.set(0, 1.15, -1.52);
  for (const m of [base, nose, canopy, back, stripe, hl]) { m.castShadow = true; body.add(m); }
  g.add(body);
  const wheels = [];
  for (const [x, z, f] of [[0, -1.2, 1], [-0.62, 0.9, 0], [0.62, 0.9, 0]]) { const w = wheel(0.3, 0.18); const p = new THREE.Group(); p.position.set(x, 0.3, z); p.add(w); g.add(p); wheels.push({ p, w, f }); }
  return { g, body, wheels, spec: { name: 'Auto', acc: 8, brake: 18, max: 19, rev: 5, boost: 1.18, grip: 5.5, steer: 0.65, wb: 2.0, r: 1.3, roll: 0.09 } };
}
let veh = null;
const car = { x: 0, z: 0, y: 0, gy: 0, vy: 0, h: 0, vx: 0, vz: 0, steer: 0, frozen: true, shake: 0, onDeck: false };
function setVehicle(kind) {
  if (veh) scene.remove(veh.g);
  veh = kind === 'auto' ? buildAuto() : buildCar();
  scene.add(veh.g);
  headlight.position.set(0, 1, -1.5); veh.g.add(headlight, headlight.target, carFill);
  S.vehicle = kind; store.set('vehicle', kind);
}
const headlight = new THREE.SpotLight(0xfff1cc, 0, 90, 0.55, 0.5, 1);
const carFill = new THREE.PointLight(0xffe6c0, 0, 14, 1);
carFill.position.set(0, 4, 3);
headlight.target.position.set(0, 0, -25);
setVehicle(S.vehicle);

// ---------------- tile streaming ----------------
const tiles = new Map();      // key -> tile record
const miniCache = new Map();  // key -> ImageBitmap (LRU, survives unload for the big map)
const collGrid = new Map(), segGrid = new Map();
const CG = 24, SG = 48;
const base = new URL('./', document.baseURI).href;
let baked = new Set(), manifestReady = false;
fetch('tiles/manifest.json').then(r => r.ok ? r.json() : []).then(a => { if (Array.isArray(a)) baked = new Set(a); }).catch(() => { }).finally(() => { manifestReady = true; updateTiles(); });

const workers = [];
const nW = 2;
for (let i = 0; i < nW; i++) {
  const w = new Worker(new URL('./tileworker.js', import.meta.url), { type: 'module' });
  w.busy = null;
  w.onmessage = ev => onWorker(w, ev.data);
  w.onerror = e => { console.error('worker error', e.message); if (w.busy) { const t = tiles.get(w.busy); if (t) fail(t, 'worker crashed'); w.busy = null; } };
  workers.push(w);
}
function fail(t, msg) { t.state = 'error'; t.msg = msg; t.tries = (t.tries || 0) + 1; t.retryAt = performance.now() + Math.min(60000, 8000 * t.tries); }

function onWorker(w, d) {
  const t = tiles.get(d.key);
  if (d.type === 'status') { if (t) t.msg = d.msg; return; }
  w.busy = null;
  if (!t) { if (d.bmp) d.bmp.close?.(); return; }
  if (d.type === 'error') { fail(t, d.msg); return; }
  addTile(t, d);
}

function mesh(buf, m, cast, recv) {
  if (!buf) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(buf.p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(buf.n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(buf.c, 3));
  if (buf.uv) g.setAttribute('uv', new THREE.BufferAttribute(buf.uv, 2));
  g.computeBoundingSphere();
  const o = new THREE.Mesh(g, m);
  o.castShadow = cast; o.receiveShadow = recv; o.matrixAutoUpdate = false;
  return o;
}
function addTile(t, d) {
  const o = d.out, grp = new THREE.Group();
  const G = o.groups;
  const parts = [mesh(G.walls, M.walls, true, true), mesh(G.solid, M.solid, true, true), mesh(G.roadM, M.roadM, false, true), mesh(G.roadP, M.roadP, false, true),
    mesh(G.water, M.water, false, true), mesh(G.green, M.green, false, true)];
  t.deck = mesh(G.deck, M.deck, true, true);
  parts.push(t.deck);
  for (const p of parts) if (p) grp.add(p);
  const np = o.pillars.length / 4;
  if (np) {
    const im = new THREE.InstancedMesh(pillarGeo, M.pillar, np), m4 = new THREE.Matrix4();
    for (let i = 0; i < np; i++) { const [x, z, h, w] = o.pillars.subarray(i * 4, i * 4 + 4); m4.makeScale(w, h, w).setPosition(x, 0, z); im.setMatrixAt(i, m4); }
    im.castShadow = true; im.matrixAutoUpdate = false; grp.add(im);
  }
  grp.matrixAutoUpdate = false;
  scene.add(grp);
  Object.assign(t, { state: 'ready', grp, coll: o.coll, segs: o.segs, segRank: o.segRank, segName: o.segName, names: o.names, nB: o.nB, nR: o.nR, src: d.src, msg: '', cells: [], scells: [] });
  // spatial hashes
  const c = o.coll;
  for (let i = 0; i < c.length; i += 4) {
    const a = Math.floor(Math.min(c[i], c[i + 2]) / CG), b = Math.floor(Math.max(c[i], c[i + 2]) / CG);
    const e = Math.floor(Math.min(c[i + 1], c[i + 3]) / CG), f = Math.floor(Math.max(c[i + 1], c[i + 3]) / CG);
    for (let x = a; x <= b; x++) for (let z = e; z <= f; z++) { const k = x + ',' + z; let l = collGrid.get(k); if (!l) collGrid.set(k, l = []); l.push(c, i); t.cells.push(k); }
  }
  const s = o.segs;
  for (let i = 0, j = 0; i < s.length; i += 7, j++) {
    const n = Math.max(1, Math.ceil(Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) / (SG / 2))), seen = new Set();
    for (let q = 0; q <= n; q++) {
      const k = Math.floor((s[i] + (s[i + 2] - s[i]) * q / n) / SG) + ',' + Math.floor((s[i + 1] + (s[i + 3] - s[i + 1]) * q / n) / SG);
      if (seen.has(k)) continue; seen.add(k);
      let l = segGrid.get(k); if (!l) segGrid.set(k, l = []); l.push(t, j); t.scells.push(k);
    }
  }
  if (d.bmp) { const old = miniCache.get(t.key); if (old && old !== d.bmp) old.close?.(); miniCache.delete(t.key); miniCache.set(t.key, d.bmp); trimMini(); }
  stats.loaded++;
}
function trimMini() {
  while (miniCache.size > 220) {
    const k = miniCache.keys().next().value;
    if (tiles.get(k)?.state === 'ready') { const v = miniCache.get(k); miniCache.delete(k); miniCache.set(k, v); if (miniCache.size <= 220) break; continue; }
    miniCache.get(k).close?.(); miniCache.delete(k);
  }
}
function dropTile(t) {
  if (t.grp) {
    scene.remove(t.grp);
    t.grp.traverse(o => { if (o.isMesh) o.geometry !== pillarGeo ? o.geometry.dispose() : o.dispose?.(); });
  }
  for (const k of new Set(t.cells || [])) { const l = collGrid.get(k); if (!l) continue; const n = []; for (let i = 0; i < l.length; i += 2) if (l[i] !== t.coll) n.push(l[i], l[i + 1]); n.length ? collGrid.set(k, n) : collGrid.delete(k); }
  for (const k of new Set(t.scells || [])) { const l = segGrid.get(k); if (!l) continue; const n = []; for (let i = 0; i < l.length; i += 2) if (l[i] !== t) n.push(l[i], l[i + 1]); n.length ? segGrid.set(k, n) : segGrid.delete(k); }
  tiles.delete(t.key);
}

const stats = { loaded: 0 };
let wantKeys = [];
function updateTiles() {
  const [lat, lon] = toLatLon(car.x, car.z);
  const [cx, cy] = tileOf(lat, lon);
  const r = Q.r, want = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    if (dx * dx + dy * dy > r * r + r) continue;
    const ix = cx + dx, iy = cy + dy;
    if (!tileInBounds(ix, iy)) continue;
    const R = tileRect(ix, iy);
    const ddx = Math.max(R.x0 - car.x, 0, car.x - R.x1), ddz = Math.max(R.z0 - car.z, 0, car.z - R.z1);
    want.push({ key: tkey(ix, iy), ix, iy, d: Math.hypot(ddx, ddz) });
  }
  want.sort((a, b) => a.d - b.d);
  wantKeys = want;
  const keep = new Set(want.map(w => w.key));
  for (const t of [...tiles.values()]) {
    if (keep.has(t.key)) continue;
    const R = tileRect(t.ix, t.iy);
    const d = Math.hypot(Math.max(R.x0 - car.x, 0, car.x - R.x1), Math.max(R.z0 - car.z, 0, car.z - R.z1));
    if (d > (r + 0.8) * 1100 && t.state !== 'loading') dropTile(t);
  }
  const now = performance.now();
  for (const w of want) {
    let t = tiles.get(w.key);
    if (!t) tiles.set(w.key, t = { key: w.key, ix: w.ix, iy: w.iy, state: 'queued' });
    if (t.state === 'error' && now > t.retryAt) t.state = 'queued';
  }
  if (!manifestReady) return;
  for (const w of want) {
    const t = tiles.get(w.key);
    if (t.state !== 'queued') continue;
    const free = workers.find(x => !x.busy);
    if (!free) break;
    free.busy = t.key; t.state = 'loading'; t.msg = 'queued';
    free.postMessage({ key: t.key, ix: t.ix, iy: t.iy, base, baked: baked.has(t.key) });
  }
}

// ---------------- queries ----------------
function nearSegs(x, z, rad, fn) {
  const a = Math.floor((x - rad) / SG), b = Math.floor((x + rad) / SG), c = Math.floor((z - rad) / SG), d = Math.floor((z + rad) / SG);
  for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const l = segGrid.get(i + ',' + j); if (l) for (let k = 0; k < l.length; k += 2) fn(l[k], l[k + 1]); }
}
function segDist(s, i, x, z) {
  const o = i * 7, ax = s[o], az = s[o + 1], bx = s[o + 2], bz = s[o + 3];
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
  const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
  return [Math.hypot(x - ax - dx * u, z - az - dz * u), ax + dx * u, az + dz * u, Math.atan2(-dx, -dz), s[o + 4] + (s[o + 5] - s[o + 4]) * u];
}
function nearestRoad(x, z, rad, atY = 0) {
  let best = null, bs = 1e9;
  nearSegs(x, z, rad, (t, j) => {
    const [d, px, pz, h, y] = segDist(t.segs, j, x, z);
    const rank = t.segRank[j];
    const score = d + (rank < 3 ? 40 : 0) + (Math.abs(y - atY) > 3 ? 80 : 0);
    if (score < bs) { bs = score; best = { x: px, z: pz, h, y, name: t.names[t.segName[j]], rank, d }; }
  });
  return best;
}
const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), rayO = new THREE.Vector3();
ray.far = 60;
function groundAt(x, z, y) {
  const decks = [];
  for (const t of tiles.values()) if (t.deck) { const R = tileRect(t.ix, t.iy); if (x > R.x0 - 40 && x < R.x1 + 40 && z > R.z0 - 40 && z < R.z1 + 40) decks.push(t.deck); }
  if (!decks.length) return 0;
  rayO.set(x, y + 2.2, z); ray.set(rayO, down);
  for (const h of ray.intersectObjects(decks, false)) if (h.face && h.face.normal.y > 0.5) return h.point.y;
  return 0;
}

// ---------------- input ----------------
const keys = {};
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'KeyN') cycleTime();
  if (e.code === 'KeyR') respawn();
  if (e.code === 'KeyV') setVehicle(S.vehicle === 'car' ? 'auto' : 'car');
  if (e.code === 'Escape' && mapOpen) toggleMap();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const tbtn = {};
for (const b of document.querySelectorAll('[data-k]')) {
  const k = b.dataset.k;
  const on = e => { e.preventDefault(); tbtn[k] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (_) { } };
  const off = e => { tbtn[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
}
const inp = () => ({
  up: keys.KeyW || keys.ArrowUp || tbtn.gas, dn: keys.KeyS || keys.ArrowDown || tbtn.brake,
  l: keys.KeyA || keys.ArrowLeft || tbtn.left, r: keys.KeyD || keys.ArrowRight || tbtn.right,
  hb: keys.Space || tbtn.drift, boost: keys.ShiftLeft || keys.ShiftRight || tbtn.boost,
});

// ---------------- physics ----------------
function physics(dt) {
  if (car.frozen) return;
  const sp = veh.spec, I = inp();
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h), rx = Math.cos(car.h), rz = -Math.sin(car.h);
  let vF = car.vx * fx + car.vz * fz, vR = car.vx * rx + car.vz * rz;
  const max = sp.max * (I.boost ? sp.boost : 1);
  let a = 0;
  if (I.up) a = vF < -0.5 ? sp.brake : sp.acc * (I.boost ? 1.5 : 1) * Math.max(0.1, 1 - (vF / max) ** 2);
  else if (I.dn) a = vF > 0.5 ? -sp.brake : -sp.acc * 0.7 * Math.max(0, 1 + vF / sp.rev);
  const airborne = car.y > car.gy + 0.25;
  if (!airborne) vF += a * dt;
  vF -= vF * (0.12 + 0.0012 * Math.abs(vF)) * dt;
  if (!I.up && !I.dn && Math.abs(vF) < 0.4) vF = 0;
  if (I.hb) vF -= vF * 1.2 * dt;
  vF = Math.min(vF, max);
  const target = (I.l ? 1 : 0) - (I.r ? 1 : 0);
  car.steer += (target - car.steer) * Math.min(1, dt * (target ? 4 : 7));
  const sa = car.steer * sp.steer / (1 + Math.abs(vF) / 16);
  const yaw = (vF / sp.wb) * Math.tan(sa) * (I.hb ? 1.45 : 1);
  if (!airborne) car.h += yaw * dt;
  const grip = I.hb ? 0.9 : sp.grip;
  vR *= Math.exp(-grip * dt);
  const nfx = -Math.sin(car.h), nfz = -Math.cos(car.h), nrx = Math.cos(car.h), nrz = -Math.sin(car.h);
  car.vx = nfx * vF + nrx * vR; car.vz = nfz * vF + nrz * vR;
  car.x += car.vx * dt; car.z += car.vz * dt;
  car.slip = Math.abs(vR); car.vF = vF; car.yaw = yaw;
  // building collisions (only near ground level)
  if (car.y < 3) for (let it = 0; it < 2; it++) collide(sp.r);
  // vertical: bridges / flyovers
  car.gy = groundAt(car.x, car.z, car.y);
  if (car.y > car.gy + 0.05) { car.vy -= 22 * dt; car.y += car.vy * dt; if (car.y <= car.gy) { car.y = car.gy; if (car.vy < -8) car.shake = 0.5; car.vy = 0; } }
  else if (car.gy - car.y < 2) { car.vy = 0; car.y = car.gy; }
}
function collide(r) {
  const a = Math.floor((car.x - r) / CG), b = Math.floor((car.x + r) / CG), c = Math.floor((car.z - r) / CG), d = Math.floor((car.z + r) / CG);
  for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) {
    const l = collGrid.get(i + ',' + j);
    if (!l) continue;
    for (let k = 0; k < l.length; k += 2) {
      const s = l[k], o = l[k + 1], ax = s[o], az = s[o + 1], dx = s[o + 2] - ax, dz = s[o + 3] - az;
      const L = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((car.x - ax) * dx + (car.z - az) * dz) / L));
      const px = car.x - ax - dx * u, pz = car.z - az - dz * u, dd = Math.hypot(px, pz);
      if (dd >= r || dd < 1e-4) continue;
      const nx = px / dd, nz = pz / dd;
      car.x += nx * (r - dd); car.z += nz * (r - dd);
      const vn = car.vx * nx + car.vz * nz;
      if (vn < 0) {
        car.vx -= nx * vn * 1.3; car.vz -= nz * vn * 1.3; car.vx *= 0.9; car.vz *= 0.9;
        if (vn < -6) car.shake = Math.min(1, -vn / 25);
      }
    }
  }
}
function respawn(x = car.x, z = car.z) {
  const r = nearestRoad(x, z, 400);
  if (!r) { toast('No road loaded here yet'); return false; }
  car.x = r.x; car.z = r.z; car.h = r.h; car.y = r.y > 1 ? r.y : 0; car.vy = 0; car.vx = car.vz = 0; car.gy = car.y;
  car.frozen = false;
  return true;
}
let pendingSpawn = null;
function teleport(lat, lon, label) {
  const [x, z] = toXZ(lat, lon);
  car.x = x; car.z = z; car.vx = car.vz = 0; car.y = 0; car.frozen = true;
  pendingSpawn = { x, z, label, at: performance.now() };
  camInit = true;
  updateTiles();
  if (label) toast('Heading to ' + label);
}

// ---------------- camera ----------------
const CAMS = ['Chase', 'Far chase', 'Bonnet', 'Drone'];
let camMode = 0, camInit = true;
const camPos = new THREE.Vector3(), look = new THREE.Vector3();
function cycleCam() { camMode = (camMode + 1) % CAMS.length; camInit = true; toast('Camera: ' + CAMS[camMode]); }
function camBlock(x0, z0, x1, z1) { // first wall hit along car->camera, as a fraction
  let best = 1;
  const a = Math.floor(Math.min(x0, x1) / CG), b = Math.floor(Math.max(x0, x1) / CG), c = Math.floor(Math.min(z0, z1) / CG), d = Math.floor(Math.max(z0, z1) / CG);
  const rx = x1 - x0, rz = z1 - z0;
  for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) {
    const l = collGrid.get(i + ',' + j); if (!l) continue;
    for (let k = 0; k < l.length; k += 2) {
      const s = l[k], o = l[k + 1], sx = s[o + 2] - s[o], sz = s[o + 3] - s[o + 1];
      const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) continue;
      const qx = s[o] - x0, qz = s[o + 1] - z0, t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
      if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
    }
  }
  return best;
}
function updateCamera(dt) {
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h), v = Math.abs(car.vF || 0);
  let d, h, lh = 1.3, la = 5;
  if (camMode === 0) { d = 7.5 + v * 0.07; h = 2.9 + v * 0.015; }
  else if (camMode === 1) { d = 17 + v * 0.1; h = 7.5; }
  else if (camMode === 2) { d = -0.6; h = 1.45; lh = 1.3; la = 20; }
  else { d = 25; h = 110; la = 0; lh = 0; }
  if (camera.aspect < 1 && camMode < 2) { d *= 1.35; h *= 1.25; }
  if (camMode < 2 && car.y < 3) { const f = camBlock(car.x, car.z, car.x - fx * d, car.z - fz * d); if (f < 1) d = Math.max(2.5, d * f - 0.8); }
  const tx = car.x - fx * d, tz = car.z - fz * d, ty = car.y + h;
  const k = camInit || camMode === 2 ? 1 : 1 - Math.exp(-dt * (camMode === 3 ? 3 : 6));
  camPos.set(camPos.x + (tx - camPos.x) * k, camPos.y + (ty - camPos.y) * k, camPos.z + (tz - camPos.z) * k);
  camInit = false;
  veh.body.visible = camMode !== 2;
  camera.position.copy(camPos);
  if (car.shake > 0) { camera.position.x += (Math.random() - 0.5) * car.shake; camera.position.y += (Math.random() - 0.5) * car.shake; car.shake = Math.max(0, car.shake - dt * 2); }
  look.set(car.x + fx * la, car.y + lh, car.z + fz * la);
  camera.lookAt(look);
  const boosting = inp().boost && v > 10;
  const fov = 62 + Math.min(14, v * 0.18) + (boosting ? 6 : 0);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
}

// ---------------- time of day ----------------
const TIMES = [
  { name: 'Day', top: 0x5f9fd8, bot: 0xc9def0, fog: 0xbfd6ea, hemi: 1.7, sun: 2.6, sunC: 0xfff1d6, dir: [0.45, 0.8, 0.3], win: 0, hl: 0 },
  { name: 'Evening', top: 0x4a5f9a, bot: 0xf2a873, fog: 0xd9a384, hemi: 0.95, sun: 1.9, sunC: 0xffa860, dir: [-0.8, 0.22, 0.25], win: 0.55, hl: 30 },
  { name: 'Night', top: 0x050913, bot: 0x1b2440, fog: 0x141b30, hemi: 0.28, sun: 0.3, sunC: 0x9fb4ff, dir: [0.3, 0.9, -0.2], win: 1.1, hl: 80 },
];
function applyTime() {
  const T = TIMES[S.time];
  skyU.top.value.set(T.top); skyU.bot.value.set(T.bot); scene.fog.color.set(T.fog);
  hemi.intensity = T.hemi; sun.intensity = T.sun; sun.color.set(T.sunC);
  M.walls.emissiveIntensity = T.win; headlight.intensity = T.hl; carFill.intensity = T.hl * 0.12;
  $('#hud-time').textContent = T.name;
}
function cycleTime() { S.time = (S.time + 1) % TIMES.length; store.set('time', S.time); applyTime(); toast(TIMES[S.time].name); }
applyTime();

// ---------------- HUD ----------------
const mini = $('#mini'), mg = mini.getContext('2d');
function sizeMini() { const s = mini.clientWidth * devicePixelRatio; mini.width = mini.height = s; }
let toastT = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800); }
function nearPlace(x, z) {
  let best = null, bd = 1e9;
  for (const [n, la, lo] of PLACES) { const [px, pz] = toXZ(la, lo); const d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = n; } }
  return bd < 3500 ? 'near ' + best : 'Hyderabad';
}
let hudT = 0;
function hud(dt) {
  $('#speed').textContent = Math.round(Math.abs(car.vF || 0) * 3.6);
  hudT -= dt;
  if (hudT > 0) return;
  hudT = 0.3;
  const r = nearestRoad(car.x, car.z, 40, car.y);
  $('#road').textContent = r && r.d < 25 && r.name ? r.name : r && r.d < 25 ? 'Unnamed road' : 'Off road';
  $('#area').textContent = nearPlace(car.x, car.z);
  const ready = wantKeys.filter(w => tiles.get(w.key)?.state === 'ready').length;
  const busy = [...tiles.values()].find(t => t.state === 'loading' || t.state === 'error');
  $('#stream').textContent = ready < wantKeys.length ? `Streaming map ${ready}/${wantKeys.length}${busy && busy.msg ? ' · ' + busy.msg : ''}` : `Map ready · ${wantKeys.length} tiles around you`;
  $('#stream').classList.toggle('busy', ready < wantKeys.length);
  const [la, lo] = toLatLon(car.x, car.z);
  $('#coords').textContent = la.toFixed(5) + ', ' + lo.toFixed(5);
}
function drawMini() {
  const W = mini.width, sc = W / 520; // 520 m across
  mg.save();
  mg.fillStyle = '#d9ccb2'; mg.fillRect(0, 0, W, W);
  mg.translate(W / 2, W / 2); mg.rotate(car.h); mg.scale(sc, sc); mg.translate(-car.x, -car.z);
  for (const w of wantKeys) {
    const b = miniCache.get(w.key); if (!b) continue;
    const R = tileRect(w.ix, w.iy);
    mg.drawImage(b, R.x0, R.z0, R.x1 - R.x0, R.z1 - R.z0);
  }
  mg.restore();
  mg.fillStyle = '#c4222e'; mg.strokeStyle = '#fff'; mg.lineWidth = 2 * devicePixelRatio;
  const u = W / 22;
  mg.beginPath(); mg.moveTo(W / 2, W / 2 - u); mg.lineTo(W / 2 + u * 0.7, W / 2 + u * 0.7); mg.lineTo(W / 2, W / 2 + u * 0.3); mg.lineTo(W / 2 - u * 0.7, W / 2 + u * 0.7); mg.closePath(); mg.fill(); mg.stroke();
  // north marker
  const nr = W / 2 - u * 1.2, nx = W / 2 + Math.sin(-car.h) * -nr, ny = W / 2 - Math.cos(-car.h) * nr;
  mg.fillStyle = '#1d1a16'; mg.beginPath(); mg.arc(nx, ny, u * 0.75, 0, 7); mg.fill();
  mg.fillStyle = '#fff'; mg.font = `700 ${u}px Saira, sans-serif`; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText('N', nx, ny + 1);
}

// ---------------- big map ----------------
const bigmap = $('#bigmap'), bg = bigmap.getContext('2d');
let mapOpen = false;
const mv = { cx: 0, cz: 0, s: 0.02 };
function toggleMap() {
  mapOpen = !mapOpen;
  $('#mapwrap').classList.toggle('open', mapOpen);
  if (mapOpen) { sizeBig(); mv.cx = car.x; mv.cz = car.z; mv.s = Math.max(mv.s, 0.05 * devicePixelRatio); drawBig(); }
}
function sizeBig() { bigmap.width = bigmap.clientWidth * devicePixelRatio; bigmap.height = bigmap.clientHeight * devicePixelRatio; }
const [bx0, bz1] = toXZ(BOUNDS.s, BOUNDS.w), [bx1, bz0] = toXZ(BOUNDS.n, BOUNDS.e);
function drawBig() {
  if (!mapOpen) return;
  const W = bigmap.width, H = bigmap.height, P = (x, z) => [(x - mv.cx) * mv.s + W / 2, (z - mv.cz) * mv.s + H / 2];
  bg.fillStyle = '#efe7d6'; bg.fillRect(0, 0, W, H);
  bg.save(); bg.translate(W / 2, H / 2); bg.scale(mv.s, mv.s); bg.translate(-mv.cx, -mv.cz);
  bg.fillStyle = '#e2d6bd'; bg.fillRect(bx0, bz0, bx1 - bx0, bz1 - bz0);
  for (const [k, b] of miniCache) { const [ix, iy] = k.split('_').map(Number); const R = tileRect(ix, iy); bg.drawImage(b, R.x0, R.z0, R.x1 - R.x0, R.z1 - R.z0); }
  bg.strokeStyle = 'rgba(80,60,30,.35)'; bg.lineWidth = 2 / mv.s; bg.strokeRect(bx0, bz0, bx1 - bx0, bz1 - bz0);
  for (const t of tiles.values()) if (t.state !== 'ready') { const R = tileRect(t.ix, t.iy); bg.fillStyle = t.state === 'error' ? 'rgba(196,34,46,.18)' : 'rgba(40,90,140,.15)'; bg.fillRect(R.x0, R.z0, R.x1 - R.x0, R.z1 - R.z0); }
  bg.restore();
  bg.font = `600 ${12 * devicePixelRatio}px Saira, sans-serif`; bg.textAlign = 'center';
  for (const [n, la, lo] of PLACES) {
    const [x, y] = P(...toXZ(la, lo));
    bg.fillStyle = '#1d1a16'; bg.beginPath(); bg.arc(x, y, 3 * devicePixelRatio, 0, 7); bg.fill();
    bg.lineWidth = 3 * devicePixelRatio; bg.strokeStyle = 'rgba(255,250,240,.9)'; bg.strokeText(n, x, y - 8 * devicePixelRatio); bg.fillText(n, x, y - 8 * devicePixelRatio);
  }
  const [x, y] = P(car.x, car.z);
  bg.fillStyle = '#c4222e'; bg.strokeStyle = '#fff'; bg.lineWidth = 2 * devicePixelRatio; bg.beginPath(); bg.arc(x, y, 7 * devicePixelRatio, 0, 7); bg.fill(); bg.stroke();
}
{
  let drag = null;
  bigmap.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, cx: mv.cx, cz: mv.cz, moved: 0 }; bigmap.setPointerCapture(e.pointerId); });
  bigmap.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    mv.cx = drag.cx - dx * devicePixelRatio / mv.s; mv.cz = drag.cz - dy * devicePixelRatio / mv.s; drawBig();
  });
  bigmap.addEventListener('pointerup', e => {
    if (drag && drag.moved < 6) {
      const r = bigmap.getBoundingClientRect();
      const x = (e.clientX - r.left) * devicePixelRatio - bigmap.width / 2, y = (e.clientY - r.top) * devicePixelRatio - bigmap.height / 2;
      const wx = mv.cx + x / mv.s, wz = mv.cz + y / mv.s;
      const [la, lo] = toLatLon(wx, wz);
      if (la > BOUNDS.s && la < BOUNDS.n && lo > BOUNDS.w && lo < BOUNDS.e) { toggleMap(); teleport(la, lo, 'selected spot'); }
      else toast('Pick a spot inside the Hyderabad boundary');
    }
    drag = null;
  });
  const zoom = f => { mv.s = Math.max(0.008, Math.min(1.2, mv.s * f)); drawBig(); };
  bigmap.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  $('#zin').onclick = () => zoom(1.4); $('#zout').onclick = () => zoom(1 / 1.4);
  $('#mapclose').onclick = toggleMap;
  $('#mapall').onclick = () => { mv.cx = (bx0 + bx1) / 2; mv.cz = (bz0 + bz1) / 2; mv.s = Math.min(bigmap.width / (bx1 - bx0), bigmap.height / (bz1 - bz0)) * 0.95; drawBig(); };
}
$('#places').innerHTML = PLACES.map((p, i) => `<button data-p="${i}">${p[0]}</button>`).join('');
$('#places').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (!b) return; const p = PLACES[+b.dataset.p]; toggleMap(); teleport(p[1], p[2], p[0]); });

// ---------------- start screen ----------------
$('#startplaces').innerHTML = PLACES.slice(0, 10).map(p => `<button class="chip${p[0] === S.start ? ' sel' : ''}" data-s="${p[0]}">${p[0]}</button>`).join('');
$('#startplaces').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  S.start = b.dataset.s; store.set('start', S.start);
  for (const c of document.querySelectorAll('#startplaces .chip')) c.classList.toggle('sel', c === b);
  const p = PLACES.find(q => q[0] === S.start); teleport(p[1], p[2]);
});
function seg(id, key, vals, cb) {
  const el = $(id);
  el.innerHTML = vals.map(([v, l]) => `<button class="chip${S[key] === v ? ' sel' : ''}" data-v="${v}">${l}</button>`).join('');
  el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; for (const c of el.children) c.classList.toggle('sel', c === b); cb(b.dataset.v); });
}
seg('#vehsel', 'vehicle', [['car', 'Car'], ['auto', 'Auto rickshaw']], v => setVehicle(v));
seg('#qualsel', 'quality', [['low', 'Low'], ['med', 'Medium'], ['high', 'High']], v => {
  S.quality = v; store.set('quality', v);
  if (QUALITY[v].shadow !== Q.shadow || QUALITY[v].dpr !== Q.dpr) $('#qnote').textContent = 'Shadow and sharpness changes apply after a reload.';
  Q = { ...Q, r: QUALITY[v].r, fog: QUALITY[v].fog }; scene.fog.far = Q.fog; updateTiles();
});
$('#go').onclick = () => { $('#start').classList.add('gone'); running = true; if (!car.frozen) camInit = true; };
$('#btn-map').onclick = toggleMap; $('#btn-cam').onclick = cycleCam; $('#btn-time').onclick = cycleTime; $('#btn-reset').onclick = () => respawn();
$('#btn-veh').onclick = () => setVehicle(S.vehicle === 'car' ? 'auto' : 'car');
document.body.classList.toggle('touch', touch);

// ---------------- loop ----------------
let running = false, last = performance.now(), tileT = 0, miniT = 0, fpsA = 0, fpsN = 0;
const sunDir = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tileT -= dt; if (tileT <= 0) { tileT = 0.4; updateTiles(); }
  if (pendingSpawn) {
    const [la, lo] = toLatLon(pendingSpawn.x, pendingSpawn.z), [ix, iy] = tileOf(la, lo);
    const t = tiles.get(tkey(ix, iy));
    if (t && t.state === 'ready') {
      if (respawn(pendingSpawn.x, pendingSpawn.z) || performance.now() - pendingSpawn.at > 4000) { car.frozen = false; pendingSpawn = null; camInit = true; }
    }
    $('#loadmsg').textContent = t && t.state === 'ready' ? 'Ready' : t ? (t.msg || 'queued') : 'starting';
  }
  $('#go').disabled = !!pendingSpawn;
  $('#go').textContent = pendingSpawn ? 'Loading map…' : 'Start driving';
  if (running) physics(dt);
  // vehicle pose
  veh.g.position.set(car.x, car.y, car.z); veh.g.rotation.y = car.h;
  const v = car.vF || 0;
  veh.body.rotation.z = THREE.MathUtils.clamp(-(car.yaw || 0) * Math.abs(v) * veh.spec.roll * 0.1, -0.12, 0.12);
  veh.body.rotation.x = THREE.MathUtils.clamp((car.vy || 0) * 0.01, -0.1, 0.1);
  for (const w of veh.wheels) { w.w.rotation.x -= v * dt / 0.34; if (w.f) w.p.rotation.y = car.steer * veh.spec.steer; }
  updateCamera(dt);
  // follow objects
  const T = TIMES[S.time];
  sunDir.set(...T.dir).normalize();
  sun.position.set(car.x + sunDir.x * 400, car.y + sunDir.y * 400, car.z + sunDir.z * 400); sun.target.position.set(car.x, car.y, car.z); sun.target.updateMatrixWorld();
  ground.position.set(Math.round(car.x / 64) * 64, 0, Math.round(car.z / 64) * 64);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
  hud(dt);
  miniT -= dt; if (miniT <= 0) { miniT = 1 / 30; drawMini(); }
  if (mapOpen && Math.random() < 0.1) drawBig();
  fpsA += dt; fpsN++; if (fpsA > 1) { $('#fps').textContent = Math.round(fpsN / fpsA) + ' fps'; fpsA = 0; fpsN = 0; }
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); sizeMini(); if (mapOpen) { sizeBig(); drawBig(); } });
sizeMini();
const sp = PLACES.find(p => p[0] === S.start) || PLACES[0];
teleport(sp[1], sp[2]);
requestAnimationFrame(frame);
window.__hyd = { car, tiles, teleport, keys, THREE, scene, renderer, camera };
