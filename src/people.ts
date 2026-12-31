// Pedestrians, bench-sitters, stray dogs and pigeons.
import * as THREE from 'three';
import { Builder, rgb } from './builder.ts';
import { dog, DOG_LEG, DOG_STEP, dress, figureMaterials, PEOPLE, person, STEP } from './figures.ts';
import { h, pick, lerp, clamp } from './rng.ts';
import { HALF, type CityMap, type Occupancy, type P } from './map.ts';
import { Graph } from './traffic.ts';
import type { Ground } from './ground.ts';
import type { Traffic } from './traffic.ts';
import type { Sim } from './sim.ts';
import type { Cross } from './net.ts';

const TOP = ['#2d3440', '#7a2f35', '#4a5a3f', '#1f1f24', '#8a7a5f', '#365a7a', '#b5a58a', '#c25a3a', '#5a4a6a', '#d8d4c8', '#3a6a5a'], LEG = ['#22283a', '#2b2b2b', '#4a4438', '#33425a', '#6a6050'];
/** Something a person is busy with instead of strolling: getting to a stop, waiting, stepping on or off a bus. */
export interface Job { k: 'go' | 'wait' | 'queue' | 'in' | 'out' | 'ride' | 'leave'; stop: number; slot: number; x: number; z: number; dir: number; there: boolean; t: number; node: number; /** Bus floor: a point on the bus side, the way out of it, and its height. */ step: { x: number; z: number; nx: number; nz: number; y: number } | null }
export interface Ped { job?: Job; m: number; i: number; a: number; b: number; prev: number; t: number; len: number; v: number; side: number; x: number; z: number; dir: number; ph: number; go: number; still: boolean; salt: number; turn: number; out: number; tint: number; y: number; /** Seconds spent waiting at a kerb, and where along the street to change sides. */ kerb: number; flip: number }
/** One look: a detailed mesh for people close by, a simple one for the rest. */
interface Kind { near: THREE.InstancedMesh; far: THREE.InstancedMesh; a: ReturnType<typeof dress>; b: ReturnType<typeof dress>; col: Float32Array }
const NEAR = 34, MAXNEAR = 60;

export class People {
  root = new THREE.Group(); private kinds: Kind[] = []; peds: Ped[] = []; readonly g: Graph; private occ: Occupancy; private gr: Ground;
  private birds: THREE.InstancedMesh; private wings: THREE.InstancedMesh; readonly flocks: { x: number; z: number; fly: number; tx: number; tz: number }[] = [];
  constructor(map: CityMap, occ: Occupancy, gr: Ground, benches: P[]) {
    this.occ = occ; this.gr = gr;
    this.g = Graph.build([...map.foot.map((f) => ({ ...f, c: 1 })), ...map.roads.filter((r) => r.c <= 3 && !r.depot).map((r) => ({ n: r.n, p: r.p, w: r.w, c: r.c + 1 }))]);
    const { mat, depth } = figureMaterials(), DOG = PEOPLE.length, counts = [...PEOPLE.map((p) => p.n), 30];
    counts.forEach((n, m) => {
      const make = (far: boolean, k: number) => { const g = m < DOG ? person(PEOPLE[m].look, far) : dog(far), d = dress(g, k), im = new THREE.InstancedMesh(g, mat, k); im.castShadow = true; im.customDepthMaterial = depth; im.frustumCulled = false; im.count = 0; this.root.add(im); return { im, d }; }, A = make(false, Math.min(n, MAXNEAR)), B = make(true, n), col = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) { const t = rgb(pick(TOP, h(i, m, 2))), l = rgb(pick(LEG, h(i, m, 3))), r = rgb(m === DOG ? pick(['#8a6a45', '#c9a878', '#3a322c', '#d8cdbd'], h(i, 1)) : m === 2 ? pick(['#a83a4a', '#3f5f8a', '#d8cdb8', '#6a7a4a', '#8a4a7a'], h(i, 1)) : m === 3 || m === 5 ? pick(['#a8a49c', '#c9c6be', '#6a625a'], h(i, 1)) : pick(['#3d2b1e', '#5a3d2a', '#2b2624', '#8a6238', '#b08a4a', '#7a3a22'], h(i, 1, m))), tr = m === 5 ? t : l; for (let k = 0; k < 3; k++) { col[i * 9 + k] = t[k] / 255; col[i * 9 + 3 + k] = tr[k] / 255; col[i * 9 + 6 + k] = r[k] / 255; } }
      this.kinds.push({ near: A.im, far: B.im, a: A.d, b: B.d, col });
      const nodes = [...this.g.pos.keys()].filter((k) => { const [x, z] = this.g.pos.get(k)!; return Math.abs(x) < 495 && Math.abs(z) < 495 && (this.g.out.get(k)?.length ?? 0) > 0; });
      for (let i = 0; i < n; i++) {
        const salt = m * 1000 + i, a = pick(nodes, h(salt, 4)), p: Ped = { m, i, a, b: a, prev: -1, t: 0, len: 0, v: (PEOPLE[m]?.v ?? 1.5) * (0.8 + h(salt, 5) * 0.45), side: h(salt, 6) < 0.5 ? -1 : 1, x: 0, z: 0, dir: 0, ph: h(salt, 7) * 6, go: 0, still: false, salt, turn: 0, out: h(salt, 8) - 0.5, tint: 0.8 + h(salt, 15) * 0.27, y: 0, kerb: 0, flip: -1 };
        const spot = m < DOG && h(salt, 9) < 0.2 ? pick(benches, h(salt, 10)) : null;
        if (spot && spot.length) { p.still = true; const sa = h(salt, 11) * 6.28, sd = 1.05 + h(salt, 12) * 0.9; p.x = spot[0] + Math.cos(sa) * sd; p.z = spot[1] + Math.sin(sa) * sd; p.dir = Math.atan2(-(spot[1] - p.z), spot[0] - p.x); if (occ.near(p.x, p.z, 0.4)) p.still = false; }
        if (!p.still) { [p.x, p.z] = this.g.pos.get(a)!; this.next(p); p.t = h(salt, 13) * p.len; const q = this.target(p); p.x = q[0]; p.z = q[1]; this.face(p); }
        p.y = gr.y(p.x, p.z); this.peds.push(p);
      }
    });
    const b = new Builder(), w = new Builder(), G = rgb('#878e99'), N = rgb('#4a5a62'), R = rgb('#a8483a');
    const tube = (p: [number, number, number][], c: (i: number) => [number, number, number]) => { for (let i = 0; i + 1 < p.length; i++) b.rod([p[i][0], p[i][1], 0], [p[i + 1][0], p[i + 1][1], 0], p[i][2], p[i + 1][2], c(i), 8); };
    tube([[-0.19, 0.075, 0.012], [-0.1, 0.095, 0.034], [-0.02, 0.115, 0.062], [0.06, 0.135, 0.06], [0.105, 0.175, 0.036], [0.12, 0.215, 0.026], [0.128, 0.235, 0.032], [0.15, 0.25, 0.024], [0.168, 0.246, 0.009], [0.196, 0.238, 0.003]], (i) => (i < 1 ? rgb('#3c4048') : i < 3 ? G : i < 5 ? N : i < 7 ? rgb('#6a7280') : rgb('#3a3a3a')));
    for (const s of [-1, 1]) { b.rod([0.07, 0.15, s * 0.042], [-0.13, 0.1, s * 0.03], 0.034, 0.008, rgb('#a4aab3'), 6); b.rod([-0.05, 0.118, s * 0.046], [-0.17, 0.092, s * 0.018], 0.022, 0.006, rgb('#454a54'), 5); b.rod([0.02, 0, s * 0.025], [0.015, 0.07, s * 0.022], 0.006, 0.008, R, 4); b.box(0.035, 0, s * 0.025, 0.045, 0.006, 0.02, R);
      const q: [number, number, number][] = [[0.09, 0, s * 0.03], [-0.05, 0, s * 0.03], [-0.07, 0.09, s * 0.34], [0.02, 0.1, s * 0.36]], o = s > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0]; w.quad(q[o[0]], q[o[1]], q[o[2]], q[o[3]], rgb('#9aa1ab')); }
    const bm = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); bm.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec3 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=pow(aCol.rgb,vec3(2.2));'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC;'); };
    for (let i = 0; i < 4000 && this.flocks.length < 18; i++) { const x = (h(i, 61) - 0.5) * 900, z = (h(i, 62) - 0.5) * 900, k = gr.kind(x, z); if (k.walk && !k.road && !occ.near(x, z, 2)) this.flocks.push({ x, z, fly: 0, tx: x, tz: z }); }
    this.birds = new THREE.InstancedMesh(b.geometry(), bm, this.flocks.length * 14); this.birds.frustumCulled = false; this.birds.castShadow = true; this.root.add(this.birds);
    this.wings = new THREE.InstancedMesh(w.geometry(), bm, this.birds.count); this.wings.frustumCulled = false; this.root.add(this.wings);
  }
  // ---- getting across the street ----
  private shut = new Set<string>(); private cuts: { k: string; x: number; z: number; road: number }[] | null = null; private spots = new Map<string, number[]>(); private lively = new Set<string>(); private grid = new Map<number, Cross[]>(); private extra: number[] = []; private seen = '';
  /** Where people get across now: at crossings, and anywhere else only while the street is quiet. */
  private streets(sim: Sim, map: CityMap) {
    const live = sim.s.cross.filter((c) => !c.t), key = live.map((c) => c.x.toFixed(1) + c.z.toFixed(1)).join() + sim.net.roadQ.reduce((a, q, i) => a + (q > 350 ? i : 0), 0); if (key === this.seen) return; this.seen = key;
    if (!this.cuts) { this.cuts = []; const big = map.roads.map((r, i) => ({ r, i })).filter(({ r }) => r.c >= 3 && !r.depot); for (const f of map.foot) for (let i = 1; i < f.p.length; i++) { const [a, b] = [f.p[i - 1], f.p[i]]; for (const { r, i: road } of big) for (let k = 1; k < r.p.length; k++) { const [c, d] = [r.p[k - 1], r.p[k]], den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(den) < 1e-6) continue; const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) this.cuts.push({ k: f.n[i - 1] + '>' + f.n[i], x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, road }, { k: f.n[i] + '>' + f.n[i - 1], x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, road }); } } }
    this.shut.clear(); for (const c of this.cuts) if (sim.net.roadQ[c.road] > 350 && !live.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 9)) this.shut.add(c.k);
    this.grid.clear(); for (const c of live) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (Math.floor(c.x / 16) + i) * 1000 + Math.floor(c.z / 16) + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k)!.push(c); }
    this.spots.clear(); this.lively.clear(); map.roads.forEach((r, ri) => { if (r.c > 3 || r.depot) return; for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = r.n[i - 1] + '>' + r.n[i], back = r.n[i] + '>' + r.n[i - 1]; if (sim.net.roadQ[ri] > 220) { this.lively.add(k); this.lively.add(back); } for (const c of live) if (c.r === ri) { const u = ((c.x - a[0]) * (b[0] - a[0]) + (c.z - a[1]) * (b[1] - a[1])) / l; if (u < 0 || u > l || Math.hypot(a[0] + ((b[0] - a[0]) * u) / l - c.x, a[1] + ((b[1] - a[1]) * u) / l - c.z) > 0.5) continue; for (const [q, v] of [[k, u], [back, l - u]] as const) { if (!this.spots.has(q)) this.spots.set(q, []); this.spots.get(q)!.push(v); } } } });
    // New crossings on the boulevards get a way to them from the nearest paths on both sides.
    for (const p of this.peds) if (p.a < 0 || p.b < 0) { const n = p.a >= 0 ? p.a : p.b >= 0 ? p.b : this.extra[0]; p.a = p.b = n; p.len = 0; }
    for (const n of this.extra) this.g.out.set(n, this.g.out.get(n)!.filter((l) => l.to >= 0)); this.extra = []; for (const n of [...this.g.pos.keys()]) if (n < 0) { this.g.pos.delete(n); this.g.out.delete(n); }
    const done = new Set<Cross>(); let id = -1; for (const c of live) { if (done.has(c) || map.roads[c.r].c < 3) continue; const all = sim.net.twins(c, live); all.forEach((q) => done.add(q)); if (this.cuts.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 9)) continue;
      const u = all.map((q) => (q.x - c.x) * -c.tz + (q.z - c.z) * c.tx), at = (d: number): P => [c.x - c.tz * d, c.z + c.tx * d], A = at(Math.min(...u) - c.w / 2 - 1.2), B = at(Math.max(...u) + c.w / 2 + 1.2);
      const join = (q: P, s: number) => { let n = -1, bd = 60; for (const [k, p] of this.g.pos) { if (k < 0) continue; const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d >= bd || ((p[0] - q[0]) * -c.tz + (p[1] - q[1]) * c.tx) * s < -1) continue; let free = true; for (let t = 0.1; t < 1; t += 0.1) if (this.occ.at(q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t) >= 0) { free = false; break; } if (free) { bd = d; n = k; } } return n; }, a = join(A, -1), b = join(B, 1); if (a < 0 || b < 0) continue;
      const na = id--, nb = id--, l = { to: 0, w: 2, c: 1, ow: false }; this.g.pos.set(na, A); this.g.pos.set(nb, B); for (const [p, q] of [[a, na], [na, nb], [nb, b]]) { this.g.link(p, q, l); this.g.link(q, p, l); } this.extra.push(a, b); }
  }
  private crossAt(x: number, z: number) { return this.grid.get(Math.floor(x / 16) * 1000 + Math.floor(z / 16))?.find((c) => { const a = x - c.x, b = z - c.z; return Math.abs(a * c.tx + b * c.tz) < 3.4 && Math.abs(a * c.tz - b * c.tx) < c.w / 2 + 2; }); }
  /** Stops at the kerb until it is safe. Returns false while waiting. */
  private mayStep(p: Ped, t: Traffic, dt: number): boolean {
    const on = this.gr.road(p.x, p.z), fx = p.x + Math.cos(p.dir) * 1.1, fz = p.z - Math.sin(p.dir) * 1.1, to = on < 0 ? this.gr.road(fx, fz) : -1; if (on < 0 && to < 0) { p.kerb = 0; return true; }
    const c = this.crossAt(p.x, p.z), count = () => c && t.feet.set(c, (t.feet.get(c) ?? 0) + 1); if (on >= 0) { count(); return true; }
    const lit = c ? t.walk(c) : null; if (lit === null) count(); const safe = lit === null ? !t.threat(fx + Math.cos(p.dir) * 2, fz - Math.sin(p.dir) * 2, c ? 1.6 : 3.2) : lit && !t.threat(fx, fz, 1.2); if (safe) { p.kerb = 0; return true; }
    p.kerb += dt; if (p.kerb > (c ? 45 : 14)) { p.kerb = 0; if (c) return true; [p.a, p.b] = [p.b, p.a]; p.t = p.len - p.t; p.side = -p.side as 1 | -1; } return false;
  }
  next(p: Ped) {
    const all = this.g.out.get(p.b) ?? [], some = this.shut.size ? all.filter((l) => !this.shut.has(p.b + '>' + l.to)) : all, ls = some.length ? some : all, f = ls.filter((l) => l.to !== p.a), c = f.length ? f : ls; if (!c.length) return;
    const l = c[Math.floor(h(p.salt, p.turn++, 21) * c.length)]; p.a = p.b; p.b = l.to; const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!; p.len = Math.hypot(X - x, Z - z); p.t = 0;
    { const k = p.a + '>' + p.b, s = this.spots.get(k), r = h(p.salt, p.turn, 27); p.flip = l.c < 2 ? -1 : s ? (r < 0.45 ? s[Math.floor(h(p.salt, p.turn, 28) * s.length)] : -1) : !this.lively.has(k) && r < 0.12 ? p.len * (0.2 + r * 5) : -1; } p.prev = l.c > 1 ? l.w / 2 + 1.75 : 0; // sidewalk offset on streets, none on footpaths
    if (Math.max(Math.abs(X), Math.abs(Z)) > 505) { p.b = p.a; p.a = l.to; }
  }
  /** Point on this person's side of the way, `ahead` metres past where they are. */
  private target(p: Ped, ahead = 0): P { const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!, l = p.len || 1, t = Math.min(1, (p.t + ahead) / l), o = p.prev * p.side + p.out * 0.8, tx = x + (X - x) * t - ((Z - z) / l) * o, tz = z + (Z - z) * t + ((X - x) / l) * o; return this.occ.at(tx, tz) < 0 ? [tx, tz] : [x + (X - x) * t, z + (Z - z) * t]; }
  private face(p: Ped) { const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!; p.dir = Math.atan2(-(Z - z), X - x); }
  /** Turn towards a point a little ahead and walk the way you face. Legs move exactly as far as the body does. */
  private stroll(p: Ped, dt: number, close: boolean) {
    const [ax, az] = this.g.pos.get(p.a)!, [bx, bz] = this.g.pos.get(p.b)!, l = p.len || 1; p.t = ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l;
    if (p.flip >= 0 && p.t >= p.flip - 0.8) { p.side = -p.side; p.flip = -1; }
    const [tx, tz] = this.target(p, 1.6), left = Math.hypot(tx - p.x, tz - p.z); if (p.t > p.len - 0.3 || (p.t + 1.6 >= p.len && left < 0.8)) this.next(p);
    const want = Math.atan2(-(tz - p.z), tx - p.x), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)); let turn = wrap(want - p.dir);
    if (close) { const free = (a: number) => { const x = p.x + Math.cos(a) * 0.75, z = p.z - Math.sin(a) * 0.75; return !this.occ.blocked(x, z, 0.18); }; if (!free(p.dir + turn)) { const s = h(p.salt, 40) < 0.5 ? 1 : -1; for (const o of [0.6, -0.6, 1.15, -1.15]) if (free(p.dir + turn + o * s)) { turn = wrap(turn + o * s); break; } } }
    const rate = 1 - Math.exp(-dt * 5); p.dir = wrap(p.dir + Math.max(-dt * 3.6, Math.min(dt * 3.6, turn * rate)));
    const goal = Math.max(0.12, Math.cos(Math.min(1.5, Math.abs(turn)))); p.go += (goal - p.go) * (1 - Math.exp(-dt * 4)); const d = p.v * p.go * dt; p.x += Math.cos(p.dir) * d; p.z -= Math.sin(p.dir) * d; return d;
  }
  /** Walks straight to where the job wants them, then stands facing its way. */
  private task(p: Ped, j: Job, dt: number): number {
    const dx = j.x - p.x, dz = j.z - p.z, d = Math.hypot(dx, dz), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), hurry = j.k === 'in' || j.k === 'out' ? 1.05 : p.v * (j.k === 'go' ? 1.1 : 1); j.t += dt;
    if (d < 0.12) { j.there = true; p.go *= Math.exp(-dt * 10); if (p.go < 0.05) p.go = 0; p.dir = wrap(p.dir + clamp(wrap(j.dir - p.dir), -dt * 3, dt * 3)); return 0; }
    j.there = false; const turn = wrap(Math.atan2(-dz, dx) - p.dir); p.dir = wrap(p.dir + clamp(turn, -dt * 7, dt * 7)); p.go += (Math.max(0.15, Math.cos(Math.min(1.5, Math.abs(turn)))) * Math.min(1, 0.35 + d) - p.go) * (1 - Math.exp(-dt * 7)); const s = Math.min(d, hurry * p.go * dt); p.x += (dx / d) * s; p.z += (dz / d) * s; return s;
  }
  /** Ground height, or the steps and floor of the bus they are getting on. */
  private level(p: Ped): number { const s = p.job?.step, y = this.gr.y(p.x, p.z); if (!s) return y; const inn = -((p.x - s.x) * s.nx + (p.z - s.z) * s.nz); return y + (s.y - y) * clamp((inn + 0.12) / 0.62); }
  /** Back to an ordinary walk from a point of the footpaths. */
  release(p: Ped, node: number) { p.job = undefined; p.a = p.b = node; this.next(p); p.t = 0; }
  private near: number[] = []; private nearT = 0; private turnover = 0;
  /** While you walk, people from far away turn up around the corner instead. */
  private gather(dt: number, cam: { x: number; z: number; y: number }) {
    if (cam.y > 6) return;
    if ((this.nearT -= dt) < 0) { this.nearT = 1.5; this.near = [...this.g.pos.entries()].filter(([k, [x, z]]) => { const d = Math.hypot(x - cam.x, z - cam.z); return d > 28 && d < 115 && Math.abs(x) < 495 && Math.abs(z) < 495 && !!this.g.out.get(k)?.length; }).map(([k]) => k); }
    if (!this.near.length) return;
    let close = 0; for (const p of this.peds) if (p.job?.k !== 'ride' && Math.hypot(p.x - cam.x, p.z - cam.z) < 130) close++;
    for (let k = 0; k < 12 && close < Math.min(150, this.near.length * 2); k++) { const p = this.peds[this.turnover++ % this.peds.length]; if (p.still || p.job || Math.hypot(p.x - cam.x, p.z - cam.z) < 150) continue; p.a = p.b = pick(this.near, h(this.turnover, 77)); [p.x, p.z] = this.g.pos.get(p.a)!; this.next(p); p.t = h(this.turnover, 78) * p.len; [p.x, p.z] = this.target(p); this.face(p); p.go = 1; close++; }
  }
  update(dt: number, time: number, night: number, cam: { x: number; z: number; y: number }, sim: Sim, traffic: Traffic) {
    this.streets(sim, sim.map); this.gather(dt, cam); traffic.feet.clear();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const k of this.kinds) k.near.count = k.far.count = 0;
    for (const p of this.peds) {
      const isDog = p.m === PEOPLE.length, asleep = !p.job && h(p.salt, 30) < night * 0.72, size = (PEOPLE[p.m]?.tall ?? 1) * (0.95 + h(p.salt, 14) * 0.1), away = Math.hypot(p.x - cam.x, p.z - cam.z, cam.y);
      if (p.job) { if (p.job.k === 'ride') continue; p.ph += (this.task(p, p.job, dt) / size) * STEP; }
      else if (!p.still && !asleep && !this.mayStep(p, traffic, dt)) p.go *= Math.exp(-dt * 9);
      else if (!p.still) {
        if (isDog && h(p.salt, Math.floor(time / 9 + p.salt)) < 0.35) p.go *= Math.exp(-dt * 5); // a dog stops to sniff
        else p.ph += (this.stroll(p, dt, away < 60) / size) * (isDog ? DOG_STEP : STEP);
      }
      p.y += (this.level(p) - p.y) * (1 - Math.exp(-dt * 11)); // a step up or down the kerb
      if (asleep || Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 1) continue;
      const k = this.kinds[p.m], near = away < NEAR && k.near.count < k.near.instanceMatrix.count, im = near ? k.near : k.far, d = near ? k.a : k.b, i = im.count++, c = p.i * 9;
      im.setMatrixAt(i, m.compose(v.set(p.x, p.y + 0.008, p.z), q.setFromAxisAngle(up, p.dir), s.set(size, size, size))); d.walk.setXYZW(i, p.ph, p.still ? 0 : p.go, p.tint, isDog ? DOG_LEG : 0.92); d.top.setXYZ(i, k.col[c], k.col[c + 1], k.col[c + 2]); d.leg.setXYZ(i, k.col[c + 3], k.col[c + 4], k.col[c + 5]); d.hair.setXYZ(i, k.col[c + 6], k.col[c + 7], k.col[c + 8]);
    }
    for (const k of this.kinds) for (const [im, d] of [[k.near, k.a], [k.far, k.b]] as const) { im.instanceMatrix.needsUpdate = true; for (const a of [d.walk, d.top, d.leg, d.hair]) a.needsUpdate = true; }
    this.flocks.forEach((f, k) => {
      if (f.fly <= 0 && cam.y < 6 && Math.hypot(cam.x - f.x, cam.z - f.z) < 5) { f.fly = 1; const a = h(k, Math.floor(time)) * 6.28; f.tx = f.x + Math.cos(a) * 22; f.tz = f.z + Math.sin(a) * 22; if (this.occ.near(f.tx, f.tz, 2)) { f.tx = f.x - Math.cos(a) * 18; f.tz = f.z - Math.sin(a) * 18; } }
      const t = 1 - f.fly, e = t * t * (3 - 2 * t);
      for (let i = 0; i < 14; i++) {
        const ox = (h(k, i, 1) - 0.5) * 3.6, oz = (h(k, i, 2) - 0.5) * 3.6, hop = Math.floor(time * 0.8 + h(k, i, 3) * 9), r = h(k, i, hop) * 6.28; let x = f.x + ox + Math.cos(r) * 0.15, z = f.z + oz + Math.sin(r) * 0.15, y = 0, a = r;
        if (f.fly > 0) { x = lerp(f.x, f.tx, e) + ox * (1 + 2 * Math.sin(t * 3.14)); z = lerp(f.z, f.tz, e) + oz * (1 + 2 * Math.sin(t * 3.14)); y = Math.sin(t * 3.14) * (5 + h(k, i) * 4); a = Math.atan2(-(f.tz - f.z), f.tx - f.x); }
        const n = night > 0.6 ? 0 : 1; this.birds.setMatrixAt(k * 14 + i, m.compose(v.set(x, y + (f.fly > 0 ? 0 : this.gr.y(x, z)), z), q.setFromAxisAngle(up, a), s.set(n, n, n))); v.y += 0.14; this.wings.setMatrixAt(k * 14 + i, m.compose(v, q, f.fly > 0 ? s.set(n, n * (0.3 + Math.sin(time * 40 + i) * 1.6), n) : s.set(0, 0, 0)));
      }
      if (f.fly > 0) { f.fly -= dt / 3; if (f.fly <= 0) { f.x = f.tx; f.z = f.tz; } }
    });
    this.birds.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true;
  }
}
