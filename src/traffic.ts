// Cars, trams and garbage trucks following the real street and track network.
import * as THREE from 'three';
import { h, pick, clamp } from './rng.ts';
import { HALF, type CityMap, type P } from './map.ts';
import { tramCar } from './models.ts';
import { CAR_TYPES, carColor, carGeometry, carSize, carType, garbageTruck, vehicleMaterial } from './vehicles.ts';
import { contactShadows } from './levels.ts';
import { KERB } from './surface.ts';
import type { Sim } from './sim.ts';

interface Link { to: number; w: number; c: number; ow: boolean }
export class Graph {
  pos = new Map<number, P>(); out = new Map<number, Link[]>(); entries: number[] = [];
  link(a: number, b: number, l: Link) { if (!this.out.has(a)) this.out.set(a, []); if (!this.out.has(b)) this.out.set(b, []); this.out.get(a)!.push({ ...l, to: b }); }
  static build(ways: { n: number[]; p: P[]; w?: number; c?: number; ow?: 1 }[], forceOneway = false): Graph {
    const g = new Graph();
    for (const r of ways) for (let i = 0; i < r.n.length; i++) {
      g.pos.set(r.n[i], r.p[i]); if (!i) continue;
      const ow = !!r.ow || forceOneway, l = { to: 0, w: r.w ?? 3, c: r.c ?? 4, ow };
      g.link(r.n[i - 1], r.n[i], l); if (!ow) g.link(r.n[i], r.n[i - 1], l);
    }
    const indeg = new Map<number, number>(); for (const ls of g.out.values()) for (const l of ls) indeg.set(l.to, (indeg.get(l.to) ?? 0) + 1);
    // Places to come into the map from: nodes at or over the border, or with nothing leading to them.
    for (const [n, ls] of g.out) { const [x, z] = g.pos.get(n)!; if (ls.some((l) => l.c >= 2) && (!indeg.has(n) || Math.max(Math.abs(x), Math.abs(z)) > HALF - 25)) g.entries.push(n); }
    return g;
  }
  route(a: number, b: number): number[] | null {
    const d = new Map([[a, 0]]), prev = new Map<number, number>(), open = new Set([a]);
    while (open.size) {
      let u = -1, bd = Infinity; for (const o of open) if (d.get(o)! < bd) { bd = d.get(o)!; u = o; }
      if (u === b) { const r = [b]; while (r[0] !== a) r.unshift(prev.get(r[0])!); return r; }
      open.delete(u); const [x, z] = this.pos.get(u)!;
      for (const l of this.out.get(u) ?? []) { const [X, Z] = this.pos.get(l.to)!, nd = bd + Math.hypot(X - x, Z - z) * (l.c === 1 ? 1.6 : 1); if (nd < (d.get(l.to) ?? Infinity)) { d.set(l.to, nd); prev.set(l.to, u); open.add(l.to); } }
    }
    return null;
  }
  nearest(x: number, z: number): number { let b = -1, bd = Infinity; for (const [n, p] of this.pos) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd && this.out.get(n)?.length) { bd = d; b = n; } } return b; }
}

/** How far right of the centre line cars drive. Parked cars keep clear of it. */
export function laneOffset(r: { c: number; w: number; ow?: 1 | boolean }, salt: number): number { const lanes = r.c === 4 ? 3 : r.c === 3 && r.ow ? 2 : 1; return r.ow ? (lanes > 1 ? ((salt % lanes) - (lanes - 1) / 2) * (r.w / lanes) * -1 : 0) : r.w * 0.23; }

type Mode = 'car' | 'tram' | 'truck';
class Vehicle {
  mode: Mode; g: Graph; len: number; vmax: number;
  nodes: number[] = []; pts: { x: number; z: number; d: number }[] = []; plan: number[] = [];
  s = 0; v = 0; wait = 0; stuck = 0; x = 0; z = 0; dx = 1; dz = 0; site = -1; alive = false; color = 0; model = 0; salt: number; turn = 0; odo = 0; steer = 0;
  constructor(mode: Mode, g: Graph, len: number, vmax: number, salt: number) { this.mode = mode; this.g = g; this.len = len; this.vmax = vmax; this.salt = salt; }
  start(n: number) { this.nodes = [n]; this.pts = []; this.plan = []; this.s = this.len; this.v = this.vmax * 0.6; this.stuck = 0; this.alive = this.extend(); if (this.alive) { while (this.pts.at(-1)!.d < this.len + 25 && this.extend()); this.place(); } }
  extend(): boolean {
    const cur = this.nodes.at(-1)!, prev = this.nodes.at(-2), links = this.g.out.get(cur) ?? [], [x, z] = this.g.pos.get(cur)!;
    let l: Link | undefined;
    if (this.plan.length) { const t = this.plan.shift()!; l = links.find((k) => k.to === t); }
    if (!l) {
      let ls = links.filter((k) => k.to !== prev); if (this.mode !== 'tram') { const big = ls.filter((k) => k.c >= 2); if (big.length && (this.mode === 'truck' || h(this.salt, this.turn, 3) < 0.93)) ls = big; }
      if (!ls.length) return false;
      l = ls[Math.floor(h(this.salt, this.turn++, cur) * ls.length)];
      if (prev !== undefined && ls.length > 1 && h(this.salt, this.turn, 9) < 0.6) { const [px, pz] = this.g.pos.get(prev)!; l = ls.reduce((m, k) => { const f = (o: Link) => { const [a, b] = this.g.pos.get(o.to)!; return ((a - x) * (x - px) + (b - z) * (z - pz)) / (Math.hypot(a - x, b - z) || 1); }; return f(k) > f(m) ? k : m; }); }
    }
    const [X, Z] = this.g.pos.get(l.to)!, len = Math.hypot(X - x, Z - z) || 0.01;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF + 60) return false;
    // Keep right on two-way streets, pick a lane on wide one-way ones.
    const off = this.mode === 'tram' ? 0 : laneOffset(l, this.salt);
    const nx = -(Z - z) / len, nz = (X - x) / len, base = this.pts.at(-1)?.d ?? 0;
    const inset = this.mode === 'tram' ? 0 : Math.min(len * 0.3, 2.2);
    for (const t of inset ? [inset, len - inset] : this.pts.length ? [len] : [0, len]) { const q = { x: x + ((X - x) * t) / len + nx * off, z: z + ((Z - z) * t) / len + nz * off, d: 0 }, o = this.pts.at(-1); q.d = o ? o.d + Math.hypot(q.x - o.x, q.z - o.z) : base; this.pts.push(q); }
    this.nodes.push(l.to); if (this.nodes.length > 4) this.nodes.shift();
    return true;
  }
  at(s: number): [number, number] { const p = this.pts; let i = p.length - 1; while (i > 1 && p[i - 1].d > s) i--; const a = p[i - 1] ?? p[0], b = p[i], t = (s - a.d) / (b.d - a.d || 1); return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]; }
  place() { const [fx, fz] = this.at(this.s), [bx, bz] = this.at(this.s - Math.min(this.len, 6) * 0.65), l = Math.hypot(fx - bx, fz - bz) || 1; this.dx = (fx - bx) / l; this.dz = (fz - bz) / l; this.x = (fx + bx) / 2; this.z = (fz + bz) / 2; }
}

export class Traffic {
  root = new THREE.Group(); cars: Vehicle[] = []; gaveUp = 0; road: Graph; rails: Graph;
  private carMesh: THREE.InstancedMesh[]; private tramMesh: THREE.InstancedMesh[]; private truckMesh: THREE.InstancedMesh; private under: THREE.InstancedMesh; private siteNode: number[]; private seed = 1;
  constructor(map: CityMap, sim: Sim, mat: THREE.Material) {
    this.road = Graph.build(map.roads.filter((r) => !r.depot)); this.rails = Graph.build(map.tram, true);
    const wheels = vehicleMaterial(), im = (g: THREE.BufferGeometry, n: number) => { const own = !!g.getAttribute('aHub'), m = new THREE.InstancedMesh(g, own ? wheels : mat, n); if (own) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aDrive', a); } m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.root.add(m); return m; };
    this.carMesh = Array.from({ length: CAR_TYPES }, (_, t) => im(carGeometry(t), 100)); this.tramMesh = [1, 0, -1].map((c) => im(tramCar(c), 8)); this.truckMesh = im(garbageTruck(), 8); this.under = contactShadows(140); this.under.count = 0; this.root.add(this.under);
    this.siteNode = sim.binDefs.map((b) => this.road.nearest(b.x, b.z));
    const inner = [...this.road.pos.keys()].filter((n) => { const [x, z] = this.road.pos.get(n)!; return Math.abs(x) < 490 && Math.abs(z) < 490 && (this.road.out.get(n) ?? []).some((l) => l.c >= 2); });
    for (let i = 0; i < 95; i++) { const v = new Vehicle('car', this.road, 4.2, 7 + h(i, 1) * 5, i * 7 + 1); v.model = i % 9 === 0 ? 6 : carType(h(i, 2)); v.color = i; v.start(pick(inner, h(i, 3))); this.cars.push(v); }
    const rn = [...this.rails.out.entries()].filter(([, l]) => l.length).map(([n]) => n);
    for (let i = 0; i < 6; i++) { const v = new Vehicle('tram', this.rails, 21, 9, i * 13 + 5); v.start(pick(rn, (i + 0.5) / 6)); this.cars.push(v); }
    for (let i = 0; i < 6; i++) { const v = new Vehicle('truck', this.road, 7.5, 7, i * 11 + 3); v.model = i; this.cars.push(v); }
  }
  /** Where the trams are now, e.g. to follow one. */
  update(dt: number, sim: Sim, player: { x: number; z: number } | null, eye: { x: number; z: number } | null = null) {
    const live = this.cars.filter((c) => c.alive);
    for (const c of this.cars) {
      if (c.mode === 'truck') {
        if (c.model >= sim.s.policy.trucks) { c.alive = false; continue; }
        if (!c.alive) { const n = this.siteNode[Math.floor(h(this.seed++, 5) * this.siteNode.length)]; c.start(n); c.site = -1; continue; }
        if (c.site < 0 && c.plan.length === 0) { const list = sim.collected.length ? sim.collected : [0], t = list[Math.floor(h(this.seed++, 6) * list.length)], r = this.road.route(c.nodes.at(-1)!, this.siteNode[t]); if (r && r.length > 1) { c.plan = r.slice(1); c.site = t; } else c.site = -1; }
        else if (c.site >= 0) { const b = sim.binDefs[c.site]; if (Math.hypot(b.x - c.x, b.z - c.z) < 9) { c.wait = 7; c.site = -1; c.plan = []; } else if (!c.plan.length && c.stuck > 3) c.site = -1; }
      }
      if (!c.alive) { const e = c.g.entries; if (e.length) { c.start(e[Math.floor(h(this.seed++, 7) * e.length)]); if (live.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 14)) c.alive = false; } continue; }
      let want = c.vmax;
      if (c.wait > 0) { c.wait -= dt; want = 0; }
      // Slow for corners.
      const [ax, az] = c.at(c.s + 5), [hx, hz] = c.at(c.s), al = Math.hypot(ax - hx, az - hz) || 1; want *= clamp(((ax - hx) * c.dx + (az - hz) * c.dz) / al, 0.3, 1);
      // Whatever is in front, wait for it.
      const block = (x: number, z: number, r: number, look: number) => { const rx = x - hx, rz = z - hz, f = rx * c.dx + rz * c.dz; if (f > -0.5 && f < look && Math.abs(rx * c.dz - rz * c.dx) < r) want = Math.min(want, Math.max(0, (f - 2.4) * 1.1)); };
      for (const o of live) if (o !== c && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 40) { const [tx, tz] = o.at(o.s - o.len); if (o.dx * c.dx + o.dz * c.dz > -0.4) { block(tx, tz, 1.5, 11); block(o.x, o.z, 1.5, 11); } }
      if (player) block(player.x, player.z, 1.4, 9);
      c.v += clamp(want - c.v, -9 * dt, 2.6 * dt); if (c.v < 0.15 && c.wait <= 0) c.stuck += dt; else if (c.v > 1.5) c.stuck = Math.max(0, c.stuck - dt * 2);
      c.s += Math.max(0, c.v) * dt; c.odo = (c.odo + Math.max(0, c.v) * dt) % 5000;
      while (c.pts.at(-1)!.d < c.s + 8) if (!c.extend()) { if (c.pts.at(-1)!.d <= c.s + 0.5) c.alive = false; break; }
      while (c.pts.length > 4 && c.pts[2].d < c.s - c.len - 4) c.pts.shift();
      // Nobody drives through anybody. A jam that will not clear dissolves once you are not looking.
      if (c.stuck > (eye && Math.hypot(eye.x - c.x, eye.z - c.z) < 130 ? 40 : 12) && c.mode !== 'tram') { c.alive = false; this.gaveUp++; }
      if (c.alive) { c.place(); const [ex, ez] = c.at(c.s + 1.8), [nx, nz] = c.at(c.s), l = Math.hypot(ex - nx, ez - nz) || 1, t = clamp(Math.asin(clamp((((ex - nx) * c.dz - (ez - nz) * c.dx) / l), -1, 1)), -0.5, 0.5); c.steer += (t - c.steer) * Math.min(1, dt * 6); }
    }
    this.draw();
  }
  private draw() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), n = new Array<number>(CAR_TYPES).fill(0); let tr = 0, tk = 0, ub = 0; const wide = new THREE.Vector3();
    const put = (im: THREE.InstancedMesh, i: number, x: number, z: number, dx: number, dz: number) => im.setMatrixAt(i, m.compose(p.set(x, -KERB, z), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), one));
    const drive = (im: THREE.InstancedMesh, i: number, c: Vehicle, l: number, w: number) => { (im.geometry.getAttribute('aDrive') as THREE.InstancedBufferAttribute).setXY(i, c.odo, c.steer); this.under.setMatrixAt(ub++, m.compose(p.set(c.x, -KERB + 0.02, c.z), q.setFromAxisAngle(up, Math.atan2(-c.dz, c.dx)), wide.set(l + 0.7, 1, w + 0.7))); };
    for (const c of this.cars) {
      if (!c.alive || Math.max(Math.abs(c.x), Math.abs(c.z)) > HALF - 3) continue;
      if (c.mode === 'car') { const i = n[c.model]++; put(this.carMesh[c.model], i, c.x, c.z, c.dx, c.dz); drive(this.carMesh[c.model], i, c, ...carSize(c.model)); this.carMesh[c.model].setColorAt(i, new THREE.Color(carColor(c.model, h(c.color, 33)))); }
      else if (c.mode === 'truck') { put(this.truckMesh, tk, c.x, c.z, c.dx, c.dz); drive(this.truckMesh, tk++, c, 7.6, 2.4); }
      else { for (let k = 0; k < 3; k++) { const [fx, fz] = c.at(c.s - k * 7.1), [bx, bz] = c.at(c.s - k * 7.1 - 6.6), l = Math.hypot(fx - bx, fz - bz) || 1; put(this.tramMesh[k], tr, (fx + bx) / 2, (fz + bz) / 2, (fx - bx) / l, (fz - bz) / l); } tr++; }
    }
    this.under.count = ub; this.under.instanceMatrix.needsUpdate = true; for (const c of [...this.carMesh, this.truckMesh]) c.geometry.getAttribute('aDrive').needsUpdate = true;
    this.carMesh.forEach((c, i) => { c.count = n[i]; c.instanceMatrix.needsUpdate = true; if (c.instanceColor) c.instanceColor.needsUpdate = true; });
    this.tramMesh.forEach((t) => { t.count = tr; t.instanceMatrix.needsUpdate = true; }); this.truckMesh.count = tk; this.truckMesh.instanceMatrix.needsUpdate = true;
  }
}
