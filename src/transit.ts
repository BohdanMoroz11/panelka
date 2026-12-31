// Buses as numbers: stops, lines, the fleet, who rides and what it costs. No rendering, no randomness.
import { clamp, h } from './rng.ts';
import { HALF, type CityMap, type P } from './map.ts';
import { DAY, type Net } from './net.ts';

export interface Model { name: string; text: string; old: boolean; long: boolean; cap: number; /** Price, and euro a year on the road. */ price: number; run: number; /** Best state a workshop can keep it in. */ top: number }
export const MODELS: Model[] = [
  { name: 'Ikarus 260', text: 'Old, short', old: true, long: false, cap: 85, price: 18000, run: 41000, top: 0.72 },
  { name: 'Ikarus 280', text: 'Old, articulated', old: true, long: true, cap: 145, price: 26000, run: 54000, top: 0.72 },
  { name: 'Yutong 12', text: 'New, short', old: false, long: false, cap: 90, price: 150000, run: 37000, top: 1 },
  { name: 'MAN Lion\'s City G', text: 'New, articulated', old: false, long: true, cap: 150, price: 240000, run: 48000, top: 1 },
];
export const SHELTER = ['Just a sign', 'Old shelter', 'New shelter'] as const;
/** A stop on the pavement; (tx,tz) is the way buses drive past it, `a`>`b` the piece of street, `u` metres along it. */
export interface BusStop { id: number; x: number; z: number; tx: number; tz: number; r: number; a: number; b: number; u: number; /** 0 only a sign, 1 old shelter, 2 new shelter. */ k: 0 | 1 | 2; c: number; /** Days of work left until it is `next`. */ t: number; next: 0 | 1 | 2 }
/** Places in order; the bus goes round and round. A negative number is a way out of the district: -1 - exit. */
export interface Line { id: number; no: number; color: string; at: number[] }
export interface Bus { id: number; m: number; k: number; line: number; /** Days until it is delivered. */ t: number }
export interface TransitSave { stops: BusStop[]; lines: Line[]; buses: Bus[]; nid: number; /** Index into PRICES. */ price: number }
/** Where the big streets leave the district. `out` and `in` are street nodes. */
export interface Exit { x: number; z: number; out: number; in: number; name: string; side: string; w: number }
interface Link { a: number; b: number; r: number; len: number; c: number; dx: number; dz: number }
export interface Leg { nodes: number[]; len: number; time: number }
export interface Flow { ok: boolean; bad: string; legs: Leg[]; len: number; /** Minutes for one round, and between two buses. */ cycle: number; gap: number; n: number; cap: number; /** People a day, and per place: getting on, getting off, on board afterwards. */ riders: number; on: number[]; off: number[]; load: number[]; /** Fullest stretch at rush hour, share of capacity. */ full: number; cost: number; fares: number; through: number }

export const COLORS = ['#d5402b', '#2f6fb5', '#2f9a5b', '#e0962a', '#8a4fa8', '#17a2a2', '#c2518a', '#6b7a2a'];
/** What a ticket costs. */
export const PRICES = [0, 0.4, 0.8, 1.2, 1.6];
/** Of every euro on a ticket, this much reaches the district: people have passes, change buses and ride for free. */
export const FARE = 0.062, WALK = 380, STOP_COST = { build: 3000, shelter: 16000, repair: 4000, remove: 1000 }, STOP_DAYS = 12, DELIVERY = 30, AWAY = 11;
const PEAK = 0.16, FREE = [1, 3, 6.5, 8.5, 9.5], hyp = Math.hypot;
export const fullWord = (v: number) => (v < 0.3 ? 'nearly empty' : v < 0.65 ? 'seats free' : v < 0.95 ? 'well used' : v < 1.2 ? 'packed' : 'people are left behind');
export const busWord = (k: number) => (k < 0.2 ? 'falling apart' : k < 0.45 ? 'neglected' : k < 0.75 ? 'okay' : k < 0.92 ? 'good' : 'like new');

/** What the model needs to know about the city today. */
export interface City { homes: number[]; rich: number[]; pos: P[]; jobs: number[] }

export class Transit {
  s!: TransitSave; exits: Exit[] = []; links: Link[] = []; from = new Map<number, number[]>(); byKey = new Map<string, number>(); flows = new Map<number, Flow>();
  /** Per building: how well it is served 0..1, and which share of its car trips is gone. */
  serve: number[] = []; cut: number[] = []; riders = 0; trips = 1; version = 0;
  private map: CityMap; private net: Net; private legs = new Map<string, Leg | null>(); private thru = new Map<string, number>(); private exitOf = new Map<number, number>();
  constructor(map: CityMap, net: Net) {
    this.map = map; this.net = net;
    map.roads.forEach((r, i) => { for (let k = 1; k < r.n.length; k++) { const A = r.p[k - 1], B = r.p[k], len = hyp(B[0] - A[0], B[1] - A[1]) || 0.01, dx = (B[0] - A[0]) / len, dz = (B[1] - A[1]) / len, add = (a: number, b: number, s: number) => { if (!this.from.has(a)) this.from.set(a, []); this.from.get(a)!.push(this.links.length); this.byKey.set(a + '>' + b, this.links.length); this.links.push({ a, b, r: i, len, c: r.c, dx: dx * s, dz: dz * s }); }; add(r.n[k - 1], r.n[k], 1); if (!r.ow) add(r.n[k], r.n[k - 1], -1); } });
    // Both directions of a big street, and big streets side by side, make one way out.
    const groups: { x: number; z: number; g: ReturnType<Net['ends']> }[] = []; for (const g of net.ends()) { if (g.o + g.d < 100) continue; const q = groups.find((q) => q.g.some((o) => hyp(o.x - g.x, o.z - g.z) < 100)); if (q) q.g.push(g); else groups.push({ x: 0, z: 0, g: [g] }); }
    for (const { g } of groups) { const out = g.filter((q) => q.d).sort((a, b) => b.d - a.d)[0], back = g.filter((q) => q.o).sort((a, b) => b.o - a.o)[0]; if (!out || !back) continue; const x = clamp((out.x + back.x) / 2, 14 - HALF, HALF - 14), z = clamp((out.z + back.z) / 2, 14 - HALF, HALF - 14), side = Math.abs(x) > Math.abs(z) ? (x > 0 ? 'east' : 'west') : z > 0 ? 'south' : 'north';
      for (const q of g) this.exitOf.set(q.v, this.exits.length); this.exits.push({ x, z, out: out.n, in: back.n, name: out.name, side, w: Math.min(out.d, back.o) * (side === 'south' || side === 'east' ? 1.7 : 1) }); } // the centre lies south-east
    const sum = this.exits.reduce((a, e) => a + e.w, 0) || 1; for (const e of this.exits) e.w /= sum;
  }

  // ---- depot ----
  private baysMade: { k: number; u: number; lane: number }[] | null = null;
  /** Places to park a bus, front of each lane first. Lanes that others need to get in or out stay free. */
  get bays() {
    if (this.baysMade) return this.baysMade; const L = this.links, E = this.exits[0], cand = L.map((l, k) => ({ l, k })).filter(({ l }) => this.map.roads[l.r].depot && l.len > 34).map(({ k }) => ({ k, out: this.search([k], L[k].len * 0.5, -1, 0, E.out), back: this.search(this.from.get(E.in) ?? [], 0, k, L[k].len * 0.5, -1) })).filter((q) => q.out && q.back);
    const uses = (leg: Leg, k: number) => leg.nodes.some((n, i) => i > 0 && leg.nodes[i - 1] === L[k].a && n === L[k].b), free: number[] = [];
    for (const q of cand.sort((a, b) => L[b.k].len - L[a.k].len)) { const m = L[q.k], [ax, az] = this.at(m.a, m), mx = ax + m.dx * m.len / 2, mz = az + m.dz * m.len / 2; if (cand.some((o) => o !== q && free.includes(o.k) && (uses(o.out!, q.k) || uses(o.back!, q.k)))) continue; if (free.some((k) => { const o = L[k], [bx, bz] = this.at(o.a, o), rx = mx - bx, rz = mz - bz, f = rx * o.dx + rz * o.dz; return f > -5 && f < o.len + 5 && Math.abs(rx * o.dz - rz * o.dx) < 3.4; })) continue; if (free.some((k) => uses(q.out!, k) || uses(q.back!, k))) continue; free.push(q.k); }
    this.baysMade = free.flatMap((k, lane) => { const out = []; for (let u = L[k].len - 5; u > 19; u -= 19.4) out.push({ k, u, lane }); return out; }); return this.baysMade;
  }
  /** Where the kerb is beside a stop, metres from the stop, and the middle of the street there. */
  kerb(s: BusStop) { const l = this.links[this.byKey.get(s.a + '>' + s.b)!], [ax, az] = this.at(l.a, l), x = ax + l.dx * s.u, z = az + l.dz * s.u, w = this.map.roads[s.r].w; return { x, z, w, off: Math.hypot(s.x - x, s.z - z) - w / 2 }; }
  /** People living within a short walk. */
  reach(x: number, z: number, homes: number[], pos: P[]) { let n = 0; pos.forEach(([X, Z], i) => { if (hyp(X - x, Z - z) < WALK) n += homes[i]; }); return Math.round(n * 2.2); }

  // ---- stops ----
  /** The spot on the pavement for a stop near a click, on that side of the street. */
  spot(x: number, z: number, road = -1): Omit<BusStop, 'id' | 'k' | 'c' | 't' | 'next'> | null {
    let best: ReturnType<Transit['spot']> = null, bd = 26; this.links.forEach((l) => { const r = this.map.roads[l.r]; if (l.c < 2 || r.depot || (road >= 0 && l.r !== road)) return; const [ax, az] = this.at(l.a, l), u = clamp((x - ax) * l.dx + (z - az) * l.dz, 0, l.len), px = ax + l.dx * u, pz = az + l.dz * u, right = (x - px) * -l.dz + (z - pz) * l.dx, d = hyp(x - px, z - pz) + (right >= 0 || r.ow ? 0 : 60); if (d < bd) { bd = d; const o = r.w / 2 + 2; best = { x: px - l.dz * o, z: pz + l.dx * o, tx: l.dx, tz: l.dz, r: l.r, a: l.a, b: l.b, u }; } }); return best;
  }
  private where = new Map<number, P>(); private at(n: number, l: Link): P { let p = this.where.get(n); if (!p) { const r = this.map.roads[l.r]; p = r.p[r.n.indexOf(n)]; this.where.set(n, p); } return p; }
  stop(id: number) { return this.s.stops.find((q) => q.id === id); }
  line(id: number) { return this.s.lines.find((q) => q.id === id); }
  linesAt(stop: number) { return this.s.lines.filter((l) => l.at.includes(stop)); }
  /** Named after the street it is on and the nearest one that crosses it. */
  stopName(s: BusStop): string { const own = this.map.roads[s.r].name; let b = '', bd = 130; for (const r of this.map.roads) if (r.name && r.name !== own && r.c > 1) for (const [x, z] of r.p) { const d = hyp(x - s.x, z - s.z); if (d < bd) { bd = d; b = r.name; } } return own ? (b ? `${own}, ${b}` : own) : b || 'Bus stop'; }
  placeName(p: number) { if (p < 0) { const e = this.exits[-1 - p]; return `the city, ${e.side} via ${e.name}`; } const s = this.stop(p); return s ? this.stopName(s) : ''; }
  comfort(s: BusStop) { return s.t ? 1.35 : s.k === 0 ? 1.35 : s.k === 1 ? 1.2 - s.c * 0.2 : 1.05 - s.c * 0.25; }

  // ---- routes ----
  /** The quickest way that never turns round in the street. */
  leg(p: number, q: number): Leg | null {
    const key = p + '|' + q; if (this.legs.has(key)) return this.legs.get(key)!; const S = p >= 0 ? this.stop(p) : null, T = q >= 0 ? this.stop(q) : null; if ((p >= 0 && !S) || (q >= 0 && !T)) return null;
    const starts = S ? [this.byKey.get(S.a + '>' + S.b)!] : this.from.get(this.exits[-1 - p].in) ?? [], goal = T ? this.byKey.get(T.a + '>' + T.b)! : -1, end = T ? -1 : this.exits[-1 - q].out, res = this.search(starts, S ? S.u : 0, goal, T ? T.u : 0, end); this.legs.set(key, res); return res;
  }
  search(starts: number[], u0: number, goal: number, u1: number, end: number): Leg | null {
    const L = this.links, n = L.length, dst = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap: [number, number][] = [], push = (d: number, k: number) => { let i = heap.length; heap.push([d, k]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= d) break; heap[i] = heap[p]; i = p; } heap[i] = [d, k]; }, pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; } heap[i] = last; } return top; };
    const yard = (goal >= 0 && !!this.map.roads[L[goal].r].depot) || starts.some((k) => this.map.roads[L[k].r].depot), price = (k: number) => { const l = L[k], r = this.map.roads[l.r]; return (l.len / FREE[l.c]) * (r.depot ? (yard ? 1 : 40) : l.c === 1 ? 2.5 : 1) * (r.w < 5 && l.c > 1 ? 1.5 : 1); };
    for (const k of starts) { if (k === goal && u1 > u0 + 5) return { nodes: [L[k].a, L[k].b], len: u1 - u0, time: (u1 - u0) / FREE[L[k].c] }; const d = price(k) * (1 - u0 / L[k].len); dst[k] = d; push(d, k); }
    let last = -1; while (heap.length) { const [d, k] = pop(); if (d > dst[k]) continue; if (end >= 0 ? L[k].b === end : k === goal && prev[k] >= 0) { last = k; break; }
      for (const m of this.from.get(L[k].b) ?? []) { const cos = L[k].dx * L[m].dx + L[k].dz * L[m].dz; if (L[m].b === L[k].a || cos < -0.94) continue; const nd = d + price(m) + (cos < 0.7 ? 7 : 0); if (nd < dst[m] || (m === goal && prev[m] < 0)) { dst[m] = nd; prev[m] = k; push(nd, m); } } }
    if (last < 0) return null; const path = [last]; for (let k = prev[last], g = 0; k >= 0 && g < 4000; k = prev[k], g++) { path.unshift(k); if (starts.includes(k) && prev[k] < 0) break; if (starts.includes(k) && k !== goal) break; }
    let len = 0, time = 0; path.forEach((k, i) => { const l = L[k]; let m = l.len; if (i === 0) m -= u0; if (i === path.length - 1 && end < 0) m -= l.len - u1; len += m; const load = this.net.roadLoad[l.r] ?? 0; time += (m / FREE[l.c]) * (1 + 0.6 * Math.min(1.3, load) ** 2); const j = this.net.jn.get(l.b); if (j !== undefined && j !== this.net.jn.get(l.a)) time += Math.min(60, this.net.jWait[j] ?? 5); }); return { nodes: [L[path[0]].a, ...path.map((k) => L[k].b)], len, time };
  }
  /** A round trip through these places, or the reason why there is none. */
  route(at: number[]): { legs: Leg[]; bad: string } {
    if (at.length < 2) return { legs: [], bad: 'Needs at least two places.' }; if (!at.some((q) => q >= 0)) return { legs: [], bad: 'Needs at least one stop.' }; const legs: Leg[] = [];
    for (let i = 0; i < at.length; i++) { const p = at[i], q = at[(i + 1) % at.length], l = this.leg(p, q); if (!l) return { legs, bad: `No way for a bus from ${this.placeName(p)} to ${this.placeName(q)}.` }; legs.push(l); } return { legs, bad: '' };
  }

  // ---- riders ----
  /** Works out who takes which line. Crowded buses put people off, so it settles in a few rounds. */
  solve(c: City) {
    this.legs.clear(); this.version++; const n = c.pos.length, E = this.exits, lines = this.s.lines, need = c.homes.map((q, i) => q * 4.6 + c.jobs[i]); this.trips = need.reduce((a, b) => a + b, 0) || 1; this.thru.clear();
    const near: { i: number; w: number }[][] = [], idx = new Map<number, number>(); this.s.stops.forEach((s, k) => { idx.set(s.id, k); near.push([]); if (s.t && !s.k && s.next === 0) return; c.pos.forEach(([x, z], i) => { const d = hyp(x - s.x, z - s.z); if (need[i] && d < WALK) near[k].push({ i, w: (d * 1.25) / 70 }); }); });
    const F = lines.map((l): Flow => { const { legs, bad } = this.route(l.at), mine = this.s.buses.filter((b) => b.line === l.id && b.t <= 0), len = legs.reduce((a, q) => a + q.len, 0), stops = l.at.filter((q) => q >= 0).length, cycle = legs.reduce((a, q) => a + q.time, 0) / 60 + stops * 0.4 + l.at.filter((q) => q < 0).length * AWAY; // worn-out buses break down and leave gaps
      const go = mine.reduce((a, b) => a + 1 - 0.35 * (1 - b.k) ** 2, 0), cap = mine.length ? mine.reduce((a, b) => a + MODELS[b.m].cap, 0) / mine.length : 0; return { ok: !bad, bad, legs, len, cycle, gap: go ? cycle / go : 0, n: mine.length, cap, riders: 0, on: [], off: [], load: [], full: 0, cost: mine.reduce((a, b) => a + MODELS[b.m].run, 0), fares: 0, through: 0 }; });
    const live = lines.map((_, i) => i).filter((i) => F[i].ok && F[i].n), nice = lines.map((l) => { const m = this.s.buses.filter((b) => b.line === l.id && b.t <= 0); return m.length ? 0.72 + 0.28 * (m.reduce((a, b) => a + b.k * (MODELS[b.m].old ? 0.85 : 1), 0) / m.length) : 1; }), crowd = lines.map(() => 1), dear = Math.exp(-(PRICES[this.s.price] - 0.8) * 0.85), jobs = near.map((q) => q.reduce((a, o) => a + c.jobs[o.i], 0) + 60);
    let use = new Float64Array(n);
    for (let round = 0; round < 6; round++) {
      const U = live.map((li) => { // for every way out: best stop to leave from and to come back to
        const f = F[li], at = lines[li].at, m = at.length, best: { x: number; out: { v: Float64Array; s: Int16Array }; back: { v: Float64Array; s: Int16Array } }[] = [], ride = (p: number, q: number) => { let t = 0; for (let k = p; k !== q; k = (k + 1) % m) t += f.legs[k].time / 60 + 0.4; return t; };
        at.forEach((p, x) => { if (p >= 0) return; const mk = () => ({ v: new Float64Array(n), s: new Int16Array(n).fill(-1) }), out = mk(), back = mk(), w = 0.3 / E.length + 0.7 * E[-1 - p].w; at.forEach((q, k) => { if (q < 0) return; const si = idx.get(q); if (si === undefined) return; const S = this.s.stops[si]; if (S.t && !S.k) return; const wait = Math.min(15, f.gap / 2) * 1.5; for (const [o, t, wt] of [[out, ride(k, x), wait * this.comfort(S)], [back, ride(x, k), wait]] as const) for (const { i, w: walk } of near[si]) { const v = w * nice[li] * crowd[li] * Math.exp(-(walk * 1.3 + wt + t * 0.8) / 9) * dear; if (v > o.v[i]) { o.v[i] = v; o.s[i] = k; } } }); best.push({ x, out, back }); }); return best; });
      const sum = new Float64Array(n); U.forEach((b) => b.forEach((q) => { for (let i = 0; i < n; i++) sum[i] += q.out.v[i] + q.back.v[i]; })); use = new Float64Array(n); for (let i = 0; i < n; i++) use[i] = sum[i] ? ((0.62 - 0.3 * c.rich[i]) * sum[i]) / (sum[i] + 0.3) : 0;
      live.forEach((li, a) => { const f = F[li], at = lines[li].at, m = at.length; f.on = at.map(() => 0); f.off = at.map(() => 0); f.load = at.map(() => 0); f.through = 0;
        const carry = (p: number, q: number, w: number) => { if (p === q || w <= 0) return; f.on[p] += w; f.off[q] += w; for (let k = p; k !== q; k = (k + 1) % m) f.load[k] += w; };
        const od = new Map<number, number>(); for (const b of U[a]) for (let i = 0; i < n; i++) if (sum[i]) { const t = (need[i] * use[i]) / sum[i]; if (b.out.s[i] >= 0) { const k = b.out.s[i] * 99 + b.x; od.set(k, (od.get(k) ?? 0) + t * b.out.v[i]); } if (b.back.s[i] >= 0) { const k = b.x * 99 + b.back.s[i]; od.set(k, (od.get(k) ?? 0) + t * b.back.v[i]); } } for (const [k, w] of od) carry(Math.floor(k / 99), k % 99, w);
        // Short hops inside the district: mostly to shops and work, and only where walking takes longer.
        const wait = Math.min(15, f.gap / 2), seen = at.map((q) => (q >= 0 ? idx.get(q) : undefined)), tot = seen.reduce((s: number, q) => s + (q === undefined ? 0 : jobs[q]), 0) || 1; seen.forEach((A, p) => { if (A === undefined) return; const src = near[A].reduce((s, o) => s + need[o.i] * Math.max(0, 1 - o.w / 7), 0) / (2 + 0.5 * at.length); let t = 0; for (let k = p, g = 1; g < m; g++) { if (at[k] < 0) t += AWAY; t += f.legs[k].time / 60 + 0.4; k = (k + 1) % m; const B = seen[k]; if (B === undefined || t > 12) continue; const d = hyp(this.s.stops[A].x - this.s.stops[B].x, this.s.stops[A].z - this.s.stops[B].z), save = (d * 1.25) / 70 - wait - t; if (d > 250) carry(p, k, (src * 0.16 * dear * jobs[B] * nice[li] * crowd[li]) / tot / (1 + Math.exp(-save / 3))); } });
        // People who only pass through: from one way in to the next way out.
        at.forEach((p, x) => { if (p < 0) for (let g = 1, k = (x + 1) % m, t = 0; g < m; g++, k = (k + 1) % m) { t += f.legs[(k + m - 1) % m].time / 60 + 0.4; if (at[k] >= 0) continue; if (at[k] !== p) { const q = this.passing(-1 - p, -1 - at[k]), s = 0.5 * Math.min(1.6, dear) * nice[li] * crowd[li] * Math.exp(-(wait * 1.4 + t * 0.25) / 9); carry(x, k, q * DAY * 1.3 * s); f.through += q * DAY * 1.3 * s; this.thru.set((-1 - p) + '>' + (-1 - at[k]), Math.min(0.5, s * 1.3)); } break; } });
        f.riders = f.on.reduce((s, q) => s + q, 0); const room = (60 / f.gap) * f.cap; f.full = (Math.max(...f.load) * PEAK) / room; f.fares = f.riders * 365 * FARE * PRICES[this.s.price]; crowd[li] = crowd[li] * 0.5 + 0.5 / (1 + Math.max(0, f.full / crowd[li] - 0.95) ** 2 * 0.7); });
    }
    this.flows.clear(); lines.forEach((l, i) => this.flows.set(l.id, F[i])); this.riders = F.reduce((a, f) => a + f.riders, 0); this.cut = Array.from(use, (u) => clamp(u * 2, 0, 0.7));
    // Being near a bus is worth something even when it is full; a frequent, comfortable one with room is worth the most.
    this.serve = c.pos.map(() => 0); live.forEach((li) => { const f = F[li], q = (0.35 + 0.65 * Math.exp(-Math.max(0, f.gap - 4) / 9)) * (0.6 + 0.4 * nice[li]) * (f.full > 0.95 ? Math.max(0.5, 1 - (f.full - 0.95) * 0.9) : 1) * (lines[li].at.some((p) => p < 0) ? 1 : 0.6); for (const p of lines[li].at) { const si = idx.get(p); if (si === undefined) continue; const v = q * (1.12 - 0.12 * this.comfort(this.s.stops[si]) * 1.4); for (const { i, w } of near[si]) this.serve[i] = Math.max(this.serve[i], clamp(v * (1 - Math.max(0, w - 3) * 0.12))); } });
  }
  private flowsBetween: number[][] | null = null; private pass(): number[][] { if (!this.flowsBetween) { this.flowsBetween = this.exits.map(() => this.exits.map(() => 0)); for (const t of this.net.trips) { const a = this.exitOf.get(t.o), b = this.exitOf.get(t.d); if (a !== undefined && b !== undefined) this.flowsBetween[a][b] += t.q / (1 - this.less(t.o, t.d)); } } return this.flowsBetween; }
  /** Car trips an hour between two ways out, before any bus. */
  private passing(a: number, b: number) { return this.pass()[a]?.[b] ?? 0; }
  /** Share of through traffic that a line has taken over. */
  less(o: number, d: number) { const a = this.exitOf.get(o), b = this.exitOf.get(d); return a === undefined || b === undefined ? 0 : this.thru.get(a + '>' + b) ?? 0; }

  // ---- money ----
  cost() { let a = 0; for (const f of this.flows.values()) a += f.cost - f.fares; return a; }
  /** Average state of the buses that are here. */
  care() { const b = this.s.buses.filter((q) => q.t <= 0); return b.length ? b.reduce((a, q) => a + q.k, 0) / b.length : 0; }
  overhaul(b: Bus) { return Math.max(1000, Math.round(((MODELS[b.m].old ? 9000 : 16000) * (MODELS[b.m].long ? 1.5 : 1) * Math.max(0, MODELS[b.m].top - b.k)) / 1000) * 1000); }
  worth(b: Bus) { return b.t > 0 ? MODELS[b.m].price : Math.round((MODELS[b.m].price * 0.45 * (0.2 + 0.8 * b.k)) / 1000) * 1000; }

  // ---- days ----
  /** Returns what happened: finished stops and delivered buses. */
  day(workshop: number): { stops: number[]; buses: Bus[] } {
    const done = { stops: [] as number[], buses: [] as Bus[] };
    for (const s of this.s.stops) if (s.t > 0) { if (--s.t === 0) { this.finishStop(s); done.stops.push(s.id); } } else s.c = Math.max(0, s.c - (s.k === 2 ? 0.00055 : 0.0003));
    for (const b of this.s.buses) { if (b.t > 0) { if (--b.t === 0) done.buses.push(b); continue; } const goal = [0, 0.62, 1][workshop] * MODELS[b.m].top, wear = b.line >= 0 ? 0.0011 : 0.0003; b.k = b.k < goal ? Math.min(goal, b.k + 0.0022 * workshop) : Math.max(goal, b.k - wear); }
    return done;
  }
  finishStop(s: BusStop) { s.t = 0; s.k = s.next; s.c = 1; }
  /** What the district starts with: its real stops, two lines and a tired fleet. */
  fresh(): TransitSave {
    this.s = { stops: [], lines: [], buses: [], nid: 1, price: 2 }; const S = this.s;
    for (const q of this.map.stops) { if (q.tram) continue; const p = this.spot(q.x, q.z); if (!p || Math.max(Math.abs(q.x), Math.abs(q.z)) > HALF - 20 || S.stops.some((o) => hyp(o.x - q.x, o.z - q.z) < 25)) continue; const r = h(Math.round(q.x), Math.round(q.z), 81), k = r < 0.36 ? 0 : r < 0.84 ? 1 : 2; S.stops.push({ ...p, x: q.x, z: q.z, id: S.nid++, k, c: k === 2 ? 0.75 : 0.08 + h(Math.round(q.x), 82) * 0.4, t: 0, next: k }); }
    ([[0, 0.34], [0, 0.55], [0, 0.16], [1, 0.42], [1, 0.2], [1, 0.6], [2, 0.8], [3, 0.9]] as const).forEach(([m, k]) => S.buses.push({ id: S.nid++, m, k, line: -1, t: 0 })); this.starter(); return S;
  }
  /** Two lines from the start: along the boulevard, and through the middle of the blocks. */
  private starter() {
    const S = this.s, near = (x: number, z: number) => { const q = S.stops.reduce((a, b) => (hyp(b.x - x, b.z - z) < hyp(a.x - x, a.z - z) ? b : a)); return hyp(q.x - x, q.z - z) < 30 ? q.id : 0; }, exit = (name: string, side: string) => { const i = this.exits.findIndex((e) => e.name.includes(name) && e.side === side); return i < 0 ? 0 : -1 - i; };
    const add = (no: number, at: number[], from: number, n: number) => { at = at.filter((q) => q); if (this.route(at).bad) return; const id = S.nid++; S.lines.push({ id, no, color: COLORS[S.lines.length % COLORS.length], at }); S.buses.filter((b) => b.line < 0 && b.t <= 0).slice(from, from + n).forEach((b) => (b.line = id)); };
    const N = exit('Скопие', 'north'), O = exit('Опълченска', 'south'), E = exit('Луиза', 'east');
    add(60, [O, near(301, 77), near(381, -178), E, near(376, -234), near(242, 184)], 3, 2); add(77, [N, near(-196, -289), near(-8, -53), near(181, 222), O, near(-64, -87), near(-160, -265)], 0, 3);
  }
}
