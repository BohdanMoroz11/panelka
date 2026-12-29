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
const map = { name: AREA.name, buildings: [], roads: [], foot: [], tram: [], rail: [], areas: [], trees: [], bins: [], lamps: [], benches: [], crossings: [], stops: [], fences: [] };
const shops = [], rawStops = [];
const SMOOTH = { excellent: 0.95, good: 0.78, intermediate: 0.5, bad: 0.2, very_bad: 0.1 };
const SURF = { sett: 'sett', cobblestone: 'sett', concrete: 'concrete', 'concrete:plates': 'concrete', dirt: 'dirt', ground: 'dirt', gravel: 'dirt', grass_paver: 'dirt', paving_stones: 'tiles', paved: 'tiles', asphalt: 'asphalt' };

for (const e of raw) {
  const t = e.tags ?? {};
  if (e.type === 'node') {
    const p = pt(e);
    if (t.natural === 'tree') map.trees.push(p);
    else if (t.amenity === 'waste_disposal') map.bins.push(p);
    else if (t.highway === 'street_lamp') map.lamps.push(p);
    else if (t.amenity === 'bench') map.benches.push(p);
    else if (t.highway === 'crossing') map.crossings.push(p);
    else if (t.highway === 'bus_stop' || t.railway === 'tram_stop') rawStops.push({ p, tram: t.railway ? 1 : 0 });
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
    if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(c)) { map.foot.push({ n, p, w: c === 'pedestrian' ? 4 : 2, ...(c === 'steps' && { steps: 1 }), ...(SURF[t.surface] && { s: SURF[t.surface] }), ...(t.footway === 'crossing' && { x: 1 }) }); continue; }
    const cls = { primary: 4, primary_link: 3, secondary: 4, tertiary: 3, residential: 2, unclassified: 2, living_street: 2, service: 1 }[c];
    if (!cls || t.area === 'yes') continue;
    const lanes = +t.lanes || { 4: 3, 3: 2, 2: 1, 1: 1 }[cls];
    const w = cls === 4 ? lanes * 3.3 : cls === 3 ? Math.max(7, lanes * 3.2) : cls === 2 ? 6 : 3.6;
    map.roads.push({ n, p, c: cls, w: r1(w), ...(t.oneway === 'yes' && { ow: 1 }), ...(SURF[t.surface] && { s: SURF[t.surface] }), ...(SMOOTH[t.smoothness] && { q: SMOOTH[t.smoothness] }), ...(t.service === 'parking_aisle' && { aisle: 1 }), ...(t.name && { name: t.name, en: t['name:en'] ?? t.name }) });
  } else if (t.railway === 'tram') map.tram.push({ n: e.nodes.map(nid), p: flat(e.geometry) });
  else if (t.railway === 'rail') map.rail.push({ p: flat(e.geometry) });
  else {
    const a = t.landuse === 'grass' || ['park', 'garden', 'dog_park'].includes(t.leisure) || t.natural === 'scrub' ? 'grass'
      : t.leisure === 'playground' || t.leisure === 'pitch' || t.leisure === 'fitness_station' ? 'play'
      : t.amenity === 'parking' && t.parking !== 'underground' ? 'lot'
      : ['industrial', 'commercial', 'railway', 'military', 'construction'].includes(t.landuse) ? 'concrete' : null;
    const fence = t.landuse === 'industrial' && /депо/.test(t.name ?? '') ? 'concrete' : ['school', 'kindergarten'].includes(t.amenity) ? t.amenity : t.landuse === 'military' || t.amenity === 'prison' ? 'concrete' : null;
    if (fence) map.fences.push({ t: fence, p: ring(e.geometry), ...(/Тролей/.test(t.name ?? '') && { depot: 1 }) });
    if (a && e.geometry.length > 3) map.areas.push({ a, p: ring(e.geometry) });
  }
}

const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z); };
const wayDist = (r, x, z) => { let d = 99; for (let i = 0; i + 1 < r.p.length; i++) d = Math.min(d, segDist(x, z, r.p[i], r.p[i + 1])); return d; };
const outline = (p, step = 1) => p.flatMap((q, i) => { const o = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(o[0] - q[0], o[1] - q[1]) / step)); return Array.from({ length: n }, (_, k) => [q[0] + ((o[0] - q[0]) * k) / n, q[1] + ((o[1] - q[1]) * k) / n]); });

// Depot lanes are where trolleybuses sleep, not streets.
for (const f of map.fences) if (f.depot) for (const r of map.roads) if (r.c === 1 && r.p.every((q) => inside(f.p, ...q))) r.depot = 1;

// Small buildings mapped into the carriageway get nudged off it; larger ones narrow the street instead.
const box = (p) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
const closeTo = (r, b, m) => { const a = (r.bb ??= box(r.p)), c = box(b.p); return a[0] < c[2] + m && a[2] > c[0] - m && a[1] < c[3] + m && a[3] > c[1] - m; };
let nudged = 0;
for (const b of map.buildings) {
  if (!['garage', 'house', 'retail'].includes(b.k) || Math.abs(areaOf(b.p)) > 170) continue;
  for (const r of map.roads) {
    if (!closeTo(r, b, 8)) continue;
    const need = r.w / 2 + (r.c > 1 ? 1.6 : 0.3); let d = 99, at; for (const q of outline(b.p, 0.5)) { const w = wayDist(r, ...q); if (w < d) { d = w; at = q; } }
    if (d >= need || d < 0.4) continue;
    const c = mid(b.p); let best = null, bd = 99; for (let i = 0; i + 1 < r.p.length; i++) { const e = segDist(...at, r.p[i], r.p[i + 1]); if (e < bd) { bd = e; best = [r.p[i], r.p[i + 1]]; } }
    let nx = -(best[1][1] - best[0][1]), nz = best[1][0] - best[0][0]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; if ((c[0] - best[0][0]) * nx + (c[1] - best[0][1]) * nz < 0) { nx = -nx; nz = -nz; }
    const p = b.p.map(([x, z]) => [r1(x + nx * (need - d)), r1(z + nz * (need - d))]), o = outline(p);
    if (!map.buildings.some((q) => q !== b && o.filter((s) => inside(q.p, ...s)).length > 2)) { b.p = p; nudged++; }
  }
}
for (const r of map.roads) {
  let clear = 99; for (const b of map.buildings) if (closeTo(r, b, 8)) for (const q of outline(b.p)) { const d = wayDist(r, ...q); if (d > 0.8) clear = Math.min(clear, d); }
  r.w = r1(Math.max({ 1: 2.6, 2: 4, 3: 6.4, 4: 6.6 }[r.c], Math.min(r.w, 2 * (clear - 0.4))));
}

// Houses get a plot: every plot grows a little at a time until it meets a street, a wall or a neighbour's fence.
const plots = map.buildings.filter((b) => b.k === 'house').map((b) => {
  const e = b.p.map((q, i) => { const o = b.p[(i + 1) % b.p.length]; return [Math.hypot(o[0] - q[0], o[1] - q[1]), q, o]; }).sort((m, n) => n[0] - m[0])[0], tx = (e[2][0] - e[1][0]) / e[0], tz = (e[2][1] - e[1][1]) / e[0], [x, z] = e[1];
  const u = b.p.map((q) => (q[0] - x) * tx + (q[1] - z) * tz), d = b.p.map((q) => (q[0] - x) * tz - (q[1] - z) * tx);
  return { b, x, z, tx, tz, r: [Math.min(...u), Math.max(...u), Math.min(...d), Math.max(...d)], stop: [0, 0, 0, 0], add: [0, 0, 0, 0] };
});
for (const y of plots) { y.nb = map.buildings.filter((b) => b !== y.b && closeTo({ p: y.b.p }, b, 12)); y.nr = [...map.roads.map((r) => [r, r.w / 2 + (r.c > 1 ? 2.1 : 0.5)]), ...map.foot.map((f) => [f, f.w / 2 + 0.3])].filter(([r]) => closeTo(r, y.b, 14)); y.np = plots.filter((o) => o !== y && Math.hypot(o.x - y.x, o.z - y.z) < 50); }
for (let round = 0; round < 18; round++) for (const y of plots) for (let s = 0; s < 4; s++) {
  if (y.stop[s] || y.add[s] >= (s === 3 || s === 2 ? 8 : 6)) continue;
  const r = [...y.r]; r[s] += s % 2 ? 0.5 : -0.5; let bad = false;
  const [a0, a1] = s < 2 ? [r[2], r[3]] : [r[0], r[1]];
  for (let v = a0; v <= a1 + 0.01 && !bad; v += Math.max(0.4, (a1 - a0) / Math.ceil((a1 - a0) / 0.9))) {
    const u = s < 2 ? r[s] : v, d = s < 2 ? v : r[s], x = y.x + y.tx * u + y.tz * d, z = y.z + y.tz * u - y.tx * d;
    bad = Math.abs(x) > 505 || Math.abs(z) > 505 || y.nb.some((b) => inside(b.p, x, z)) || y.nr.some(([w, m]) => wayDist(w, x, z) < m) || y.np.some((o) => { const U = (x - o.x) * o.tx + (z - o.z) * o.tz, D = (x - o.x) * o.tz - (z - o.z) * o.tx; return U > o.r[0] - 0.1 && U < o.r[1] + 0.1 && D > o.r[2] - 0.1 && D < o.r[3] + 0.1; });
  }
  if (bad) y.stop[s] = 1; else { y.r = r; y.add[s] += 0.5; }
}
for (const y of plots) {
  if (y.add.reduce((a, b) => a + b) < 2) continue;
  let gate = -1, gd = 99; for (let s = 0; s < 4; s++) if (y.add[s] >= 1) { const u = s < 2 ? y.r[s] : (y.r[0] + y.r[1]) / 2, d = s < 2 ? (y.r[2] + y.r[3]) / 2 : y.r[s], x = y.x + y.tx * u + y.tz * d, z = y.z + y.tz * u - y.tx * d; for (const [r] of y.nr) { const w = wayDist(r, x, z) - (r.c > 1 ? 4 : 0); if (w < gd) { gd = w; gate = s; } } }
  y.b.yard = { x: r1(y.x), z: r1(y.z), a: +Math.atan2(y.tz, y.tx).toFixed(4), r: y.r.map(r1), add: y.add, gate: gate < 0 ? y.add.indexOf(Math.max(...y.add)) : gate };
}

// Stops are mapped on the carriageway or track: move each to the pavement, facing it.
for (const { p: [x, z], tram } of rawStops) {
  const ways = [...map.roads.map((r) => [r, r.w / 2]), ...map.tram.map((r) => [r, 1.5])]; let best = null;
  for (let R = 0; R < 16 && !best; R += 0.5) for (let a = 0; a < 6.28; a += 0.26) { const X = x + Math.cos(a) * R, Z = z + Math.sin(a) * R; if (ways.every(([w, m]) => wayDist(w, X, Z) > m + 1.35) && !map.buildings.some((b) => inside(b.p, X, Z))) { best = [X, Z]; break; } }
  if (!best || map.stops.some((s) => Math.hypot(s.x - best[0], s.z - best[1]) < 9)) continue;
  let bd = 99, to; for (const r of tram ? map.tram : map.roads) for (let i = 0; i + 1 < r.p.length; i++) { const d = segDist(...best, r.p[i], r.p[i + 1]); if (d < bd) { bd = d; const dx = r.p[i + 1][0] - r.p[i][0], dz = r.p[i + 1][1] - r.p[i][1], l = Math.hypot(dx, dz), s = Math.sign((r.p[i][0] - best[0]) * -dz + (r.p[i][1] - best[1]) * dx) || 1; to = Math.atan2((-dz / l) * s, (dx / l) * s); } }
  map.stops.push({ x: r1(best[0]), z: r1(best[1]), rot: +to.toFixed(3), ...(tram && { tram: 1 }) });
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

// Shop buildings without mapped shops still sell something on every side that faces a street.
let made = 0;
for (const b of map.buildings) if (b.k === 'retail') b.p.forEach((q, i) => {
  const o = b.p[(i + 1) % b.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]); if (l < 4.5) return;
  const mx = (q[0] + o[0]) / 2, mz = (q[1] + o[1]) / 2, nx = (o[1] - q[1]) / l, nz = -(o[0] - q[0]) / l;
  if (map.buildings.some((c) => c !== b && inside(c.p, mx + nx * 1.5, mz + nz * 1.5)) || !map.roads.some((r) => !r.depot && wayDist(r, mx + nx * 3, mz + nz * 3) < (r.c > 1 ? 13 : 5) + r.w / 2)) return;
  const n = Math.max(1, Math.floor(l / 7)); for (let k = 0; k < n; k++) { const u = ((k + 0.5) * l) / n; if ((b.shops ?? []).some((s) => s[0] === i && Math.abs(s[1] - u) < 6)) continue; const t = hash(b.id + i * 31 + k * 7), T = ['convenience', 'cafe', 'pharmacy', 'clothes', 'hairdresser', 'hardware', 'bakery', 'car_parts', 'florist', 'greengrocer', 'alcohol', 'vacant', 'optician', 'pawnbroker']; (b.shops ??= []).push([i, r1(u), l > 22 && k === 0 && t < 0.4 ? 'supermarket' : T[Math.floor(t * T.length)]]); made++; }
});
console.log('invented shops', made);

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

for (const r of map.roads) delete r.bb; for (const f of map.foot) delete f.bb;
console.log('nudged', nudged, 'yards', map.buildings.filter((b) => b.yard).length, 'stops', map.stops.length, 'depot lanes', map.roads.filter((r) => r.depot).length);
writeFileSync(`public/maps/${AREA.id}.json`, JSON.stringify(map));
const count = {};
for (const b of map.buildings) count[b.k] = (count[b.k] ?? 0) + 1;
console.log(count, 'shops', map.buildings.reduce((s, b) => s + (b.shops?.length ?? 0), 0), 'bins', map.bins.length, 'on main', map.bins.filter((b) => b.main).length, 'roads', map.roads.length, 'tram', map.tram.length);
