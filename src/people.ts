// Pedestrians, bench-sitters, stray dogs and pigeons.
import * as THREE from 'three';
import { Builder, rgb } from './builder.ts';
import { dog, DOG_LEG, DOG_STEP, dress, figureMaterials, PEOPLE, person, STEP } from './figures.ts';
import { h, pick, lerp } from './rng.ts';
import { HALF, type CityMap, type Occupancy, type P } from './map.ts';
import { Graph } from './traffic.ts';
import type { Ground } from './ground.ts';

const TOP = ['#2d3440', '#7a2f35', '#4a5a3f', '#1f1f24', '#8a7a5f', '#365a7a', '#b5a58a', '#c25a3a', '#5a4a6a', '#d8d4c8', '#3a6a5a'], LEG = ['#22283a', '#2b2b2b', '#4a4438', '#33425a', '#6a6050'];
interface Ped { m: number; i: number; a: number; b: number; prev: number; t: number; len: number; v: number; side: number; x: number; z: number; dir: number; ph: number; go: number; still: boolean; salt: number; turn: number; out: number; tint: number }
/** One look: a detailed mesh for people close by, a simple one for the rest. */
interface Kind { near: THREE.InstancedMesh; far: THREE.InstancedMesh; a: ReturnType<typeof dress>; b: ReturnType<typeof dress>; col: Float32Array }
const NEAR = 34, MAXNEAR = 60;

export class People {
  root = new THREE.Group(); private kinds: Kind[] = []; private peds: Ped[] = []; private g: Graph; private occ: Occupancy;
  private birds: THREE.InstancedMesh; private flocks: { x: number; z: number; fly: number; tx: number; tz: number }[] = [];
  constructor(map: CityMap, occ: Occupancy, gr: Ground, benches: P[]) {
    this.occ = occ;
    this.g = Graph.build([...map.foot.map((f) => ({ ...f, c: 1 })), ...map.roads.filter((r) => r.c <= 3 && !r.depot).map((r) => ({ n: r.n, p: r.p, w: r.w, c: r.c + 1 }))]);
    const { mat, depth } = figureMaterials(), DOG = PEOPLE.length, counts = [...PEOPLE.map((p) => p.n), 30];
    counts.forEach((n, m) => {
      const make = (far: boolean, k: number) => { const g = m < DOG ? person(PEOPLE[m].look, far) : dog(far), d = dress(g, k), im = new THREE.InstancedMesh(g, mat, k); im.castShadow = true; im.customDepthMaterial = depth; im.frustumCulled = false; im.count = 0; this.root.add(im); return { im, d }; }, A = make(false, Math.min(n, MAXNEAR)), B = make(true, n), col = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) { const t = rgb(pick(TOP, h(i, m, 2))), l = rgb(pick(LEG, h(i, m, 3))), r = rgb(m === DOG ? pick(['#8a6a45', '#c9a878', '#3a322c', '#d8cdbd'], h(i, 1)) : m === 2 ? pick(['#a83a4a', '#3f5f8a', '#d8cdb8', '#6a7a4a', '#8a4a7a'], h(i, 1)) : m === 3 || m === 5 ? pick(['#a8a49c', '#c9c6be', '#6a625a'], h(i, 1)) : pick(['#3d2b1e', '#5a3d2a', '#2b2624', '#8a6238', '#b08a4a', '#7a3a22'], h(i, 1, m))), tr = m === 5 ? t : l; for (let k = 0; k < 3; k++) { col[i * 9 + k] = t[k] / 255; col[i * 9 + 3 + k] = tr[k] / 255; col[i * 9 + 6 + k] = r[k] / 255; } }
      this.kinds.push({ near: A.im, far: B.im, a: A.d, b: B.d, col });
      const nodes = [...this.g.pos.keys()].filter((k) => { const [x, z] = this.g.pos.get(k)!; return Math.abs(x) < 495 && Math.abs(z) < 495 && (this.g.out.get(k)?.length ?? 0) > 0; });
      for (let i = 0; i < n; i++) {
        const salt = m * 1000 + i, a = pick(nodes, h(salt, 4)), p: Ped = { m, i, a, b: a, prev: -1, t: 0, len: 0, v: (PEOPLE[m]?.v ?? 1.5) * (0.8 + h(salt, 5) * 0.45), side: h(salt, 6) < 0.5 ? -1 : 1, x: 0, z: 0, dir: 0, ph: h(salt, 7) * 6, go: 0, still: false, salt, turn: 0, out: h(salt, 8) - 0.5, tint: 0.8 + h(salt, 15) * 0.27 };
        const spot = m < DOG && h(salt, 9) < 0.2 ? pick(benches, h(salt, 10)) : null;
        if (spot && spot.length) { p.still = true; const sa = h(salt, 11) * 6.28, sd = 1.05 + h(salt, 12) * 0.9; p.x = spot[0] + Math.cos(sa) * sd; p.z = spot[1] + Math.sin(sa) * sd; p.dir = Math.atan2(-(spot[1] - p.z), spot[0] - p.x); if (occ.near(p.x, p.z, 0.4)) p.still = false; }
        if (!p.still) { [p.x, p.z] = this.g.pos.get(a)!; this.next(p); p.t = h(salt, 13) * p.len; const q = this.target(p); p.x = q[0]; p.z = q[1]; this.face(p); }
        this.peds.push(p);
      }
    });
    const b = new Builder(), gC = rgb('#6d7480'); b.box(0, 0.07, 0, 0.22, 0.12, 0.12, gC); b.box(0.12, 0.17, 0, 0.08, 0.09, 0.07, rgb('#3f5a5a')); b.box(-0.15, 0.1, 0, 0.12, 0.04, 0.1, rgb('#4a4f58')); b.box(0, 0.13, 0, 0.12, 0.02, 0.42, rgb('#8a909a'));
    const bm = new THREE.MeshLambertMaterial(); bm.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec3 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=pow(aCol.rgb,vec3(2.2));'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC;'); };
    for (let i = 0; i < 4000 && this.flocks.length < 18; i++) { const x = (h(i, 61) - 0.5) * 900, z = (h(i, 62) - 0.5) * 900, k = gr.kind(x, z); if (k.walk && !k.road && !occ.near(x, z, 2)) this.flocks.push({ x, z, fly: 0, tx: x, tz: z }); }
    this.birds = new THREE.InstancedMesh(b.geometry(), bm, this.flocks.length * 14); this.birds.frustumCulled = false; this.birds.castShadow = true; this.root.add(this.birds);
  }
  private next(p: Ped) {
    const ls = this.g.out.get(p.b) ?? [], f = ls.filter((l) => l.to !== p.a), c = f.length ? f : ls; if (!c.length) return;
    const l = c[Math.floor(h(p.salt, p.turn++, 21) * c.length)]; p.a = p.b; p.b = l.to; const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!; p.len = Math.hypot(X - x, Z - z); p.t = 0;
    p.prev = l.c > 1 ? l.w / 2 + 1.75 : 0; // sidewalk offset on streets, none on footpaths
    if (Math.max(Math.abs(X), Math.abs(Z)) > 505) { p.b = p.a; p.a = l.to; }
  }
  /** Point on this person's side of the way, `ahead` metres past where they are. */
  private target(p: Ped, ahead = 0): P { const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!, l = p.len || 1, t = Math.min(1, (p.t + ahead) / l), o = p.prev * p.side + p.out * 0.8, tx = x + (X - x) * t - ((Z - z) / l) * o, tz = z + (Z - z) * t + ((X - x) / l) * o; return this.occ.at(tx, tz) < 0 ? [tx, tz] : [x + (X - x) * t, z + (Z - z) * t]; }
  private face(p: Ped) { const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!; p.dir = Math.atan2(-(Z - z), X - x); }
  /** Turn towards a point a little ahead and walk the way you face. Legs move exactly as far as the body does. */
  private stroll(p: Ped, dt: number, close: boolean) {
    const [ax, az] = this.g.pos.get(p.a)!, [bx, bz] = this.g.pos.get(p.b)!, l = p.len || 1; p.t = ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l;
    const [tx, tz] = this.target(p, 1.6), left = Math.hypot(tx - p.x, tz - p.z); if (p.t > p.len - 0.3 || (p.t + 1.6 >= p.len && left < 0.8)) this.next(p);
    const want = Math.atan2(-(tz - p.z), tx - p.x), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)); let turn = wrap(want - p.dir);
    if (close) { const free = (a: number) => { const x = p.x + Math.cos(a) * 0.75, z = p.z - Math.sin(a) * 0.75; return !this.occ.blocked(x, z, 0.18); }; if (!free(p.dir + turn)) { const s = h(p.salt, 40) < 0.5 ? 1 : -1; for (const o of [0.6, -0.6, 1.15, -1.15]) if (free(p.dir + turn + o * s)) { turn = wrap(turn + o * s); break; } } }
    const rate = 1 - Math.exp(-dt * 5); p.dir = wrap(p.dir + Math.max(-dt * 3.6, Math.min(dt * 3.6, turn * rate)));
    const goal = Math.max(0.12, Math.cos(Math.min(1.5, Math.abs(turn)))); p.go += (goal - p.go) * (1 - Math.exp(-dt * 4)); const d = p.v * p.go * dt; p.x += Math.cos(p.dir) * d; p.z -= Math.sin(p.dir) * d; return d;
  }
  private near: number[] = []; private nearT = 0; private turnover = 0;
  /** While you walk, people from far away turn up around the corner instead. */
  private gather(dt: number, cam: { x: number; z: number; y: number }) {
    if (cam.y > 6) return;
    if ((this.nearT -= dt) < 0) { this.nearT = 1.5; this.near = [...this.g.pos.entries()].filter(([k, [x, z]]) => { const d = Math.hypot(x - cam.x, z - cam.z); return d > 28 && d < 115 && Math.abs(x) < 495 && Math.abs(z) < 495 && !!this.g.out.get(k)?.length; }).map(([k]) => k); }
    if (!this.near.length) return;
    let close = 0; for (const p of this.peds) if (Math.hypot(p.x - cam.x, p.z - cam.z) < 130) close++;
    for (let k = 0; k < 12 && close < Math.min(150, this.near.length * 2); k++) { const p = this.peds[this.turnover++ % this.peds.length]; if (p.still || Math.hypot(p.x - cam.x, p.z - cam.z) < 150) continue; p.a = p.b = pick(this.near, h(this.turnover, 77)); [p.x, p.z] = this.g.pos.get(p.a)!; this.next(p); p.t = h(this.turnover, 78) * p.len; [p.x, p.z] = this.target(p); this.face(p); p.go = 1; close++; }
  }
  update(dt: number, time: number, night: number, cam: { x: number; z: number; y: number }) {
    this.gather(dt, cam);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const k of this.kinds) k.near.count = k.far.count = 0;
    for (const p of this.peds) {
      const isDog = p.m === PEOPLE.length, asleep = h(p.salt, 30) < night * 0.72, size = (PEOPLE[p.m]?.tall ?? 1) * (0.95 + h(p.salt, 14) * 0.1), away = Math.hypot(p.x - cam.x, p.z - cam.z, cam.y);
      if (!p.still) {
        if (isDog && h(p.salt, Math.floor(time / 9 + p.salt)) < 0.35) p.go *= Math.exp(-dt * 5); // a dog stops to sniff
        else p.ph += (this.stroll(p, dt, away < 60) / size) * (isDog ? DOG_STEP : STEP);
      }
      if (asleep || Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 1) continue;
      const k = this.kinds[p.m], near = away < NEAR && k.near.count < k.near.instanceMatrix.count, im = near ? k.near : k.far, d = near ? k.a : k.b, i = im.count++, c = p.i * 9;
      im.setMatrixAt(i, m.compose(v.set(p.x, 0.02, p.z), q.setFromAxisAngle(up, p.dir), s.set(size, size, size))); d.walk.setXYZW(i, p.ph, p.still ? 0 : p.go, p.tint, isDog ? DOG_LEG : 0.92); d.top.setXYZ(i, k.col[c], k.col[c + 1], k.col[c + 2]); d.leg.setXYZ(i, k.col[c + 3], k.col[c + 4], k.col[c + 5]); d.hair.setXYZ(i, k.col[c + 6], k.col[c + 7], k.col[c + 8]);
    }
    for (const k of this.kinds) for (const [im, d] of [[k.near, k.a], [k.far, k.b]] as const) { im.instanceMatrix.needsUpdate = true; for (const a of [d.walk, d.top, d.leg, d.hair]) a.needsUpdate = true; }
    this.flocks.forEach((f, k) => {
      if (f.fly <= 0 && cam.y < 6 && Math.hypot(cam.x - f.x, cam.z - f.z) < 5) { f.fly = 1; const a = h(k, Math.floor(time)) * 6.28; f.tx = f.x + Math.cos(a) * 22; f.tz = f.z + Math.sin(a) * 22; if (this.occ.near(f.tx, f.tz, 2)) { f.tx = f.x - Math.cos(a) * 18; f.tz = f.z - Math.sin(a) * 18; } }
      const t = 1 - f.fly, e = t * t * (3 - 2 * t);
      for (let i = 0; i < 14; i++) {
        const ox = (h(k, i, 1) - 0.5) * 3.6, oz = (h(k, i, 2) - 0.5) * 3.6, hop = Math.floor(time * 0.8 + h(k, i, 3) * 9), r = h(k, i, hop) * 6.28; let x = f.x + ox + Math.cos(r) * 0.15, z = f.z + oz + Math.sin(r) * 0.15, y = 0, a = r;
        if (f.fly > 0) { x = lerp(f.x, f.tx, e) + ox * (1 + 2 * Math.sin(t * 3.14)); z = lerp(f.z, f.tz, e) + oz * (1 + 2 * Math.sin(t * 3.14)); y = Math.sin(t * 3.14) * (5 + h(k, i) * 4); a = Math.atan2(-(f.tz - f.z), f.tx - f.x); }
        const n = night > 0.6 ? 0 : 1; this.birds.setMatrixAt(k * 14 + i, m.compose(v.set(x, y, z), q.setFromAxisAngle(up, a), s.set(n, n * (f.fly > 0 ? 1 + Math.sin(time * 40 + i) * 0.5 : 1), n)));
      }
      if (f.fly > 0) { f.fly -= dt / 3; if (f.fly <= 0) { f.x = f.tx; f.z = f.tz; } }
    });
    this.birds.instanceMatrix.needsUpdate = true;
  }
}
