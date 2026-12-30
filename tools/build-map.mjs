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
const map = { name: AREA.name, buildings: [], roads: [], foot: [], tram: [], rail: [], areas: [], trees: [], bins: [], lamps: [], benches: [], crossings: [], stops: [], fences: [], estates: [], signals: [] };
const shops = [], rawStops = [];
/** Owner of a piece of land, as far as its tags tell. Buildings standing on it (`h`) belong to the same owner. */
function estate(t) {
  const city = t['operator:type'] === 'public' || t.operator === 'Столична община', name = t.name ?? '';
  if (/Столичен електротранспорт/.test(t.operator ?? '')) return { o: 'city', n: 'City transport company', use: /депо/.test(name) ? 'Transport depot' : 'Transport company yard', h: 1 };
  if (['school', 'kindergarten'].includes(t.amenity)) return { o: 'city', n: 'City schools', use: t.amenity === 'school' ? 'School grounds' : 'Kindergarten grounds', h: 1 };
  if (t.amenity === 'prison' || /затвор/.test(t.operator ?? '')) return { o: 'state', n: 'Ministry of Justice', use: 'Prison grounds', h: 1 };
  if (t.landuse === 'military') return { o: 'state', n: 'Ministry of the Interior', use: 'Restricted state land', h: 1 };
  if (t.landuse === 'railway') return { o: 'state', n: 'National railway', use: 'Railway land', h: 1 };
  if (t.amenity === 'hospital' || t.amenity === 'research_institute') return city ? { o: 'city', n: 'City health service', use: 'Hospital grounds', h: 1 } : { o: 'state', n: 'Ministry of Health', use: t.amenity === 'hospital' ? 'Hospital grounds' : 'Research institute', h: 1 };
  if (t.office === 'government') return { o: 'state', n: 'National government', use: 'Government grounds', h: 1 };
  if (['park', 'garden', 'dog_park', 'playground', 'pitch', 'fitness_station'].includes(t.leisure)) return { o: 'city', n: 'City parks', use: { playground: 'Playground', pitch: 'Sports ground', dog_park: 'Dog park', fitness_station: 'Outdoor gym' }[t.leisure] ?? 'Park' };
  if (t.landuse === 'construction') return { o: 'private', n: 'A developer', use: 'Development land' };
  if (['industrial', 'commercial'].includes(t.landuse)) return { o: 'private', n: 'A company', use: 'Business land' };
  if (t.amenity === 'parking' && t.parking !== 'underground') return ['private', 'customers', 'no'].includes(t.access) ? { o: 'private', n: 'A company', use: 'Private car park' } : { o: 'city', n: 'Sofia city', use: 'Public car park' };
  return null;
}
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
    if (t.highway === 'traffic_signals') map.signals.push(p);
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
    if (k === 'public') { const e = estate(t); o.own = e ? { o: e.o, n: e.n } : t.amenity === 'clinic' && t['operator:type'] === 'public' ? { o: 'city', n: 'City health service' } : b === 'office' ? undefined : { o: 'city', n: 'Sofia city' }; if (!o.own) delete o.own; }
    else if (t.office === 'government') o.own = { o: 'state', n: 'National government' };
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
    const own = e.geometry.length > 3 && estate(t); if (own) map.estates.push({ ...own, p: ring(e.geometry) });
    if (a && e.geometry.length > 3) map.areas.push({ a, p: ring(e.geometry) });
  }
}

const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z); };
const wayDist = (r, x, z) => { let d = 99; for (let i = 0; i + 1 < r.p.length; i++) d = Math.min(d, segDist(x, z, r.p[i], r.p[i + 1])); return d; };
const outline = (p, step = 1) => p.flatMap((q, i) => { const o = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(o[0] - q[0], o[1] - q[1]) / step)); return Array.from({ length: n }, (_, k) => [q[0] + ((o[0] - q[0]) * k) / n, q[1] + ((o[1] - q[1]) * k) / n]); });

// What stands on such land belongs to its owner too, except homes.
for (const b of map.buildings) if (!['panel', 'brick', 'newb', 'house', 'church', 'site'].includes(b.k)) { const [x, z] = mid(b.p), e = map.estates.filter((q) => q.h && inside(q.p, x, z)).sort((p, q) => areaOf(p.p) - areaOf(q.p))[0]; if (e) b.own = { o: e.o, n: e.n }; }
for (const e of map.estates) delete e.h;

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

// ---- access ----
// Nothing may stand cut off: paths are routed on a 1 m grid from every door to the nearest street, pavement or earlier path.
map.paths = [];
const GN = 1040, gi = (x, z) => { const i = Math.round(x + GN / 2), j = Math.round(z + GN / 2); return i < 1 || j < 1 || i >= GN - 1 || j >= GN - 1 ? -1 : j * GN + i; }, gx = (c) => [(c % GN) - GN / 2, Math.floor(c / GN) - GN / 2];
const wall = new Uint8Array(GN * GN), pub = new Uint8Array(GN * GN), cost = new Float32Array(GN * GN).fill(1), owner = new Uint16Array(GN * GN), plotOf = new Uint16Array(GN * GN);
const around = (p, m, cb) => { const b = box(p); for (let z = Math.floor(b[1] - m); z <= b[3] + m; z++) for (let x = Math.floor(b[0] - m); x <= b[2] + m; x++) { const c = gi(x, z); if (c >= 0) cb(c, x, z); } };
const alongWay = (p, half, cb) => { for (let i = 0; i + 1 < p.length; i++) around([p[i], p[i + 1]], half, (c, x, z) => { if (segDist(x, z, p[i], p[i + 1]) <= half) cb(c); }); };
for (let i = 0; i < GN; i++) for (let k = 0; k < 6; k++) for (const c of [k * GN + i, (GN - 1 - k) * GN + i, i * GN + k, i * GN + GN - 1 - k]) wall[c] = 1; // the world ends here
map.buildings.forEach((b, i) => around(b.p, 2, (c, x, z) => { if (inside(b.p, x, z)) { wall[c] = 1; owner[c] = i + 1; } else { let d = 9; for (let k = 0; k < b.p.length; k++) d = Math.min(d, segDist(x, z, b.p[k], b.p[(k + 1) % b.p.length])); if (d < 0.8 && !wall[c]) { cost[c] = Math.max(cost[c], 6); owner[c] ||= i + 1; } else if (d < 1.6 && b.k !== 'house') cost[c] = Math.min(cost[c], 0.55); } }));
for (const t of map.tram) alongWay(t.p, 1.8, (c) => (cost[c] = 7)); for (const t of map.rail) alongWay(t.p, 2.5, (c) => (cost[c] = 60)); for (const f of map.fences) alongWay([...f.p, f.p[0]], 0.8, (c) => (cost[c] = 25));
for (const w of map.roads) if (!w.depot) alongWay(w.p, w.w / 2 + (w.c > 1 ? 1.2 : 0), (c) => (pub[c] = 1)); for (const w of map.foot) alongWay(w.p, w.w / 2, (c) => (pub[c] = 1));
/** Cheapest way from any of the cells to the public network; walls of the starting building may be hugged, plots of others may not be crossed. */
function route(from, self, plot, max = 130) {
  const d = new Map(), prev = new Map(), heap = []; const push = (c, v) => { let i = heap.length; heap.push([v, c]); while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= v) break; [heap[i], heap[q]] = [heap[q], heap[i]]; i = q; } }, pop = () => { const top = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= heap[i][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return top; };
  for (const c of from) if (c >= 0 && !wall[c]) { d.set(c, 0); push(c, 0); }
  while (heap.length) {
    const [v, c] = pop(); if (v > d.get(c)) continue; if (v > max) return null;
    if (pub[c]) { const p = [c]; while (prev.has(p[0])) p.unshift(prev.get(p[0])); return { p, v }; }
    for (const [o, l] of [[1, 1], [-1, 1], [GN, 1], [-GN, 1], [GN + 1, 1.42], [GN - 1, 1.42], [-GN + 1, 1.42], [-GN - 1, 1.42]]) { const n = c + o; if (wall[n] || (plotOf[n] && plotOf[n] !== plot) || !gi(...gx(n))) continue; const w = v + l * (owner[n] === self ? 1.5 : cost[n]); if (w < (d.get(n) ?? Infinity)) { d.set(n, w); prev.set(n, c); push(n, w); } }
  }
  return null;
}
const clearLine = (a, b, plot, self) => { const [ax, az] = gx(a), [bx, bz] = gx(b), n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2); for (let i = 0; i <= n; i++) { const c = gi(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n); if (wall[c] || (cost[c] > 5 && owner[c] !== self) || (plotOf[c] && plotOf[c] !== plot)) return false; } return true; };
function lay(cells, w, s, plot, self, first, use) { const q = [cells[0]]; for (let i = 0; i < cells.length - 1;) { let j = cells.length - 1; while (j > i + 1 && !clearLine(cells[i], cells[j], plot, self)) j--; q.push(cells[j]); i = j; } const p = q.map((c) => gx(c).map(r1)); if (first) p.unshift(first.map(r1)); map.paths.push({ p, w, s, use }); alongWay(p, w / 2, (c) => { if (!wall[c]) pub[c] = 1; }); }
const rim = (b) => { const s = new Set(); for (const [x, z] of outline(b.p, 1)) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = gi(x + i * 1.2, z + j * 1.2); if (c >= 0 && !wall[c]) s.add(c); } return [...s]; };
const inMap = (b) => { const [x, z] = mid(b.p); return Math.abs(x) < 500 && Math.abs(z) < 500; };
// Lanes first, so that plots leave room for them. A house nobody can reach was a shed in someone's garden: it goes.
let lanes = 0; const lost = new Set();
for (const b of map.buildings.filter((q) => (q.k === 'house' || q.k === 'garage') && inMap(q)).map((q) => [q, route(rim(q), map.buildings.indexOf(q) + 1, 0)]).sort((m, n) => (m[1]?.v ?? 999) - (n[1]?.v ?? 999)).map((q) => q[0])) {
  const self = map.buildings.indexOf(b) + 1, w = route(rim(b), self, 0, 90); if (!w) { lost.add(b); continue; }
  if (w.v < 7) continue; const cut = b.k === 'house' ? w.p.slice(Math.min(4, w.p.length - 3)) : w.p; lay(cut, b.k === 'house' ? 2.6 : 3, 'dirt', 0, self, null, 'lane'); lanes++;
}
// Houses wedged against each other's walls on three sides cannot have a door either.
for (const b of lost) for (let c = 0; c < owner.length; c++) if (owner[c] === map.buildings.indexOf(b) + 1) { owner[c] = 0; wall[c] = 0; cost[c] = 1; }

// Houses get a plot: every plot grows a little at a time until it meets a street, a wall or a neighbour's fence.
const plots = map.buildings.filter((b) => b.k === 'house' && !lost.has(b)).map((b) => {
  const e = b.p.map((q, i) => { const o = b.p[(i + 1) % b.p.length]; return [Math.hypot(o[0] - q[0], o[1] - q[1]), q, o]; }).sort((m, n) => n[0] - m[0])[0], tx = (e[2][0] - e[1][0]) / e[0], tz = (e[2][1] - e[1][1]) / e[0], [x, z] = e[1];
  const u = b.p.map((q) => (q[0] - x) * tx + (q[1] - z) * tz), d = b.p.map((q) => (q[0] - x) * tz - (q[1] - z) * tx);
  return { b, x, z, tx, tz, r: [Math.min(...u), Math.max(...u), Math.min(...d), Math.max(...d)], stop: [0, 0, 0, 0], add: [0, 0, 0, 0] };
});
for (const y of plots) { y.nb = map.buildings.filter((b) => b !== y.b && closeTo({ p: y.b.p }, b, 12)); y.nr = [...map.roads.map((r) => [r, r.w / 2 + (r.c > 1 ? 2.1 : 0.5)]), ...map.foot.map((f) => [f, f.w / 2 + 0.3]), ...map.paths.map((f) => [f, f.w / 2 + 0.2])].filter(([r]) => closeTo(r, y.b, 14)); y.np = plots.filter((o) => o !== y && Math.hypot(o.x - y.x, o.z - y.z) < 50); }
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
plots.forEach((y, i) => around([[y.r[0], y.r[2]], [y.r[0], y.r[3]], [y.r[1], y.r[2]], [y.r[1], y.r[3]]].map(([u, d]) => [y.x + y.tx * u + y.tz * d, y.z + y.tz * u - y.tx * d]), 0, (c, x, z) => { const u = (x - y.x) * y.tx + (z - y.z) * y.tz, d = (x - y.x) * y.tz - (z - y.z) * y.tx; if (u > y.r[0] && u < y.r[1] && d > y.r[2] && d < y.r[3]) plotOf[c] = i + 1; }));
let drives = 0, shut = 0;
plots.forEach((y) => {
  const self = map.buildings.indexOf(y.b) + 1, fenced = y.add.reduce((a, b) => a + b) >= 2; let best = null;
  const at = (s, o) => { const u = s < 2 ? y.r[s] + (s ? o : -o) : (y.r[0] + y.r[1]) / 2, d = s < 2 ? (y.r[2] + y.r[3]) / 2 : y.r[s] + (s === 3 ? o : -o); return [y.x + y.tx * u + y.tz * d, y.z + y.tz * u - y.tx * d]; };
  if (fenced) for (let s = 0; s < 4; s++) if (y.add[s] >= 0.5) { const c = gi(...at(s, 1)), w = c < 0 || wall[c] || plotOf[c] ? null : route([c], self, 0); if (w && (!best || w.v < best.w.v)) best = { s, w }; }
  if (best) { y.b.yard = { x: r1(y.x), z: r1(y.z), a: +Math.atan2(y.tz, y.tx).toFixed(4), r: y.r.map(r1), add: y.add, gate: best.s }; lay(best.w.p, 2.4, ['dirt', 'concrete', 'dirt', 'tiles'][Math.floor(hash(y.b.id) * 4)], 0, self, at(best.s, -0.3), 'drive'); drives++; return; }
  for (let c = 0; c < plotOf.length; c++) if (plotOf[c] === plots.indexOf(y) + 1) plotOf[c] = 0;
  const w = route(rim(y.b), self, 0); if (w) { if (w.v > 1) { lay(w.p, 1.8, 'concrete', 0, self, null, 'drive'); drives++; } } else { lost.add(y.b); shut++; }
});
map.buildings = map.buildings.filter((b) => !lost.has(b)); owner.fill(0); map.buildings.forEach((b, i) => around(b.p, 1, (c, x, z) => { if (inside(b.p, x, z)) owner[c] = i + 1; }));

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

// A paved strip in front of every row of shops and a path from it to the street; then a way to every other building.
let fronts = 0, ways = 0;
map.buildings.forEach((b, bi) => {
  if (!inMap(b)) return; const by = new Map(); for (const [i, u] of b.shops ?? []) { if (!by.has(i)) by.set(i, []); by.get(i).push(u); }
  for (const [i, us] of by) {
    const q = b.p[i], o = b.p[(i + 1) % b.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]), tx = (o[0] - q[0]) / l, tz = (o[1] - q[1]) / l, P = (u, d) => [q[0] + tx * u + tz * d, q[1] + tz * u - tx * d]; us.sort((m, n) => m - n);
    const groups = []; for (const u of us) { const g = groups.at(-1); if (g && u - g.at(-1) < 16) g.push(u); else groups.push([u]); }
    for (const g of groups) {
      const u0 = Math.max(0.8, g[0] - 3), u1 = Math.min(l - 0.8, g.at(-1) + 3), from = []; for (let u = u0; u <= u1; u++) from.push(gi(...P(u, 2.4))); const w = route(from, bi + 1, 0);
      map.paths.push({ p: [P(u0, 1.3).map(r1), P(u1, 1.3).map(r1)], w: 2.6, s: 'tiles', use: 'front' }); fronts++;
      if (w && w.v > 1) { const c = gx(w.p[0]), u = Math.max(u0, Math.min(u1, (c[0] - q[0]) * tx + (c[1] - q[1]) * tz)); lay(w.p, 2.4, 'tiles', 0, bi + 1, P(u, 1), 'shop'); ways++; } for (let u = u0; u <= u1; u++) { const c = gi(...P(u, 1.6)); if (c >= 0 && !wall[c]) pub[c] = 1; }
    }
  }
});
const cut = []; map.buildings.map((b, i) => [b, i, b.k === 'house' || !inMap(b) ? null : route(rim(b), i + 1, 0)]).filter(([b]) => b.k !== 'house' && inMap(b)).sort((m, n) => (m[2]?.v ?? 999) - (n[2]?.v ?? 999)).forEach(([b, i]) => { const w = route(rim(b), i + 1, 0, 200); if (!w) { cut.push(b); return; } if (w.v < 1.6) return; const big = b.k === 'industrial' || b.k === 'garage'; lay(w.p, big ? 3.2 : 2, big ? 'dirt' : b.k === 'panel' ? 'concrete' : 'tiles', 0, i + 1, null, 'way'); ways++; });
map.buildings = map.buildings.filter((b) => !(cut.includes(b) && b.k === 'garage')); // a garage no car can reach
// Every door against the finished network, as a check on all of the above.
{ const open = (c) => c >= 0 && (pub[c] || [1, -1, GN, -GN, GN + 1, GN - 1, -GN + 1, -GN - 1].some((o) => pub[c + o])); let noGate = 0, noShop = 0; for (const b of map.buildings) if (inMap(b)) { if (b.yard) { const y = b.yard, tx = Math.cos(y.a), tz = Math.sin(y.a), s = y.gate, u = s < 2 ? y.r[s] + (s ? 1 : -1) : (y.r[0] + y.r[1]) / 2, d = s < 2 ? (y.r[2] + y.r[3]) / 2 : y.r[s] + (s === 3 ? 1 : -1); if (!open(gi(y.x + tx * u + tz * d, y.z + tz * u - tx * d))) noGate++; } for (const [i, u] of b.shops ?? []) { const q = b.p[i], o = b.p[(i + 1) % b.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]); if (!open(gi(q[0] + ((o[0] - q[0]) / l) * u + ((o[1] - q[1]) / l) * 1.8, q[1] + ((o[1] - q[1]) / l) * u - ((o[0] - q[0]) / l) * 1.8))) { noShop++; b.shops = b.shops.filter((q) => q[0] !== i || q[1] !== u); } } }
  console.log('access: lanes', lanes, 'drives', drives, 'shop fronts', fronts, 'other ways', ways, '| houses dropped', [...lost].length, 'shut in', shut, '| gates without a way', noGate, 'shops facing a wall, dropped', noShop, 'buildings cut off', cut.map((b) => b.k).join(',') || 0); }

// Industrial land: fenced storage lots along its lanes, each with a gate and a track to the street. What is left over is waste ground.
map.lots = []; map.waste = [];
{
  const yard = map.areas.filter((a) => a.a === 'concrete').map((a) => a.p), shutOff = map.fences.map((f) => f.p), inYard = (x, z) => Math.abs(x) < 500 && Math.abs(z) < 500 && yard.some((p) => inside(p, x, z)) && !shutOff.some((p) => inside(p, x, z)), near = new Uint8Array(GN * GN);
  for (const w of map.roads) alongWay(w.p, w.w / 2 + 1.8, (c) => (near[c] = 1)); for (const w of [...map.foot, ...map.paths]) alongWay(w.p, w.w / 2 + 0.8, (c) => (near[c] = 1)); for (const t of [...map.tram, ...map.rail]) alongWay(t.p, 4, (c) => (near[c] = 1));
  map.buildings.forEach((b) => around(b.p, 3, (c, x, z) => { if (inside(b.p, x, z) || b.p.some((q, i) => segDist(x, z, q, b.p[(i + 1) % b.p.length]) < 2.6)) near[c] = 1; }));
  const spots = []; for (let z = -498; z < 500; z += 3) for (let x = -498; x < 500; x += 3) if (inYard(x, z)) spots.push([x, z]);
  spots.sort((a, b) => hash(a[0] * 7919 + a[1] * 104729) - hash(b[0] * 7919 + b[1] * 104729));
  for (const [w, d, max] of [[34, 24, 16], [25, 18, 26], [17, 13, 34], [11, 9, 30]]) { let made = 0; for (const [x, z] of spots) {
    if (made >= max) break; let bd = 60, ang = 0; for (const r of map.roads) for (let i = 0; i + 1 < r.p.length; i++) { const e = segDist(x, z, r.p[i], r.p[i + 1]); if (e < bd) { bd = e; ang = Math.atan2(r.p[i + 1][1] - r.p[i][1], r.p[i + 1][0] - r.p[i][0]); } }
    for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { // gate side is d = +d/2
      const tx = Math.cos(ang + turn), tz = Math.sin(ang + turn), P = (u, v) => [x + tx * u + tz * v, z + tz * u - tx * v]; let ok = true; const cells = [];
      for (let u = -w / 2 - 1; u <= w / 2 + 1 && ok; u += 0.9) for (let v = -d / 2 - 1; v <= d / 2 + 1; v += 0.9) { const q = P(u, v), c = gi(...q); if (c < 0 || near[c] || !inYard(...q)) { ok = false; break; } cells.push(c); }
      if (!ok) break; const g = gi(...P(0, d / 2 + 1.6)); if (g < 0 || wall[g]) continue; const own = cells.map((c) => [c, wall[c]]); for (const c of cells) wall[c] = 1; const path = route([g], 0, 0, 38); if (!path) { for (const [c, o] of own) wall[c] = o; continue; }
      for (const c of cells) near[c] = 1; lay(path.p, 3.2, 'dirt', 0, 0, P(0, d / 2 - 1), 'lot'); alongWay(map.paths.at(-1).p, 2.4, (c) => (near[c] = 1)); map.lots.push({ x: r1(x), z: r1(z), a: +Math.atan2(tz, tx).toFixed(3), w, d }); made++; break;
    }
  } }
  for (const [x, z] of spots) { const c = gi(x, z); if (near[c] || near[c + 2] || near[c - 2] || near[c + 2 * GN] || near[c - 2 * GN] || map.waste.length > 420 || map.waste.some((q) => Math.hypot(q[0] - x, q[1] - z) < 6.5)) continue; map.waste.push([x, z]); }
  console.log('storage lots', map.lots.length, 'things on waste ground', map.waste.length);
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

for (const r of map.roads) delete r.bb; for (const f of map.foot) delete f.bb; for (const f of map.paths) { delete f.bb; f.w = r1(f.w); }
console.log('owners', JSON.stringify(map.buildings.reduce((a, b) => { const q = b.own ? b.own.o + ' ' + b.own.n : 'private'; a[q] = (a[q] ?? 0) + 1; return a; }, {})), 'estates', map.estates.length);
console.log('nudged', nudged, 'yards', map.buildings.filter((b) => b.yard).length, 'stops', map.stops.length, 'depot lanes', map.roads.filter((r) => r.depot).length);
writeFileSync(`public/maps/${AREA.id}.json`, JSON.stringify(map));
const count = {};
for (const b of map.buildings) count[b.k] = (count[b.k] ?? 0) + 1;
console.log(count, 'shops', map.buildings.reduce((s, b) => s + (b.shops?.length ?? 0), 0), 'bins', map.bins.length, 'on main', map.bins.filter((b) => b.main).length, 'roads', map.roads.length, 'tram', map.tram.length);
