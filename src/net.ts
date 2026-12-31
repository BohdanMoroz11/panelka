// The street network as numbers: junctions, and how many cars an hour choose each street. No rendering, no randomness.
import { clamp } from './rng.ts';
import { HALF, type CityMap, type P } from './map.ts';

/** 0 nobody has priority, 1 main road and yield signs, 2 traffic lights. */
export type Control = 0 | 1 | 2;
/** A junction's state. `main` says which of the two directions has priority; `t` days of work left until it becomes `next`. */
export interface JState { c: Control; main: 0 | 1; t: number; next: Control }
/** A zebra crossing on road `r`; (tx,tz) runs along the street. `t` days until it is painted. */
export interface Cross { x: number; z: number; tx: number; tz: number; w: number; r: number; t: number; /** How much of its paint is left, 0 to 1. */ k: number }
export interface Edge { from: number; to: number; road: number; c: number; len: number; lanes: number; nodes: number[]; /** Junction it leads into, or -1. */ j: number; /** Direction group at that junction. */ g: 0 | 1; /** Metres from the end to the stop line. */ back: number; free: number; cap: number }
export interface Junction { x: number; z: number; r: number; nodes: number[]; in: number[]; legs: number; names: string[]; /** Whether either direction can be made the main one. */ swap: boolean }
export interface Demand { homes: number[]; rich: number[]; pos: P[]; shops: number[]; /** Share of each building's car trips, and of the trips between two ends of the map, that buses have taken over. */ cut?: number[]; less?: (o: number, d: number) => number }
export interface Load { ctl: JState[]; cross: Cross[]; speed: (road: number) => number; demand: Demand }

const FREE = [0, 3.2, 7.5, 10.5, 12.5], CAP = [0, 160, 480, 800, 780], ROUNDS = 7;
/** Cars a day for every car in the busiest hour. */
export const DAY = 11;
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Net {
  pos = new Map<number, P>(); edges: Edge[] = []; junctions: Junction[] = []; jn = new Map<number, number>();
  /** Plain corners with yard alleys: the alley always yields. */
  corner = new Map<number, number>();
  /** Results of the last run: cars an hour, seconds of driving, seconds of waiting at the end, share of capacity used. */
  q: Float32Array; drive: Float32Array; wait: Float32Array; load: Float32Array;
  roadQ: Float32Array; roadLoad: Float32Array; risk: Float32Array; people: Float32Array; jWait: number[] = []; jq: number[] = [];
  /** Car-hours an hour, driving and lost. */
  total = 0; lost = 0; trips: { o: number; d: number; q: number }[] = []; private trees: Int32Array[][] = [];
  private map: CityMap; private vid = new Map<number, number>(); private vert: number[] = []; private out: number[][] = []; private gates: { v: number; o: number; d: number; x: number; z: number }[] = [];
  private samples: { x: number; z: number; road: number }[] = []; private started = false;

  constructor(map: CityMap) {
    this.map = map; interface Inc { road: number; other: number; c: number }
    const inc = new Map<number, Inc[]>(), add = (n: number, i: Inc) => { if (!inc.has(n)) inc.set(n, []); inc.get(n)!.push(i); }, inside = (p: P) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < HALF + 8, runs: { road: number; n: number[] }[] = [];
    map.roads.forEach((r, road) => { if (r.depot) return; let run: number[] = [];
      for (let i = 1; i < r.n.length; i++) { const a = r.n[i - 1], b = r.n[i]; this.pos.set(a, r.p[i - 1]); this.pos.set(b, r.p[i]); if (inside(r.p[i - 1]) || inside(r.p[i])) { add(a, { road, other: b, c: r.c }); add(b, { road, other: a, c: r.c }); if (!run.length) run.push(a); run.push(b); } else if (run.length) { runs.push({ road, n: run }); run = []; } }
      if (run.length) runs.push({ road, n: run }); });
    const isV = (n: number) => { const i = inc.get(n)!; return i.length !== 2 || i[0].road !== i[1].road; };
    for (const { road, n } of runs) { const r = map.roads[road]; let cur = [n[0]];
      for (let i = 1; i < n.length; i++) { cur.push(n[i]); if (i < n.length - 1 && !isV(n[i])) continue;
        const len = cur.reduce((s, k, m) => (m ? s + dist(this.pos.get(k)!, this.pos.get(cur[m - 1])!) : 0), 0) || 0.1, lanes = r.c === 4 ? 3 : r.c === 3 ? (r.ow ? 2 : r.w > 12 ? 1.6 : 1) : 1;
        for (const nodes of r.ow ? [cur] : [cur, [...cur].reverse()]) this.edges.push({ from: this.v(nodes[0]), to: this.v(nodes.at(-1)!), road, c: r.c, len, lanes, nodes, j: -1, g: 0, back: 0, free: FREE[r.c], cap: CAP[r.c] * lanes });
        cur = [n[i]]; } }
    // Junctions: where three or more real streets meet. Both sides of a divided boulevard form one junction.
    const real = [...inc].filter(([, i]) => i.filter((q) => q.c >= 2).length >= 3).map(([n]) => n), up = new Map(real.map((n) => [n, n])), root = (n: number): number => (up.get(n) === n ? n : root(up.get(n)!));
    for (const e of this.edges) { const a = e.nodes[0], b = e.nodes.at(-1)!; if (e.c >= 2 && e.len < 27 && up.has(a) && up.has(b)) up.set(root(a), root(b)); }
    const groups = new Map<number, number[]>(); for (const n of real) { const k = root(n); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(n); }
    for (const nodes of groups.values()) { const p = nodes.map((n) => this.pos.get(n)!), x = p.reduce((s, q) => s + q[0], 0) / p.length, z = p.reduce((s, q) => s + q[1], 0) / p.length; if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 6) continue; for (const n of nodes) this.jn.set(n, this.junctions.length); this.junctions.push({ x, z, r: Math.max(...p.map((q) => dist(q, [x, z]))) + 6, nodes, in: [], legs: 0, names: [], swap: false }); }
    for (const [n, i] of inc) if (i.length >= 3 && !this.jn.has(n)) this.corner.set(n, n);
    // A yard exit a few metres from a junction is part of it: there is no room to wait in between. Likewise two exits side by side.
    for (let k = 0; k < 3; k++) for (const e of this.edges) { const a = e.nodes[0], b = e.nodes.at(-1)!, j = this.jn.get(a); if (e.len > 15 || a === b) continue; if (j !== undefined && this.corner.has(b)) { this.corner.delete(b); this.jn.set(b, j); this.junctions[j].nodes.push(b); } else if (this.corner.has(a) && this.corner.has(b)) { const x = Math.min(this.corner.get(a)!, this.corner.get(b)!); this.corner.set(a, x); this.corner.set(b, x); } }
    this.edges.forEach((e, k) => { this.out[e.from].push(k); const j = this.jn.get(e.nodes.at(-1)!); if (j !== undefined && this.jn.get(e.nodes[0]) !== j) { e.j = j; this.junctions[j].in.push(k); } });
    this.junctions.forEach((J, j) => this.sort(J, j)); for (const e of this.edges) if (e.j < 0 && this.corner.has(e.nodes.at(-1)!) && this.corner.get(e.nodes[0]) !== this.corner.get(e.nodes.at(-1)!)) { e.g = e.c > 1 ? 0 : 1; e.back = e.c > 1 ? 4 : this.stop(e, [...this.corner].filter(([, r]) => r === this.corner.get(e.nodes.at(-1)!)).map(([n]) => n)); }
    for (const e of this.edges) if (e.c > 1) { const [x, z] = this.pos.get(e.nodes.at(-1)!)!; if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 20) this.gate(e.to).d += [0, 0, 30, 170, 430][e.c]; const [X, Z] = this.pos.get(e.nodes[0])!; if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 20) this.gate(e.from).o += [0, 0, 30, 170, 430][e.c]; }
    // Only real ends of the network count: a node on the border that a street merely passes through sends nobody.
    const ends = (v: number) => new Set(this.edges.flatMap((e) => (e.from === v ? [e.to] : e.to === v ? [e.from] : []))).size === 1; this.gates = this.gates.filter((g) => Math.max(Math.abs(g.x), Math.abs(g.z)) >= HALF || ends(g.v));
    for (let i = 0; i < map.roads.length; i++) { const r = map.roads[i]; if (r.c < 2 || r.depot) continue; let left = 8; for (let k = 1; k < r.p.length; k++) { const l = dist(r.p[k - 1], r.p[k]); for (; left < l; left += 22) { const x = r.p[k - 1][0] + ((r.p[k][0] - r.p[k - 1][0]) * left) / l, z = r.p[k - 1][1] + ((r.p[k][1] - r.p[k - 1][1]) * left) / l; if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 8) this.samples.push({ x, z, road: i }); } left -= l; } }
    const n = this.edges.length, m = map.roads.length; this.q = new Float32Array(n); this.drive = new Float32Array(n); this.wait = new Float32Array(n); this.load = new Float32Array(n); this.roadQ = new Float32Array(m); this.roadLoad = new Float32Array(m); this.risk = new Float32Array(m); this.people = new Float32Array(m);
  }
  /** Where streets leave the map: cars an hour coming in (o) and going out (d). */
  ends() { return this.gates.map((g) => ({ ...g, n: this.vert[g.v], name: this.edges.filter((e) => e.from === g.v || e.to === g.v).map((e) => this.map.roads[e.road].name ?? '').find((q) => q) ?? 'a side street' })); }
  private v(n: number) { let k = this.vid.get(n); if (k === undefined) { k = this.vert.length; this.vid.set(n, k); this.vert.push(n); this.out.push([]); } return k; }
  private gate(v: number) { let g = this.gates.find((q) => q.v === v); if (!g) { const [x, z] = this.pos.get(this.vert[v])!; g = { v, o: 0, d: 0, x, z }; this.gates.push(g); } return g; }
  /** Splits the streets of a junction into two directions; the bigger, straighter one comes first. */
  private sort(J: Junction, j: number) {
    const legs = new Map<string, { road: number; c: number; ax: number; dir: number; in: number[] }>();
    this.edges.forEach((e, k) => { const a = this.jn.get(e.nodes[0]) === j, b = this.jn.get(e.nodes.at(-1)!) === j; if (a === b) return; const path = b ? [...e.nodes].reverse() : e.nodes, o = this.pos.get(path[0])!; let q = this.pos.get(path.at(-1)!)!, l = 0; for (let i = 1; i < path.length; i++) { l += dist(this.pos.get(path[i - 1])!, this.pos.get(path[i])!); if (l > 14) { q = this.pos.get(path[i])!; break; } }
      const dir = Math.atan2(q[1] - o[1], q[0] - o[0]), key = [...legs.entries()].find(([, L]) => L.c === e.c && Math.cos(L.dir - dir) > 0.9 && (this.map.roads[L.road].name === this.map.roads[e.road].name))?.[0] ?? e.road + ':' + path[0] + ':' + k; if (!legs.has(key)) legs.set(key, { road: e.road, c: e.c, ax: dir, dir, in: [] }); if (b) legs.get(key)!.in.push(k); });
    const L = [...legs.values()], top = Math.max(...L.map((q) => q.c)); let best = -9, axis = L[0].dir;
    for (const a of L) for (const b of L) if (a !== b) { const s = -Math.cos(a.dir - b.dir) + (a.c + b.c - 2 * top) * 1.2 + (this.map.roads[a.road].name && this.map.roads[a.road].name === this.map.roads[b.road].name ? 0.3 : 0); if (s > best) { best = s; axis = a.dir; } }
    const off = (q: { dir: number }) => Math.abs(Math.sin(q.dir - axis)); if (L.every((q) => off(q) < 0.64)) { const w = L.reduce((a, b) => (off(b) > off(a) ? b : a)); for (const k of w.in) this.edges[k].g = 1; } else for (const q of L) for (const k of q.in) this.edges[k].g = off(q) < 0.64 ? 0 : 1;
    J.legs = L.filter((q) => q.c >= 2).length; const second = L.filter((q) => off(q) >= 0.64 && q.c >= 2); J.swap = second.length >= 2 && second.every((q) => q.c >= top - 1); J.names = [...new Set(L.sort((a, b) => b.c - a.c).map((q) => this.map.roads[q.road].name).filter((q): q is string => !!q))];
    for (const k of J.in) this.edges[k].back = this.stop(this.edges[k], J.nodes);
  }
  /** Stop line: the first spot, going back from the junction, that is clear of every other street there. */
  private stop(e: Edge, nodes: number[]) {
    const walls: [P, P, number][] = []; for (const o of this.edges) if (o.road !== e.road && (nodes.includes(o.nodes[0]) || nodes.includes(o.nodes.at(-1)!))) { const same = this.map.roads[o.road].name && this.map.roads[o.road].name === this.map.roads[e.road].name, A = this.pos.get(o.nodes[0])!, B = this.pos.get(o.nodes.at(-1)!)!, a = this.pos.get(e.nodes[0])!, b = this.pos.get(e.nodes.at(-1)!)!, cos = Math.abs(((B[0] - A[0]) * (b[0] - a[0]) + (B[1] - A[1]) * (b[1] - a[1])) / (dist(A, B) * dist(a, b) || 1)); if (same || cos > 0.9) continue; for (let i = 1; i < o.nodes.length; i++) walls.push([this.pos.get(o.nodes[i - 1])!, this.pos.get(o.nodes[i])!, this.map.roads[o.road].w / 2]); }
    for (let d = 3; d < Math.min(24, e.len - 1); d += 0.5) { const p = this.along(e, e.len - d); if (walls.every(([a, b, w]) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)); return Math.hypot(a[0] + dx * u - p[0], a[1] + dz * u - p[1]) > w + 1.3; })) return d; } return Math.min(5, e.len * 0.6);
  }
  /** Point `d` metres along an edge, with its direction. */
  along(e: Edge, d: number): [number, number, number, number] { for (let i = 1; ; i++) { const a = this.pos.get(e.nodes[i - 1])!, b = this.pos.get(e.nodes[i])!, l = dist(a, b) || 0.01; if (d <= l || i === e.nodes.length - 1) { const t = d / l; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; } d -= l; } }

  /** What the real district has today: its lights. Where a big street meets a small one there are signs, unless somebody never put them up. */
  start(): JState[] { return this.junctions.map((J, j) => { const lights = (this.map.signals ?? []).some((q) => dist(q, [J.x, J.z]) < J.r + 18), c = J.in.map((k) => this.edges[k].c), v: Control = lights ? 2 : (Math.max(...c) > Math.min(...c.filter((q) => q > 1)) ? j % 5 > 1 : j % 3 === 0) ? 1 : 0; return { c: v, main: 0, t: 0, next: v }; }); }
  startCross(): Cross[] { const list: Cross[] = []; for (const [x, z] of this.map.crossings) { const c = this.place(x, z, 4); if (c && !list.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 3)) list.push(c); } return list; }
  /** The spot on the nearest street where a crossing would go. */
  place(x: number, z: number, reach: number, only = -1): Cross | null {
    let best: Cross | null = null, bd = reach; this.map.roads.forEach((r, k) => { if (r.c < 2 || r.depot || (only >= 0 && k !== only)) return; for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], l = dist(a, b) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l, u = clamp((x - a[0]) * tx + (z - a[1]) * tz, 0, l), X = a[0] + tx * u, Z = a[1] + tz * u, d = Math.hypot(X - x, Z - z); if (d < bd) { bd = d; best = { x: X, z: Z, tx, tz, w: r.w, r: k, t: 0, k: 1 }; } } }); return best;
  }
  /** The same crossing on the other side of a divided street. */
  twins(c: Cross, list: Cross[]) { const n = this.map.roads[c.r].name; return list.filter((q) => { const x = q.x - c.x, z = q.z - c.z; return q === c || (!!n && q.r !== c.r && this.map.roads[q.r].name === n && Math.abs(x * c.tx + z * c.tz) < 5 && Math.abs(x * c.tz - z * c.tx) < 32); }); }
  /** Junction whose lights also stop the cars for this crossing. */
  lightsAt(c: { x: number; z: number }, ctl: JState[]) { return this.junctions.findIndex((J, j) => ctl[j].c === 2 && Math.hypot(J.x - c.x, J.z - c.z) < J.r + 16); }

  /** Seconds an average car waits on each way into a junction, for a given control and given flows. */
  waits(j: number, c: Control, main: number, q: (k: number) => number): number[] {
    const J = this.junctions[j], E = J.in, v = E.map(q), lane = E.map((k, i) => v[i] / this.edges[k].lanes), sum = v.reduce((a, b) => a + b, 0), jam = (r: number) => 26 * Math.min(1, r) ** 4 + (r > 1 ? Math.min(130, 150 * (r - 1)) : 0), side = (k: number) => (this.edges[k].g === main ? 0 : 1);
    if (E.length < 2) return E.map(() => 0); // cars only part here, nobody has to wait
    if (c === 0) { const r = sum / 1050; return E.map(() => 2.5 + jam(r)); }
    if (c === 1) { const big = E.reduce((a, k, i) => (side(k) === 0 ? a + v[i] / Math.sqrt(this.edges[k].lanes) : a), 0); return E.map((k, i) => (side(k) === 0 ? 0.5 + jam(v[i] / (1500 * this.edges[k].lanes)) : 3 + jam(lane[i] / (950 * Math.exp(-big / 850))))); }
    const top = [0, 1].map((g) => Math.max(40, ...E.map((k, i) => (this.edges[k].g === g ? lane[i] : 0)))), green = clamp(top[0] / (top[0] + top[1]), 0.28, 0.72) * 0.88; return E.map((k, i) => { const g = this.edges[k].g === 0 ? green : 0.88 - green, r = lane[i] / (1650 * g); return (28 * (1 - g) ** 2) / (1 - Math.min(0.95, r) * g) + jam(r); });
  }
  /** Average wait at a junction under another control, with today's cars. */
  tryOut(j: number, c: Control, main: number) { const w = this.waits(j, c, main, (k) => this.q[k]), E = this.junctions[j].in; let a = 0, n = 0; E.forEach((k, i) => { a += w[i] * this.q[k]; n += this.q[k]; }); return n ? a / n : 0; }

  /** Lets everybody choose the quickest way again and again until the queues and the choices agree. */
  run(s: Load) { const first = !this.started; this.assign(s); if (first) for (let i = 0; i < 4; i++) this.assign(s); }
  private assign(s: Load) {
    const E = this.edges, n = E.length, V = this.vert.length, q = new Float32Array(n), cost = new Float32Array(n), cap = new Float32Array(n), pause = new Float32Array(n), d = s.demand;
    // People on foot who would like to get across, an hour, around any point.
    const near = (x: number, z: number) => { let a = 0; for (let i = 0; i < d.pos.length; i++) { const w = d.homes[i] * 0.14 + d.shops[i] * 7; if (w && Math.hypot(d.pos[i][0] - x, d.pos[i][1] - z) < 110) a += w; } return a; };
    const live = s.cross.filter((c) => !c.t), foot = live.map((c) => near(c.x, c.z)), lit = live.map((c) => this.lightsAt(c, s.ctl) >= 0);
    E.forEach((e, k) => { cap[k] = e.cap * (0.75 + 0.25 * s.speed(e.road)); live.forEach((c, i) => { if (c.r !== e.road || lit[i]) return; if (!this.onEdge(e, c)) return; const f = Math.min(1, foot[i] / 260); pause[k] += 2.5 * f; cap[k] *= 1 - 0.12 * f; }); });
    // Trips: through traffic between the ends of the map, and residents going out and coming back.
    const zones = new Map<number, number>(); let homes = 0; d.pos.forEach((p, i) => { const w = (d.homes[i] * (0.07 + 0.13 * d.rich[i]) + d.shops[i] * 1.6) * (1 - (d.cut?.[i] ?? 0)); if (!w) return; homes += w; const v = this.zone(i, p); zones.set(v, (zones.get(v) ?? 0) + w); });
    const trips: typeof this.trips = [], outs = this.gates.filter((g) => g.d), ins = this.gates.filter((g) => g.o), sumD = outs.reduce((a, g) => a + g.d, 0), sumO = ins.reduce((a, g) => a + g.o, 0);
    for (const o of ins) { const w = outs.map((g) => (Math.hypot(g.x - o.x, g.z - o.z) < 160 ? 0 : g.d * Math.hypot(g.x - o.x, g.z - o.z))), t = w.reduce((a, b) => a + b, 0) || 1; outs.forEach((g, i) => { if (w[i]) trips.push({ o: o.v, d: g.v, q: ((o.o * w[i]) / t) * (1 - (d.less?.(o.v, g.v) ?? 0)) }); }); }
    for (const [v, w] of zones) { for (const g of outs) trips.push({ o: v, d: g.v, q: (w * 0.6 * g.d) / sumD }); for (const g of ins) trips.push({ o: g.v, d: v, q: (w * 0.4 * g.o) / sumO }); }
    const byO = new Map<number, { d: number; q: number }[]>(); for (const t of trips) { if (!byO.has(t.o)) byO.set(t.o, []); byO.get(t.o)!.push(t); }
    const price = () => { E.forEach((e, k) => { const r = q[k] / cap[k]; this.load[k] = r; this.drive[k] = (e.len / (e.free * (0.7 + 0.3 * s.speed(e.road)))) * (1 + 0.5 * Math.min(1.4, r) ** 4); this.wait[k] = pause[k]; }); this.junctions.forEach((J, j) => { const w = this.waits(j, s.ctl[j].c, s.ctl[j].main, (k) => q[k]); J.in.forEach((k, i) => (this.wait[k] += w[i])); }); E.forEach((e, k) => { const c = this.drive[k] * (e.c === 1 ? 3 : 1) + this.wait[k]; cost[k] = c; }); };
    if (this.started) q.set(this.q); price(); this.trees = []; const rounds = this.started ? 4 : ROUNDS, dst = new Float64Array(V), prev = new Int32Array(V), heap: number[] = [], key = new Float64Array(V);
    for (let it = 0; it < rounds; it++) {
      const y = new Float32Array(n), tree: Int32Array[] = [];
      for (const [o, list] of byO) {
        dst.fill(Infinity); prev.fill(-1); dst[o] = 0; key[o] = 0; heap.length = 0; heap.push(o);
        while (heap.length) { const u = heap[0], last = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && dst[heap[c + 1]] < dst[heap[c]]) c++; if (dst[heap[c]] >= dst[last]) break; heap[i] = heap[c]; i = c; } heap[i] = last; }
          for (const k of this.out[u]) { const e = E[k], nd = dst[u] + cost[k]; if (nd < dst[e.to] - 1e-6) { dst[e.to] = nd; prev[e.to] = k; let i = heap.length; heap.push(e.to); while (i) { const p = (i - 1) >> 1; if (dst[heap[p]] <= nd) break; heap[i] = heap[p]; i = p; } heap[i] = e.to; } } }
        for (const t of list) { let v = t.d; if (dst[v] === Infinity) continue; for (let g = 0; v !== o && g < 900; g++) { const k = prev[v]; y[k] += t.q; v = E[k].from; } } tree[o] = prev.slice();
      }
      const a = this.started ? 1 / (it + 3) : 1 / (it + 1); for (let k = 0; k < n; k++) q[k] += (y[k] - q[k]) * a; price(); this.trees.push(tree); if (this.trees.length > 3) this.trees.shift();
    }
    this.q = q; this.started = true; this.trips = trips; this.total = this.lost = 0;
    this.roadQ.fill(0); this.roadLoad.fill(0); const len = new Float32Array(this.map.roads.length); E.forEach((e, k) => { const jammed = Math.max(this.load[k], e.j >= 0 ? clamp((this.wait[k] - 14) / 50) * 1.2 : 0); this.roadLoad[e.road] = Math.max(this.roadLoad[e.road], jammed * Math.min(1, q[k] / 60)); this.roadQ[e.road] += q[k] * e.len; len[e.road] += e.len / (this.map.roads[e.road].ow ? 1 : 2); this.total += (q[k] * (this.drive[k] + this.wait[k])) / 3600; this.lost += (q[k] * (this.drive[k] + this.wait[k] - e.len / e.free)) / 3600; });
    len.forEach((l, i) => { if (l) this.roadQ[i] /= l; });
    this.jWait = this.junctions.map((_, j) => this.tryOut(j, s.ctl[j].c, s.ctl[j].main)); this.jq = this.junctions.map((J) => J.in.reduce((a, k) => a + q[k], 0));
    // How hard it is to get across on foot: busy, far from a crossing, and many people who want to.
    this.risk.fill(0); this.people.fill(0); const cnt = new Float32Array(this.map.roads.length); for (const p of this.samples) { const r = this.map.roads[p.road], f = near(p.x, p.z), busy = clamp((this.roadQ[p.road] - 130) / 900); let bad = 1; live.forEach((c, i) => { if (c.r !== p.road && this.map.roads[c.r].name !== r.name) return; const l = Math.hypot(c.x - p.x, c.z - p.z), faded = clamp(1 - c.k / 0.35) * 0.3, here = lit[i] ? 0.05 : (r.w > 9 ? 0.4 : 0.15) + faded; /* drivers stop less for a crossing they cannot see */ bad = Math.min(bad, here + clamp((l - 15) / 110) * (1 - here)); }); this.risk[p.road] += busy * bad * Math.min(1, f / 60); this.people[p.road] += f; cnt[p.road]++; } cnt.forEach((c, i) => { if (c) { this.risk[i] /= c; this.people[i] /= c; } });
  }
  onEdge(e: Edge, c: Cross) { let l = 0; for (let i = 1; i < e.nodes.length; i++) { const a = this.pos.get(e.nodes[i - 1])!, b = this.pos.get(e.nodes[i])!, m = dist(a, b) || 0.01, u = ((c.x - a[0]) * (b[0] - a[0]) + (c.z - a[1]) * (b[1] - a[1])) / m; if (u >= -0.1 && u <= m + 0.1 && Math.abs(((c.x - a[0]) * (b[1] - a[1]) - (c.z - a[1]) * (b[0] - a[0])) / m) < 0.6) return l + u || 0.01; l += m; } return 0; }
  private zoneOf: number[] = []; private zone(i: number, p: P) { return (this.zoneOf[i] ??= (() => { let b = 0, bd = Infinity; const x = Math.round(p[0] / 70) * 70, z = Math.round(p[1] / 70) * 70; this.vert.forEach((n, v) => { const o = this.pos.get(n)!; if (Math.max(Math.abs(o[0]), Math.abs(o[1])) > HALF - 30 || !this.out[v].some((k) => this.edges[k].c === 2)) return; const d = Math.hypot(o[0] - x, o[1] - z); if (d < bd) { bd = d; b = v; } }); return b; })()); }
  /** A real trip as street nodes, following the choices of the last run. `a`, `b` in 0..1. */
  path(t: { o: number; d: number }, a: number): number[] | null { const tr = this.trees[Math.floor(a * this.trees.length)]?.[t.o]; if (!tr) return null; const r: number[] = []; let v = t.d; for (let g = 0; v !== t.o; g++) { const k = tr[v]; if (k < 0 || g > 900) return null; r.unshift(...this.edges[k].nodes.slice(1)); v = this.edges[k].from; } r.unshift(this.vert[t.o]); return r; }
}
