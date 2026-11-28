// Render a tile's minimap image (north up) as SVG, rasterised to PNG with sharp.
import sharp from 'sharp';

const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`;

export function miniSvg(m, R, size = 256) {
  const sx = size / (R.x1 - R.x0), sz = size / (R.z1 - R.z0);
  const X = x => ((x - R.x0) * sx).toFixed(1), Z = z => ((z - R.z0) * sz).toFixed(1);
  const ring = r => 'M' + r.map(p => X(p[0]) + ' ' + Z(p[1])).join('L') + 'Z';
  const line = run => { let d = ''; for (let i = 0; i < run.length; i += 3) d += (i ? 'L' : 'M') + X(run[i]) + ' ' + Z(run[i + 1]); return d; };
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`, `<rect width="${size}" height="${size}" fill="#e7dcc6"/>`];
  for (const a of m.green) o.push(`<path fill-rule="evenodd" fill="${css(a.c)}" d="${[a.poly, ...a.holes].map(ring).join('')}"/>`);
  for (const a of m.water) {
    if (a.poly) o.push(`<path fill-rule="evenodd" fill="#7fb9d8" d="${[a.poly, ...a.holes].map(ring).join('')}"/>`);
    else o.push(`<path fill="none" stroke="#7fb9d8" stroke-linecap="round" stroke-width="${Math.max(1, a.w * sx).toFixed(1)}" d="${line(a.line)}"/>`);
  }
  if (m.bld.length) o.push(`<path fill="#cfc2ab" d="${m.bld.map(ring).join('')}"/>`);
  for (const run of m.rail) o.push(`<path fill="none" stroke="#8a8178" stroke-dasharray="3 3" d="${line(run)}"/>`);
  const roads = m.roads.slice().sort((a, b) => a[2] - b[2]);
  for (const [run, w, rank] of roads) {
    const col = rank >= 8 ? '#f0a04b' : rank >= 5 ? '#f6d36b' : '#ffffff';
    o.push(`<path fill="none" stroke="${col}" stroke-linecap="round" stroke-linejoin="round" stroke-width="${Math.max(rank >= 5 ? 2 : 1, w * sx * 1.2).toFixed(1)}" d="${line(run)}"/>`);
  }
  o.push('</svg>');
  return o.join('');
}

export async function miniPng(m, R, size = 256) {
  return sharp(Buffer.from(miniSvg(m, R, size))).png({ palette: true, compressionLevel: 9 }).toBuffer();
}
