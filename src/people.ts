// Pedestrians, bench-sitters, stray dogs and pigeons.
import * as THREE from 'three';
import { Builder, rgb, type V3 } from './builder.ts';
import { h, pick, lerp } from './rng.ts';
import type { CityMap, Occupancy, P } from './map.ts';
import { Graph } from './traffic.ts';
import type { Ground } from './ground.ts';

/** Limbs swing in the vertex shader: the material's phase comes from each instance's own colour alpha-free seed. */
function limbMaterial(): { mat: THREE.MeshLambertMaterial } {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol,aInfo; attribute vec4 aWalk; attribute vec3 aTop,aLeg; varying vec3 vC;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float part=aInfo.x; vC=pow(part>5.5&&part<6.5?aTop:part>6.5?aLeg:aCol.rgb,vec3(2.2));
float sw=aInfo.z>200.?1.:aInfo.z>100.?-1.:0.; float pivot=aInfo.y/100.;
float a=sin(aWalk.x)*sw*.55*aWalk.y; float dy=transformed.y-pivot; if(sw!=0.){transformed.x+=-dy*sin(a); transformed.y=pivot+dy*cos(a);}
transformed.y+=abs(cos(aWalk.x))*.035*aWalk.y;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC;');
  };
  return { mat };
}
// Part ids: 6 = top colour, 7 = trouser colour, others keep their own colour. dirt byte = pivot height, seed byte = swing side.
function part(b: Builder, x: number, y: number, z: number, w: number, hh: number, d: number, c: V3, id: number, pivot = 0, sw = 0) { b.dirt = (pivot * 100) / 255; b.box(x, y, z, w, hh, d, c, id, 0, (sw > 0 ? 255 : sw < 0 ? 150 : 0) / 255); }
function person(kind: number): THREE.BufferGeometry { // 0 adult, 1 granny with headscarf and bag, 2 with backpack
  const b = new Builder(), skin = rgb('#d8a888'), hair = pick([rgb('#3a2a1e'), rgb('#8a8580'), rgb('#1e1a18')], kind / 3), S = rgb('#222222');
  for (const s of [-1, 1]) { part(b, 0, 0.06, s * 0.1, 0.16, 0.8, 0.15, S, 7, 0.86, s); part(b, 0.05, 0, s * 0.1, 0.27, 0.08, 0.13, S, 0, 0.86, s); part(b, 0, 0.82, s * 0.27, 0.12, 0.6, 0.11, S, 6, 1.4, -s); part(b, 0, 0.74, s * 0.27, 0.1, 0.09, 0.09, skin, 0, 1.4, -s); }
  part(b, 0, kind === 1 ? 0.55 : 0.82, 0, 0.27, kind === 1 ? 0.9 : 0.63, 0.44, S, 6); part(b, 0, 1.48, 0, 0.21, 0.25, 0.19, skin, 0); part(b, -0.03, kind === 1 ? 1.5 : 1.62, 0, kind === 1 ? 0.24 : 0.23, kind === 1 ? 0.27 : 0.14, 0.23, kind === 1 ? rgb('#a83a4a') : hair, 0);
  if (kind === 1) part(b, 0.02, 0.4, 0.36, 0.34, 0.36, 0.12, rgb('#c9b03a'), 0); if (kind === 2) part(b, -0.21, 0.95, 0, 0.17, 0.44, 0.33, rgb('#2f4a6a'), 0);
  return b.geometry();
}
function dog(): THREE.BufferGeometry {
  const b = new Builder(), S = rgb('#000000'); part(b, 0, 0.32, 0, 0.62, 0.25, 0.22, S, 6); part(b, 0.38, 0.48, 0, 0.24, 0.2, 0.18, S, 6); part(b, 0.53, 0.5, 0, 0.13, 0.1, 0.1, rgb('#2a211a'), 0); part(b, -0.38, 0.52, 0, 0.26, 0.06, 0.06, S, 6);
  for (const [x, z, s] of [[0.22, 0.08, 1], [0.22, -0.08, -1], [-0.22, 0.08, -1], [-0.22, -0.08, 1]]) part(b, x, 0, z, 0.08, 0.36, 0.07, S, 6, 0.36, s); for (const z of [-0.06, 0.06]) part(b, 0.32, 0.66, z, 0.06, 0.09, 0.05, rgb('#2a211a'), 0);
  return b.geometry();
}

const TOP = ['#2d3440', '#7a2f35', '#4a5a3f', '#1f1f24', '#8a7a5f', '#365a7a', '#b5a58a', '#c25a3a', '#5a4a6a', '#d8d4c8', '#3a6a5a'], LEG = ['#22283a', '#2b2b2b', '#4a4438', '#33425a', '#6a6050'];
interface Ped { m: number; i: number; a: number; b: number; prev: number; t: number; len: number; v: number; side: number; x: number; z: number; dir: number; ph: number; still: boolean; salt: number; turn: number; out: number; wait: number }

export class People {
  root = new THREE.Group(); private meshes: THREE.InstancedMesh[] = []; private walk: THREE.InstancedBufferAttribute[] = []; private peds: Ped[] = []; private g: Graph; private occ: Occupancy;
  private birds: THREE.InstancedMesh; private flocks: { x: number; z: number; fly: number; tx: number; tz: number }[] = [];
  constructor(map: CityMap, occ: Occupancy, gr: Ground, benches: P[]) {
    this.occ = occ;
    this.g = Graph.build([...map.foot.map((f) => ({ ...f, c: 1 })), ...map.roads.filter((r) => r.c <= 3).map((r) => ({ n: r.n, p: r.p, w: r.w, c: r.c + 1 }))]);
    const { mat } = limbMaterial(), counts = [300, 110, 130, 30];
    counts.forEach((n, m) => {
      const g = m < 3 ? person(m) : dog(), top = new Float32Array(n * 3), leg = new Float32Array(n * 3), w = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      for (let i = 0; i < n; i++) { const t = rgb(m === 3 ? pick(['#8a6a45', '#c9a878', '#3a322c', '#d8cdbd'], h(i, 1)) : pick(TOP, h(i, m, 2))), l = rgb(pick(LEG, h(i, m, 3))); for (let k = 0; k < 3; k++) { top[i * 3 + k] = t[k] / 255; leg[i * 3 + k] = l[k] / 255; } }
      g.setAttribute('aTop', new THREE.InstancedBufferAttribute(top, 3)); g.setAttribute('aLeg', new THREE.InstancedBufferAttribute(leg, 3)); g.setAttribute('aWalk', w);
      const im = new THREE.InstancedMesh(g, mat, n); im.castShadow = true; im.frustumCulled = false; this.meshes.push(im); this.walk.push(w); this.root.add(im);
      const nodes = [...this.g.pos.keys()].filter((k) => { const [x, z] = this.g.pos.get(k)!; return Math.abs(x) < 495 && Math.abs(z) < 495 && (this.g.out.get(k)?.length ?? 0) > 0; });
      for (let i = 0; i < n; i++) {
        const salt = m * 1000 + i, a = pick(nodes, h(salt, 4)), p: Ped = { m, i, a, b: a, prev: -1, t: 0, len: 0, v: (m === 1 ? 0.75 : m === 3 ? 1.5 : 1.25) * (0.8 + h(salt, 5) * 0.45), side: h(salt, 6) < 0.5 ? -1 : 1, x: 0, z: 0, dir: 0, ph: h(salt, 7) * 6, still: false, salt, turn: 0, out: h(salt, 8) - 0.5, wait: 0 };
        const spot = m < 3 && h(salt, 9) < 0.2 ? pick(benches, h(salt, 10)) : null;
        if (spot && spot.length) { p.still = true; const sa = h(salt, 11) * 6.28, sd = 1.05 + h(salt, 12) * 0.9; p.x = spot[0] + Math.cos(sa) * sd; p.z = spot[1] + Math.sin(sa) * sd; p.dir = Math.atan2(-(spot[1] - p.z), spot[0] - p.x); if (occ.near(p.x, p.z, 0.4)) p.still = false; }
        if (!p.still) { [p.x, p.z] = this.g.pos.get(a)!; this.next(p); p.t = h(salt, 13) * p.len; const q = this.target(p); p.x = q[0]; p.z = q[1]; }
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
  private target(p: Ped): P { const [x, z] = this.g.pos.get(p.a)!, [X, Z] = this.g.pos.get(p.b)!, l = p.len || 1, t = Math.min(1, p.t / l), o = p.prev * p.side + p.out * 0.8, tx = x + (X - x) * t - ((Z - z) / l) * o, tz = z + (Z - z) * t + ((X - x) / l) * o; return this.occ.at(tx, tz) < 0 ? [tx, tz] : [x + (X - x) * t, z + (Z - z) * t]; }
  private near: number[] = []; private nearT = 0; private turnover = 0;
  /** While you walk, people from far away turn up around the corner instead. */
  private gather(dt: number, cam: { x: number; z: number; y: number }) {
    if (cam.y > 6) return;
    if ((this.nearT -= dt) < 0) { this.nearT = 1.5; this.near = [...this.g.pos.entries()].filter(([k, [x, z]]) => { const d = Math.hypot(x - cam.x, z - cam.z); return d > 28 && d < 115 && Math.abs(x) < 495 && Math.abs(z) < 495 && !!this.g.out.get(k)?.length; }).map(([k]) => k); }
    if (!this.near.length) return;
    let close = 0; for (const p of this.peds) if (Math.hypot(p.x - cam.x, p.z - cam.z) < 130) close++;
    for (let k = 0; k < 12 && close < 150; k++) { const p = this.peds[this.turnover++ % this.peds.length]; if (p.still || Math.hypot(p.x - cam.x, p.z - cam.z) < 150) continue; p.a = p.b = pick(this.near, h(this.turnover, 77)); [p.x, p.z] = this.g.pos.get(p.a)!; this.next(p); close++; }
  }
  update(dt: number, time: number, night: number, cam: { x: number; z: number; y: number }) {
    this.gather(dt, cam);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const p of this.peds) {
      const w = this.walk[p.m]; let moving = 0;
      const asleep = h(p.salt, 30) < night * 0.72;
      if (!p.still) {
        if (p.m === 3 && h(p.salt, Math.floor(time / 9 + p.salt)) < 0.35) { /* a dog stops to sniff */ } else {
          p.t += p.v * dt; if (p.t >= p.len) this.next(p);
          const [tx, tz] = this.target(p), dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), st = Math.min(d, p.v * dt * 1.5);
          if (d > 14) { p.x = tx; p.z = tz; } else if (d > 0.01) { p.x += (dx / d) * st; p.z += (dz / d) * st; if (d > 0.05) { let a = Math.atan2(-dz, dx) - p.dir; a = Math.atan2(Math.sin(a), Math.cos(a)); p.dir += a * Math.min(1, dt * 6); } moving = 1; }
          p.ph += p.v * dt * (p.m === 3 ? 9 : 5.2);
        }
      }
      const tall = asleep ? 0 : p.m === 1 ? 0.92 : p.m === 3 ? 1 : 0.92 + h(p.salt, 14) * 0.16;
      this.meshes[p.m].setMatrixAt(p.i, m.compose(v.set(p.x, 0.02, p.z), q.setFromAxisAngle(up, p.dir), s.set(tall, tall, tall))); w.setXY(p.i, p.ph, moving);
    }
    this.meshes.forEach((k, i) => { k.instanceMatrix.needsUpdate = true; this.walk[i].needsUpdate = true; });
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
