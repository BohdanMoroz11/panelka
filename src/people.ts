// Pedestrians, bench-sitters, stray dogs and pigeons.
import * as THREE from 'three';
import { Builder, rgb } from './builder.ts';
import { dog, PEOPLE, person } from './models.ts';
import { U } from './material.ts';
import { h, pick, lerp } from './rng.ts';
import { HALF, type CityMap, type Occupancy, type P } from './map.ts';
import { Graph } from './traffic.ts';
import type { Ground } from './ground.ts';

/** Legs, knees and arms swing in the vertex shader; each person brings their own phase and clothes. */
function limbMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol,aInfo,aWalk; attribute vec2 aUv; attribute vec3 aTop,aLeg,aHair; varying vec3 vC; varying vec3 vW3;\nvec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(p.x*c-p.y*s,p.x*s+p.y*c);}')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float sw=aInfo.z>200.?1.:aInfo.z>100.?-1.:0., arm=step(128.,aInfo.y), go=aWalk.y; float hipA=sin(aWalk.x)*sw*mix(.5,.42,arm)*go, bend=arm>.5?.22+.3*go:-max(0.,cos(aWalk.x)*sw)*.95*go; if(arm>.5)hipA+=.04;
if(sw!=0.){ if(aUv.y>0.)objectNormal.xy=turn(objectNormal.xy,bend); objectNormal.xy=turn(objectNormal.xy,hipA); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float part=aInfo.x; vC=pow(part>5.5&&part<6.5?aTop:part>6.5&&part<7.5?aLeg:part>7.5?aHair:aCol.rgb,vec3(2.2));
if(sw!=0.){ if(aUv.y>0.){vec2 k=turn(vec2(transformed.x,transformed.y-aUv.y),bend); transformed.x=k.x; transformed.y=k.y+aUv.y;} vec2 k=turn(vec2(transformed.x,transformed.y-aUv.x),hipA); transformed.x=k.x; transformed.y=k.y+aUv.x; }
transformed.y+=(abs(cos(aWalk.x))*.03-.012)*go; vW3=(instanceMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC,vW3; uniform sampler2D uLamps; uniform float uNight;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC; totalEmissiveRadiance+=vC*texture2D(uLamps,vW3.xz/1024.+.5).rgb*vec3(1.,.66,.32)*uNight*2.;');
  };
  return mat;
}

const TOP = ['#2d3440', '#7a2f35', '#4a5a3f', '#1f1f24', '#8a7a5f', '#365a7a', '#b5a58a', '#c25a3a', '#5a4a6a', '#d8d4c8', '#3a6a5a'], LEG = ['#22283a', '#2b2b2b', '#4a4438', '#33425a', '#6a6050'];
interface Ped { m: number; i: number; a: number; b: number; prev: number; t: number; len: number; v: number; side: number; x: number; z: number; dir: number; ph: number; still: boolean; salt: number; turn: number; out: number; wait: number }

export class People {
  root = new THREE.Group(); private meshes: THREE.InstancedMesh[] = []; private walk: THREE.InstancedBufferAttribute[] = []; private peds: Ped[] = []; private g: Graph; private occ: Occupancy;
  private birds: THREE.InstancedMesh; private flocks: { x: number; z: number; fly: number; tx: number; tz: number }[] = [];
  constructor(map: CityMap, occ: Occupancy, gr: Ground, benches: P[]) {
    this.occ = occ;
    this.g = Graph.build([...map.foot.map((f) => ({ ...f, c: 1 })), ...map.roads.filter((r) => r.c <= 3 && !r.depot).map((r) => ({ n: r.n, p: r.p, w: r.w, c: r.c + 1 }))]);
    const mat = limbMaterial(), DOG = PEOPLE.length, counts = [...PEOPLE.map((p) => p.n), 30];
    counts.forEach((n, m) => {
      const g = m < DOG ? person(PEOPLE[m].look) : dog(), top = new Float32Array(n * 3), leg = new Float32Array(n * 3), hair = new Float32Array(n * 3), w = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      for (let i = 0; i < n; i++) { const t = rgb(pick(TOP, h(i, m, 2))), l = rgb(pick(LEG, h(i, m, 3))), r = rgb(m === DOG ? pick(['#8a6a45', '#c9a878', '#3a322c', '#d8cdbd'], h(i, 1)) : m === 2 ? pick(['#a83a4a', '#3f5f8a', '#d8cdb8', '#6a7a4a', '#8a4a7a'], h(i, 1)) : m === 3 || m === 5 ? pick(['#a8a49c', '#c9c6be', '#6a625a'], h(i, 1)) : pick(['#2a1d15', '#4a3222', '#1a1614', '#8a6238', '#b08a4a', '#7a3a22'], h(i, 1, m))); for (let k = 0; k < 3; k++) { top[i * 3 + k] = t[k] / 255; leg[i * 3 + k] = l[k] / 255; hair[i * 3 + k] = r[k] / 255; } }
      g.setAttribute('aTop', new THREE.InstancedBufferAttribute(top, 3)); g.setAttribute('aLeg', new THREE.InstancedBufferAttribute(leg, 3)); g.setAttribute('aHair', new THREE.InstancedBufferAttribute(hair, 3)); g.setAttribute('aWalk', w);
      const im = new THREE.InstancedMesh(g, mat, n); im.castShadow = true; im.frustumCulled = false; this.meshes.push(im); this.walk.push(w); this.root.add(im);
      const nodes = [...this.g.pos.keys()].filter((k) => { const [x, z] = this.g.pos.get(k)!; return Math.abs(x) < 495 && Math.abs(z) < 495 && (this.g.out.get(k)?.length ?? 0) > 0; });
      for (let i = 0; i < n; i++) {
        const salt = m * 1000 + i, a = pick(nodes, h(salt, 4)), p: Ped = { m, i, a, b: a, prev: -1, t: 0, len: 0, v: (PEOPLE[m]?.v ?? 1.5) * (0.8 + h(salt, 5) * 0.45), side: h(salt, 6) < 0.5 ? -1 : 1, x: 0, z: 0, dir: 0, ph: h(salt, 7) * 6, still: false, salt, turn: 0, out: h(salt, 8) - 0.5, wait: 0 };
        const spot = m < DOG && h(salt, 9) < 0.2 ? pick(benches, h(salt, 10)) : null;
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
    for (let k = 0; k < 12 && close < Math.min(150, this.near.length * 2); k++) { const p = this.peds[this.turnover++ % this.peds.length]; if (p.still || Math.hypot(p.x - cam.x, p.z - cam.z) < 150) continue; p.a = p.b = pick(this.near, h(this.turnover, 77)); [p.x, p.z] = this.g.pos.get(p.a)!; this.next(p); p.t = h(this.turnover, 78) * p.len; [p.x, p.z] = this.target(p); close++; }
  }
  update(dt: number, time: number, night: number, cam: { x: number; z: number; y: number }) {
    this.gather(dt, cam);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const p of this.peds) {
      const w = this.walk[p.m]; let moving = 0;
      const asleep = h(p.salt, 30) < night * 0.72;
      if (!p.still) {
        if (p.m === PEOPLE.length && h(p.salt, Math.floor(time / 9 + p.salt)) < 0.35) { /* a dog stops to sniff */ } else {
          p.t += p.v * dt; if (p.t >= p.len) this.next(p);
          const [tx, tz] = this.target(p), dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), st = Math.min(d, p.v * dt * 1.5);
          if (d > 14) { p.x = tx; p.z = tz; } else if (d > 0.01) { p.x += (dx / d) * st; p.z += (dz / d) * st; if (d > 0.05) { let a = Math.atan2(-dz, dx) - p.dir; a = Math.atan2(Math.sin(a), Math.cos(a)); p.dir += a * Math.min(1, dt * 6); } moving = 1; }
          p.ph += p.v * dt * (p.m === PEOPLE.length ? 9 : 5.4);
        }
      }
      const tall = asleep || Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 1 ? 0 : (PEOPLE[p.m]?.tall ?? 1) * (0.95 + h(p.salt, 14) * 0.1);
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
