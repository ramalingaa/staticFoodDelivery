// Shared geography + OSM helpers (used by the page, the tile worker and the bake script).

// Local tangent-plane origin: Koti, central Hyderabad. 1 world unit = 1 metre.
// Three.js axes: +x = east, -z = north, +y = up.
export const LAT0 = 17.385, LON0 = 78.4867;
export const MLAT = 110574;
export const MLON = 111320 * Math.cos(LAT0 * Math.PI / 180);

// Tile grid: 0.01 deg (~1.06 x 1.11 km). Covers GHMC + a margin up to the ORR.
export const TILE = 0.01;
export const BOUNDS = { s: 17.24, n: 17.58, w: 78.2, e: 78.66 };

// Bump when the cached tile format changes (invalidates IndexedDB + baked tiles).
export const FORMAT = 2;

export function toXZ(lat, lon) {
  return [(lon - LON0) * MLON, -(lat - LAT0) * MLAT];
}
export function toLatLon(x, z) {
  return [LAT0 - z / MLAT, LON0 + x / MLON];
}
export function tileOf(lat, lon) {
  return [Math.floor(lon / TILE + 1e-9), Math.floor(lat / TILE + 1e-9)];
}
export const tkey = (ix, iy) => ix + '_' + iy;

export function tileBBox(ix, iy) {
  const s = +(iy * TILE).toFixed(4), w = +(ix * TILE).toFixed(4);
  return { s, w, n: +(s + TILE).toFixed(4), e: +(w + TILE).toFixed(4) };
}
// Tile rectangle in world metres: x0..x1 (west..east), z0..z1 (north..south)
export function tileRect(ix, iy) {
  const b = tileBBox(ix, iy);
  const [x0, z1] = toXZ(b.s, b.w);
  const [x1, z0] = toXZ(b.n, b.e);
  return { x0, x1, z0, z1 };
}
export function tileInBounds(ix, iy) {
  const b = tileBBox(ix, iy);
  return b.n > BOUNDS.s && b.s < BOUNDS.n && b.e > BOUNDS.w && b.w < BOUNDS.e;
}

const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road|track|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';

export function overpassQuery(b) {
  const bb = `(${b.s},${b.w},${b.n},${b.e})`;
  return `[out:json][timeout:120];
(
way["building"]${bb};
relation["building"]["type"="multipolygon"]${bb};
way["highway"~"^(${ROADS})$"]${bb};
way["railway"~"^(rail|subway|light_rail|monorail|narrow_gauge)$"]${bb};
way["natural"="water"]${bb};
relation["natural"="water"]${bb};
way["waterway"~"^(river|canal|stream|drain|riverbank)$"]${bb};
way["landuse"~"^(reservoir|basin|grass|forest|meadow|recreation_ground|village_green|cemetery)$"]${bb};
relation["landuse"~"^(reservoir|basin|grass|forest)$"]${bb};
way["leisure"~"^(park|garden|golf_course|pitch|stadium|nature_reserve)$"]${bb};
relation["leisure"~"^(park|garden|golf_course|nature_reserve)$"]${bb};
);
out geom qt;`;
}

// Tags the game uses; everything else is dropped to keep tiles small.
const KEEP = ['building', 'building:levels', 'height', 'min_height', 'building:min_level', 'highway', 'bridge', 'layer',
  'tunnel', 'railway', 'waterway', 'natural', 'water', 'landuse', 'leisure', 'name', 'ref', 'lanes', 'oneway', 'area', 'amenity'];

const r6 = v => Math.round(v * 1e6) / 1e6;
function flat(geom) {
  const out = [];
  for (const p of geom) if (p && p.lat != null) out.push(r6(p.lat), r6(p.lon));
  return out;
}

// Overpass JSON -> compact tile record {v, key, at, e:[...]}
export function slim(json, key) {
  const e = [];
  for (const el of json.elements || []) {
    const t = {};
    if (el.tags) for (const k of KEEP) if (el.tags[k] != null) t[k] = el.tags[k];
    if (el.type === 'way' && el.geometry) {
      const c = flat(el.geometry);
      if (c.length < 4) continue;
      const rec = { k: 'w', id: el.id, t, c };
      if (el.nodes && (t.highway || t.railway)) rec.n = [el.nodes[0], el.nodes[el.nodes.length - 1]];
      e.push(rec);
    } else if (el.type === 'relation' && el.members) {
      const m = [];
      for (const mb of el.members) {
        if (mb.type !== 'way' || !mb.geometry) continue;
        const c = flat(mb.geometry);
        if (c.length >= 4) m.push({ r: mb.role === 'inner' ? 'inner' : 'outer', c });
      }
      if (m.length) e.push({ k: 'r', id: el.id, t, m });
    }
  }
  return { v: FORMAT, key, at: Date.now(), e };
}

// Places used for teleporting and the "near ..." label. Approximate centres;
// the car is snapped to the nearest real road after the area loads.
export const PLACES = [
  ['Charminar', 17.3616, 78.4747],
  ['Tank Bund', 17.4185, 78.4785],
  ['Hitech City', 17.4504, 78.381],
  ['Gachibowli', 17.4401, 78.3489],
  ['Jubilee Hills', 17.4318, 78.4072],
  ['Banjara Hills', 17.4126, 78.4482],
  ['Ameerpet', 17.4375, 78.4482],
  ['Begumpet', 17.4447, 78.4664],
  ['Secunderabad', 17.4337, 78.5016],
  ['Kukatpally', 17.4849, 78.4138],
  ['Golconda Fort', 17.3833, 78.4011],
  ['Mehdipatnam', 17.396, 78.4381],
  ['Koti', 17.385, 78.4867],
  ['Uppal', 17.4018, 78.5602],
  ['LB Nagar', 17.3457, 78.5522],
  ['Kondapur', 17.4697, 78.3578],
  ['Madhapur', 17.4483, 78.3915],
  ['Dilsukhnagar', 17.3688, 78.5247],
];
