// Two ways to be in the city: above it, and in it.
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { HALF, type Occupancy, type P } from './map.ts';
import { clamp } from './rng.ts';

const EYE = 1.68, R = 0.35;
export class Controls {
  walking = false; yaw = 0; pitch = 0; readonly map: MapControls; onMode = () => {}; /** Height of the ground. */ ground = (_x: number, _z: number) => 0; private foot = 0;
  private keys = new Set<string>(); private bob = 0; private zoom = 0; private saved = { p: new THREE.Vector3(), t: new THREE.Vector3() }; private drag = false; private anim: { t: number; p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3 } | null = null;
  readonly cam: THREE.PerspectiveCamera; private el: HTMLElement; private occ: Occupancy;
  constructor(cam: THREE.PerspectiveCamera, el: HTMLElement, occ: Occupancy) {
    this.cam = cam; this.el = el; this.occ = occ;
    this.map = new MapControls(cam, el); Object.assign(this.map, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.47, minDistance: 8, maxDistance: 950, enableZoom: false });
    // Own zoom: toward the middle of the screen, quick, and it keeps working while rotating or panning.
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (this.walking) return; const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * (e.ctrlKey ? 5 : 1); this.zoom = clamp(this.zoom + clamp(px, -240, 240) * 0.0042, -2.2, 2.2); this.anim = null; }, { passive: false });
    addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointerdown', () => { if (this.walking) { this.drag = true; this.lock(); } }); addEventListener('pointerup', () => (this.drag = false));
    addEventListener('mousemove', (e) => { if (!this.walking || !(document.pointerLockElement === el || this.drag)) return; this.yaw -= clamp(e.movementX, -150, 150) * 0.0022; this.pitch = clamp(this.pitch - clamp(e.movementY, -150, 150) * 0.0022, -1.45, 1.45); });
  }
  lock() { if (document.pointerLockElement !== this.el) void Promise.resolve(this.el.requestPointerLock()).catch(() => {}); }
  /** Closest open spot, spiralling out. */
  private free(x: number, z: number): P { for (let r = 0; r < 60; r += 1) for (let a = 0; a < 6.28; a += 0.5) { const X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r; if (!this.occ.blocked(X, Z, 1.2)) return [X, Z]; } return [x, z]; }
  enter(at?: P) {
    if (this.walking) return; this.anim = null; this.saved.p.copy(this.cam.position); this.saved.t.copy(this.map.target);
    const [x, z] = this.free(...(at ?? [clamp(this.map.target.x, -HALF + 20, HALF - 20), clamp(this.map.target.z, -HALF + 20, HALF - 20)]));
    const d = new THREE.Vector3().subVectors(this.map.target, this.cam.position); this.yaw = Math.atan2(-d.x, -d.z); this.pitch = 0;
    this.walking = true; this.map.enabled = false; this.foot = this.ground(x, z); this.cam.position.set(x, EYE + this.foot, z); this.cam.fov = 56; this.cam.updateProjectionMatrix(); this.lock(); this.onMode();
  }
  leave() {
    if (!this.walking) return; this.walking = false; if (document.pointerLockElement) document.exitPointerLock();
    const p = this.cam.position, off = this.saved.p.clone().sub(this.saved.t); this.map.target.set(p.x, 0, p.z); p.add(off); this.cam.fov = 45; this.cam.updateProjectionMatrix(); this.map.enabled = true; this.map.update(); this.onMode();
  }
  flyTo(x: number, z: number, dist = 95) { if (this.walking) return; const d = this.cam.position.clone().sub(this.map.target).normalize(); d.y = Math.max(d.y, 0.55); d.normalize(); this.anim = { t: 0, p0: this.cam.position.clone(), t0: this.map.target.clone(), t1: new THREE.Vector3(x, 0, z), p1: new THREE.Vector3(x, 0, z).addScaledVector(d, dist) }; }
  update(dt: number) {
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0), f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    if (!this.walking) {
      if (this.anim) { const a = this.anim; a.t = Math.min(1, a.t + dt / 0.9); const e = a.t * a.t * (3 - 2 * a.t); this.cam.position.lerpVectors(a.p0, a.p1, e); this.map.target.lerpVectors(a.t0, a.t1, e); if (a.t >= 1) this.anim = null; }
      if (f || s) { const d = new THREE.Vector3().subVectors(this.map.target, this.cam.position); d.y = 0; d.normalize(); const v = this.cam.position.distanceTo(this.map.target) * 0.9 * dt, mx = (d.x * f - d.z * s) * v, mz = (d.z * f + d.x * s) * v; this.cam.position.x += mx; this.cam.position.z += mz; this.map.target.x += mx; this.map.target.z += mz; }
      if (Math.abs(this.zoom) > 0.0005) { const st = this.zoom * Math.min(1, dt * 13), o = this.cam.position.clone().sub(this.map.target), d = o.length(), n = clamp(d * Math.exp(st), 9, 950); this.zoom = n === 9 || n === 950 ? 0 : this.zoom - st; this.cam.position.copy(this.map.target).addScaledVector(o, n / d); }
      const t = this.map.target, cx = clamp(t.x, -HALF, HALF), cz = clamp(t.z, -HALF, HALF); this.cam.position.x += cx - t.x; this.cam.position.z += cz - t.z; t.set(cx, 0, cz); this.map.update(); return;
    }
    const sp = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 7 : 2.4, l = Math.hypot(f, s) || 1, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), dx = ((-sn * f + cs * s) / l) * sp * dt, dz = ((-cs * f - sn * s) / l) * sp * dt, p = this.cam.position;
    if (f || s) { if (!this.occ.blocked(p.x + dx, p.z, R)) p.x += dx; if (!this.occ.blocked(p.x, p.z + dz, R)) p.z += dz; this.bob += sp * dt * 2.6; }
    p.x = clamp(p.x, -HALF + 4, HALF - 4); p.z = clamp(p.z, -HALF + 4, HALF - 4); this.foot += (this.ground(p.x, p.z) - this.foot) * (1 - Math.exp(-dt * 10)); p.y = EYE + this.foot + Math.sin(this.bob) * 0.025;
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
