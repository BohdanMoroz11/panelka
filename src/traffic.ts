// Cars, trams and garbage trucks following the real street and track network.
import * as THREE from 'three';
import { h, pick, clamp } from './rng.ts';
import { HALF, type CityMap, type P } from './map.ts';
import { tramCar } from './models.ts';
import { CAR_TYPES, carColor, carGeometry, carSize, carType, garbageTruck, vehicleMaterial } from './vehicles.ts';
import { contactShadows } from './levels.ts';
import { KERB } from './surface.ts';
import type { Sim } from './sim.ts';
import type { Cross, Edge } from './net.ts';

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

/** A place on a car's way where it may have to stop: a junction (`j` >= 0, or `corner`), or a crossing. */
interface Gate { d: number; key: number; g: 0 | 1; plain: boolean; cross: Cross | null; from: number; in: boolean; out: number; wait: number; pts: P[] | null }
type Mode = 'car' | 'tram' | 'truck' | 'bus';
/** A place where a bus has to stop: `u` metres along the piece of street a>b. (sx,sz) pulls it in to the kerb. */
export interface Halt { place: number; a: number; b: number; u: number; d: number; sx: number; sz: number; /** 0 ahead, 1 standing there, 2 done. */ at: 0 | 1 | 2; set: boolean; x: number; z: number; tx: number; tz: number; kerb: { x: number; z: number; w: number } | null }
const CORNER = 1000, BRAKE = 2.8, FLEET = 190;
/** Two ways through a junction that come too close to be driven at once. */
const clash = (a: P[], b: P[]) => a.some(([x, z]) => b.some(([X, Z]) => (X - x) ** 2 + (Z - z) ** 2 < 3.6));
export class Vehicle {
  /** Buses only: stops registered on the way, stops still to come, and a way to ask for more route. */
  halts: Halt[] = []; due: Halt[] = []; refill: (() => void) | null = null; axles: [number, number] | null = null;
  mode: Mode; g: Graph; len: number; vmax: number;
  gates: Gate[] = []; way: Way | null = null; trip = false; loiter = false; held = false; lane = -1; cls = 4; /** Metres of way not drawn yet. */ gap = 0; short = 0;
  nodes: number[] = []; pts: { x: number; z: number; d: number }[] = []; plan: number[] = [];
  s = 0; v = 0; wait = 0; stuck = 0; x = 0; z = 0; dx = 1; dz = 0; site = -1; alive = false; color = 0; model = 0; salt: number; turn = 0; odo = 0; steer = 0;
  constructor(mode: Mode, g: Graph, len: number, vmax: number, salt: number) { this.mode = mode; this.g = g; this.len = len; this.vmax = vmax; this.salt = salt; }
  start(n: number, plan: number[] = []) { this.nodes = [n]; this.pts = []; this.gates = []; this.halts = []; this.plan = plan; this.trip = plan.length > 0; this.loiter = this.held = false; this.lane = -1; this.gap = this.short = 0; this.s = this.mode === 'bus' ? 0 : this.len; this.v = this.vmax * 0.6; this.stuck = 0; this.alive = this.extend(); if (this.alive) { while (this.pts.at(-1)!.d < this.len + 25 && this.extend()); this.place(); } }
  extend(): boolean {
    if (this.plan.length < 2) this.refill?.();
    const cur = this.nodes.at(-1)!, prev = this.nodes.at(-2), links = this.g.out.get(cur) ?? [], [x, z] = this.g.pos.get(cur)!;
    let l: Link | undefined; if (this.trip && !this.plan.length && !this.loiter) return false;
    if (this.plan.length) { const t = this.plan.shift()!; l = links.find((k) => k.to === t); }
    if (!l) {
      let ls = links.filter((k) => k.to !== prev); if (this.mode !== 'tram') { const big = ls.filter((k) => k.c >= 2); if (big.length && (this.mode === 'truck' || h(this.salt, this.turn, 3) < 0.93)) ls = big; }
      if (!ls.length) return false;
      l = ls[Math.floor(h(this.salt, this.turn++, cur) * ls.length)];
      if (prev !== undefined && ls.length > 1 && h(this.salt, this.turn, 9) < 0.6) { const [px, pz] = this.g.pos.get(prev)!; l = ls.reduce((m, k) => { const f = (o: Link) => { const [a, b] = this.g.pos.get(o.to)!; return ((a - x) * (x - px) + (b - z) * (z - pz)) / (Math.hypot(a - x, b - z) || 1); }; return f(k) > f(m) ? k : m; }); }
    }
    const [X, Z] = this.g.pos.get(l.to)!, len = Math.hypot(X - x, Z - z) || 0.01;
    if (this.mode !== 'bus' && Math.max(Math.abs(x), Math.abs(z)) > HALF + 60) return false;
    // Keep right on two-way streets, pick a lane on wide one-way ones.
    // Get into the right lane for the next turn, one lane at a time and only where there is room for it.
    const lanes = !l.ow ? 1 : l.c === 4 ? 3 : l.c === 3 ? 2 : 1, halt = this.due[0]?.a === cur && this.due[0].b === l.to, want = halt ? 0 : this.aim(cur, l.to, lanes), was = this.lane < 0 || (prev !== undefined && Math.abs(this.bend(prev, cur, l.to)) > 0.6) ? want : Math.min(this.lane, lanes - 1); this.lane = len > 16 ? was + Math.sign(want - was) : was;
    const off = this.mode === 'tram' ? 0 : laneOffset(l, was), end = this.mode === 'tram' ? 0 : laneOffset(l, this.lane);
    const nx = -(Z - z) / len, nz = (X - x) / len, base = this.pts.at(-1)?.d ?? 0, w = this.way;
    if (this.mode === 'tram') for (const t of this.pts.length ? [len] : [0, len]) this.push(x + ((X - x) * t) / len, z + ((Z - z) * t) / len, base);
    else {
      // Links inside a junction and very short pieces of street get no line of their own: the turn is one sweep from the street before to the street after.
      const inner = !!w && len < 24 && w.key(cur) >= 0 && w.key(cur) === w.key(l.to); if (this.pts.length && (inner || (len < 7 && this.short + len < 9))) { if (!inner) this.short += len; this.gap += len; } else if (this.join(x + nx * off, z + nz * off, X + nx * end, Z + nz * end, Math.min(this.cls, l.c) < 2)) { this.cls = l.c; this.gap = this.short = 0; } else this.gap += len; if (w) this.gate(cur, l, len);
      if (halt) { const q = this.due.shift()!; q.d = this.pts.at(-1)!.d + this.gap - len + q.u; this.halts.push(q); }
    }
    this.nodes.push(l.to); if (this.nodes.length > 4) this.nodes.shift();
    return true;
  }
  private push(x: number, z: number, base = 0) { const o = this.pts.at(-1); this.pts.push({ x, z, d: o ? o.d + Math.hypot(x - o.x, z - o.z) : base }); }
  /** Adds the straight line S to T, led into by a smooth curve from wherever the way ends now. False if it is too short to turn into. */
  private join(sx: number, sz: number, tx: number, tz: number, tight: boolean): boolean {
    const p = this.pts, L = Math.hypot(tx - sx, tz - sz) || 0.01, ox = (tx - sx) / L, oz = (tz - sz) / L; if (p.length < 2) { this.push(sx, sz); this.push(tx, tz); return true; }
    const E = p.at(-1)!; for (let m = p.length - 2; m > 1 && E.d - p[m].d < 12 && p[m - 1].d > this.s + 6; m--) { const [A, C] = [p[m - 1], p[m]], l1 = C.d - A.d || 0.01, l2 = E.d - C.d || 0.01; if (((C.x - A.x) * (E.x - C.x) + (C.z - A.z) * (E.z - C.z)) / (l1 * l2) < 0.975) break; p.splice(m, 1); } // nearly straight: use all of it
    const B = p.at(-2)!, room = E.d - B.d || 0.01, ix = (E.x - B.x) / room, iz = (E.z - B.z) / room, sin = ix * oz - iz * ox, turn = Math.atan2(sin, ix * ox + iz * oz), rx = sx - E.x, rz = sz - E.z;
    // Where the two lines meet, seen from E along the old line (a) and from S along the new one (b).
    const a0 = (rx * oz - rz * ox) / sin, b0 = (rx * iz - rz * ix) / sin, sharp = Math.abs(turn) > 0.2 && Math.abs(turn) < 2.6 && a0 > 1.5 - room && a0 < 30 && b0 > -30 && b0 < L * 0.5;
    if (Math.abs(turn) > 0.6 && this.gap < 30 && L < 18 && (sharp ? L * 0.8 - b0 < 4 : true)) return false;
    // Left turns are wide, right turns stay close to the kerb, and turning back starts only past the tip of the median.
    const a = sharp ? a0 : 0, b = sharp ? b0 : 0, back = Math.abs(turn) > 2.2, k = back ? 2 : turn > 0.6 ? (tight ? 5 : 6.5) : tight ? 7 : 10, most = room + a - 0.2, line = this.gates.reduce((m, g) => (g.d > B.d && g.d < E.d ? Math.min(m, E.d + a - g.d) : m), k), ka = Math.max(0.1, Math.min(most, Math.max(line, back ? 2 : 4.5))), kb = Math.max(0.1, Math.min(k, L * 0.8 - b));
    p.pop(); const x0 = E.x + ix * (a - ka), z0 = E.z + iz * (a - ka), x1 = sx + ox * (b + kb), z1 = sz + oz * (b + kb), D = Math.hypot(x1 - x0, z1 - z0); this.push(x0, z0);
    const ha = sharp ? ka * 0.58 : D * (Math.abs(turn) > 2 ? 0.8 : 0.38), hb = sharp ? kb * 0.58 : ha, n = Math.max(3, Math.ceil(D / 1.1)); for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, q0 = u * u * u, q1 = 3 * u * u * t, q2 = 3 * u * t * t, q3 = t * t * t; this.push(q0 * x0 + q1 * (x0 + ix * ha) + q2 * (x1 - ox * hb) + q3 * x1, q0 * z0 + q1 * (z0 + iz * ha) + q2 * (z1 - oz * hb) + q3 * z1); }
    this.push(tx, tz); return true;
  }
  /** Fastest comfortable speed for the bends ahead, braking gently towards them. */
  bends(): number { let v = 99; const e = this.pts.at(-1)!.d; let [ax, az] = this.at(this.s - 1), [bx, bz] = this.at(this.s + 1); for (let d = 3; d <= 21 && this.s + d <= e; d += 2) { const [cx, cz] = this.at(this.s + d), t = Math.atan2((bx - ax) * (cz - bz) - (bz - az) * (cx - bx), (bx - ax) * (cx - bx) + (bz - az) * (cz - bz)), k = Math.abs(t) / 2; if (k > 0.015) v = Math.min(v, Math.sqrt(2.6 / k + 2 * 2 * Math.max(0, d - 2))); ax = bx; az = bz; bx = cx; bz = cz; } return Math.max(2.2, v); }
  /** Angle of a turn: left is negative, right positive. */
  private bend(a: number, b: number, c: number) { const [A, B, C] = [a, b, c].map((n) => this.g.pos.get(n)!), t = Math.atan2(C[1] - B[1], C[0] - B[0]) - Math.atan2(B[1] - A[1], B[0] - A[0]); return Math.atan2(Math.sin(t), Math.cos(t)); }
  /** The lane that suits the next turn: the outer one for a right turn, the inner one for a left turn. */
  private aim(a: number, b: number, lanes: number) { if (lanes < 2) return 0; let p = a, q = b, far = 0; for (const n of this.plan) { const t = this.bend(p, q, n); if (Math.abs(t) > 0.6) return t < 0 ? lanes - 1 : 0; const [x, z] = this.g.pos.get(q)!, [X, Z] = this.g.pos.get(n)!; far += Math.hypot(X - x, Z - z); if (far > 220) break; p = q; q = n; } return this.salt % lanes; }
  private gate(a: number, l: Link, len: number) {
    const b = l.to, w = this.way!, end = this.pts.at(-1)!.d + this.gap, start = end - len, ja = w.key(a), jb = w.key(b); for (const g of this.gates) if (g.key === ja && ja >= 0 && ja !== jb && g.out === Infinity) g.out = start + Math.min(len, w.leave(a, b));
    for (const { at, cross } of w.crosses.get(a + '>' + b) ?? []) this.gates.push({ d: start + at - 3.1, key: -1, g: 0, plain: false, cross, from: 0, in: false, out: start + at + 2, wait: 0, pts: null });
    if (jb >= 0 && ja !== jb) { const e = w.ends.get(a + '>' + b); if (e) this.gates.push({ d: end - e.back - 0.6, key: jb, g: e.g, plain: jb >= CORNER, cross: null, from: w.id.get(e)! * 8 + this.lane, in: false, out: Infinity, wait: 0, pts: null }); }
    this.gates.sort((p, q) => p.d - q.d);
  }
  /** The line this car will take through a junction, once enough of its way is known. */
  sweep(g: Gate): P[] { if (g.pts) return g.pts; for (let i = 0; i < 12 && g.out === Infinity && this.extend(); i++); const out = Math.min(g.out, this.pts.at(-1)!.d); if (g.out === Infinity) g.out = out; g.pts = []; for (let d = g.d; d <= out + 1; d += 2) g.pts.push(this.at(Math.min(d, out))); return g.pts; }
  /** The part of that line its tail has not cleared yet. */
  rest(g: Gate): P[] { return this.sweep(g).slice(Math.max(0, Math.floor((this.s - this.len - g.d) / 2))); }
  at(s: number): [number, number] { const p = this.pts; let i = p.length - 1; while (i > 1 && p[i - 1].d > s) i--; const a = p[i - 1] ?? p[0], b = p[i], t = (s - a.d) / (b.d - a.d || 1); return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]; }
  /** Like `at`, but pulled in to the kerb around stops. */
  spot(s: number): [number, number] { const p = this.at(s); for (const q of this.halts) if (q.set) { const e = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); }, k = e((s - q.d + 27) / 21) * (1 - e((s - q.d - 3) / 21)); p[0] += q.sx * k; p[1] += q.sz * k; } return p; }
  /** Works out how far it is to the next stop, and how far aside to pull. */
  near(): Halt | null { const q = this.halts.find((o) => o.at < 2); if (!q) return null; if (q.d - this.s < 28 && this.pts.at(-1)!.d >= q.d) { const [nx, nz] = this.at(this.s), D = (q.x - nx) * q.tx + (q.z - nz) * q.tz; if (Math.abs(q.d - this.s - D) < 6 && this.dx * q.tx + this.dz * q.tz > 0.9) q.d = this.s + D; if (!q.set) { q.set = true; if (q.kerb) { const [px, pz] = this.at(q.d), lat = (px - q.kerb.x) * -q.tz + (pz - q.kerb.z) * q.tx, go = clamp(q.kerb.w / 2 - 1.62 - lat, -0.6, 7); q.sx = -q.tz * go; q.sz = q.tx * go; } } } return q; }
  place() { if (this.axles) { const [ax, az] = this.spot(this.s - this.axles[0]), [bx, bz] = this.spot(this.s - this.axles[1]), l = Math.hypot(ax - bx, az - bz) || 1; this.dx = (ax - bx) / l; this.dz = (az - bz) / l; this.x = (ax + bx) / 2; this.z = (az + bz) / 2; return; } const [fx, fz] = this.at(this.s), [bx, bz] = this.at(this.s - Math.min(this.len, 6) * 0.65), l = Math.hypot(fx - bx, fz - bz) || 1; this.dx = (fx - bx) / l; this.dz = (fz - bz) / l; this.x = (fx + bx) / 2; this.z = (fz + bz) / 2; }
}

/** Junctions, crossings and stop lines, looked up by the pieces of street that cars drive along. */
class Way {
  ends = new Map<string, Edge>(); id = new Map<Edge, number>(); crosses = new Map<string, { at: number; cross: Cross }[]>(); private sim: Sim; private backs = new Map<string, number>(); private keys = new Map<number, number>();
  constructor(sim: Sim) {
    const { jn, corner } = sim.net; this.sim = sim; for (const [n, j] of jn) this.keys.set(n, j); for (const [n, r] of corner) this.keys.set(n, CORNER + r);
    for (const e of sim.net.edges) { const a = this.key(e.nodes[0]); if (a >= 0 && a === this.key(e.nodes.at(-1)!) && e.len < 40) { for (const n of e.nodes) this.keys.set(n, a); continue; } /* a link inside one junction */ this.id.set(e, this.id.size); this.ends.set(e.nodes.at(-2) + '>' + e.nodes.at(-1), e); this.backs.set(e.nodes.at(-1) + '>' + e.nodes.at(-2), e.back); }
  }
  key(n: number) { return this.keys.get(n) ?? -1; }
  leave(a: number, b: number) { return (this.backs.get(a + '>' + b) ?? 6) + 1; }
  place(list: Cross[]) { this.crosses.clear(); const { map } = this.sim; for (const c of list) { if (c.t) continue; const r = map.roads[c.r]; for (let i = 1; i < r.n.length; i++) { const A = r.p[i - 1], B = r.p[i], l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 0.01, u = ((c.x - A[0]) * (B[0] - A[0]) + (c.z - A[1]) * (B[1] - A[1])) / l; if (u < 0 || u > l || Math.hypot(A[0] + ((B[0] - A[0]) * u) / l - c.x, A[1] + ((B[1] - A[1]) * u) / l - c.z) > 0.5) continue; for (const [k, at] of [[r.n[i - 1] + '>' + r.n[i], u], [r.n[i] + '>' + r.n[i - 1], l - u]] as const) { if (!this.crosses.has(k)) this.crosses.set(k, []); this.crosses.get(k)!.push({ at, cross: c }); } break; } } }
}

/** How busy the streets are by hour: 1 in the rush, nearly empty at night. */
export const rush = (h: number) => clamp(0.16 + 0.84 * Math.max(Math.exp(-(((h - 8.3) / 1.6) ** 2)), Math.exp(-(((h - 17.8) / 2) ** 2)), 0.72 * clamp((h - 6) / 2) * clamp((22.5 - h) / 3.5)));

export class Traffic {
  /** People waiting at or walking on each crossing; set by the pedestrians. */
  feet = new Map<Cross, number>(); readonly way: Way; private inside = new Map<number, { c: Vehicle; g: Gate }[]>(); private hold = new Map<number, Vehicle>(); private coming = new Map<number, { c: Vehicle; g: Gate }[]>(); private clockT = 0; private sim: Sim; private seen: Cross[] | null = null; private seenN = -1; private sum: Float64Array = new Float64Array(0); private sumOf: unknown = null; private full = false;
  root = new THREE.Group(); cars: Vehicle[] = []; gaveUp = 0; road: Graph; rails: Graph;
  private carMesh: THREE.InstancedMesh[]; private tramMesh: THREE.InstancedMesh[]; private truckMesh: THREE.InstancedMesh; private under: THREE.InstancedMesh; private siteNode: number[]; private seed = 1;
  constructor(map: CityMap, sim: Sim, mat: THREE.Material) {
    this.sim = sim; this.way = new Way(sim); this.road = Graph.build(map.roads.filter((r) => !r.depot)); this.rails = Graph.build(map.tram, true);
    const wheels = vehicleMaterial(), im = (g: THREE.BufferGeometry, n: number) => { const own = !!g.getAttribute('aHub'), m = new THREE.InstancedMesh(g, own ? wheels : mat, n); if (own) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aDrive', a); } m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.root.add(m); return m; };
    this.carMesh = Array.from({ length: CAR_TYPES }, (_, t) => im(carGeometry(t), 100)); this.tramMesh = [1, 0, -1].map((c) => im(tramCar(c), 8)); this.truckMesh = im(garbageTruck(), 8); this.under = contactShadows(220); this.under.count = 0; this.root.add(this.under);
    this.siteNode = sim.binDefs.map((b) => this.road.nearest(b.x, b.z));
    for (let i = 0; i < FLEET; i++) { const v = new Vehicle('car', this.road, 4.2, 8.5 + h(i, 1) * 4, i * 7 + 1); v.way = this.way; v.model = i % 9 === 0 ? 6 : carType(h(i, 2)); v.color = i; this.cars.push(v); }
    const rn = [...this.rails.out.entries()].filter(([, l]) => l.length).map(([n]) => n);
    for (let i = 0; i < 6; i++) { const v = new Vehicle('tram', this.rails, 21, 9, i * 13 + 5); v.start(pick(rn, (i + 0.5) / 6)); this.cars.push(v); }
    for (let i = 0; i < 6; i++) { const v = new Vehicle('truck', this.road, 7.5, 7, i * 11 + 3); v.model = i; v.way = this.way; this.cars.push(v); }
  }
  /** Which lamp is lit for one direction of a junction. */
  light(j: number, g: 0 | 1): 'r' | 'a' | 'g' {
    const net = this.sim.net, top = [40, 40]; for (const k of net.junctions[j].in) { const e = net.edges[k]; top[e.g] = Math.max(top[e.g], net.q[k] / e.lanes); }
    const first = 34 * clamp(top[0] / (top[0] + top[1]), 0.28, 0.72), t = (this.clockT + j * 7) % 43, u = g === 0 ? t : (t - first - 4.5 + 43) % 43, green = g === 0 ? first : 34 - first; return u < green ? 'g' : u < green + 3 ? 'a' : 'r';
  }
  /** For a crossing at traffic lights: whether the cars there have red. Null where no light helps. */
  walk(c: Cross): boolean | null { const net = this.sim.net, j = net.lightsAt(c, this.sim.s.jn); if (j < 0) return null; let g: 0 | 1 = 0, best = 0.3; for (const k of net.junctions[j].in) { const e = net.edges[k], [, , dx, dz] = net.along(e, e.len - 1), a = Math.abs(dx * c.tx + dz * c.tz) + (e.road === c.r ? 1 : 0); if (a > best) { best = a; g = e.g; } } return this.light(j, g) === 'r'; }
  /** Whether a car will be at this spot within the time it takes to get across. */
  threat(x: number, z: number, time = 3): boolean { return this.cars.some((c) => { if (!c.alive || c.v < 0.7) return false; const rx = x - c.x, rz = z - c.z, f = rx * c.dx + rz * c.dz; return f > -2 && f < c.v * time + c.len / 2 && Math.abs(rx * c.dz - rz * c.dx) < 5; }); }
  /** Sends a car on one of today's trips; `mid` puts it somewhere along the way instead of at the start. */
  private depart(c: Vehicle, eye: { x: number; z: number; y?: number } | null, mid = false) {
    const net = this.sim.net; if (this.sumOf !== net.trips) { this.sumOf = net.trips; this.sum = new Float64Array(net.trips.length); let a = 0; net.trips.forEach((t, i) => { this.sum[i] = a += t.q; }); }
    const r = h(this.seed++, 7) * (this.sum.at(-1) ?? 0); let lo = 0, hi = this.sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (this.sum[m] < r) lo = m + 1; else hi = m; }
    const t = net.trips[lo], path = t && net.path(t, h(this.seed++, 8) * 0.999); if (!path || path.length < 3) return; let k = 0;
    if (mid) { const l = path.map((n, i) => { const [x, z] = net.pos.get(n)!; return i ? Math.hypot(x - net.pos.get(path[i - 1])![0], z - net.pos.get(path[i - 1])![1]) : 0; }), at = h(this.seed++, 9) * l.reduce((a, b) => a + b, 0) * 0.9; for (let a = 0; k < path.length - 3 && a + l[k + 1] < at; k++) a += l[k + 1]; if (this.way.key(path[k]) >= 0) return; }
    const [x, z] = net.pos.get(path[k])!; if (eye && Math.max(Math.abs(x), Math.abs(z)) < HALF - 6 && Math.hypot(x - eye.x, z - eye.z, eye.y ?? 0) < 75) return; // nobody appears out of thin air in front of you
    c.start(path[k], path.slice(k + 1)); if (c.alive && this.cars.some((o) => o !== c && o.alive && Math.hypot(o.x - c.x, o.z - c.z) < 11)) c.alive = false; if (c.alive) for (const g of c.gates) if (g.d < c.s + 1) g.in = true;
  }
  /** May this car enter? Lights first, then whoever is already in there, then those with priority. */
  private ask(c: Vehicle, g: Gate, D: number, trams: P[]): boolean {
    const jn = g.plain ? null : this.sim.s.jn[g.key], light = jn?.c === 2, main = light || (jn ? jn.c === 1 && g.g === jn.main : g.g === 0), free = jn?.c === 0; if (light) { const v = this.light(g.key, g.g); if (v === 'r' || (v === 'a' && D > (c.v * c.v) / 8)) { if (this.hold.get(g.key) === c) this.hold.delete(g.key); g.wait = Math.min(g.wait, 3); return false; } }
    if (D > (main ? 20 : 7)) return main; if ((this.coming.get(g.key) ?? []).some((o) => o.c !== c && !o.g.in && o.g.from === g.from && o.g.d - o.c.s < D)) return main; // only the first in the queue may ask
    const mine = c.sweep(g), first = this.hold.get(g.key), patient = g.wait < (main ? 9 : 20);
    if (first && first !== c) { const o = first.gates.find((q) => q.key === g.key && !q.in); if (!first.alive || !o) this.hold.delete(g.key); else if (o.from >> 3 !== g.from >> 3 && clash(first.sweep(o), mine)) return false; }
    if (!patient && !this.hold.has(g.key)) this.hold.set(g.key, c);
    for (const o of this.inside.get(g.key) ?? []) if (o.c !== c && o.g.from !== g.from && (o.g.from >> 3 !== g.from >> 3 || o.c.s - o.g.d < 10) && clash(o.c.rest(o.g), mine)) return false; // neighbouring lanes that merge go one after the other
    if (trams.length && clash(trams, mine)) return false;
    if (!main && !free && patient) for (const o of this.coming.get(g.key) ?? []) { const p = jn ? o.g.g === jn.main : o.g.g === 0; if (p && o.c !== c && (o.g.d - o.c.s) / Math.max(o.c.v, 3.5) < 3.4 && clash(o.c.sweep(o.g), mine)) return false; }
    if (g.wait < 25) { const [x, z] = c.at(Math.min(g.out + c.len, c.pts.at(-1)!.d)); for (const o of this.cars) if (o.alive && o !== c && o.v < 1.2 && Math.abs(o.x - x) + Math.abs(o.z - z) < 9) { const [tx, tz] = o.at(o.s - o.len); if (Math.hypot(tx - x, tz - z) < 2.6 || Math.hypot(o.x - x, o.z - z) < 2.6) return false; } } // never stop in the middle
    g.in = true; if (this.hold.get(g.key) === c) this.hold.delete(g.key); if (!this.inside.has(g.key)) this.inside.set(g.key, []); this.inside.get(g.key)!.push({ c, g }); return true;
  }
  update(dt: number, sim: Sim, player: { x: number; z: number } | null, eye: { x: number; z: number; y?: number } | null = null, hour = 12) {
    this.clockT += dt; if (this.seen !== sim.s.cross || this.seenN !== sim.s.cross.reduce((a, c) => a + (c.t ? 0 : 1), 0)) { this.seen = sim.s.cross; this.seenN = sim.s.cross.reduce((a, c) => a + (c.t ? 0 : 1), 0); this.way.place(sim.s.cross); }
    const goal = Math.min(FLEET, Math.round(sim.net.total * 0.6 * rush(hour))); let n = this.cars.reduce((a, c) => a + (c.alive && c.mode === 'car' ? 1 : 0), 0);
    if (!this.full) { this.full = true; for (let k = 0; k < 8; k++) for (const c of this.cars) if (c.mode === 'car' && !c.alive && n < goal) { this.depart(c, null, true); if (c.alive) n++; } }
    let tries = 4; for (const c of this.cars) if (c.mode === 'car' && !c.alive && n < goal && tries-- > 0) { this.depart(c, eye); if (c.alive) n++; }
    const live = this.cars.filter((c) => c.alive), long = live.filter((c) => c.mode === 'bus'), rails: P[] = []; for (const c of live) if (c.mode === 'tram') for (const o of [c.v * 1.6 + 3, 4, 0, -5, -10, -15, -20]) rails.push(c.at(Math.min(c.pts.at(-1)!.d, Math.max(c.pts[0].d, c.s + o))));
    for (const [k, l] of this.inside) { const q = l.filter((o) => o.c.alive && o.c.gates.includes(o.g) && o.c.s - o.c.len < o.g.out && !(o.g.d - o.c.s > 0.5 && o.c.v < 0.3 && (o.g.in = false, true))); // whoever had to stop before the line gives the turn back
      if (q.length) this.inside.set(k, q); else this.inside.delete(k); }
    this.coming.clear(); for (const c of live) { const g = c.gates.find((q) => !q.cross && !q.in); if (g && g.d - c.s < 38 && !c.halts.some((q) => q.at < 2 && q.d < g.d)) { if (!this.coming.has(g.key)) this.coming.set(g.key, []); this.coming.get(g.key)!.push({ c, g }); } }
    for (const c of this.cars) {
      if ((c.mode === 'car' || c.mode === 'bus') && !c.alive) continue;
      if (c.mode === 'truck') {
        if (c.model >= sim.s.policy.trucks) { c.alive = false; continue; }
        if (!c.alive) { const n = this.siteNode[Math.floor(h(this.seed++, 5) * this.siteNode.length)]; c.start(n); c.site = -1; continue; }
        if (c.site < 0 && c.plan.length === 0) { const far = (i: number) => Math.hypot(sim.binDefs[i].x - c.x, sim.binDefs[i].z - c.z) > 30, near = sim.collected.filter(far), list = near.length ? near : sim.binDefs.map((_, i) => i).filter(far), t = list[Math.floor(h(this.seed++, 6) * list.length)], r = this.road.route(c.nodes.at(-1)!, this.siteNode[t]); if (r && r.length > 1) { c.plan = r.slice(1); c.site = t; } else c.site = -1; }
        else if (c.site >= 0) { const b = sim.binDefs[c.site]; if (Math.hypot(b.x - c.x, b.z - c.z) < 9) { c.wait = 7; c.site = -1; c.plan = []; } else if (!c.plan.length && c.stuck > 3) c.site = -1; }
      }
      if (!c.alive) { const e = c.g.entries; if (e.length) { c.start(e[Math.floor(h(this.seed++, 7) * e.length)]); if (live.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 14)) c.alive = false; } continue; }
      if (c.trip && c.mode === 'car') c.loiter = !!eye && Math.max(Math.abs(c.x), Math.abs(c.z)) < HALF - 10 && Math.hypot(eye.x - c.x, eye.z - c.z, eye.y ?? 0) < 70;
      let want = c.vmax; if (c.wait > 0) { c.wait -= dt; want = 0; }
      // Slow for corners.
      const [hx, hz] = c.at(c.s); if (c.mode === 'tram') { const [ax, az] = c.at(c.s + 5), al = Math.hypot(ax - hx, az - hz) || 1; want *= clamp(((ax - hx) * c.dx + (az - hz) * c.dz) / al, 0.3, 1); } else want = Math.min(want, c.bends());
      const stop = c.mode === 'bus' ? c.near() : null; if (stop) { const D = stop.d - c.s; if (D < 40) want = Math.min(want, Math.sqrt(2 * 1.25 * Math.max(0, D - 0.05))); if (stop.at === 1 || (D < 0.5 && c.v < 0.7)) { stop.at = 1; want = 0; c.v = 0; } }
      // Red lights, people on crossings, and everybody who goes first.
      c.held = false; while (c.gates.length && c.gates[0].out < c.s - c.len - 2) c.gates.shift();
      for (const g of c.gates) {
        const D = g.d - c.s; if (D > 30 || (stop && stop.d < g.d)) break; if (g.in || (g.cross ? D < -0.5 : false)) continue; if (g.cross) { if (this.feet.get(g.cross) && D > (c.v * c.v) / 14 - 0.8) { want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(0, D - 0.3))); if (D < 5) c.held = true; } continue; }
        if (D < -1.5) { g.in = true; continue; } if (this.ask(c, g, D, rails.filter(([x, z]) => Math.abs(x - c.x) + Math.abs(z - c.z) < 45))) { if (!g.in) break; continue; } want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(0, D - 0.3))); if (D < 7) { c.held = true; g.wait += dt; } break;
      }
      // Whatever is in front, wait for it.
      const block = (x: number, z: number, r: number, look: number) => { const rx = x - hx, rz = z - hz, f = rx * c.dx + rz * c.dz; if (f > -0.5 && f < look && Math.abs(rx * c.dz - rz * c.dx) < r) want = Math.min(want, Math.max(0, (f - 2.2) * 1.1)); };
      for (const o of live) if (o !== c && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 40 && o.dx * c.dx + o.dz * c.dz > -0.4 && !(c.stuck > 4 && o.v < 0.2 && c.salt > o.salt && o.dx * c.dx + o.dz * c.dz < 0.6)) { /* two that block each other: one goes first */ const [tx, tz] = o.at(o.s - o.len), r = o.dx * c.dx + o.dz * c.dz < 0.95 ? 1.95 : 1.4; block(tx, tz, r, 12); block(o.x, o.z, r, 12); }
      for (const o of long) if (o !== c && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 45 && o.dx * c.dx + o.dz * c.dz > -0.4) for (let k = 3; k < o.len - 2; k += 3.5) { const [bx, bz] = o.spot(o.s - k); block(bx, bz, 1.75, 12); }
      // Two lanes becoming one: whoever is behind lets the other in.
      if (c.mode !== 'tram') { const [mx, mz] = c.at(Math.min(c.s + 9, c.pts.at(-1)!.d)); for (const o of live) if (o !== c && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 11 && o.dx * c.dx + o.dz * c.dz > 0.7) { const rx = o.x - c.x, rz = o.z - c.z, f = rx * c.dx + rz * c.dz, l = Math.abs(rx * c.dz - rz * c.dx); if (l < 1.4 || l > 4.5 || f < -0.3 || (f < 0.3 && c.salt < o.salt)) continue; const [ox, oz] = o.at(Math.min(o.s + 9, o.pts.at(-1)!.d)), al = Math.abs((ox - mx) * c.dz - (oz - mz) * c.dx); if (al < 1.5) want = Math.min(want, Math.max(f < 5 ? 0.8 : 1.5, o.v * 0.7)); } }
      if (player) block(player.x, player.z, 1.4, 9);
      c.v += clamp(want - c.v, -9 * dt, 2.6 * dt); if (c.v < 0.15 && c.wait <= 0 && !c.held) c.stuck += dt; else if (c.v > 1.5) c.stuck = Math.max(0, c.stuck - dt * 2);
      c.s += Math.max(0, c.v) * dt; c.odo = (c.odo + Math.max(0, c.v) * dt) % 5000;
      while (c.pts.at(-1)!.d < c.s + (c.way ? 42 : 8)) if (!c.extend()) { if (c.pts.at(-1)!.d + (c.mode === 'bus' ? c.len + 3 : 0) <= c.s + 0.5) c.alive = false; break; }
      while (c.pts.length > 4 && c.pts[2].d < c.s - c.len - 4) c.pts.shift();
      // A jam that will not clear dissolves once you are not looking.
      if (c.stuck > (eye && Math.hypot(eye.x - c.x, eye.z - c.z) < 130 ? 120 : 60) && c.mode !== 'tram') { c.alive = false; this.gaveUp++; }
      if (c.alive) { c.place(); const [ex, ez] = c.at(c.s + 1.8), [nx, nz] = c.at(c.s), l = Math.hypot(ex - nx, ez - nz) || 1, t = clamp(Math.asin(clamp((((ex - nx) * c.dz - (ez - nz) * c.dx) / l), -1, 1)), -0.5, 0.5); c.steer += (t - c.steer) * Math.min(1, dt * 6); }
    }
    this.draw();
  }
  private draw() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), n = new Array<number>(CAR_TYPES).fill(0); let tr = 0, tk = 0, ub = 0; const wide = new THREE.Vector3();
    const put = (im: THREE.InstancedMesh, i: number, x: number, z: number, dx: number, dz: number) => im.setMatrixAt(i, m.compose(p.set(x, -KERB, z), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), one));
    const drive = (im: THREE.InstancedMesh, i: number, c: Vehicle, l: number, w: number) => { (im.geometry.getAttribute('aDrive') as THREE.InstancedBufferAttribute).setXY(i, c.odo, c.steer); this.under.setMatrixAt(ub++, m.compose(p.set(c.x, -KERB + 0.02, c.z), q.setFromAxisAngle(up, Math.atan2(-c.dz, c.dx)), wide.set(l + 0.7, 1, w + 0.7))); };
    for (const c of this.cars) {
      if (!c.alive || c.mode === 'bus' || Math.max(Math.abs(c.x), Math.abs(c.z)) > HALF - 3) continue;
      if (c.mode === 'car') { const i = n[c.model]++; put(this.carMesh[c.model], i, c.x, c.z, c.dx, c.dz); drive(this.carMesh[c.model], i, c, ...carSize(c.model)); this.carMesh[c.model].setColorAt(i, new THREE.Color(carColor(c.model, h(c.color, 33)))); }
      else if (c.mode === 'truck') { put(this.truckMesh, tk, c.x, c.z, c.dx, c.dz); drive(this.truckMesh, tk++, c, 7.6, 2.4); }
      else { for (let k = 0; k < 3; k++) { const [fx, fz] = c.at(c.s - k * 7.1), [bx, bz] = c.at(c.s - k * 7.1 - 6.6), l = Math.hypot(fx - bx, fz - bz) || 1; put(this.tramMesh[k], tr, (fx + bx) / 2, (fz + bz) / 2, (fx - bx) / l, (fz - bz) / l); } tr++; }
    }
    this.under.count = ub; this.under.instanceMatrix.needsUpdate = true; for (const c of [...this.carMesh, this.truckMesh]) c.geometry.getAttribute('aDrive').needsUpdate = true;
    this.carMesh.forEach((c, i) => { c.count = n[i]; c.instanceMatrix.needsUpdate = true; if (c.instanceColor) c.instanceColor.needsUpdate = true; });
    this.tramMesh.forEach((t) => { t.count = tr; t.instanceMatrix.needsUpdate = true; }); this.truckMesh.count = tk; this.truckMesh.instanceMatrix.needsUpdate = true;
  }
}
