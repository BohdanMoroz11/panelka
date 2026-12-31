// What stands and is painted at junctions and crossings: lights, signs, stop lines, zebras. Rebuilt whenever something changes.
import * as THREE from 'three';
import { Builder, Frame, rgb } from './builder.ts';
import { HALF, type CityMap, type Occupancy } from './map.ts';
import { ramps } from './levels.ts';
import { PAINT, ZEBRA, type Strip } from './ground.ts';
import type { Sim } from './sim.ts';
import type { Surface } from './surface.ts';
import type { Traffic } from './traffic.ts';

const POLE = rgb('#8d9290'), DARK = rgb('#23262a'), YEL = rgb('#f0b91c'), WHT = rgb('#eceae2'), RED = rgb('#c22f27'), BLUE = rgb('#2360a5'), ORG = rgb('#e8622a'), BACK = rgb('#9a9d9b');
const LAMP = { r: ['#ff2a1c', '#3a0d0a'], a: ['#ffb01e', '#3a2a08'], g: ['#2dff7a', '#08301a'] } as const;
export class Street {
  root = new THREE.Group(); private solid: THREE.Mesh; private wedges: THREE.Mesh; private lamps: THREE.InstancedMesh; private heads: { j: number; g: 0 | 1 }[] = []; private shown: string[] = []; private key = '';
  private map: CityMap; private sim: Sim; private sf: Surface; private occ: Occupancy; private paint: (s: Strip[]) => void; private parked: THREE.Object3D;
  constructor(map: CityMap, sim: Sim, sf: Surface, occ: Occupancy, mat: THREE.Material, paint: (s: Strip[]) => void, parked: THREE.Object3D) {
    this.map = map; this.sim = sim; this.sf = sf; this.occ = occ; this.paint = paint; this.parked = parked; const mesh = () => { const m = new THREE.Mesh(new THREE.BufferGeometry(), mat); m.castShadow = m.receiveShadow = true; this.root.add(m); return m; }; this.solid = mesh(); this.wedges = mesh(); this.wedges.castShadow = false;
    this.lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.105, 12), new THREE.MeshBasicMaterial({ toneMapped: false }), 1500); this.lamps.frustumCulled = false; this.lamps.count = 0; this.root.add(this.lamps);
  }
  /** Returns true when something was rebuilt. */
  update(traffic: Traffic): boolean {
    const s = this.sim.s, key = s.bus.stops.map((q) => q.id).join() + s.jn.map((q) => `${q.c}${q.main}${q.t > 0 ? 'w' : ''}`).join('') + s.cross.map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}${c.t > 0 ? 'w' : ''}`).join(); let fresh = false; if (key !== this.key) { this.key = key; this.build(); fresh = true; }
    const col = new THREE.Color(); let any = false; this.heads.forEach((p, i) => { const v = traffic.light(p.j, p.g); if (this.shown[i] === v) return; this.shown[i] = v; any = true; (['r', 'a', 'g'] as const).forEach((k, n) => this.lamps.setColorAt(i * 3 + n, col.set(LAMP[k][v === k ? 0 : 1]))); }); if (any) this.lamps.instanceColor!.needsUpdate = true; return fresh;
  }
  private build() {
    const { map, sim } = this, net = sim.net, b = new Builder(), strips: Strip[] = [], m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(); let n = 0; b.dirt = 0.15; this.heads = []; this.shown = [];
    const inMap = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < HALF - 2;
    /** A spot beside the street, seen by a driver heading (dx,dz); moved a little if a wall or a road is in the way. */
    const side = (x: number, z: number, dx: number, dz: number, off: number): Frame | null => { for (const back of [0, 1.5, 3, -1.5, 5]) for (const o of [0, 0.5, 1]) { const q = off + Math.sign(off) * o, X = x - dx * back - dz * q, Z = z - dz * back + dx * q; if (inMap(X, Z) && !this.occ.near(X, Z, 0.35) && this.sf.y(X, Z) === 0) return new Frame(X, Z, dz, -dx); } return null; };
    const post = (f: Frame, h: number, r = 0.035) => b.rod([f.x, 0, f.z], [f.x, h, f.z], r, r, POLE, 7);
    const diamond = (f: Frame, y: number) => { const q = (r: number, d: number, c: typeof YEL) => b.quad(f.at(0, y - r, d), f.at(-r, y, d), f.at(0, y + r, d), f.at(r, y, d), c); q(0.46, 0.05, WHT); q(0.34, 0.056, YEL); b.quad(f.at(r0, y, 0.044), f.at(0, y + r0, 0.044), f.at(-r0, y, 0.044), f.at(0, y - r0, 0.044), BACK); }, r0 = 0.46;
    const yieldSign = (f: Frame, y: number) => { const t = (r: number, d: number, c: typeof YEL) => b.tri(f.at(0, y - r, d), f.at(-r * 0.95, y + r * 0.65, d), f.at(r * 0.95, y + r * 0.65, d), c); t(0.52, 0.05, RED); t(0.31, 0.056, WHT); b.tri(f.at(0.49, y + 0.34, 0.044), f.at(-0.49, y + 0.34, 0.044), f.at(0, y - 0.52, 0.044), BACK); };
    const walkSign = (f: Frame, y: number) => { for (const s of [1, -1]) { const d = 0.045 * s, q = (w: number, e: number, c: typeof YEL) => b.quad(f.at(w * s, y - w, d + e * s), f.at(-w * s, y - w, d + e * s), f.at(-w * s, y + w, d + e * s), f.at(w * s, y + w, d + e * s), c); q(0.33, 0, BLUE); b.tri(f.at(0.24 * s, y - 0.2, d + 0.006 * s), f.at(-0.24 * s, y - 0.2, d + 0.006 * s), f.at(0, y + 0.23, d + 0.006 * s), WHT); b.fbox(f, -0.03, 0.03, y - 0.13, y + 0.06, Math.min(d + 0.007 * s, d + 0.012 * s), Math.max(d + 0.007 * s, d + 0.012 * s), DARK); } };
    const head = (f: Frame, u: number, y: number, j: number, g: 0 | 1) => { b.fbox(f, u - 0.17, u + 0.17, y, y + 0.98, -0.06, 0.14, DARK); this.heads.push({ j, g }); for (let k = 0; k < 3; k++) { const p = f.at(u, y + 0.82 - k * 0.32, 0.147); b.fbox(f, u - 0.13, u + 0.13, y + 0.94 - k * 0.32, y + 0.96 - k * 0.32, 0.14, 0.3, DARK); X.set(-f.tx, 0, -f.tz); Z.set(f.tz, 0, -f.tx); if (n < 1500) this.lamps.setMatrixAt(n++, m4.makeBasis(X, Y, Z).setPosition(...p)); } };
    const works = (f: Frame) => { b.fbox(f, -0.7, 0.7, 0.72, 0.98, -0.02, 0.02, WHT); for (const u of [-0.55, -0.1, 0.35]) b.fbox(f, u, u + 0.22, 0.73, 0.97, -0.03, 0.03, ORG); for (const u of [-0.6, 0.55]) b.fbox(f, u, u + 0.05, 0, 0.98, -0.15, 0.15, DARK); b.box(f.x + f.tx * 1.1, 0, f.z + f.tz * 1.1, 0.8, 0.35, 0.6, rgb('#6b5a48')); };
    net.junctions.forEach((J, j) => { const q = sim.s.jn[j]; if (J.in.length < 2) return; for (const k of J.in) { const e = net.edges[k], r = map.roads[e.road], [x, z, dx, dz] = net.along(e, e.len - e.back), right = r.w / 2 + 0.75; if (!inMap(x, z)) continue; if (e.c === 1 && q.c !== 2) continue;
      const f = side(x, z, dx, dz, right); if (f && q.t > 0) works(f); const two = !r.ow, a = two ? 0.15 : -r.w / 2 + 0.2, z1 = r.w / 2 - 0.25;
      if (q.c === 2) { if (f) { post(f, 3.4, 0.055); head(f, 0, 2.35, j, e.g); if (e.lanes >= 2 && r.ow) { const L = side(x, z, dx, dz, -right); if (L) { post(L, 3.4, 0.055); head(L, 0, 2.35, j, e.g); } } } if (e.c > 1) strips.push([x - dz * a, z + dx * a, x - dz * z1, z + dx * z1, 0.32, PAINT(e.road), 0.8]); }
      else if (q.c === 1) { const main = e.g === q.main, s = side(x - dx * (main ? 5 : 1.5), z - dz * (main ? 5 : 1.5), dx, dz, right); if (s) { post(s, 2.75); if (main) diamond(s, 2.3); else yieldSign(s, 2.25); } if (!main && e.c > 1) for (let d = a; d + 0.4 < z1; d += 0.75) strips.push([x - dz * d, z + dx * d, x - dz * (d + 0.45), z + dx * (d + 0.45), 0.35, PAINT(e.road), 0.8]); } } });
    this.lamps.count = n; this.lamps.instanceMatrix.needsUpdate = true;
    for (const [ci, c] of sim.s.cross.entries()) { const f = new Frame(c.x, c.z, c.tx, c.tz), lit = net.lightsAt(c, sim.s.jn) >= 0; if (!inMap(c.x, c.z)) continue;
      for (const s of [1, -1]) { const p = side(c.x + c.tx * 2.3 * s, c.z + c.tz * 2.3 * s, c.tx * s, c.tz * s, c.w / 2 + 0.7); if (!p) continue; if (c.t > 0) works(p); else if (!lit) { post(p, 2.7); walkSign(p, 2.3); } }
      const reach = (s: number) => { let o = c.w / 2 - 0.4; while (o < c.w / 2 + 2) { const [x, , z] = f.at(0, 0, o * s); if (this.sf.y(x, z) === 0) break; o += 0.2; } return o - 0.2; }; // to the kerb, also where a corner widens the street
      if (!c.t) for (let o = -reach(-1) + 0.25, e = reach(1) - 0.2; o < e; o += 1) { const [x, , z] = f.at(0, 0, o); strips.push([x - c.tx * 1.6, z - c.tz * 1.6, x + c.tx * 1.6, z + c.tz * 1.6, 0.5, ZEBRA(ci), 0]); } }
    const set = (m: THREE.Mesh, g: THREE.BufferGeometry) => { m.geometry.dispose(); m.geometry = g; }; set(this.solid, b.geometry()); const live = sim.s.cross.filter((c) => !c.t); set(this.wedges, ramps(map, this.sf, live).geometry()); this.paint(strips); this.clear();
  }
  /** Nobody may park on a crossing or where buses pull in. */
  private clear() { const T = this.sim.transit, bus = this.sim.s.bus.stops.map((q) => ({ q, k: T.kerb(q) })); const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (const im of this.parked.children as THREE.InstancedMesh[]) { const items = im.userData.items as [number, number, number][] | undefined; items?.forEach(([x, z, r], i) => { if (!this.sim.s.cross.some((c) => { const a = x - c.x, d = z - c.z; return Math.abs(a * c.tx + d * c.tz) < 4.6 && Math.abs(a * c.tz - d * c.tx) < c.w / 2 + 1.4; }) && !bus.some(({ q, k }) => { const a = x - k.x, d = z - k.z, f = a * q.tx + d * q.tz, o = -a * q.tz + d * q.tx; return f > -28 && f < 22 && o > 0 && o < k.w / 2 + 1.6; })) return; im.setMatrixAt(i, zero); im.instanceMatrix.needsUpdate = true; this.occ.addSolid(x, z, 2.1, 0.9, r, 0); }); } }
}
