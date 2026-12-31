// The buses you see: riding out of the depot, stopping, opening doors, going round, coming home at night.
import * as THREE from 'three';
import { clamp } from './rng.ts';
import { HALF, type CityMap } from './map.ts';
import { KERB } from './surface.ts';
import { contactShadows } from './levels.ts';
import { Graph, rush, Vehicle, type Halt, type Traffic } from './traffic.ts';
import { BUSES, bellows, busMaterial, busSection, doorsOf } from './busmodels.ts';
import { MODELS, type Bus, type Leg } from './transit.ts';
import type { Sim } from './sim.ts';

type State = 'bay' | 'run' | 'away' | 'home';
/** A door in the world: a spot on the pavement in front of it, one inside, and how high the floor is. */
export interface Door { ox: number; oz: number; ix: number; iz: number; nx: number; nz: number; floor: number }
export interface Run { id: number; m: number; v: Vehicle; state: State; line: number; /** Place on the line that comes next, and the last one it was sent to. */ next: number; bay: number; t: number; open: number; load: number; dwell: number; sig: string; leaving: boolean; wear: number; no: number; hold: number }
/** What happens at the doors; the pedestrians answer to it. */
export interface Boarding { arrive(run: Run, stop: number, doors: Door[]): void; /** True while someone still gets on or off. */ busy(run: Run): boolean; leave(run: Run): void }
const OPEN = 5, SHUT = 22.6, BELLOWS = 9, NEAR = 70, NOSE = 5;

export class Fleet {
  root = new THREE.Group(); runs = new Map<number, Run>(); private g: Graph; private sim: Sim; private traffic: Traffic; private first = true; private hour = 12;
  private near: THREE.InstancedMesh[][]; private far: THREE.InstancedMesh[][]; private fold: THREE.InstancedMesh[]; private under: THREE.InstancedMesh;
  constructor(map: CityMap, sim: Sim, traffic: Traffic) {
    this.sim = sim; this.traffic = traffic; this.g = Graph.build(map.roads); const mat = busMaterial(), max = sim.transit.bays.length + 4;
    const im = (g: THREE.BufferGeometry, n: number) => { for (const [k, w] of [['aDrive', 2], ['aBus', 4]] as const) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * w), w); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.root.add(m); return m; };
    this.near = BUSES.map((B, m) => B.sections.map((_, i) => im(busSection(m, i), max))); this.far = BUSES.map((B, m) => B.sections.map((_, i) => im(busSection(m, i, true), max))); this.fold = [true, false].map((o) => im(bellows(o), max * BELLOWS)); this.under = contactShadows(max * 2); this.under.count = 0; this.root.add(this.under);
  }
  private get tr() { return this.sim.transit; }
  private serves(line: number) { const f = this.tr.flows.get(line); return !!f?.ok && f.n > 0; }
  private halt(place: number): Halt | null {
    const s = this.tr.stop(place); if (!s) return null; const l = this.tr.links[this.tr.byKey.get(s.a + '>' + s.b)!], u = Math.min(s.u + NOSE, l.len - 0.5), k = this.tr.kerb(s); return { place, a: s.a, b: s.b, u, d: 0, sx: 0, sz: 0, at: 0, set: false, x: k.x + s.tx * (u - s.u), z: k.z + s.tz * (u - s.u), tx: s.tx, tz: s.tz, kerb: k };
  }
  private bayHalt(i: number): Halt { const b = this.tr.bays[i], l = this.tr.links[b.k], [x, z] = this.g.pos.get(l.a)!; return { place: -99, a: l.a, b: l.b, u: b.u, d: 0, sx: 0, sz: 0, at: 0, set: false, x: x + l.dx * b.u, z: z + l.dz * b.u, tx: l.dx, tz: l.dz, kerb: null }; }
  private freeBay(): number { const used = new Set([...this.runs.values()].map((r) => r.bay)), n = this.tr.bays.findIndex((_, i) => !used.has(i)); return n; }
  /** The way from wherever its route ends now to a place on the line, or to its bay. */
  private lead(v: Vehicle, to: number | 'bay', bay: number): { leg: Leg; halt: Halt | null } | null {
    const T = this.tr, all = [...v.nodes, ...v.plan], k = T.byKey.get(all.at(-2) + '>' + all.at(-1)); if (k === undefined) return null; const halt = to === 'bay' ? this.bayHalt(bay) : to >= 0 ? this.halt(to) : null; if (to !== 'bay' && to >= 0 && !halt) return null;
    const leg = T.search([k], T.links[k].len, halt ? T.byKey.get(halt.a + '>' + halt.b)! : -1, halt ? halt.u : 0, halt ? -1 : T.exits[-1 - (to as number)].out); return leg && { leg, halt };
  }
  private more(r: Run) {
    const v = r.v; if (r.leaving || (r.state === 'home' && (v.due.length || v.halts.some((q) => q.place === -99)))) return; const l = this.tr.line(r.line);
    if (r.state === 'run' && (!l || !this.serves(r.line) || !this.duty(r))) r.state = 'home'; const to = r.state === 'home' ? 'bay' as const : l!.at[r.next % l!.at.length], w = this.lead(v, to, r.bay); if (!w) { r.leaving = true; return; }
    v.plan.push(...w.leg.nodes.slice(2)); if (w.halt) v.due.push(w.halt); else r.leaving = true; if (to !== 'bay' && to >= 0) r.next = (r.next + 1) % l!.at.length;
  }
  /** On the road from early morning until late evening, not all at the same minute. */
  private duty(r: Run) { const e = (r.id % 5) * 0.22; return this.hour > OPEN + e && this.hour < SHUT + e * 0.8; }
  private park(r: Run) { const b = this.tr.bays[r.bay], l = b && this.tr.links[b.k]; r.state = 'bay'; r.t = 2; r.open = r.load = 0; r.leaving = false; r.v.refill = null; r.v.due = []; if (!l) return; r.v.start(l.a, [l.b]); r.v.s = b.u; r.v.v = 0; r.v.steer = 0; r.v.place(); r.v.alive = false; }
  /** Sends it off along `nodes`; `s` puts its nose that far along the first piece. */
  private send(r: Run, nodes: number[], s: number) { const v = r.v; r.leaving = false; r.open = 0; r.dwell = 0; v.refill = () => this.more(r); v.start(nodes[0], nodes.slice(1)); if (!v.alive) return; if (!s) while (s < 400) { while (v.pts.at(-1)!.d < s + 4 && v.extend()); const [x, z] = v.at(s); if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 3) break; s += 2; } /* streets reach far beyond the edge */ v.s = s; while (v.pts.at(-1)!.d < s + 42 && v.extend()); for (const g of v.gates) if (g.d < s) g.in = true; v.v = s ? 0 : 5; v.odo = 0; v.place(); }
  private clear(x: number, z: number, r: number, me: Vehicle, all = true) { return !this.traffic.cars.some((c) => c !== me && c.alive && (all || c.mode === 'bus') && (Math.hypot(c.x - x, c.z - z) < r || (c.len > 10 && Math.hypot(...((q) => [q[0] - x, q[1] - z] as const)(c.at(c.s - c.len))) < r))); }
  private setOff(r: Run) {
    const b = this.tr.bays[r.bay], ahead = [...this.runs.values()].filter((o) => o !== r && o.state === 'bay' && this.tr.bays[o.bay]?.lane === b.lane && this.tr.bays[o.bay].u > b.u).sort((p, q) => this.tr.bays[q.bay].u - this.tr.bays[p.bay].u)[0]; if (ahead && ahead.line >= 0 && this.serves(ahead.line) && this.duty(ahead)) return; /* it leaves first */ if (ahead) { const k = r.bay; r.bay = ahead.bay; ahead.bay = k; this.park(ahead); this.park(r); return; }
    const l = this.tr.links[this.tr.bays[r.bay].k], [x, z] = this.g.pos.get(l.b)!; if (!this.clear(x, z, 24, r.v, false)) return; /* cars behind the fence do not matter */ const mates = [...this.runs.values()].filter((o) => o.line === r.line).sort((p, q) => p.id - q.id), at = this.tr.line(r.line)!.at; r.next = Math.floor((mates.indexOf(r) * at.length) / mates.length); r.state = 'run'; this.send(r, [l.a, l.b], this.tr.bays[r.bay].u);
  }
  /** Share of the round it has done, to keep buses of a line apart. */
  private phase(r: Run) { const n = this.tr.line(r.line)?.at.length ?? 1; return (r.next % n) / n; }
  private crowdAhead(r: Run) { const mates = [...this.runs.values()].filter((o) => o !== r && o.line === r.line && (o.state === 'run' || o.state === 'away')), me = this.phase(r); return mates.some((o) => { const d = (this.phase(o) - me + 1) % 1; return d < 0.5 / (mates.length + 1) && (d > 0 || o.dwell > 0 || Math.hypot(o.v.x - r.v.x, o.v.z - r.v.z) < 160); }); }
  private sync() {
    const S = this.sim.s.bus, here = new Set<number>(); for (const b of S.buses) if (b.t <= 0) { here.add(b.id); if (!this.runs.has(b.id)) this.add(b); }
    for (const [id, r] of this.runs) if (!here.has(id)) { r.v.alive = false; this.traffic.cars.splice(this.traffic.cars.indexOf(r.v), 1); this.runs.delete(id); }
    for (const b of S.buses) { const r = this.runs.get(b.id); if (!r) continue; r.wear = 1 - b.k; const l = this.tr.line(b.line), sig = l ? l.id + ':' + l.at.join() : ''; r.no = l ? l.no + (MODELS[b.m].old ? 0 : 100) : r.state === 'bay' ? (MODELS[b.m].old ? 0 : 100) : r.no; if (sig === r.sig) continue; r.sig = sig; r.line = b.line; if (r.state === 'bay' || r.state === 'away') { r.next = 0; continue; } // changed under way: forget the old route and head for the nearest place of the new one
      const v = r.v; v.plan = []; v.due = []; v.halts = v.halts.filter((q) => q.at > 0); r.leaving = false; r.state = l ? 'run' : 'home'; if (l) { let bd = Infinity; l.at.forEach((p, i) => { const s = this.tr.stop(p); if (!s) return; const d = Math.hypot(s.x - v.x, s.z - v.z); if (d < bd) { bd = d; r.next = i; } }); } }
  }
  private add(b: Bus) { const B = BUSES[b.m], v = new Vehicle('bus', this.g, B.len, MODELS[b.m].old ? 9 : 10.5, b.id * 6); v.axles = [B.a1, B.a2]; v.way = this.traffic.way; const r: Run = { id: b.id, m: b.m, v, state: 'bay', line: -1, next: 0, bay: this.freeBay(), t: 2, open: 0, load: 0, dwell: 0, sig: '', leaving: false, wear: 1 - b.k, no: 0, hold: 0 }; this.runs.set(b.id, r); this.traffic.cars.push(v); this.park(r); }
  /** At the start of a game the buses are already out, spread along their lines. */
  private spread() { for (const l of this.sim.s.bus.lines) { if (!this.serves(l.id)) continue; const mine = [...this.runs.values()].filter((r) => r.line === l.id), stops = l.at.map((p, i) => ({ p, i })).filter((q) => q.p >= 0); mine.forEach((r, k) => { if (!this.duty(r)) return; const { p, i } = stops[Math.floor((k * stops.length) / mine.length)], h = this.halt(p)!; r.next = (i + 1) % l.at.length; r.state = 'run'; r.v.due = [h]; this.send(r, [h.a, h.b], Math.max(0, h.u - 30)); r.load = this.share(r); }); } }
  /** How full it is after its last stop, at this hour. */
  private share(r: Run) { const f = this.tr.flows.get(r.line), n = this.tr.line(r.line)?.at.length ?? 1; if (!f?.gap) return 0; return clamp(((f.load[(r.next + n - 1) % n] ?? 0) * 0.16 * (0.35 + 0.65 * rush(this.hour))) / ((60 / f.gap) * f.cap)); }
  doors(r: Run): Door[] { const B = BUSES[r.m], P = this.pose(r); return doorsOf(r.m).map(({ s, x }) => { const [X, Z, dx, dz] = P[s], nx = -dz, nz = dx, cx = X + dx * x, cz = Z + dz * x; return { ox: cx + nx * (B.w + 0.55), oz: cz + nz * (B.w + 0.55), ix: cx + nx * (B.w - 1.0), iz: cz + nz * (B.w - 1.0), nx, nz, floor: B.floor - KERB }; }); }
  /** Where each stiff part is: x, z and heading. The rear part hangs on the joint and follows its own wheels. */
  private pose(r: Run): [number, number, number, number][] { const v = r.v, B = BUSES[r.m], out: [number, number, number, number][] = [[v.x, v.z, v.dx, v.dz]]; if (B.joint) { const k = B.joint - (B.a1 + B.a2) / 2, jx = v.x - v.dx * k, jz = v.z - v.dz * k, [ax, az] = v.spot(v.s - B.a3), l = Math.hypot(jx - ax, jz - az) || 1; out.push([jx, jz, (jx - ax) / l, (jz - az) / l]); } return out; }
  update(dt: number, hour: number, eye: { x: number; z: number; y: number }, people: Boarding) {
    this.hour = hour; this.sync(); if (this.first) { this.first = false; this.spread(); }
    for (const r of this.runs.values()) {
      const v = r.v; r.t -= dt;
      if (r.state === 'bay') { if (r.bay < 0) r.bay = this.freeBay(); if (r.t <= 0 && r.bay >= 0 && r.line >= 0 && this.serves(r.line) && this.duty(r)) { r.t = 3; this.setOff(r); } continue; }
      if (r.state === 'away') { if (r.t > 0) continue; const l = this.tr.line(r.line), k = l ? l.at.findIndex((p, i) => p < 0 && (i + 1) % l.at.length === r.next % l.at.length) : -1, E = this.tr.exits[k >= 0 ? -1 - l!.at[k] : 0]; if (l && this.duty(r) && r.hold < 45 && this.crowdAhead(r)) { r.t = 3; r.hold += 3; continue; } const [x, z] = this.g.pos.get(E.in)!; if (!this.clear(x, z, 22, v)) { r.t = 1; continue; }
        r.hold = 0; r.state = l && this.serves(r.line) ? 'run' : 'home'; const to = l ? l.at[r.next % l.at.length] : 0; if (r.state === 'run' && to < 0) { const w = this.tr.leg(-1 - (k >= 0 ? -1 - l!.at[k] : 0), to); if (!w) { this.park(r); continue; } v.due = []; this.send(r, w.nodes, 0); r.leaving = true; if (!v.alive) this.park(r); continue; } // straight through
        const h = r.state === 'run' && l!.at[r.next % l!.at.length] >= 0 ? this.halt(l!.at[r.next % l!.at.length]) : r.state === 'run' ? null : this.bayHalt(r.bay), leg = h && this.tr.search(this.tr.from.get(E.in) ?? [], 0, this.tr.byKey.get(h.a + '>' + h.b)!, h.u, -1); if (!h || !leg) { this.park(r); continue; } v.due = [h]; if (r.state === 'run') r.next = (r.next + 1) % l!.at.length; this.send(r, leg.nodes, 0); if (!v.alive) this.park(r); continue; }
      if (!v.alive) { // left the map, or was caught in a jam that dissolved
        const l = this.tr.line(r.line); if (r.leaving && l && r.state === 'run') { r.state = 'away'; r.t = 16; r.next = (r.next + 1) % l.at.length; r.load = this.share(r); } else this.park(r); r.leaving = false; continue; }
      while (v.halts.length && v.halts[0].at === 2 && v.halts[0].d < v.s - v.len - 26) v.halts.shift();
      const q = v.halts.find((o) => o.at === 1); if (!q) { r.open = Math.max(0, r.open - dt); continue; } v.wait = 0.2; if (q.place === -99) { this.park(r); continue; }
      if (!r.dwell) people.arrive(r, q.place, this.doors(r)); r.dwell += dt; const done = r.dwell > 5 && (!people.busy(r) || r.dwell > 25); if (!done && r.open < 1 && r.hold === 0) r.open = Math.min(1, r.open + dt * 1.1); else if (done || r.hold) { if (!r.hold) { r.hold = 1; people.leave(r); r.load = this.share(r); } r.open = Math.max(0, r.open - dt * 0.9); if (r.open === 0) { q.at = 2; v.wait = 0; r.dwell = r.hold = 0; } }
    }
    void eye;
  }
  draw(eye: { x: number; z: number; y: number }) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), size = new THREE.Vector3(), all = [...this.near.flat(), ...this.far.flat(), ...this.fold]; for (const m of all) m.count = 0; let ub = 0;
    const put = (im: THREE.InstancedMesh, x: number, z: number, dx: number, dz: number, r: Run) => { const i = im.count++; im.setMatrixAt(i, m4.compose(p.set(x, -KERB, z), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), one)); (im.geometry.getAttribute('aDrive') as THREE.InstancedBufferAttribute).setXY(i, r.v.odo, r.v.steer); (im.geometry.getAttribute('aBus') as THREE.InstancedBufferAttribute).setXYZW(i, r.open * r.open * (3 - 2 * r.open), r.load, r.wear, r.no); };
    for (const r of this.runs.values()) { if (r.state === 'away' || r.bay < 0) continue; const B = BUSES[r.m], P = this.pose(r), inside = P.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < HALF - 4), close = Math.hypot(r.v.x - eye.x, r.v.z - eye.z, eye.y) < NEAR;
      P.forEach(([x, z, dx, dz], i) => { if (!inside[i]) return; put((close ? this.near : this.far)[r.m][i], x, z, dx, dz, r); const S = B.sections[i], mid = (S.f + S.r) / 2; this.under.setMatrixAt(ub++, m4.compose(p.set(x + dx * mid, -KERB + 0.02, z + dz * mid), q.setFromAxisAngle(up, Math.atan2(-dz, dx)), size.set(S.f - S.r + 0.8, 1, 3.2))); });
      if (P[1] && inside[0] && inside[1]) { const [jx, jz, bx, bz] = P[1], a0 = Math.atan2(-r.v.dz, r.v.dx), a1 = Math.atan2(-bz, bx), bend = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)); for (let i = 0; i < BELLOWS; i++) { const t = (i + 0.5) / BELLOWS, a = a0 + bend * t, o = 0.55 - t * 1.1, dx = Math.cos(a), dz = -Math.sin(a); put(this.fold[B.old ? 0 : 1], jx + dx * o, jz + dz * o, dx, dz, r); } } }
    for (const m of all) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute('aDrive').needsUpdate = m.geometry.getAttribute('aBus').needsUpdate = true; } this.under.count = ub; this.under.instanceMatrix.needsUpdate = true;
  }
}
