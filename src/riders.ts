// People at bus stops: they come, wait, let others off, step in and are gone; later they get off somewhere else.
import { clamp, h } from './rng.ts';
import { HALF, type Occupancy, type P } from './map.ts';
import { PEOPLE } from './figures.ts';
import { rush } from './traffic.ts';
import type { Boarding, Door, Run } from './buses.ts';
import type { Ground } from './ground.ts';
import type { Job, Ped, People } from './people.ts';
import type { Sim } from './sim.ts';
import type { BusStop } from './transit.ts';

interface Visit { stop: number; doors: Door[]; out: Ped[][]; line: Ped[][]; free: number[] }
const MOST = 11, face = (x: number, z: number) => Math.atan2(-z, x);
type Cam = { x: number; z: number; y: number };
export class Riders implements Boarding {
  private sim: Sim; private people: People; private occ: Occupancy; private gr: Ground; private visits = new Map<Run, Visit>(); private want = new Map<number, number>(); private since = new Map<number, number>(); private ways = new Map<number, number[]>(); private n = 0; private hour = 12; private cam: Cam = { x: 0, z: 0, y: 200 }; private waiting = new Map<number, Ped[]>(); private riding: Ped[] = []; private first = true;
  constructor(sim: Sim, people: People, occ: Occupancy, gr: Ground) { this.sim = sim; this.people = people; this.occ = occ; this.gr = gr; }
  /** How many people stand at a stop right now. */
  count(stop: number) { return (this.waiting.get(stop) ?? []).filter((p) => p.job?.k !== 'go').length; }
  private far(x: number, z: number) { return Math.hypot(x - this.cam.x, z - this.cam.z, this.cam.y); }
  /** A straight walk that neither goes through a wall nor over a street. */
  private open(ax: number, az: number, bx: number, bz: number) { const n = Math.ceil(Math.hypot(bx - ax, bz - az)); for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (this.occ.at(x, z) >= 0 || (i < n - 1 && this.gr.road(x, z) >= 0)) return false; } return true; }
  private nodes(s: BusStop): number[] { let l = this.ways.get(s.id); if (!l) { const all = [...this.people.g.pos.entries()].filter(([k, [x, z]]) => k >= 0 && Math.max(Math.abs(x), Math.abs(z)) < HALF - 14 && !!this.people.g.out.get(k)?.length).map(([k, [x, z]]) => ({ k, x, z, d: Math.hypot(x - s.x, z - s.z) })).filter((q) => q.d > 5 && q.d < 75).sort((a, b) => a.d - b.d); l = all.filter((q) => this.open(s.x, s.z, q.x, q.z)).map((q) => q.k); if (!l.length) l = this.along(s, all.map((q) => q.k)); this.ways.set(s.id, l); } return l; }
  /** Where only the street itself leads away: the nearest corner. */
  private along(_s: BusStop, all: number[]) { return all.slice(0, 2); }
  private spot(s: BusStop, i: number): P { const K = Math.max(0.5, this.sim.transit.kerb(s).off - 0.5), k = (i * 5) % MOST, u = -3.6 + k * 0.78 + (h(s.id, i, 3) - 0.5) * 0.4, d = clamp(0.25 + h(s.id, i, 4) * 1.15 + (Math.abs(u) > 2.3 ? -0.3 : 0), -0.2, K); return [s.x + s.tx * u + s.tz * d, s.z + s.tz * u - s.tx * d]; }
  private job(p: Ped, k: Job['k'], stop: number, x: number, z: number, dir: number): Job { return (p.job = { k, stop, slot: p.job?.slot ?? 0, x, z, dir, there: false, t: 0, node: -1, step: null }); }
  private toSlot(p: Ped, s: BusStop, k: 'go' | 'wait') { const [x, z] = this.spot(s, p.job!.slot), r = h(p.salt, this.n), back = r < 0.55 ? -1 : 0.15; this.job(p, k, s.id, x, z, face(s.tx * back + s.tz, s.tz * back - s.tx) + (r - 0.5) * 0.9); }
  /** Someone nobody will miss: a former passenger, or a person far away. */
  private spare(): Ped | null { const r = this.riding.pop(); if (r) return r; const P = this.people.peds; for (let i = 0; i < 60; i++) { const p = P[this.n++ % P.length]; if (p.m < PEOPLE.length && !p.job && !p.still && this.far(p.x, p.z) > 150) return p; } return null; }
  private invite(s: BusStop, mine: Ped[], now: boolean) {
    const used = new Set(mine.map((p) => p.job!.slot)); let slot = 0; while (used.has(slot)) slot++; if (slot >= MOST) return; const close = this.far(s.x, s.z) < 130 && !now; let p: Ped | null = null;
    if (close) { p = this.people.peds.find((q) => q.m < PEOPLE.length && !q.job && !q.still && Math.hypot(q.x - s.x, q.z - s.z) < 32 && h(q.salt, Math.floor(this.n / 40)) < 0.35 && this.open(q.x, q.z, s.x, s.z)) ?? null; if (!p) { const n = this.nodes(s).filter((k) => { const [x, z] = this.people.g.pos.get(k)!; return this.far(x, z) > 24; }), k = n[Math.floor(h(this.n++, 51) * n.length)]; if (k === undefined || !(p = this.spare())) return; [p.x, p.z] = this.people.g.pos.get(k)!; p.y = this.gr.y(p.x, p.z); p.go = 1; } }
    else { p = this.spare(); if (!p) return; }
    this.job(p, 'go', s.id, 0, 0, 0).slot = slot; this.toSlot(p, s, close ? 'go' : 'wait'); if (!close) { p.x = p.job!.x; p.z = p.job!.z; p.dir = p.job!.dir; p.go = 0; p.y = this.gr.y(p.x, p.z); } mine.push(p);
  }
  update(dt: number, hour: number, cam: Cam) {
    this.hour = hour; this.cam = cam; const T = this.sim.transit, S = this.sim.s.bus, awake = 0.12 + 0.88 * rush(hour), alive = new Set(S.stops.map((q) => q.id));
    for (const [id, l] of this.waiting) if (!alive.has(id)) { for (const p of l) this.go(p, id); this.waiting.delete(id); }
    for (const s of S.stops) {
      let rate = 0; for (const l of S.lines) { const f = T.flows.get(l.id); if (f?.n) l.at.forEach((p, i) => { if (p === s.id) rate += f.on[i] ?? 0; }); } rate = (rate / 11 / 3600) * 1.7 * awake * (hour < 4.7 || hour > 23 ? 0 : 1);
      if (!this.waiting.has(s.id)) this.waiting.set(s.id, []); const mine = this.waiting.get(s.id)!; this.since.set(s.id, (this.since.get(s.id) ?? 0) + dt); let w = Math.min(MOST, (this.want.get(s.id) ?? h(s.id, 9) * rate * 110) + rate * dt); if (!rate) w = 0; this.want.set(s.id, w);
      if (mine.length < Math.floor(w) && (this.first || h(this.n++, 3) < dt * 1.6)) do this.invite(s, mine, this.first); while (this.first && mine.length < Math.floor(w) && this.n % 50);
      if (!rate && mine.length) { for (const p of mine) this.go(p, s.id); mine.length = 0; }
      for (const p of mine) if (p.job!.k === 'go' && p.job!.there) p.job!.k = 'wait';
    }
    this.first = false; for (const p of this.people.peds) if (p.job?.k === 'leave' && (p.job.there || p.job.t > 90)) this.people.release(p, p.job.node);
    for (const [run, v] of this.visits) this.serve(run, v, dt); while (this.riding.length > 45) { const p = this.riding.shift()!, k = p.a; [p.x, p.z] = this.people.g.pos.get(k) ?? [p.x, p.z]; if (this.far(p.x, p.z) < 120) { this.riding.unshift(p); break; } this.people.release(p, k); }
  }
  /** Off the stop and back into town. */
  private go(p: Ped, stop: number) { const s = this.sim.transit.stop(stop), l = s ? this.nodes(s) : [], k = l.length ? l[Math.floor(h(p.salt, this.n++, 5) * l.length)] : p.a, [x, z] = this.people.g.pos.get(k)!; this.job(p, 'leave', stop, x, z, p.dir).node = k; }
  arrive(run: Run, stop: number, doors: Door[]) {
    const s = this.sim.transit.stop(stop), mine = this.waiting.get(stop); if (!s || !mine) return; const T = this.sim.transit, l = T.line(run.line), f = l && T.flows.get(l.id), i = l ? l.at.indexOf(stop) : -1, gap = Math.min(260, this.since.get(stop) ?? 60); this.since.set(stop, 0); if (!f || i < 0) return;
    const V: Visit = { stop, doors, out: doors.map(() => []), line: doors.map(() => []), free: doors.map(() => 0.9) }; // seconds until each doorway is free
    const off = Math.min(9, Math.round(((f.off[i] ?? 0) / 11 / 3600) * 1.7 * gap * (0.12 + 0.88 * rush(this.hour)) * 0.8 + h(this.n++, 8) * 0.9)); for (let k = 0; k < off; k++) { const p = this.spare(); if (!p) break; this.job(p, 'ride', stop, 0, 0, 0); V.out[Math.floor(h(this.n++, 6) * doors.length)].push(p); }
    const room = f.full > 0.95 ? Math.ceil(mine.length / (f.full + 0.35)) : MOST; mine.filter((p) => p.job!.k === 'wait' || Math.hypot(p.x - s.x, p.z - s.z) < 7).slice(0, room).forEach((p) => { let best = 0, bd = Infinity; doors.forEach((d, k) => { const c = Math.hypot(d.ox - p.x, d.oz - p.z) + V.line[k].length * 1.7 + V.out[k].length * 0.8; if (c < bd) { bd = c; best = k; } }); V.line[best].push(p); });
    V.line.forEach((q, k) => q.forEach((p, j) => this.queue(p, stop, doors[k], j))); this.visits.set(run, V);
  }
  /** Beside the doorway, so that others can get off first. */
  private queue(p: Ped, stop: number, d: Door, j: number) { const side = p.salt % 2 ? 1 : -1, u = j === 0 ? 0.55 * side : (0.75 + j * 0.42) * side, o = 0.15 + j * 0.3, x = d.ox + d.nx * o - d.nz * u, z = d.oz + d.nz * o + d.nx * u; this.job(p, 'queue', stop, x, z, face(d.ix - x, d.iz - z)); }
  private serve(run: Run, V: Visit, dt: number) {
    if (run.open < 0.75) return; const step = (d: Door) => ({ x: d.ox - d.nx * 0.55, z: d.oz - d.nz * 0.55, nx: d.nx, nz: d.nz, y: d.floor });
    V.doors.forEach((d, k) => {
      V.free[k] -= dt; const out = V.out[k], line = V.line[k];
      if (V.free[k] <= 0) {
        if (out.length) { const p = out.pop()!; const u = (h(p.salt, 7) - 0.5) * 1.5, j = this.job(p, 'out', V.stop, d.ox + d.nx * 1.1 - d.nz * u, d.oz + d.nz * 1.1 + d.nx * u, face(d.nx, d.nz)); p.x = d.ix; p.z = d.iz; p.y = d.floor; p.dir = j.dir; p.go = 0.6; j.step = step(d); V.free[k] = out.length ? 0.85 : 1.5; }
        else { const p = line.find((q) => q.job!.k === 'queue' && (q.job!.there || q.job!.t > 3.5) && Math.hypot(q.x - d.ox, q.z - d.oz) < 2.6); if (p) { this.job(p, 'in', V.stop, d.ox + d.nx * 0.05, d.oz + d.nz * 0.05, 0); V.free[k] = 0.95; line.filter((q) => q !== p && q.job!.k === 'queue').forEach((q, j) => this.queue(q, V.stop, d, j)); } }
      }
      for (const p of [...line]) if (p.job!.k === 'in') { const j = p.job!; if (!j.step) { if (Math.hypot(j.x - p.x, j.z - p.z) < 0.3) { j.x = d.ix; j.z = d.iz; j.step = step(d); } } else if (Math.hypot(d.ix - p.x, d.iz - p.z) < 0.25) this.aboard(p, V, line); }
    });
    for (const p of this.people.peds) if (p.job?.k === 'out' && p.job.stop === V.stop && (p.job.there || Math.hypot(p.job.x - p.x, p.job.z - p.z) < 0.3)) this.go(p, V.stop);
  }
  private aboard(p: Ped, V: Visit, line: Ped[]) { line.splice(line.indexOf(p), 1); this.job(p, 'ride', V.stop, 0, 0, 0); this.riding.push(p); const w = this.waiting.get(V.stop), i = w?.indexOf(p) ?? -1; if (w && i >= 0) { w.splice(i, 1); this.want.set(V.stop, Math.max(0, (this.want.get(V.stop) ?? 1) - 1)); } }
  busy(run: Run) { const V = this.visits.get(run); return !!V && (V.out.some((q) => q.length) || V.line.some((q) => q.length)); }
  /** Doors close: whoever is on the step gets in, the rest wait for the next one. */
  leave(run: Run) { const V = this.visits.get(run); if (!V) return; this.visits.delete(run); const s = this.sim.transit.stop(V.stop); V.out.flat().forEach((p) => this.riding.push(p)); for (const l of V.line) for (const p of [...l]) if (p.job!.k === 'in' && p.job!.step) this.aboard(p, V, l); else if (s) this.toSlot(p, s, 'wait'); else this.go(p, V.stop); for (const p of this.people.peds) if (p.job?.k === 'out' && p.job.stop === V.stop) this.go(p, V.stop); }
}
