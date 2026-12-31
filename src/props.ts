// Street furniture, trees, parked cars, litter and garbage sites.
import * as THREE from 'three';
import { shade, Builder, Frame, M, rgb, type V3 } from './builder.ts';
import { cells } from './atlas.ts';
import { h, pick, clamp } from './rng.ts';
import { HALF, type CityMap, type Occupancy, type P } from './map.ts';
import { cellOf, WORKS_DAYS, type BinState, type Sim } from './sim.ts';
import type { Ground } from './ground.ts';
import type { Surface } from './surface.ts';
import { laneOffset } from './traffic.ts';
import { contactShadows } from './levels.ts';
import { KERB } from './surface.ts';
import { bush, plantMaterials, tree, TREE_KINDS, tuft } from './plants.ts';
import { CAR_TYPES, busGeometry, carColor, carGeometry, carSize, carType, vehicleMaterial } from './vehicles.ts';

const DARK = rgb('#33363a'), GREY = rgb('#8f9192'), WOOD = rgb('#7d5f3f');

/** Walk along roads and call back at a fixed spacing with the kerb position on each side. */
export function alongRoads(map: CityMap, minC: number, step: number, cb: (x: number, z: number, tx: number, tz: number, r: CityMap['roads'][0], i: number) => void) {
  let i = 0;
  for (const r of map.roads) {
    if (r.c < minC) continue;
    let carry = step / 2;
    for (let k = 0; k + 1 < r.p.length; k++) {
      const [ax, az] = r.p[k], [bx, bz] = r.p[k + 1], l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l;
      for (; carry < l; carry += step) cb(ax + tx * carry, az + tz * carry, tx, tz, r, i++);
      carry -= l;
    }
  }
}
const inMap = (x: number, z: number, m = 6) => Math.abs(x) < HALF - m && Math.abs(z) < HALF - m;

export function lampSpots(map: CityMap, occ: Occupancy): P[] {
  const out: P[] = map.lamps.filter(([x, z]) => inMap(x, z));
  alongRoads(map, 2, 15, (x, z, tx, tz, r, i) => {
    const s = i % 2 ? 1 : -1, o = (r.w / 2 + 0.7) * s, px = x - tz * o, pz = z + tx * o;
    if (inMap(px, pz) && !occ.near(px, pz, 0.6) && !out.some(([a, b]) => Math.hypot(a - px, b - pz) < 17)) out.push([px, pz]);
  });
  alongRoads(map, 1, 24, (x, z, tx, tz, r, i) => { if (r.c > 1) return; const s = i % 2 ? 1 : -1, o = (r.w / 2 + 0.8) * s, px = x - tz * o, pz = z + tx * o; if (inMap(px, pz) && !occ.near(px, pz, 0.6) && !out.some(([a, b]) => Math.hypot(a - px, b - pz) < 22)) out.push([px, pz]); });
  return out;
}

export function furniture(map: CityMap, occ: Occupancy, lamps: P[], gr: Ground): Builder {
  const b = new Builder(); b.dirt = 0.45;
  for (const [x, z] of lamps) { // concrete poles, lamp arm toward the road
    b.rod([x, 0, z], [x, 7.6, z], 0.13, 0.08, rgb('#a39f95'), 6);
    let a = 0; for (let k = 0; k < 8; k++) if (gr.kind(x + Math.cos(k * 0.785) * 2.5, z + Math.sin(k * 0.785) * 2.5).road) { a = k * 0.785; break; }
    b.box(x + Math.cos(a) * 0.7, 7.5, z + Math.sin(a) * 0.7, 1.5, 0.08, 0.08, GREY, 0, -a);
    b.box(x + Math.cos(a) * 1.5, 7.4, z + Math.sin(a) * 1.5, 0.6, 0.13, 0.26, DARK, 0, -a);
    if (h(x, z, 5) < 0.35) { const c = cells.paper[Math.floor(h(x, z) * 8)], s = 0.13; b.quad([x + s, 1.3, z + 0.12], [x + s, 1.3, z - 0.12], [x + s, 1.65, z - 0.12], [x + s, 1.65, z + 0.12], WOOD, M.sign, [c[0], c[1], c[2], c[3]]); }
  }
  const bench = (x: number, z: number, rot: number) => { b.box(x, 0.42, z, 1.7, 0.07, 0.42, WOOD, M.boards, rot, 0.2); for (const s of [-0.7, 0.7]) b.box(x + Math.cos(rot) * s, 0, z - Math.sin(rot) * s, 0.12, 0.42, 0.42, GREY, 0, rot); const f = new Frame(x, z, Math.cos(rot), -Math.sin(rot)); b.fbox(f, -0.85, 0.85, 0.62, 0.92, -0.24, -0.18, WOOD, M.boards, 0.6); };
  for (const [x, z] of map.benches) if (inMap(x, z) && !gr.kind(x, z).road) bench(x, z, h(x, z) * 6);
  for (const o of map.stops) if (inMap(o.x, o.z)) { // shelter on the pavement, open side to the road or track
    const f = new Frame(o.x, o.z, -Math.cos(o.rot), Math.sin(o.rot)), G = rgb('#a9c4cc');
    b.fbox(f, -2, 2, 2.35, 2.45, -0.85, 0.75, rgb('#3f5a4a')); for (const u of [-1.95, 1.9]) { b.fbox(f, u, u + 0.06, 0, 2.35, -0.78, -0.72, DARK); b.fbox(f, u, u + 0.06, 0, 2.35, 0.4, 0.46, DARK); }
    b.fbox(f, -1.9, 1.9, 0.5, 2.1, -0.77, -0.74, G, M.glass); b.fbox(f, -1.4, 1.1, 0.42, 0.48, -0.66, -0.28, WOOD, M.boards); for (const u of [-1.2, 0.85]) b.fbox(f, u, u + 0.06, 0, 0.42, -0.6, -0.34, DARK);
    const c = cells.poster[8], d = cells.poster[9]; b.quad(f.at(1.75, 0.95, -0.72), f.at(1.25, 0.95, -0.72), f.at(1.25, 1.6, -0.72), f.at(1.75, 1.6, -0.72), GREY, M.sign, [c[0], c[1], c[2], c[3]], 0.5); b.quad(f.at(-1.89, 0.7, 0.3), f.at(-1.89, 0.7, -0.6), f.at(-1.89, 1.9, -0.6), f.at(-1.89, 1.9, 0.3), GREY, M.sign, [d[0], d[1], d[2], d[3]], 0.6);
    b.fbox(f, 2.3, 2.36, 0, 2.9, 0.55, 0.61, DARK); b.fbox(f, 2.05, 2.6, 2.4, 2.95, 0.55, 0.6, o.tram ? rgb('#c43a2a') : rgb('#e8c22c')); b.fbox(f, -2.6, -2.25, 0, 0.85, -0.6, -0.25, rgb('#5a6b5a'), M.bars);
  }
  // Playgrounds and yard gear between the blocks: carpet-beating frames, swings, climbing domes.
  for (const a of map.areas) if (a.a === 'play') { const x = a.p.reduce((s, q) => s + q[0], 0) / a.p.length, z = a.p.reduce((s, q) => s + q[1], 0) / a.p.length; if (inMap(x, z) && !occ.near(x, z, 4)) playground(b, x, z); }
  map.buildings.forEach((d) => {
    if (d.k !== 'panel') return;
    const p = d.p, c = p.reduce((m, q, i) => { const o = p[(i + 1) % p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]); return l > m.l ? { l, i } : m; }, { l: 0, i: 0 });
    const q = p[c.i], o = p[(c.i + 1) % p.length], f = new Frame(q[0], q[1], (o[0] - q[0]) / c.l, (o[1] - q[1]) / c.l);
    for (let k = 0; k < c.l / 11; k++) {
      const u = 5 + k * 11, dd = 6 + h(d.id, k) * 5, [x, , z] = f.at(u, 0, dd), kd = gr.kind(x, z); if (u > c.l - 3 || kd.road || !inMap(x, z) || occ.near(x, z, 3)) continue;
      const t = h(d.id, k, 2), rot = Math.atan2(-f.tz, f.tx);
      if (t < 0.45) bench(x, z, rot);
      else if (t < 0.65) { for (const s of [-1.1, 1.1]) b.box(x + Math.cos(rot) * s, 0, z - Math.sin(rot) * s, 0.07, 1.9, 0.07, rgb('#4d7a8a')); b.box(x, 1.85, z, 2.27, 0.07, 0.07, rgb('#4d7a8a'), 0, rot); }
      else if (t < 0.72) playground(b, x, z);
      else if (t < 0.8) { b.box(x, 0, z, 0.5, 0.7, 0.5, GREY); b.box(x, 0.7, z, 1.1, 0.07, 1.1, WOOD, M.boards, rot); } // chess and belot table
    }
  });
  return b;
}
function playground(b: Builder, x: number, z: number) {
  const c = [rgb('#c4473a'), rgb('#3d6fa8'), rgb('#d9b23a'), rgb('#4b8a55')], r = h(x, z);
  for (const s of [-1.6, 1.6]) { b.box(x + s, 0, z - 0.8, 0.08, 2.3, 0.08, c[0], 0); b.box(x + s, 0, z + 0.8, 0.08, 2.3, 0.08, c[0], 0); }
  b.box(x, 2.25, z, 3.3, 0.08, 0.08, c[1]); for (const s of [-0.7, 0.7]) { b.box(x + s, 0.5, z, 0.45, 0.05, 0.22, c[2]); for (const q of [-0.2, 0.2]) b.box(x + s + q, 0.5, z, 0.02, 1.75, 0.02, GREY); }
  b.box(x + 4, 0, z + 1, 1, 1.4, 1, c[3], 0, r); b.quad([x + 4.5, 0.15, z + 4], [x + 3.6, 0.15, z + 4], [x + 3.6, 1.4, z + 1.5], [x + 4.5, 1.4, z + 1.5], c[2]);
}

/** Overhead tram wires and the city's famous dangling cables. */
export function wires(map: CityMap, occ: Occupancy, lamps: P[], poles: Builder): THREE.LineSegments {
  const v: number[] = [];
  const sag = (a: V3, b: V3, s: number, n = 8) => { let p = a; for (let i = 1; i <= n; i++) { const t = i / n, q: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * s, a[2] + (b[2] - a[2]) * t]; v.push(...p, ...q); p = q; } };
  for (const t of map.tram) {
    let d = 0;
    for (let i = 0; i + 1 < t.p.length; i++) {
      const [ax, az] = t.p[i], [bx, bz] = t.p[i + 1], l = Math.hypot(bx - ax, bz - az); v.push(ax, 5.6, az, bx, 5.6, bz); d += l;
      if (d > 28 && inMap(ax, az)) { d = 0; const tx = (bx - ax) / l, tz = (bz - az) / l; for (const s of [3.4, -3.4]) { const x = ax - tz * s, z = az + tx * s; if (map.tram.some((o) => o.p.some((q) => Math.hypot(q[0] - x, q[1] - z) < 1.6)) || occ.near(x, z, 0.5)) continue; poles.box(x, 0, z, 0.22, 6.8, 0.22, rgb('#5a6b5a')); v.push(x, 6.3, z, ax, 5.7, az); break; } }
    }
  }
  for (let i = 0; i < lamps.length; i++) for (let k = 0, n = 0; k < i && n < 2; k++) { const [ax, az] = lamps[i], [bx, bz] = lamps[k], d = Math.hypot(ax - bx, az - bz); if (d > 12 && d < 34 && h(i, k) < 0.6 && occ.at((ax + bx) / 2, (az + bz) / 2) < 0) { n++; for (let c = 0; c < 1 + Math.floor(h(i, k, 1) * 3); c++) sag([ax, 7.1 - c * 0.25, az], [bx, 7.1 - c * 0.2, bz], 0.4 + h(i, k, c) * 1.1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#1e1f22', transparent: true, opacity: 0.75 }));
}

export function trees(map: CityMap, occ: Occupancy, gr: Ground, sf: Surface): THREE.Object3D {
  const spots: [number, number, number][] = [];
  const grid = new Map<number, [number, number][]>();
  const add = (x: number, z: number, s: number, gap: number) => {
    if (sf.near(sf.road, x, z) < 0.5 || sf.near(sf.lot, x, z) < 0.5 || sf.near(sf.tram, x, z) < 0.8 || sf.isPath(x, z) || occ.blocked(x, z, 0.5) || map.stops.some((q) => Math.hypot(q.x - x, q.z - z) < 4) || map.bins.some((q) => Math.hypot(q.x - x, q.z - z) < 2.5)) return;
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of grid.get((cx + i) * 4096 + cz + j) ?? []) if (Math.hypot(a - x, b - z) < gap) return;
    const k = cx * 4096 + cz; if (!grid.has(k)) grid.set(k, []); grid.get(k)!.push([x, z]); spots.push([x, z, s]); occ.addSolid(x, z, 0.2, 0.2, 0);
  };
  for (const [x, z] of map.trees) add(x, z, 1, 2);
  alongRoads(map, 2, 7.5, (x, z, tx, tz, r, i) => { const o = (r.w / 2 + 1.7) * (i % 2 ? 1 : -1), px = x - tz * o, pz = z + tx * o; if (h(i, 77) < (r.c > 2 ? 0.75 : 0.4) && !gr.kind(px, pz).road && inMap(px, pz) && !occ.near(px, pz, 2.2)) add(px, pz, 0.7 + h(i, 78) * 0.35, 5); });
  for (let i = 0; i < 9000; i++) { const x = (h(i, 1) - 0.5) * 1010, z = (h(i, 2) - 0.5) * 1010, k = gr.kind(x, z); if (k.road || k.walk || k.hard || (!k.grass && h(i, 3) > 0.4) || occ.near(x, z, 2.8)) continue; add(x, z, 0.65 + h(i, 4) * 0.7, 5.5); }
  const { mat, depth } = plantMaterials();
  const root = new THREE.Group(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  // Split into tiles so off-screen plants are skipped.
  const scatter = (geo: THREE.BufferGeometry, mine: [number, number, number][], shadow: boolean) => {
    const tiles = new Map<number, [number, number, number][]>();
    for (const s of mine) { const k = Math.floor((s[0] + HALF) / 128) * 16 + Math.floor((s[1] + HALF) / 128); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k)!.push(s); }
    for (const list of tiles.values()) {
      const im = new THREE.InstancedMesh(geo, mat, list.length); im.castShadow = shadow; im.receiveShadow = true; im.customDepthMaterial = depth; im.userData.small = !shadow;
      list.forEach(([x, z, s], i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, h(x * 9, z * 9) * 6), new THREE.Vector3(s, s * (0.9 + h(x * 9, z * 9, 3) * 0.35), s))));
      im.computeBoundingSphere(); root.add(im);
    }
  };
  const kindOf = (x: number, z: number) => { const t = h(x * 3, z * 3), grove = h(Math.floor(x / 60), Math.floor(z / 60), 4); return t < 0.12 ? 4 : t < 0.24 ? 2 : t < 0.4 ? 3 : grove < 0.5 ? 0 : 1; };
  for (let k = 0; k < TREE_KINDS; k++) scatter(tree(k), spots.filter(([x, z]) => kindOf(x, z) === k), true);
  // Bushes along walls and fences, and the weeds that own every yard.
  const bushes: [number, number, number][] = [], tufts: [number, number, number][] = [];
  for (let i = 0; i < 60000 && tufts.length < 15000; i++) { const x = (h(i, 71) - 0.5) * 1010, z = (h(i, 72) - 0.5) * 1010, k = gr.kind(x, z); if (k.road || k.walk || k.hard || occ.at(x, z) >= 0) continue; if (bushes.length < 1700 && h(i, 73) < 0.16 && occ.near(x, z, 4.5) && !occ.near(x, z, 1.6) && sf.near(sf.road, x, z) > 2.8 && sf.near(sf.lot, x, z) > 1) bushes.push([x, z, 0.6 + h(i, 74) * 0.7]); else tufts.push([x, z, 0.6 + h(i, 75) * 0.9]); }
  scatter(bush(), bushes, true); for (const k of [0, 1, 2]) scatter(tuft(k), tufts.filter((_, i) => (i % 7 < 4 ? 0 : i % 7 < 6 ? 1 : 2) === k), false);
  return root;
}

/** Everything parked: marked bays, kerbsides, and the sleeping trolleybuses of the depot. Detailed models up close, simple ones far away. */
export function parkedCars(map: CityMap, occ: Occupancy, sim: Sim, sf: Surface): THREE.Object3D {
  const list: [number, number, number, number][] = [], buses: [number, number, number, number][] = [];
  const uses = new Map<number, number>(); for (const r of map.roads) if (!r.depot) r.n.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === r.n.length - 1 ? 1 : 2)));
  const junctions: P[] = []; for (const r of map.roads) r.n.forEach((n, i) => { if ((uses.get(n) ?? 0) > 2) junctions.push(r.p[i]); });
  // No bumper may reach into the strip where cars actually drive, on this street or any other.
  const lanes = map.roads.filter((r) => !r.depot).map((r) => ({ p: r.p, m: Math.abs(laneOffset(r, 0)) + 1.08, x0: Math.min(...r.p.map((q) => q[0])) - 5, x1: Math.max(...r.p.map((q) => q[0])) + 5, z0: Math.min(...r.p.map((q) => q[1])) - 5, z1: Math.max(...r.p.map((q) => q[1])) + 5 }));
  const inLane = (x: number, z: number) => lanes.some((r) => { if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) return false; for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], dx = r.p[i + 1][0] - ax, dz = r.p[i + 1][1] - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(ax + dx * u - x, az + dz * u - z) < r.m) return true; } return false; });
  const tryAdd = (x: number, z: number, rot: number, seed: number, road: number, bay = false) => {
    if (!inMap(x, z, 10)) return; const c = Math.cos(rot), s = -Math.sin(rot);
    for (const u of [-2.3, -1, 1, 2.3]) for (const v of [-0.85, 0.85]) { const X = x + c * u - s * v, Z = z + s * u + c * v; if (occ.blocked(X, Z, 0.4) || sf.isPath(X, Z) || inLane(X, Z)) return; const at = sf.streetAt(X, Z); if (at?.[1] && (bay || at[0] !== road)) return; if (sf.near(sf.tram, X, Z) < 0.4) return; }
    if (!bay && junctions.some((q) => Math.hypot(q[0] - x, q[1] - z) < 8.5)) return;
    if (sim.binDefs.some((b) => Math.hypot(b.x - x, b.z - z) < 6) || map.crossings.some((q) => Math.hypot(q[0] - x, q[1] - z) < 6) || map.stops.some((q) => Math.hypot(q.x - x, q.z - z) < 9)) return;
    if (list.some((q) => { const dx = q[0] - x, dz = q[1] - z; return Math.abs(dx) < 5.5 && Math.abs(dz) < 5.5 && (Math.abs(dx * c + dz * s) < 4.75 && Math.abs(-dx * s + dz * c) < 2.05); })) return;
    list.push([x, z, rot, seed]);
  };
  for (const b of sf.bays) if (h(b.seed, 63) < 0.68) tryAdd(b.x + (h(b.seed, 64) - 0.5) * 0.25, b.z + (h(b.seed, 65) - 0.5) * 0.25, Math.atan2(-b.tz, b.tx) + (h(b.seed, 66) < 0.7 ? 0 : Math.PI) + (h(b.seed, 67) - 0.5) * 0.06, 50000 + b.seed, -1, true);
  map.roads.forEach((r, ri) => {
    if (r.c === 4 || r.depot || r.aisle) return; const one = r.c === 1 ? 0.22 : r.w < 5 ? 0.62 : 0.74;
    for (let k = 0; k + 1 < r.p.length; k++) { const [ax, az] = r.p[k], [bx, bz] = r.p[k + 1], l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l;
      for (const s of [-1, 1]) { if ((r.w < 5 || r.c === 1) && s !== (h(ri, 62) < 0.5 ? -1 : 1)) continue; const up = r.w < 6.5 && h(ri, s + 3) < 0.55, lane = laneOffset(r, 0), o = s * Math.max(r.w / 2 + (up || r.w < 5 ? 0.35 : -0.95), lane + 2.0); if (Math.abs(o) > r.w / 2 + 1.15) continue; for (let d = 3; d < l - 2.5; d += 5.35) { const i = ri * 1000 + k * 100 + Math.floor(d) * 2 + (s > 0 ? 1 : 0); if (h(i, 61) < one * (r.c === 3 ? 0.6 : 1)) tryAdd(ax + tx * (d + (h(i, 9) - 0.5) * 0.5) - tz * o, az + tz * d + tx * o, Math.atan2(-tz, tx) + (r.ow || s > 0 ? 0 : Math.PI) + (h(i, 8) - 0.5) * 0.05, i, ri); } } }
  });
  for (const r of map.roads) if (r.depot) for (let k = 0; k + 1 < r.p.length; k++) { const [ax, az] = r.p[k], [bx, bz] = r.p[k + 1], l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l; for (let d = 7; d < l - 6; d += 13.2) { const x = ax + tx * d, z = az + tz * d; if (h(Math.round(x), Math.round(z), 5) > 0.7 || [-6, -3, 0, 3, 6].some((u) => occ.near(x + tx * u, z + tz * u, 1.4)) || buses.some((q) => { const dx = q[0] - x, dz = q[1] - z; return Math.hypot(dx, dz) < 13 && Math.abs(-dx * tz + dz * tx) < 2.9; })) continue; buses.push([x, z, Math.atan2(-tz, tx), 1]); } }
  const root = new THREE.Group(), m4 = new THREE.Matrix4(), mat = vehicleMaterial(), under = contactShadows(list.length + buses.length), size = new THREE.Matrix4(); under.count = 0; root.add(under); const lying: typeof list = []; under.userData.items = lying;
  /** Four wheels on whatever is below each: two up on the kerb is the local custom. */
  const seat = (x: number, z: number, r: number, ax: number, tr: number) => { const c = Math.cos(r), s = -Math.sin(r), at = (u: number, v: number) => sf.y(x + c * u - s * v, z + s * u + c * v), a = at(ax, tr), b = at(ax, -tr), d = at(-ax, tr), e = at(-ax, -tr), X = new THREE.Vector3(c, (a + b - d - e) / (4 * ax), s).normalize(), Z = new THREE.Vector3(-s, (a + d - b - e) / (4 * tr), c), Y = new THREE.Vector3().crossVectors(Z, X).normalize(); Z.crossVectors(X, Y); return m4.makeBasis(X, Y, Z).setPosition(x, (a + b + d + e) / 4, z); };
  const tiled = (geo: THREE.BufferGeometry, far: THREE.BufferGeometry | null, items: typeof list, color: ((s: number) => string) | null, hw: number, hd: number, len: number, wid: number) => {
    for (const [x, z, r, s] of items) lying.push([x, z, r, s]); for (const [x, z, r] of items) under.setMatrixAt(under.count++, seat(x, z, r, hw * 0.67, hd * 0.95).multiply(size.makeScale(len + 0.7, 1, wid + 0.7).setPosition(0, 0.02, 0)));
    const tiles = new Map<number, typeof list>(); for (const c of items) { const k = Math.floor((c[0] + HALF) / 64) * 32 + Math.floor((c[1] + HALF) / 64); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k)!.push(c); occ.addSolid(c[0], c[1], hw, hd, c[2]); }
    for (const mine of tiles.values()) for (const g of far ? [geo, far] : [geo]) { const im = new THREE.InstancedMesh(g, mat, mine.length); im.castShadow = im.receiveShadow = true; im.userData.lod = far ? (g === geo ? 'near' : 'far') : ''; im.userData.items = mine; mine.forEach(([x, z, r, s], i) => { im.setMatrixAt(i, seat(x, z, r, hw * 0.67, hd * 0.95)); if (color) im.setColorAt(i, new THREE.Color(color(s))); }); im.computeBoundingSphere(); root.add(im); }
  };
  root.userData.list = list; for (let t = 0; t < CAR_TYPES; t++) tiled(carGeometry(t), carGeometry(t, true), list.filter((c) => carType(h(c[3], 31)) === t), (s) => carColor(t, h(s, 33)), 2, 0.8, ...carSize(t));
  tiled(busGeometry('trolley'), busGeometry('trolley', true), buses, null, 5.8, 1.2, 12, 2.5);
  return root;
}

/** Walls and railings around the depot, the prison, schools and kindergartens, with gaps where a road or path goes through. */
export function fences(map: CityMap, occ: Occupancy, sf: Surface): Builder {
  const b = new Builder(); b.dirt = 0.6;
  for (const [fi, w] of map.fences.entries()) w.p.forEach((q, i) => {
    const o = w.p[(i + 1) % w.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]), f = new Frame(q[0], q[1], (o[0] - q[0]) / l, (o[1] - q[1]) / l), n = Math.max(1, Math.round(l / 2.5)), s = l / n;
    for (let k = 0; k < n; k++) {
      const u = k * s, [x, , z] = f.at(u + s / 2, 0, 0); if (!inMap(x, z, 3) || [0, 0.5, 1].some((t) => { const [X, , Z] = f.at(u + s * t, 0, 0), st = sf.streetAt(X, Z); return sf.near(sf.road, X, Z) < 0.5 || (st !== null && st[0] >= map.roads.length) || sf.isPath(X, Z) || occ.near(X, Z, 0.3); })) continue;
      occ.addSolid(x, z, s / 2, 0.1, Math.atan2(-f.tz, f.tx));
      if (w.t === 'concrete') { b.dirt = 0.75; b.fbox(f, u + 0.06, u + s - 0.06, 0, 2.3, -0.06, 0.06, rgb('#a5a197'), M.plain); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const u0 = u + 0.2 + c * ((s - 0.4) / 4), y0 = 0.25 + r * 0.66; b.fbox(f, u0 + 0.05, u0 + (s - 0.4) / 4 - 0.05, y0, y0 + 0.5, -0.1, 0.1, rgb('#b0aca1')); } b.fbox(f, u - 0.08, u + 0.08, 0, 2.4, -0.1, 0.1, rgb('#98948a')); for (const e of [1, -1]) if (h(fi, i, k, e) < 0.62) { const g = pick(h(k, i, e) < 0.6 ? cells.tag : cells.throwup, h(k, i, e + 5)), w = Math.min(s - 0.2, 2.3), y = 0.4, q = (t: number, v: number) => f.at(u + s / 2 + (t * w * e) / 2, v, 0.112 * e); b.quad(q(1, y), q(-1, y), q(-1, y + w / g[4]), q(1, y + w / g[4]), GREY, M.tag, [g[0], g[1], g[2], g[3]], h(fi, k, i, e)); } }
      else { b.dirt = 0.3; const col = w.t === 'school' ? rgb('#3f6a55') : pick([rgb('#d8a83a'), rgb('#3f7fb0'), rgb('#c9503a'), rgb('#4f9a5a')], h(fi, k % 4)); b.fbox(f, u - 0.04, u + 0.04, 0, 1.6, -0.04, 0.04, col); for (const y of [0.18, 1.4]) b.fbox(f, u, u + s, y, y + 0.05, -0.02, 0.02, col); for (let m = 0.18; m < s; m += 0.18) b.fbox(f, u + m, u + m + 0.025, 0.1, 1.55, -0.012, 0.012, col); }
    }
  });
  return b;
}

/** Cones, barriers and a roller wherever a street is being resurfaced. */
export function roadworks(map: CityMap, sim: Sim): Builder {
  const b = new Builder(); b.dirt = 0.2; const O = rgb('#e8622a'), Wt = rgb('#f2f0ea'), Y = rgb('#e0a81e');
  sim.s.streets.forEach((s, ri) => {
    const r = map.roads[ri]; if ((s.t <= 0 && s.p <= 0) || !r) return; let left = 0;
    for (let k = 0; k + 1 < r.p.length; k++) { const [ax, az] = r.p[k], [bx, bz] = r.p[k + 1], l = Math.hypot(bx - ax, bz - az) || 1, f = new Frame(ax, az, (bx - ax) / l, (bz - az) / l); for (left = Math.max(left, 0.5); left < l; left += s.t > 0 ? 5 : 9) for (const sd of [-1, 1]) { const [x, , z] = f.at(left, 0, sd * (r.w / 2 - 0.25)); if (!inMap(x, z)) continue; b.box(x, 0, z, 0.36, 0.04, 0.36, DARK); b.rod([x, 0.04, z], [x, 0.34, z], 0.14, 0.085, O, 8); b.rod([x, 0.34, z], [x, 0.5, z], 0.085, 0.05, Wt, 8); b.rod([x, 0.5, z], [x, 0.66, z], 0.05, 0.018, O, 8); } left -= l; }
    if (s.t <= 0) { // a small machine rolling the new lines onto the asphalt
      let d = sim.painted(ri) * sim.len[ri]; for (let k = 1; k < r.p.length; k++) { const [ax, az] = r.p[k - 1], [bx, bz] = r.p[k], l = Math.hypot(bx - ax, bz - az) || 1; if (d > l && k + 1 < r.p.length) { d -= l; continue; } const f = new Frame(ax, az, (bx - ax) / l, (bz - az) / l), p = f.at(Math.min(d, l), 0, r.c === 4 ? r.w / 6 : 0), g = new Frame(p[0], p[2], f.tx, f.tz); if (!inMap(p[0], p[2])) break;
        b.fbox(g, -0.75, 0.6, 0.3, 0.62, -0.4, 0.4, Y); b.fbox(g, -0.1, 0.5, 0.62, 1.05, -0.32, 0.32, Wt); b.rod(g.at(-0.35, 0.62, 0), g.at(-0.35, 0.98, 0), 0.24, 0.24, rgb('#d8d6cf'), 12); for (const u of [-0.55, 0.42]) for (const e of [-0.44, 0.36]) b.rod(g.at(u, 0.2, e), g.at(u, 0.2, e + 0.08), 0.2, 0.2, DARK, 12, 0, DARK); for (const e of [-0.3, 0.3]) b.rod(g.at(-0.7, 0.6, e), g.at(-1.15, 1.05, e), 0.02, 0.02, DARK, 6); b.fbox(g, -0.1, 0, 0.05, 0.3, 0.42, 0.54, O); break; } return;
    }
    const a = r.p[0], c = r.p[1], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, f = new Frame(a[0], a[1], (c[0] - a[0]) / l, (c[1] - a[1]) / l); if (l < 9 || r.w < 3.4 || !inMap(...a)) return;
    b.fbox(f, 1, 1.06, 0.75, 1, -r.w / 2 + 0.3, r.w / 2 - 0.3, Wt); for (let d = -r.w / 2 + 0.4; d < r.w / 2 - 0.6; d += 0.8) b.fbox(f, 0.99, 1.07, 0.76, 0.99, d, d + 0.4, O); for (const d of [-r.w / 2 + 0.5, r.w / 2 - 0.55]) b.fbox(f, 0.98, 1.08, 0, 0.75, d, d + 0.06, DARK);
    const m = Math.min(l - 4, 6 + (1 - s.t / WORKS_DAYS) * (l - 10)), p = f.at(m, 0, 0), rot = Math.atan2(-f.tz, f.tx), g = new Frame(p[0], p[2], f.tx, f.tz); // roller, moving along as the days pass
    for (const u of [-1.25, 1.25]) b.rod(g.at(u, 0.6, -0.8), g.at(u, 0.6, 0.8), 0.6, 0.6, rgb('#5a5c5e'), 16, 0, rgb('#4a4c4e')); b.box(p[0], 0.75, p[2], 2.5, 0.7, 1.15, Y, 0, rot); b.fbox(g, -0.75, 0.55, 2.35, 2.43, -0.7, 0.7, Y); for (const u of [-0.7, 0.45]) for (const d of [-0.64, 0.6]) b.fbox(g, u, u + 0.05, 1.45, 2.35, d, d + 0.05, DARK); b.fbox(g, -0.35, 0.05, 1.45, 1.95, -0.25, 0.25, DARK);
  });
  for (let i = 1; i < b.n * 3; i += 3) b.pos[i] -= KERB; // all of it stands on the carriageway
  return b;
}

const BAG = ['#1c1c1f', '#26262b', '#2f4f8f', '#d8d8d4', '#1c1c1f', '#7a9a4a'].map(rgb);
/** One garbage collection point in its current state. */
export function buildBin(d: { x: number; z: number; rot: number }, s: BinState, seed: number, gy: (x: number, z: number) => number): Builder {
  const b = new Builder(), r = (n: number, k = 0) => h(seed, n, k, 7), f = new Frame(d.x, d.z, -Math.cos(d.rot), Math.sin(d.rot)), W = s.n * 1.6 + 1.7;
  const col = (k: number) => pick([rgb('#8f9698'), rgb('#7f8a86'), rgb('#4f7a55'), rgb('#9aa0a0')], r(1, k));
  b.dirt = 0.75;
  const bags = (n: number, spread: number) => { for (let k = 0; k < n; k++) { const u = (r(20, k) - 0.5) * W * spread, dd = -0.4 + r(21, k) * 2 * (r(22, k) < 0.5 ? 1 : -0.4), z = 0.3 + r(23, k) * 0.35, [x, , y] = f.at(u, 0, dd), o = gy(x, y); b.dirt = 0.2; if (r(24, k) < 0.25) b.box(x, o, y, z * 1.5, z * 0.9, z, rgb('#a8835a'), 0, r(25, k) * 3); else { b.blob(x, o + z * 0.5, y, z * 0.72, z * 0.68, pick(BAG, r(26, k)), k); b.blob(x, o + z * 1.15, y, z * 0.17, z * 0.24, pick(BAG, r(26, k)), k); } } };
  if (s.works > 0 && s.next === 'underground') { // dug up
    const c = cells.siteboard[0]; for (const [a, e, g, i] of [[-W / 2, W / 2, 1.3, 1.36], [-W / 2, W / 2, -1.4, -1.34]]) b.fbox(f, a, e, 0.1, 1.2, g, i, rgb('#c9402c'), M.bars);
    b.fbox(f, -W / 2 + 0.3, W / 2 - 0.3, 0, 0.05, -1, 1, rgb('#241a12')); for (let k = 0; k < 6; k++) b.box(...f.at((r(2, k) - 0.5) * W, 0, 1.6), 1.4, 0.4 + r(3, k) * 0.5, 0.8, rgb('#6b533a'), 0, r(4, k) * 3);
    b.quad(f.at(1, 0.4, 1.4), f.at(-1, 0.4, 1.4), f.at(-1, 1.4, 1.4), f.at(1, 1.4, 1.4), GREY, M.sign, [c[0], c[1], c[2], c[3]]); return b;
  }
  if (s.mode === 'underground') {
    b.dirt = 0.05; b.fbox(f, -W / 2, W / 2, 0, 0.06, -1.1, 1.1, rgb('#9c9a94'), 0, 0, rgb('#a9a7a0'));
    for (let k = 0; k < s.n; k++) { const u = (k - (s.n - 1) / 2) * 1.6; b.fbox(f, u - 0.65, u + 0.65, 0.06, 0.09, -0.8, 0.8, rgb('#6e7276')); b.fbox(f, u - 0.33, u + 0.33, 0.06, 1.15, -0.33, 0.33, rgb('#c3c8ca'), 0, 0, rgb('#4a4f52')); b.fbox(f, u - 0.22, u + 0.22, 0.75, 1, 0.33, 0.36, k === 1 ? rgb('#d9b23a') : k === 2 ? rgb('#3d6fa8') : rgb('#3a3d40')); }
    if (s.fill > 1) bags(Math.min(14, Math.floor((s.fill - 1) * 12) + 2), 0.9); return b;
  }
  for (let k = 0; k < s.n; k++) { // dented steel 1100-litre containers with rolling lids
    const u = (k - (s.n - 1) / 2) * 1.6 - 0.5 + (r(5, k) - 0.5) * 0.2, c = col(k), [x, , z] = f.at(u, 0, (r(6, k) - 0.5) * 0.25), a0 = d.rot + (r(7, k) - 0.5) * 0.18, g = new Frame(x, z, -Math.cos(a0), Math.sin(a0));
    b.dirt = 0.85; b.fbox(g, -0.66, 0.66, 0.18, 1.0, -0.5, 0.5, c, 0, 0, rgb('#1b1a18')); for (const [a, e, m, n] of [[-0.72, 0.72, 0.46, 0.55], [-0.72, 0.72, -0.55, -0.46], [-0.72, -0.62, -0.46, 0.46], [0.62, 0.72, -0.46, 0.46]]) b.fbox(g, a, e, 0.98, 1.15, m, n, c); if (r(18, k) < 0.55) { const t = pick(cells.tag, r(19, k)), w = 1; b.quad(g.at(w / 2, 0.38, 0.512), g.at(-w / 2, 0.38, 0.512), g.at(-w / 2, 0.38 + w / t[4], 0.512), g.at(w / 2, 0.38 + w / t[4], 0.512), GREY, M.tag, [t[0], t[1], t[2], t[3]], r(28, k)); } for (const a of [-0.55, 0.5]) for (const e of [-0.42, 0.36]) b.fbox(g, a, a + 0.1, 0, 0.18, e, e + 0.08, DARK);
    const open = s.fill > 0.85 || r(8, k) < 0.25;
    if (!open) { b.fbox(g, -0.68, 0.68, 1.15, 1.33, -0.42, 0.42, c); b.fbox(g, -0.66, 0.66, 1.33, 1.42, -0.22, 0.22, c); }
    else { b.fbox(g, -0.68, 0.68, 1.17, 1.8, -0.64, -0.57, c); b.dirt = 0.2; const n = Math.floor(clamp(s.fill - 0.3, 0, 1.6) * 6); for (let q = 0; q < n; q++) { const y = 1.05 + r(9, k * 10 + q) * 0.3 * Math.min(1.4, s.fill), [bx, , bz] = g.at((r(10, k * 10 + q) - 0.5) * 1, 0, (r(11, k * 10 + q) - 0.5) * 0.7), z0 = 0.28 + r(12, q) * 0.25; b.blob(bx, y + z0 * 0.5, bz, z0 * 0.75, z0 * 0.66, pick(BAG, r(13, k * 10 + q)), q); } }
  }
  if (s.n > 2) { const u = W / 2 - 0.55; b.dirt = 0.5; b.fbox(f, u - 0.5, u + 0.5, 0.05, 1.3, -0.5, 0.5, pick([rgb('#d9b23a'), rgb('#3d6fa8'), rgb('#3f8a55')], r(15))); b.fbox(f, u - 0.36, u + 0.36, 1.3, 1.6, -0.36, 0.36, rgb('#6b6f70')); }
  if (s.fill > 0.95) bags(Math.min(38, Math.floor((s.fill - 0.95) * 26) + 2), 1.15);
  if (s.fill > 1.3 && r(16) < 0.45) { const [x, , z] = f.at(W / 2 + 0.9, 0, 0); if (r(17) < 0.5) { b.box(x, 0, z, 1.9, 0.42, 0.85, rgb('#8a5a48'), 0, d.rot); b.fbox(new Frame(x, z, f.tx, f.tz), -0.95, 0.95, 0.42, 0.95, -0.42, -0.2, rgb('#8a5a48')); } else { b.box(x, 0, z, 0.7, 1.6, 0.65, rgb('#e2e0d8'), 0, d.rot + 0.3); } } // the abandoned sofa or fridge
  if (s.mode === 'screened') { b.dirt = 0.08; const c = rgb('#8a6238'); for (const [a, e, g, i] of [[-W / 2 - 0.2, W / 2 + 0.2, -0.95, -0.87], [-W / 2 - 0.2, -W / 2 - 0.12, -0.95, 0.95], [W / 2 + 0.12, W / 2 + 0.2, -0.95, 0.95], [-W / 2 - 0.2, -W / 2 + 0.9, 0.87, 0.95], [W / 2 - 0.9, W / 2 + 0.2, 0.87, 0.95]]) b.fbox(f, a, e, 0.12, 1.85, g, i, c, M.boards, 0.3); b.fbox(f, -W / 2 - 0.3, W / 2 + 0.3, 1.95, 2.02, -1.05, 1.05, rgb('#54705a')); }
  else if (s.works > 0) for (let k = 0; k < 4; k++) b.box(...f.at(-W / 2 - 0.8, k * 0.1, 0), 1.6, 0.08, 0.5, WOOD, M.boards, d.rot);
  return b;
}
export const binKey = (s: BinState) => `${s.mode}${s.works > 0 ? s.next : ''}${Math.floor(Math.min(s.fill, 2.5) * 7)}`;

const LITTER = [['#e8e6de', '#efefef', '#d9d2bd', '#c9d4dc'], ['#d8433a', '#3f6fb0', '#e8e6de', '#5a8a4e', '#c9a23a'], ['#9fc3cf', '#6fa58a', '#b98a4e', '#d5e2e6'], ['#e6e8ea', '#3a4048', '#d9b04a', '#6f9ac4']].map((l) => l.map((c) => new THREE.Color(c)));
/** Sheets of paper, crushed cans and cups, plastic bottles, thin bags. All at their real size. */
function litterShapes(): THREE.BufferGeometry[] {
  const w = rgb('#ffffff'), g = rgb('#b9bcbe'), D = rgb('#8a8d8f'), sheet = (b: Builder, W: number, L: number, H: (i: number, j: number) => number, n: number, edge = 0) => { const p = (i: number, j: number): V3 => [((i / n) - 0.5) * W * (1 + edge * Math.sin(j * 2.3 + i)), H(i, j), ((j / n) - 0.5) * L * (1 + edge * Math.cos(i * 1.9 + j))]; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const c = shade(w, 0.86 + h(i, j, 5) * 0.14); b.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), c); } };
  const paper = new Builder(); sheet(paper, 0.21, 0.29, (i, j) => 0.006 + (i === 2 ? 0.05 : 0) + h(i, j, 1) * 0.012 + (i + j === 0 ? 0.05 : 0), 2);
  const can = new Builder(), y = 0.034; can.rod([-0.058, y, 0], [0.0, y - 0.006, 0.004], 0.033, 0.026, w, 9, 0, g); can.rod([0.0, y - 0.006, 0.004], [0.056, y, 0], 0.026, 0.033, w, 9, 0, D); can.rod([0.056, y, 0], [-0.058, y, 0], 0.031, 0.031, g, 9, 0, g);
  const bottle = new Builder(); bottle.rod([-0.13, 0.034, 0], [0.05, 0.034, 0], 0.034, 0.034, w, 8, 0, w); bottle.rod([0.05, 0.034, 0], [0.105, 0.03, 0], 0.034, 0.013, w, 8); bottle.rod([0.105, 0.03, 0], [0.13, 0.03, 0], 0.015, 0.015, D, 7, 0, D); bottle.rod([-0.128, 0.034, 0], [-0.13, 0.034, 0], 0.034, 0.03, w, 8, 0, w); bottle.rod([-0.05, 0.034, 0], [0.02, 0.034, 0], 0.0352, 0.0352, rgb('#e9ecef'), 8);
  const bag = new Builder(); sheet(bag, 0.34, 0.3, (i, j) => (i % 4 && j % 4 ? 0.03 + h(i, j, 2) * 0.09 : 0.004), 4, 0.18);
  return [paper, can, bottle, bag].map((b) => b.geometry());
}
export class Litter {
  root = new THREE.Group(); private kinds: THREE.InstancedMesh[] = []; spots: { x: number; y: number; z: number; c: number; t: number; r: number; s: number }[] = [];
  constructor(map: CityMap, occ: Occupancy, gr: Ground, sim: Sim, mat: THREE.Material) {
    const add = (x: number, z: number, t: number, i: number) => { if (inMap(x, z) && !occ.near(x, z, 0.3)) this.spots.push({ x, y: gr.y(x, z), z, c: cellOf(x, z), t, r: h(i, 41) * 6, s: 0.6 + h(i, 42) * 1.3 }); };
    sim.binDefs.forEach((b, k) => { for (let i = 0; i < 70; i++) { const a = h(k, i, 43) * 6.28, d = 1.5 + h(k, i, 44) ** 2 * 13; add(b.x + Math.cos(a) * d, b.z + Math.sin(a) * d, 0.12 + (d / 14) * 0.5 + h(k, i) * 0.15, k * 100 + i); } });
    for (let i = 0; i < 16000; i++) { const x = (h(i, 51) - 0.5) * 1010, z = (h(i, 52) - 0.5) * 1010, k = gr.kind(x, z); if (k.walk && !k.road || h(i, 53) < 0.25) add(x, z, 0.2 + h(i, 54) * 0.8, i + 9000); }
    this.kinds = litterShapes().map((g, k) => { const m = new THREE.InstancedMesh(g, mat, this.spots.length); m.receiveShadow = true; m.frustumCulled = false; m.setColorAt(0, LITTER[k][0]); this.root.add(m); return m; });
  }
  update(sim: Sim) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), n = [0, 0, 0, 0];
    for (const o of this.spots) if (sim.s.litter[o.c] > o.t) { const k = Math.floor(o.r * 97) % 4, im = this.kinds[k]; im.setColorAt(n[k], LITTER[k][Math.floor(o.r * 911) % LITTER[k].length]); im.setMatrixAt(n[k]++, m.compose(p.set(o.x, o.y + 0.012, o.z), q.setFromAxisAngle(up, o.r), s.setScalar(0.95 + o.s * 0.3))); }
    this.kinds.forEach((im, k) => { im.count = n[k]; im.instanceMatrix.needsUpdate = true; im.instanceColor!.needsUpdate = true; });
  }
}
