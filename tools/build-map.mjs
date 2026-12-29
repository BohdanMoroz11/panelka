// Turns raw OSM data into the compact map the game loads. Units: metres, x = east, z = south, origin = centre.
import { readFileSync, writeFileSync } from 'node:fs';
import { AREA } from './area.mjs';

const raw = JSON.parse(readFileSync(`data/raw/${AREA.id}.json`, 'utf8')).elements;
const la0 = (AREA.s + AREA.n) / 2, lo0 = (AREA.w + AREA.e) / 2;
const kx = 111320 * Math.cos((la0 * Math.PI) / 180), kz = 111070;
const r1 = (v) => Math.round(v * 10) / 10;
const pt = (g) => [r1((g.lon - lo0) * kx), r1(-(g.lat - la0) * kz)];
const flat = (geom) => geom.map(pt);
const hash = (n) => { let h = n | 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const areaOf = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const mid = (p) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

function ring(geom) {
  let p = flat(geom);
  if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p.pop();
  p = p.filter((q, i) => { const o = p[(i + 1) % p.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.25; });
  // Drop nearly collinear points so facades stay in long, regular runs.
  p = p.filter((q, i) => {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
    const c = Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return c > 0.12;
  });
  if (areaOf(p) < 0) p.reverse();
  return p;
}

const nodeIdx = new Map();
const nid = (id) => { if (!nodeIdx.has(id)) nodeIdx.set(id, nodeIdx.size); return nodeIdx.get(id); };
const map = { name: AREA.name, buildings: [], roads: [], foot: [], tram: [], rail: [], areas: [], trees: [], bins: [], lamps: [], benches: [], crossings: [], stops: [] };
const shops = [];

for (const e of raw) {
  const t = e.tags ?? {};
  if (e.type === 'node') {
    const p = pt(e);
    if (t.natural === 'tree') map.trees.push(p);
    else if (t.amenity === 'waste_disposal') map.bins.push(p);
    else if (t.highway === 'street_lamp') map.lamps.push(p);
    else if (t.amenity === 'bench') map.benches.push(p);
    else if (t.highway === 'crossing') map.crossings.push(p);
    else if (t.highway === 'bus_stop' || t.railway === 'tram_stop') map.stops.push(p);
    if (t.shop) shops.push({ p, t: t.shop });
    else if (['pharmacy', 'fast_food', 'cafe', 'restaurant', 'bar', 'dentist', 'bank', 'pub'].includes(t.amenity)) shops.push({ p, t: t.amenity });
    continue;
  }
  if (t.building && t.building !== 'roof') {
    const geom = e.geometry ?? e.members?.find((m) => m.role === 'outer' && m.geometry)?.geometry;
    if (!geom) continue;
    const p = ring(geom);
    if (p.length < 3) continue;
    const a = areaOf(p), [cx, cz] = mid(p), rnd = hash(e.id);
    let longest = 0;
    p.forEach((q, i) => { const o = p[(i + 1) % p.length]; longest = Math.max(longest, Math.hypot(q[0] - o[0], q[1] - o[1])); });
    const tagged = parseInt(t['building:levels']) || 0, b = t.building;
    const north = cz < 215; // The panel estates lie north of Ohrid St; the old low quarter lies south.
    let k;
    if (b === 'church') k = 'church';
    else if (b === 'construction') k = 'site';
    else if (b.startsWith('garage') || b === 'shed') k = 'garage';
    else if (['house', 'detached', 'semidetached_house'].includes(b)) k = 'house';
    else if (['apartments', 'residential'].includes(b)) {
      if (t['building:design'] || (north && (tagged >= 7 || longest > 40)) || tagged >= 10) k = 'panel';
      else if (north) k = rnd < 0.75 ? 'brick' : 'newb';
      else k = tagged >= 6 ? (rnd < 0.75 ? 'newb' : 'brick') : rnd < 0.55 ? 'brick' : 'newb';
    } else if (['retail', 'commercial', 'kiosk', 'supermarket'].includes(b)) k = 'retail';
    else if (['hospital', 'clinic', 'school', 'kindergarten', 'office', 'train_station', 'public'].includes(b)) k = 'public';
    else if (['industrial', 'warehouse', 'service'].includes(b)) k = 'industrial';
    else if (a < 45) k = 'garage';
    else if (!north && a < 260) k = 'house';
    else if (tagged >= 5) k = 'brick';
    else if (a < 260) k = 'retail';
    else k = cx < -120 || a > 900 ? 'industrial' : 'public';
    const guess = { panel: 8, brick: 4 + Math.round(rnd * 2), newb: 5 + Math.round(rnd * 2), house: rnd < 0.45 ? 1 : 2, garage: 1, retail: 1, public: 3, industrial: a > 900 ? 2 : 1, church: 2, site: 6 }[k];
    const o = { id: e.id, k, lv: Math.min(20, tagged || guess), p };
    const st = t['addr:street'] ?? t['addr:place'];
    if (st) o.addr = st + (t['addr:housenumber'] ? ' ' + t['addr:housenumber'] : '');
    if (t['building:design']) o.series = t['building:design'].replace('BG:', '');
    map.buildings.push(o);
    continue;
  }
  if (!e.geometry || t.tunnel === 'yes' || +(t.layer ?? 0) < 0) continue;
  if (t.highway) {
    const c = t.highway, p = flat(e.geometry), n = e.nodes.map(nid);
    if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(c)) { map.foot.push({ n, p, w: c === 'pedestrian' ? 4 : 2, ...(c === 'steps' && { steps: 1 }) }); continue; }
    const cls = { primary: 4, primary_link: 3, secondary: 4, tertiary: 3, residential: 2, unclassified: 2, living_street: 2, service: 1 }[c];
    if (!cls || t.area === 'yes') continue;
    const lanes = +t.lanes || { 4: 3, 3: 2, 2: 1, 1: 1 }[cls];
    const w = cls === 4 ? lanes * 3.3 : cls === 3 ? Math.max(7, lanes * 3.2) : cls === 2 ? 6 : 3.6;
    map.roads.push({ n, p, c: cls, w: r1(w), ...(t.oneway === 'yes' && { ow: 1 }), ...(t.surface === 'sett' && { sett: 1 }), ...(t.name && { name: t.name, en: t['name:en'] ?? t.name }) });
  } else if (t.railway === 'tram') map.tram.push({ n: e.nodes.map(nid), p: flat(e.geometry) });
  else if (t.railway === 'rail') map.rail.push({ p: flat(e.geometry) });
  else {
    const a = t.landuse === 'grass' || ['park', 'garden', 'dog_park'].includes(t.leisure) || t.natural === 'scrub' ? 'grass'
      : t.leisure === 'playground' || t.leisure === 'pitch' || t.leisure === 'fitness_station' ? 'play'
      : ['industrial', 'commercial', 'railway', 'military', 'construction'].includes(t.landuse) || t.amenity === 'parking' ? 'concrete' : null;
    if (a && e.geometry.length > 3) map.areas.push({ a, p: ring(e.geometry) });
  }
}

// Shops: snap each one onto the nearest facade.
for (const s of shops) {
  let best = null, bd = 12;
  for (const b of map.buildings) for (let i = 0; i < b.p.length; i++) {
    const [ax, az] = b.p[i], [bx, bz] = b.p[(i + 1) % b.p.length], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    if (l < 4) continue;
    const u = Math.max(0, Math.min(1, ((s.p[0] - ax) * dx + (s.p[1] - az) * dz) / (l * l)));
    const d = Math.hypot(ax + dx * u - s.p[0], az + dz * u - s.p[1]);
    if (d >= bd) continue;
    // Prefer facades that look at a street.
    let street = 30;
    const mx = ax + dx / 2, mz = az + dz / 2;
    for (const r of map.roads) if (r.c > 1) for (const q of r.p) street = Math.min(street, Math.hypot(q[0] - mx, q[1] - mz));
    if (d + street * 0.15 < bd) { bd = d + street * 0.15; best = [b, i, u * l]; }
  }
  if (best) (best[0].shops ??= []).push([best[1], r1(best[2]), s.t]);
}

// Garbage: keep the really mapped container spots, then add some where many homes have none in reach.
const sites = map.bins.map((p) => ({ p, real: 1 }));
for (const b of map.buildings) {
  if (!['panel', 'brick', 'newb'].includes(b.k)) continue;
  const [x, z] = mid(b.p);
  if (Math.abs(x) > 480 || Math.abs(z) > 470 || sites.some((s) => Math.hypot(s.p[0] - x, s.p[1] - z) < 85)) continue;
  let best = null, bd = 60;
  for (const r of map.roads) if (r.c <= 3) for (const q of r.p) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = q; } }
  if (best) sites.push({ p: best });
}
// Put every site at the kerb of its nearest road, facing it.
map.bins = [];
for (const s of sites) {
  let best = null, bd = 45;
  for (const r of map.roads) for (let i = 0; i + 1 < r.p.length; i++) {
    const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const u = Math.max(0, Math.min(1, ((s.p[0] - ax) * dx + (s.p[1] - az) * dz) / (l * l)));
    const x = ax + dx * u, z = az + dz * u, d = Math.hypot(x - s.p[0], z - s.p[1]);
    if (d < bd) { bd = d; best = { x, z, nx: -dz / l, nz: dx / l, r }; }
  }
  if (!best) continue;
  const free = (sg) => { const o = best.r.w / 2 + 0.9, x = best.x + best.nx * o * sg, z = best.z + best.nz * o * sg; return map.buildings.some((b) => inside(b.p, x, z)) ? null : [x, z]; };
  const side = (s.p[0] - best.x) * best.nx + (s.p[1] - best.z) * best.nz >= 0 ? 1 : -1;
  const sg = free(side) ? side : -side, q = free(sg);
  if (!q || map.bins.some((b) => Math.hypot(b.x - q[0], b.z - q[1]) < 12)) continue;
  map.bins.push({ x: r1(q[0]), z: r1(q[1]), rot: Math.round(Math.atan2(-best.nx * sg, -best.nz * sg) * 1000) / 1000, main: best.r.c >= 3 ? 1 : 0, street: best.r.name ?? '' });
}

writeFileSync(`public/maps/${AREA.id}.json`, JSON.stringify(map));
const count = {};
for (const b of map.buildings) count[b.k] = (count[b.k] ?? 0) + 1;
console.log(count, 'shops', map.buildings.reduce((s, b) => s + (b.shops?.length ?? 0), 0), 'bins', map.bins.length, 'on main', map.bins.filter((b) => b.main).length, 'roads', map.roads.length, 'tram', map.tram.length);
