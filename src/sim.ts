// The city as numbers. No rendering in here: visuals read this state and follow it.
import { h, clamp } from './rng.ts';
import { GRANTS, LOW_END, NEWCOMERS, POLICIES, POLICY, PROJECTS, SITES_PER_TRUCK, shopName, shopSize, type ProjectDef } from './catalogue.ts';
import { Transit, MODELS, PRICES, STOP_COST, STOP_DAYS, DELIVERY, COLORS, type TransitSave } from './transit.ts';
import { DAY, Net, type Control, type Cross, type JState } from './net.ts';
import { area, centroid, HALF, type BinDef, type BuildingDef, type CityMap, type Kind, type Surf } from './map.ts';

export type Works = 'none' | 'consent' | 'tender' | 'works' | 'done';
export interface BState {
  kind: Kind; lv: number;
  cond: number;      // 1 = fresh, 0 = falling apart
  chaos: number;     // share of flats with their own balcony/insulation idea
  tags: number;      // how much of the reachable wall is covered in graffiti
  buff: number;      // how much of it was painted over in a colour that almost matches
  works: Works; t: number; consent: number; palette: number;
  derelict: boolean; clean: boolean;
  build: number;     // 1 = standing, below 1 = construction progress, below 0 = cleared plot
  dur: number;       // days the construction takes
  full: boolean;     // the city offered to pay residents' share too
  rich: number;      // how much the residents earn, 0..1; follows the state of the neighbourhood over a year or two
  shops?: string[];  // what trades behind each shopfront right now
}
/** Every street and path has its own surface and its own state. Roads come first, footpaths after them. */
export interface StreetState { c: number; w: number; m: number; t: number; /** How much of its paint is left, 0 to 1. */ k: number; /** Days left of painting new markings. */ p: number }
export const WALKS = ['Grey paving tiles', 'Small interlocking pavers', 'Asphalt', 'Dirt track', 'Old concrete slabs'] as const;
const ROAD_KIND: Record<Surf, string> = { asphalt: 'Asphalt', sett: 'Cobblestone', concrete: 'Concrete plates', dirt: 'Dirt and gravel', tiles: 'Paving' };
/** Digging and paving, then painting the lines. */
export const WORKS_DAYS = 23, PAINT_DAYS = 5;
export const paintWord = (k: number) => (k < 0.08 ? 'missing' : k < 0.35 ? 'almost gone' : k < 0.7 ? 'worn' : k < 0.92 ? 'clear' : 'fresh');
export const condWord = (c: number) => (c < 0.2 ? 'destroyed' : c < 0.42 ? 'badly worn' : c < 0.68 ? 'patched and old' : c < 0.88 ? 'decent' : 'like new');
export interface BinState { fill: number; n: number; mode: 'street' | 'screened' | 'underground'; works: number; next: 'screened' | 'underground' | null; load: number; served: number }
export interface Policy { trucks: number; roads: number; paint: number; greens: number; balcony: number; vacant: number; graffiti: number; buses: number }
/** How a policy is going, in numbers the interface can draw. */
export interface Status { label: string; now: number; from: number; text: string; pace: string; good: boolean }
export interface Note { day: number; text: string; b?: number; bin?: number; street?: number; jn?: number; stop?: number; line?: number; good?: boolean }
/** One calendar year of money. The total is fixed on 1 January; whatever is left on 31 December is gone. */
export interface Budget { year: number; tax: number; grants: number; upkeep: number; projects: number; paid: { day: number; text: string; cost: number }[] }
export interface PastYear { year: number; tax: number; grants: number; upkeep: number; projects: number; lost: number }
export type TaxGroup = 'old' | 'new' | 'houses' | 'shops' | 'industry' | 'vacant';
export interface Save { v: 2; bus: TransitSave; jn: JState[]; cross: Cross[]; jams: number[]; budget: Budget; past: PastYear[]; grants: { id: string; left: number }[]; taken: Record<string, number>; streets: StreetState[]; since: Partial<Record<keyof Policy, { day: number; from: number }>>; hist: { day: number; m: Record<keyof Policy, number> }[]; day: number; approval: number; policy: Policy; b: BState[]; bins: BinState[]; litter: number[]; green: number[]; notes: Note[] }

export const G = 32, CELL = (HALF * 2) / G;
export const cellOf = (x: number, z: number) => clamp(Math.floor((z + HALF) / CELL), 0, G - 1) * G + clamp(Math.floor((x + HALF) / CELL), 0, G - 1);
export const COST = { screened: 6000, underground: 45000, signs: 3000, lights: 90000, unlight: 8000, crossing: 6000, uncross: 2000 };
/** Power and repairs for one set of traffic lights, a year. */
export const LIGHTS_YEAR = 5000;
export const CONTROL = ['Nobody has priority', 'Main road and yield signs', 'Traffic lights'] as const;
const BROKE = 'Not enough left in this year\'s budget.';
export const CONSENT_NEEDED = 0.67;
const NOTICE = 30;
const START = Date.UTC(2027, 4, 3);
export const dateOf = (day: number) => new Date(START + day * 864e5);
const HOMES: Kind[] = ['panel', 'brick', 'newb', 'house'];

export class Sim {
  s: Save;
  readonly homes: number[]; // households per building
  readonly siteOf: number[]; // garbage site each building uses
  readonly pos: [number, number][];
  readonly areas: number[];
  private readonly street: number[]; // the street each building stands on
  private readonly avenue: number[]; // the nearest big street that can be heard from it
  private readonly around = new Map<number, number[]>(); // homes that shop here
  /** Sites emptied on the latest day, so trucks on the street know where to go. */
  collected: number[] = [];

  readonly defs: BuildingDef[]; readonly map: CityMap; readonly len: number[];
  readonly binDefs: BinDef[];
  readonly net: Net; readonly transit: Transit; private stale = true;

  constructor(map: CityMap, save?: Save) {
    const defs = map.buildings, binDefs = map.bins; this.map = map; this.net = new Net(map); this.transit = new Transit(map, this.net);
    this.len = [...map.roads, ...map.foot].map((r) => r.p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - r.p[i - 1][0], q[1] - r.p[i - 1][1]) : 0), 0));
    this.defs = defs; this.binDefs = binDefs;
    this.pos = defs.map((d) => centroid(d.p));
    this.areas = defs.map((d) => area(d.p));
    this.homes = defs.map((d, i) => (HOMES.includes(d.k) ? Math.max(1, Math.round((this.areas[i] * d.lv) / 95)) : 0));
    this.siteOf = this.pos.map(([x, z]) => {
      let b = 0, bd = Infinity;
      binDefs.forEach((s, i) => { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = i; } });
      return b;
    });
    this.street = this.pos.map(([x, z]) => { let b = -1, bd = 45; map.roads.forEach((r, i) => { if (!r.depot) for (const q of r.p) { const d = Math.hypot(q[0] - x, q[1] - z) + (r.c > 1 ? 0 : 6); if (d < bd) { bd = d; b = i; } } }); return b; });
    this.avenue = this.pos.map(([x, z]) => { let b = -1, bd = 80; map.roads.forEach((r, i) => { if (r.c > 2) for (let k = 1; k < r.p.length; k++) { const [ax, az] = r.p[k - 1], dx = r.p[k][0] - ax, dz = r.p[k][1] - az, u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)), d = Math.hypot(ax + dx * u - x, az + dz * u - z); if (d < bd) { bd = d; b = i; } } }); return b; });
    defs.forEach((d, i) => { if (d.shops?.length) this.around.set(i, this.pos.flatMap(([x, z], j) => (HOMES.includes(defs[j].k) || defs[j].k === 'site') && Math.hypot(x - this.pos[i][0], z - this.pos[i][1]) < 230 ? [j] : [])); });
    if (save && save.policy.graffiti === undefined) { save.policy.graffiti = 0; save.hist = []; save.b.forEach((b, i) => { b.tags = this.startTags(i, b.works === 'done'); b.buff = 0; }); }
    if (save && save.policy.paint === undefined) { save.policy.paint = 0; save.hist = []; save.streets.forEach((q, i) => { q.k = this.startPaint(i); q.p = 0; }); save.cross?.forEach((c, i) => (c.k = clamp(this.startPaint(c.r) + h(i, 45) * 0.35))); }
    this.s = save ?? this.fresh();
    if (!save) this.s.b.forEach((b, i) => { b.consent = this.consentGoal(i); });
    if (save) save.b.forEach((b, i) => { this.homes[i] = HOMES.includes(b.kind) && b.build === 1 ? Math.max(1, Math.round((this.areas[i] * b.lv) / 95)) : 0; });
    if (this.s.jn?.length !== this.net.junctions.length) this.s.jn = this.net.start(); this.s.cross ??= this.net.startCross().map((c, i) => ({ ...c, k: clamp(this.startPaint(c.r) + h(i, 45) * 0.35) })); this.s.jams ??= []; if (this.s.policy.buses === undefined) { this.s.policy.buses = 1; this.s.hist = []; } if (this.s.bus) this.transit.s = this.s.bus; else this.s.bus = this.transit.fresh(); this.s.bus.price ??= 2; this.retraffic(); this.retraffic(); /* the second time with the cars that buses have replaced */
    if (!this.s.budget) { // a new city, or one saved before there were yearly budgets
      const p = this.s.policy as Policy & { reno?: number }, old = this.s as Save & { money?: number }; delete p.reno; delete old.money; delete this.s.since['reno' as keyof Policy]; p.roads = Math.min(2, p.roads);
      this.s.b.forEach((b, i) => { if (defs[i].shops) b.shops ??= defs[i].shops!.map((q) => q[2]); b.rich ??= clamp(this.richGoal(i) + (h(defs[i].id, 31) - 0.5) * 0.12); });
      Object.assign(this.s, { past: [], grants: [], taken: {} }); this.ride(); this.openBudget(this.yearLeft());
    }
    this.rerun();
  }

  /** Walls everybody can reach and nobody owns get painted first. */
  private prone(i: number) { return { panel: 0.85, brick: 0.9, newb: 0.4, house: 0.12, garage: 1, retail: 0.7, public: 0.75, industrial: 1, church: 0, site: 0 }[this.defs[i].k]; }
  private startTags(i: number, renovated: boolean) { return this.prone(i) * (0.25 + h(this.defs[i].id, 9) * 0.7) * (renovated ? 0.25 : 1); }
  private fresh(): Save {
    const b = this.defs.map((d, i): BState => {
      const r = (n: number) => h(d.id, n);
      const old = { panel: 0.12 + r(1) * 0.45, brick: 0.15 + r(1) * 0.5, newb: 0.7 + r(1) * 0.3, house: 0.1 + r(1) * 0.7, garage: r(1) * 0.6, retail: 0.3 + r(1) * 0.5, public: 0.25 + r(1) * 0.5, industrial: r(1) * 0.5, church: 0.85, site: 1 }[d.k];
      const renovated = d.k === 'panel' && r(2) < 0.13;
      return {
        kind: d.k, lv: d.lv, cond: renovated ? 0.9 : old, chaos: renovated ? 0 : { panel: 0.55 + r(3) * 0.35, brick: 0.3 + r(3) * 0.4, newb: 0.08 }[d.k as string] ?? 0, tags: this.startTags(i, renovated), buff: 0,
        works: renovated ? 'done' : 'none', t: 0, consent: 0.1 + r(4) * 0.4, palette: Math.floor(r(5) * 6),
        derelict: d.k === 'house' && r(6) < 0.3, clean: false, full: false, rich: undefined as unknown as number, build: d.k === 'site' ? 0.1 + r(7) * 0.7 : 1, dur: 480,
      };
    });
    const load = this.binDefs.map(() => 0);
    this.homes.forEach((n, i) => (load[this.siteOf[i]] += n));
    const bins = this.binDefs.map((_, i): BinState => {
      const n = clamp(Math.round(load[i] / 45), 2, 5);
      return { fill: 0.4 + h(i, 91) * 1.1, n, mode: 'street', works: 0, next: null, load: load[i], served: 0 };
    });
    const grid = (seed: number, lo: number, hi: number) => Array.from({ length: G * G }, (_, i) => lo + h(i, seed) * (hi - lo));
    return { v: 2, bus: undefined as unknown as TransitSave, jn: undefined as unknown as JState[], cross: undefined as unknown as Cross[], jams: [], streets: this.freshStreets(), since: {}, hist: [], day: 0, budget: undefined as unknown as Budget, past: [], grants: [], taken: {}, approval: 0.36, policy: { trucks: 2, roads: 1, paint: 0, greens: 1, balcony: 0, vacant: 0, graffiti: 0, buses: 1 }, b, bins, litter: grid(11, 0.25, 0.7), green: grid(13, 0.2, 0.55), notes: [] };
  }

  /** Paint wears on its own clock: some streets were done lately, some never again. */
  private startPaint(i: number) { const r = this.map.roads[i]; if (!r) return 0; const s = [...(r.name ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, r.name ? 11 : i * 19), v = h(s, 41); return v < 0.28 ? h(s, 42) * 0.06 : clamp((v < 0.8 ? 0.15 + h(s, 43) * 0.4 : 0.75 + h(s, 43) * 0.2) + (h(i, 44) - 0.5) * 0.12, 0.08); }
  private lines(i: number) { const r = this.map.roads[i]; return !!r && !r.depot && r.c > 2 && (r.s ?? 'asphalt') === 'asphalt'; }
  /** Whether a street has anything painted on it: lane lines or crossings. */
  marked(i: number) { const r = this.map.roads[i]; return !!r && !r.depot && (this.lines(i) || this.s.cross.some((c) => c.r === i)); }
  /** Paint left on one street, its crossings included. */
  paintOf(i: number) { const own = this.s.cross.filter((c) => c.r === i && !c.t), w = this.lines(i) ? this.len[i] : 0, n = w + own.length * 15; return n ? ((this.s.streets[i].k * w) + own.reduce((a, c) => a + c.k * 15, 0)) / n : this.s.streets[i].k; }
  paintAvg() { let a = 0, n = 0; this.s.streets.forEach((q, i) => { if (this.lines(i)) { a += q.k * this.len[i]; n += this.len[i]; } }); for (const c of this.s.cross) if (!c.t) { a += c.k * 15; n += 15; } return n ? a / n : 1; }
  paintCost(i: number) { const r = this.map.roads[i]; return Math.max(1000, Math.round(((this.lines(i) ? this.len[i] * (r.c === 4 ? 9 : 5) : 0) + this.s.cross.filter((c) => c.r === i).length * 700) / 1000) * 1000); }
  repaint(i: number): string | null { const q = this.s.streets[i]; if (q.t > 0 || q.p > 0) return 'A crew is already at work here.'; const e = this.pay(this.paintCost(i), `New markings, ${this.streetName(i)}`); if (e) return e; q.p = PAINT_DAYS; return null; }
  repaintCrossing(i: number): string | null { const all = this.net.twins(this.s.cross[i], this.s.cross), e = this.pay(1000 * all.length, `Crossing repainted, ${this.streetName(this.s.cross[i].r)}`); if (e) return e; for (const c of all) c.k = 1; this.stale = true; return null; }
  /** How far the painters have come along a street, 0 to 1, and where on it a crossing lies. */
  painted(i: number) { const q = this.s.streets[i]; return q.p > 0 ? 1 - q.p / (PAINT_DAYS + 1) : 0; }
  crossAt(c: Cross) { const p = this.map.roads[c.r].p; let at = 0, best = 0, bd = 1e9; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) || 0.01, u = clamp(((c.x - p[i - 1][0]) * (p[i][0] - p[i - 1][0]) + (c.z - p[i - 1][1]) * (p[i][1] - p[i - 1][1])) / l, 0, l), d = Math.hypot(p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * u) / l - c.x, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * u) / l - c.z); if (d < bd) { bd = d; best = at + u; } at += l; } return best / (at || 1); }
  private endPaint(i: number) { const q = this.s.streets[i]; q.p = 0; q.k = 1; for (const c of this.s.cross) if (c.r === i) c.k = 1; this.stale = true; }
  private paintDay() {
    const s = this.s, crew = s.policy.paint, wear = (i: number) => (0.25 + 0.75 * clamp(this.net.roadQ[i] / 700)) / 800;
    s.streets.forEach((q, i) => { if (i >= this.map.roads.length) return; if (q.p > 0) { if (--q.p <= 0) this.endPaint(i); } else if (!q.t) q.k = Math.max(0, q.k - wear(i)); });
    for (const c of s.cross) if (!c.t) c.k = Math.max(0, c.k - wear(c.r) * 1.25);
    if (crew && s.day % 2 === 0) { const c = s.cross.filter((q) => !q.t && q.k < 0.5 && !s.streets[q.r].t).sort((a, b) => a.k - this.net.roadQ[a.r] / 2000 - b.k + this.net.roadQ[b.r] / 2000)[0]; if (c) for (const q of this.net.twins(c, s.cross)) q.k = 1; }
    if (crew > 1 && s.day % 3 === 0) { let b = -1, v = 0; s.streets.forEach((q, i) => { if (!this.lines(i) || q.t || q.p || q.k > 0.5) return; const w = 0.6 - q.k + this.map.roads[i].c * 0.1; if (w > v) { v = w; b = i; } }); if (b >= 0) s.streets[b].p = PAINT_DAYS; }
  }

  private freshStreets(): StreetState[] {
    const name = (s = '') => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
    const roads = this.map.roads.map((r, i): StreetState => {
      const s = name(r.name) + (r.name ? 0 : i * 17), base = r.name ? 0.15 + h(s, 1) * 0.65 : h(i, 2) * 0.8; // one street, mostly one state
      const c = r.q ?? clamp(base + (h(i, 3) - 0.5) * 0.3 + (r.c === 4 ? 0.12 : 0)), k = h(s, 4);
      return { c, w: clamp(0.08 + h(s, 5) * 0.72 + (h(i, 6) - 0.5) * 0.3), m: k < 0.42 ? 0 : k < 0.6 ? 1 : k < 0.8 ? 2 : k < 0.92 ? 4 : 3, t: 0, k: this.startPaint(i), p: 0 };
    });
    const mat: Partial<Record<Surf, number>> = { tiles: 0, asphalt: 2, dirt: 3, concrete: 4, sett: 1 };
    const foot = this.map.foot.map((f, i): StreetState => { const k = h(i, 7), m = f.s ? (f.s === 'tiles' && k < 0.35 ? 1 : mat[f.s]!) : k < 0.4 ? 2 : k < 0.7 ? 4 : 3; return { c: 0, w: 0.1 + h(i, 8) * 0.75, m, t: 0, k: 0, p: 0 }; });
    return [...roads, ...foot];
  }
  streetName(i: number) { return this.map.roads[i]?.name ?? (i < this.map.roads.length ? (this.map.roads[i].depot ? 'Bus depot' : this.map.roads[i].aisle ? 'Car park' : 'Yard alley') : 'Footpath'); }
  roadKind(i: number) { return ROAD_KIND[this.map.roads[i]?.s ?? 'asphalt']; }
  resurfaceCost(i: number) { return Math.max(2000, Math.round((this.len[i] * (this.map.roads[i]?.w ?? 1.5) * 38) / 1000) * 1000); }
  /** Dig a street up now; it is torn open for about a month and then it is new. */
  resurface(i: number): string | null {
    const s = this.s.streets[i]; if (s.t > 0) return 'Already dug up.'; if (s.p > 0) return 'The markings are being painted.';
    const e = this.pay(this.resurfaceCost(i), `New asphalt, ${this.streetName(i)}`); if (e) return e;
    s.t = WORKS_DAYS; return null;
  }

  get date() { return dateOf(this.s.day); }
  note(text: string, extra: Partial<Note> = {}) { this.s.notes.unshift({ day: this.s.day, text, ...extra }); this.s.notes.length = Math.min(this.s.notes.length, 30); }
  name(i: number) { return this.defs[i].addr ?? { panel: 'Unnamed panelka', brick: 'Old block', newb: 'New block', house: 'Small house', garage: 'Garages', retail: 'Shop building', public: 'Public building', industrial: 'Workshop', church: 'Church', site: 'Building site' }[this.s.b[i].kind]; }

  // ---- money ----
  /** Share of the current year that is still to come. */
  private yearLeft() { const d = this.date, y = d.getUTCFullYear(); return (Date.UTC(y, 11, 31) - d.getTime()) / 864e5 / this.yearDays(); }
  private yearDays() { const y = this.date.getUTCFullYear(); return (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 864e5; }
  daysLeft() { return Math.round(this.yearLeft() * this.yearDays()); }
  /** What all services and rules cost in a full year. */
  upkeep() { return POLICIES.reduce((a, d) => a + d.cost[this.s.policy[d.key]], 0) + this.lights() * LIGHTS_YEAR + this.transit.cost(); }
  lights() { return this.s.jn.filter((q) => q.c === 2 || q.next === 2).length; }
  /** Upkeep still to be paid this year. It is set aside, so projects can never eat it. */
  reserved() { return this.upkeep() * this.yearLeft(); }
  total() { return this.s.budget.tax + this.s.budget.grants; }
  free() { const b = this.s.budget; return b.tax + b.grants - b.upkeep - b.projects - this.reserved(); }
  can(cost: number) { return this.free() >= cost; }
  private pay(cost: number, text: string): string | null { if (!this.can(cost)) return BROKE; const b = this.s.budget; b.projects += cost; b.paid.unshift({ day: this.s.day, text, cost }); b.paid.length = Math.min(b.paid.length, 60); return null; }
  private openBudget(share = 1) { this.s.budget = { year: this.date.getUTCFullYear(), tax: Math.round(this.taxes().total * share), grants: 0, upkeep: 0, projects: 0, paid: [] }; }
  private newYear() {
    const s = this.s, o = s.budget, lost = Math.max(0, Math.round(o.tax + o.grants - o.upkeep - o.projects)); s.past.unshift({ year: o.year, tax: o.tax, grants: o.grants, upkeep: Math.round(o.upkeep), projects: o.projects, lost }); s.past.length = Math.min(s.past.length, 12);
    this.openBudget(); for (const g of s.grants) { const d = GRANTS.find((q) => q.id === g.id); if (d) s.budget.grants += d.amount; g.left--; } s.grants = s.grants.filter((g) => g.left > 0);
    // Upkeep must fit the new budget; the dearest service is cut first.
    const cut: string[] = []; while (this.upkeep() > this.total()) { const d = POLICIES.filter((q) => q.cost[s.policy[q.key]] > 0).sort((a, b) => b.cost[s.policy[b.key]] - a.cost[s.policy[a.key]])[0]; if (!d) break; this.s.policy[d.key]--; cut.push(d.title); }
    while (this.upkeep() > this.total()) { const w = [...this.transit.flows].filter(([, f]) => f.n && f.cost > f.fares).sort((a, b) => b[1].cost - b[1].fares - a[1].cost + a[1].fares)[0]; if (!w) break; for (const b of s.bus.buses) if (b.line === w[0]) b.line = -1; cut.push(`bus line ${this.transit.line(w[0])!.no}`); this.ride(); }
    const k = (n: number) => `€${Math.round(n / 1000).toLocaleString('en')}k`; this.note(`Budget ${s.budget.year}: ${k(this.total())} to spend.${lost > 500 ? ` ${k(lost)} left over from ${o.year} is gone.` : ''}`, { good: true }); if (cut.length) this.note(`Not enough money for all services. Cut back: ${[...new Set(cut)].join(', ')}.`, { good: false });
  }
  /** Starts a funding programme: its first payment lands in this year's budget at once. */
  takeGrant(id: string): string | null {
    const s = this.s, d = GRANTS.find((g) => g.id === id)!; if (!this.grantFree(id)) return 'Already running.';
    s.budget.grants += d.amount; s.taken[id] = s.budget.year; if (d.years > 1) s.grants.push({ id, left: d.years - 1 }); this.note(`${d.title}: €${d.amount / 1000}k received.`, { good: true }); return null;
  }
  grantFree(id: string) { return !this.s.grants.some((g) => g.id === id) && this.s.taken[id] !== this.s.budget.year; }
  /** Next year's money if nothing changed from today. */
  forecast() { const tax = this.taxes().total, grants = this.s.grants.reduce((a, g) => a + (GRANTS.find((d) => d.id === g.id)?.amount ?? 0), 0), upkeep = this.upkeep(); return { tax, grants, upkeep, free: tax + grants - upkeep }; }
  /** City shares of blocks that have signed and wait for their contractor or for money. */
  waiting() { return this.s.b.reduce((a, b, i) => (b.works === 'tender' ? { n: a.n + 1, cost: a.cost + this.renoCost(i) } : a), { n: 0, cost: 0 }); }

  /** How pleasant a spot is, 0..1: clean, green, decent street, no graffiti, not too much traffic. */
  place(i: number) { const s = this.s, c = cellOf(...this.pos[i]), q = s.streets[this.street[i]]; return clamp((1 - s.litter[c]) * 0.32 + s.green[c] * 0.22 + (q ? q.c * 0.6 + q.w * 0.4 : 0.4) * 0.28 + (1 - s.b[i].tags) * 0.18 - this.disturbed(i) * 0.4 + 0.03); }
  /** Who the building attracts in the long run. */
  richGoal(i: number) { const b = this.s.b[i]; return clamp({ newb: 0.5, house: 0.32, brick: 0.2, panel: 0.17 }[b.kind as string] ?? 0) + (b.works === 'done' ? 0.18 : 0) + (b.cond - 0.4) * 0.12 + (this.place(i) - 0.45) * 0.6; }
  /** How good business is at this address, 0..1. */
  trade(i: number) { let w = 0, n = 0; for (const j of this.around.get(i) ?? []) { w += this.s.b[j].rich * this.homes[j]; n += this.homes[j]; } return clamp((n ? w / n : 0.2) * 0.75 + this.place(i) * 0.5); }
  /** Who decides about a building. The city and the state pay the city no property tax. */
  who(i: number) { return this.defs[i].own?.o ?? 'private'; }
  /** Yearly tax of one building: its homes, its shops, its workshops. */
  taxOf(i: number): { homes: number; shops: number[]; other: number; total: number } {
    const b = this.s.b[i], up = b.build === 1, d = this.defs[i], t = up && b.shops ? this.trade(i) : 0, homes = up && !b.derelict ? this.homes[i] * (30 + 290 * clamp(b.rich)) : 0, shops = up ? (b.shops ?? []).map((q) => shopSize(q) * 0.6 * t) : [];
    const other = !up || this.who(i) !== 'private' ? 0 : b.derelict ? (this.s.policy.vacant && !this.notice('vacant') ? 1500 : 0) : { industrial: 3.5, garage: 2, retail: 2 }[d.k as string] ?? 0; const rest = b.derelict ? other : other * this.areas[i]; return { homes, shops, other: rest, total: homes + shops.reduce((a, q) => a + q, 0) + rest };
  }
  taxes(): Record<TaxGroup | 'total', number> {
    const o = { old: 0, new: 0, houses: 0, shops: 0, industry: 0, vacant: 0, total: 0 };
    this.s.b.forEach((b, i) => { const t = this.taxOf(i); o[b.kind === 'newb' ? 'new' : b.kind === 'house' ? 'houses' : 'old'] += t.homes; o.shops += t.shops.reduce((a, q) => a + q, 0); o[b.derelict ? 'vacant' : 'industry'] += t.other; o.total += t.total; }); return o;
  }

  /** What a project would touch right now, and the city's price for it. */
  plan(p: ProjectDef, n: number) { const ids = p.targets(this, n); return { ids, cost: ids.reduce((a, i) => a + p.cost(this, i), 0) }; }
  launch(id: string, n: number): string | null {
    const p = PROJECTS.find((q) => q.id === id)!, { ids, cost } = this.plan(p, n); if (!ids.length) return 'Nothing left to do.'; if (!p.later && !this.can(cost)) return BROKE;
    const b = this.s.budget, before = b.paid.length; for (const i of ids) { const e = p.start(this, i); if (e) return e; }
    if (!p.later) { b.paid.splice(0, Math.max(0, b.paid.length - before), { day: this.s.day, text: `${p.title}: ${ids.length} ${p.unit[ids.length > 1 ? 1 : 0]}`, cost }); } this.note(p.later ? `${ids.length} ${p.unit[ids.length > 1 ? 1 : 0]} offered renovation. Residents are meeting.` : `${p.title}: work starts at ${ids.length} ${p.unit[ids.length > 1 ? 1 : 0]}.`, p.at(ids[0])); return null;
  }
  renoCost(i: number) { return Math.round((this.homes[i] * (this.s.b[i].full ? 2400 : 1500)) / 1000) * 1000; }
  worksDays(i: number) { return 110 + this.s.b[i].lv * 9; }
  sitesPerDay() { return this.s.policy.trucks * SITES_PER_TRUCK; }

  /** A level is affordable if the rest of this year can carry it. */
  affords(key: keyof Policy, v: number) { const c = POLICY[key].cost; return c[v] <= c[this.s.policy[key]] || (c[v] - c[this.s.policy[key]]) * this.yearLeft() <= this.free(); }
  setPolicy(key: keyof Policy, v: number): string | null { if (this.s.policy[key] === v) return null; if (!this.affords(key, v)) return BROKE; this.s.policy[key] = v; this.s.since[key] = { day: this.s.day, from: this.metrics()[key] }; return null; }
  renovated() { const old = this.s.b.filter((b) => (b.kind === 'panel' || b.kind === 'brick') && b.build === 1); return old.filter((b) => b.works === 'done').length / old.length; }
  /** Rules about private property only bite once the notice period is over. */
  notice(key: 'balcony' | 'vacant') { const s = this.s.since[key]; return s ? Math.max(0, NOTICE - (this.s.day - s.day)) : 0; }
  metrics(): Record<keyof Policy, number> {
    const s = this.s, old = s.b.filter((b) => (b.kind === 'panel' || b.kind === 'brick') && b.build === 1);
    return { trucks: s.bins.filter((b) => b.fill > 1).length / s.bins.length, roads: this.streetAvg(), paint: this.paintAvg(), greens: s.green.reduce((a, b) => a + b, 0) / s.green.length, balcony: old.reduce((a, b) => a + b.chaos, 0) / old.length, buses: this.transit.care(), vacant: s.b.filter((b) => b.derelict).length / Math.max(1, s.b.filter((b) => b.kind === 'house').length), graffiti: this.tagAvg() };
  }
  /** Share of reachable wall under paint, weighted by how exposed it is. */
  tagAvg() { let a = 0, n = 0; this.s.b.forEach((b, i) => { const w = this.prone(i); a += b.tags * w; n += w; }); return a / n; }
  cleanCost(i: number) { return Math.max(1000, Math.round((Math.sqrt(this.areas[i]) * 4 * 22) / 1000) * 1000); }
  /** Sandblast and repaint one building's ground floor. It stays clean until someone comes back with a can. */
  cleanWalls(i: number): string | null { const b = this.s.b[i], c = this.cleanCost(i); if (b.tags < 0.04 && b.buff < 0.04) return 'Nothing to clean.'; const e = this.pay(c, `Walls cleaned, ${this.name(i)}`); if (e) return e; b.tags = b.buff = 0; return null; }
  private streetAvg() { let a = 0, n = 0; this.map.roads.forEach((r, i) => { if (r.depot) return; const w = this.len[i] * (r.c > 1 ? 2 : 0.6); a += (this.s.streets[i].c * 0.6 + this.s.streets[i].w * 0.4) * w; n += w; }); return a / n; }
  status(key: keyof Policy): Status {
    const s = this.s, v = s.policy[key], now = this.metrics()[key], since = s.since[key], start = since?.day ?? 0, pc = (x: number) => Math.round(x * 100) + '%';
    const past = s.hist.filter((q) => q.day >= start + (key === 'balcony' || key === 'vacant' ? NOTICE : 0)), ref = past.findLast((q) => q.day <= s.day - 60) ?? past[0], days = ref ? s.day - ref.day : 0, rate = ref && days >= 20 ? ((now - ref.m[key]) / days) * 30 : null;
    const { label } = POLICY[key], up = !!POLICY[key].up;
    const left = key === 'balcony' || key === 'vacant' ? this.notice(key) : 0;
    let pace = '';
    if (left && v > 0) pace = `Notices are out. The rule takes effect in ${left} days.`;
    else if (rate === null) pace = since ? `Changed ${s.day - start < 1 ? 'today' : `${s.day - start} days ago`}. First results show within weeks.` : `Measuring. The first trend shows after ${Math.max(1, 20 - Math.floor(s.day))} more days.`;
    else if (Math.abs(rate) < 0.0008) pace = 'Holding steady.';
    else { const goal = rate > 0 ? 1 : 0, m = Math.abs((goal - now) / rate); pace = `${rate > 0 ? 'Rising' : 'Falling'} about ${(Math.abs(rate) * 100).toFixed(1)} points a month` + (rate > 0 === up && (key === 'balcony' || key === 'vacant' || key === 'graffiti') ? `, ${m < 18 ? Math.round(m) + ' months' : Math.round(m / 12) + ' years'} to finish at this pace.` : '.'); }
    return { label, now, from: since?.from ?? now, text: pc(now), pace, good: rate === null || Math.abs(rate) < 0.0008 || rate > 0 === up };
  }
  /** A place where this policy is easiest to see. */
  example(key: keyof Policy): Partial<Note> {
    const s = this.s, top = <T>(a: T[], f: (x: T, i: number) => number) => a.reduce((m, x, i) => { const v = f(x, i); return v > m[0] ? [v, i] : m; }, [-Infinity, 0])[1], mid = (i: number) => -Math.hypot(...this.pos[i]) / 2000;
    if (key === 'trucks') return { bin: top(s.bins, (b) => b.fill) };
    if (key === 'roads') return { street: top(this.map.roads, (r, i) => (r.c < 2 || this.len[i] < 40 ? -9 : (s.streets[i].t > 0 ? 5 : 0) - s.streets[i].c)) };
    if (key === 'paint') return { street: top(this.map.roads, (r, i) => (!this.lines(i) || this.len[i] < 40 ? -9 : (s.streets[i].p > 0 ? 5 : 0) - s.streets[i].k + r.c * 0.1)) };
    if (key === 'buses') { const w = s.bus.buses.filter((b) => b.line >= 0 && b.t <= 0).sort((a, b) => a.k - b.k)[0]; return w ? { line: w.line } : {}; }
    if (key === 'greens') return { b: top(s.b, (b, i) => (b.kind === 'panel' ? 1 + mid(i) : -9)) };
    if (key === 'balcony') return { b: top(s.b, (b, i) => (b.kind === 'panel' && b.works === 'none' ? b.chaos + mid(i) : -9)) };
    if (key === 'graffiti') return { b: top(s.b, (b, i) => (b.build === 1 && b.kind !== 'garage' ? b.tags + b.buff * 0.3 + mid(i) : -9)) };
    return { b: top(s.b, (b, i) => (b.build < 1 && this.defs[i].k === 'house' ? 3 : b.derelict ? 2 : -9) + mid(i)) };
  }
  /** Why residents lean the way they do. Values add up to the share that will eventually sign. */
  reasons(i: number): { text: string; v: number }[] {
    const b = this.s.b[i], [x, z] = this.pos[i], near = this.pos.filter(([X, Z], j) => j !== i && this.s.b[j].works === 'done' && Math.hypot(X - x, Z - z) < 160).length, out = [
      { text: 'Always up for it', v: 0.36 },
      { text: b.cond < 0.35 ? 'The block is falling apart' : 'The block could use it', v: (1 - b.cond) * 0.3 },
      { text: this.s.approval < 0.45 ? 'They do not trust the city much' : 'They trust the city', v: (this.s.approval - 0.45) * 0.6 },
      { text: 'Already paid for their own insulation and balconies', v: -b.chaos * 0.16 },
      { text: near ? `Seen it work next door (${near} renovated nearby)` : 'Nobody nearby has done it yet', v: near ? Math.min(0.24, near * 0.08) : -0.03 }];
    if (this.s.policy.balcony) out.push({ text: 'Angry about the balcony rules', v: -[0, 0.03, 0.09][this.s.policy.balcony] });
    if (b.works === 'consent') out.push({ text: 'Meetings in the entrance hall', v: Math.min(0.24, (b.t / 240) * 0.24) });
    if (b.full) out.push({ text: 'The city pays their share too', v: 0.22 });
    return out;
  }
  consentGoal(i: number) { return clamp(this.reasons(i).reduce((a, r) => a + r.v, 0), 0.02, 0.98); }
  payInFull(i: number): string | null { const b = this.s.b[i]; if (b.full) return 'Already offered.'; b.full = true; return null; }

  /** Residents have to agree first; the city only offers. */
  offerRenovation(i: number): string | null {
    const b = this.s.b[i];
    if ((b.kind !== 'panel' && b.kind !== 'brick') || b.build < 1) return 'Only panel and old brick blocks qualify.';
    if (b.works !== 'none') return 'This block is already in the programme.';
    b.works = 'consent'; b.t = 0;
    return null;
  }
  upgradeBin(i: number, mode: 'screened' | 'underground'): string | null {
    const b = this.s.bins[i];
    if (b.works > 0) return 'Work is already under way here.';
    if (b.mode === mode || b.mode === 'underground') return 'Nothing to upgrade.';
    const e = this.pay(COST[mode], `${mode === 'screened' ? 'Container screen' : 'Underground containers'}, ${this.binDefs[i].street || 'container site'}`); if (e) return e;
    b.next = mode; b.works = mode === 'underground' ? 45 : 10;
    return null;
  }

  // ---- dev mode: jump over waiting. Each skip runs the same code that would have ended the stage. ----
  /** What can be skipped at one place right now. */
  skips(p: { jn: number } | { cross: number } | { b: number } | { street: number } | { bin: number } | { land: unknown } | { stop: number } | { line: number }): [string, () => string | null][] {
    if ('street' in p) return this.s.streets[p.street].t > 0 ? [['Finish the asphalt', () => { this.openStreet(p.street); return null; }]] : this.s.streets[p.street].p > 0 ? [['Finish the markings', () => { this.endPaint(p.street); return null; }]] : [];
    if ('bin' in p) return this.s.bins[p.bin].works > 0 ? [['Finish the works', () => { this.openSite(p.bin); return null; }]] : [];
    if ('stop' in p) { const q = this.transit.stop(p.stop); return q && q.t > 0 ? [['Finish the works', () => { this.transit.finishStop(q); this.rerun(); return null; }]] : []; }
    if ('jn' in p) return this.s.jn[p.jn].t > 0 ? [['Finish the works', () => { this.openJunction(p.jn); this.retraffic(); return null; }]] : [];
    if ('cross' in p) return this.s.cross[p.cross]?.t > 0 ? [['Finish the works', () => { for (const c of this.net.twins(this.s.cross[p.cross], this.s.cross)) c.t = 0; this.retraffic(); return null; }]] : [];
    if (!('b' in p)) return []; const i = p.b, b = this.s.b[i], day = () => { this.buildingDay(b, i); return null; };
    if (b.build < 0) return [['Skip demolition, start building', () => { b.build = -1e-6; return day(); }]];
    if (b.build < 1) return [['Finish construction', () => { b.build = 1 - 1e-6; return day(); }]];
    if (b.kind === 'house') return [['Sell to a developer', () => { this.sell(i, h(this.defs[i].id, this.s.day)); return null; }], ...(b.derelict ? [['Heirs agree and restore it', () => { this.restore(i); return null; }] as [string, () => string | null]] : [])];
    const agree = () => { b.consent = Math.max(b.consent, 0.8); return day(); };
    if (b.works === 'none' && (b.kind === 'panel' || b.kind === 'brick')) return [['Skip approval, residents sign now', () => this.offerRenovation(i) ?? agree()]];
    if (b.works === 'consent') return [['Skip approval, residents sign now', agree]];
    if (b.works === 'tender') return [['Skip the tender, start the works', () => { if (!this.can(this.renoCost(i))) return BROKE; b.t = 45; return day(); }]];
    if (b.works === 'works') return [['Finish the renovation', () => { b.t = this.worksDays(i); return day(); }]];
    return [];
  }
  /** Finishes everything already being built or repaired. Approvals and tenders are left alone. */
  finishWorks() {
    let n = 0; for (const q of this.s.bus.stops) if (q.t > 0) { this.transit.finishStop(q); n++; } for (const b of this.s.bus.buses) if (b.t > 0) { b.t = 0; n++; } this.s.jn.forEach((q, j) => { if (q.t > 0) { this.openJunction(j); n++; } }); for (const c of this.s.cross) if (c.t > 0) { c.t = 0; n++; } this.retraffic(); const go = (p: Parameters<Sim['skips']>[0]) => { for (const [, f] of this.skips(p)) { f(); n++; } };
    this.s.streets.forEach((q, i) => { if (q.t > 0) go({ street: i }); if (q.p > 0) go({ street: i }); }); this.s.bins.forEach((q, i) => { if (q.works > 0) go({ bin: i }); });
    this.s.b.forEach((b, i) => { if (b.build < 0) go({ b: i }); if (b.build < 1 || b.works === 'works') go({ b: i }); }); return n;
  }
  testMoney(n: number) { this.s.budget.grants += n; this.note(`Dev mode: €${Math.round(n / 1000).toLocaleString('en')}k added.`); }

  // ---- traffic ----
  /** Works out again who drives where. Called when something about the streets changed, and now and then. */
  private retraffic() {
    this.stale = false; const s = this.s; this.net.run({ ctl: s.jn, cross: s.cross, speed: (r) => (s.streets[r].t > 0 ? -1 : s.streets[r].c), demand: { homes: this.homes, rich: s.b.map((b) => b.rich ?? 0.28), pos: this.pos, shops: s.b.map((b) => (b.build === 1 ? (b.shops ?? []).filter((q) => q !== 'vacant').length : 0)), cut: this.transit.cut, less: (o, d) => this.transit.less(o, d) } });
    this.ride();
  }
  /** Who takes the bus now. Traffic answers to it on its next run. */
  private ride() { const s = this.s; this.transit.solve({ homes: this.homes, rich: s.b.map((b) => b.rich ?? 0.28), pos: this.pos, jobs: s.b.map((b, i) => (b.build < 1 || b.derelict ? 0 : (b.shops ?? []).filter((q) => q !== 'vacant').length * 22 + ({ public: 0.1, industrial: 0.03, retail: 0.05 }[b.kind as string] ?? 0) * this.areas[i] * b.lv)) }); }
  /** Something about the buses changed: riders first, then cars, then riders again on the new streets. */
  private rerun() { this.ride(); this.retraffic(); }

  // ---- buses ----
  /** Average quality of service over all residents, 0..1. */
  served() { let a = 0, n = 0; this.homes.forEach((w, i) => { a += (this.transit.serve[i] ?? 0) * w; n += w; }); return n ? a / n : 0; }
  addStop(x: number, z: number, road: number): string | null {
    const p = this.stopPlan(x, z, road); if (typeof p === 'string') return p; const e = this.pay(STOP_COST.build, `Bus stop, ${this.streetName(p.r)}`); if (e) return e; const S = this.s.bus; S.stops.push({ ...p, id: S.nid++, k: 0, c: 1, t: 3, next: 0 }); this.rerun(); return null;
  }
  /** Where a stop would go for a click here, or why it cannot. */
  stopPlan(x: number, z: number, road: number) {
    const p = this.transit.spot(x, z, road), r = p && this.map.roads[p.r]; if (!p || !r) return 'No street for a bus here.'; if (r.w < 5) return 'This street is too narrow for a bus stop.'; if (Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 20) return 'Too close to the edge of the district.';
    if (this.s.bus.stops.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 60 && q.tx * p.tx + q.tz * p.tz > 0.5)) return 'There is a stop close by already.'; if (this.net.junctions.some((J) => J.in.length > 1 && Math.hypot(J.x - p.x, J.z - p.z) < J.r + 12)) return 'Too close to the junction.'; if (this.s.cross.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.w / 2 + 9)) return 'Too close to a crossing.'; return p;
  }
  shelter(id: number): string | null { const q = this.transit.stop(id); if (!q || q.t) return 'A crew is already at work here.'; const e = this.pay(STOP_COST.shelter, `New shelter, ${this.transit.stopName(q)}`); if (e) return e; q.next = 2; q.t = STOP_DAYS; return null; }
  repairStop(id: number): string | null { const q = this.transit.stop(id); if (!q || q.t) return 'A crew is already at work here.'; const e = this.pay(STOP_COST.repair, `Shelter repaired, ${this.transit.stopName(q)}`); if (e) return e; q.next = q.k; q.t = 4; return null; }
  removeStop(id: number): string | null {
    const S = this.s.bus, q = this.transit.stop(id); if (!q) return null; const hit = S.lines.filter((l) => l.at.includes(id)), bad = hit.find((l) => this.transit.route(l.at.filter((p) => p !== id)).bad); if (bad) return `Line ${bad.no} cannot run without this stop. Change the line first.`;
    const e = this.pay(STOP_COST.remove, `Bus stop removed, ${this.transit.stopName(q)}`); if (e) return e; for (const l of hit) l.at = l.at.filter((p) => p !== id); S.stops = S.stops.filter((p) => p !== q); this.rerun(); return null;
  }
  /** Draws a line, or changes one. Lines cost nothing by themselves; the buses on them do. */
  saveLine(at: number[], id = 0): string | null { const S = this.s.bus, { bad } = this.transit.route(at); if (bad) return bad; let l = this.transit.line(id); if (l) l.at = [...at]; else { let no = 72; while (S.lines.some((q) => q.no === no)) no += 3; l = { id: S.nid++, no, color: COLORS.find((c) => !S.lines.some((q) => q.color === c)) ?? COLORS[S.nid % COLORS.length], at: [...at] }; S.lines.push(l); } this.rerun(); return null; }
  removeLine(id: number) { const S = this.s.bus; for (const b of S.buses) if (b.line === id) b.line = -1; S.lines = S.lines.filter((l) => l.id !== id); this.rerun(); return null; }
  spare(m: number) { return this.s.bus.buses.filter((b) => b.m === m && b.line < 0 && b.t <= 0); }
  /** Puts one more bus of a model on a line, or takes one off. */
  assign(line: number, m: number, d: 1 | -1): string | null {
    const S = this.s.bus, b = d > 0 ? this.spare(m).sort((p, q) => q.k - p.k)[0] : S.buses.filter((q) => q.line === line && q.m === m).sort((p, q) => p.k - q.k)[0]; if (!b) return d > 0 ? `No ${MODELS[m].name} is free in the depot.` : null;
    if (d > 0 && !this.can(MODELS[m].run * this.yearLeft())) return BROKE; b.line = d > 0 ? line : -1; this.rerun(); return null;
  }
  buyBus(m: number): string | null { if (this.s.bus.buses.length >= this.transit.bays.length) return `The depot is full: it holds ${this.transit.bays.length} buses. Sell one first.`; const e = this.pay(MODELS[m].price, `Bus, ${MODELS[m].name}`); if (e) return e; const S = this.s.bus; S.buses.push({ id: S.nid++, m, k: MODELS[m].old ? 0.5 : 1, line: -1, t: DELIVERY }); return null; }
  /** Sells the worst spare one. The money comes back to this year's budget. */
  sellBus(m: number): string | null { const S = this.s.bus, b = this.spare(m).sort((p, q) => p.k - q.k)[0]; if (!b) return 'Take one off its line first.'; const v = this.transit.worth(b); S.buses = S.buses.filter((q) => q !== b); this.s.budget.grants += v; return null; }
  overhauls(n: number) { const list = this.s.bus.buses.filter((b) => b.t <= 0 && b.k < MODELS[b.m].top - 0.12).sort((a, b) => a.k - (a.line >= 0 ? 1 : 0) - b.k + (b.line >= 0 ? 1 : 0)).slice(0, n); return { list, cost: list.reduce((a, b) => a + this.transit.overhaul(b), 0) }; }
  overhaul(n: number): string | null { const { list, cost } = this.overhauls(n); if (!list.length) return 'Nothing to do.'; const e = this.pay(cost, `Overhaul of ${list.length} bus${list.length > 1 ? 'es' : ''}`); if (e) return e; for (const b of list) b.k = MODELS[b.m].top; this.rerun(); return null; }
  setPrice(v: number) { this.s.bus.price = v; this.rerun(); return null; }
  private busDay() {
    const S = this.s.bus, { stops, buses } = this.transit.day(this.s.policy.buses); for (const id of stops) { const q = this.transit.stop(id)!; this.note(`${q.k ? 'Shelter finished' : 'New bus stop'}: ${this.transit.stopName(q)}.`, { stop: id, good: true }); } if (buses.length) this.note(buses.length > 1 ? `${buses.length} buses have arrived at the depot.` : `A ${MODELS[buses[0].m].name} has arrived at the depot.`, { good: true });
    if (stops.length || (this.s.day % 20 === 0 && S.lines.length)) this.ride();
  }

  carsADay(road: number) { return Math.round((this.net.roadQ[road] * DAY) / 100) * 100; }
  /** Share of all driving time that is lost in queues. */
  jam() { return this.net.total ? this.net.lost / this.net.total : 0; }
  /** What a street's traffic does to the people living on it, 0..1: noise, queues, and no safe way across. */
  nuisance(road: number) { if (road < 0) return 0; const n = this.net; return clamp(clamp(n.roadQ[road] / 1300) * 0.45 + clamp(n.roadLoad[road] - 0.55) * 0.25 + n.risk[road] * 0.6); }
  /** Traffic as felt at one building: its own street, and the big one around the corner. */
  disturbed(i: number) { const a = this.street[i], b = this.avenue[i], x = this.nuisance(a), y = this.nuisance(b); return a === b ? x : clamp(Math.max(x, y) * 0.7 + Math.min(x, y) * 0.3); }
  /** Average danger on foot, weighted by how many people want to get across. */
  danger() { let a = 0, w = 0; this.net.risk.forEach((r, i) => { const q = this.net.people[i] * this.len[i] * (this.net.roadQ[i] > 130 ? 1 : 0); a += r * q; w += q; }); return w ? a / w : 0; }
  junctionName(j: number) { const n = this.net.junctions[j].names; return n.length > 1 ? `${n[0]} × ${n[1]}` : n[0] ?? 'Junction'; }
  /** Name of the street that runs through a junction in one of its two directions. */
  wayName(j: number, g: 0 | 1) { const n = this.net; for (const c of [4, 3, 2]) for (const k of n.junctions[j].in) { const e = n.edges[k]; if (e.g === g && e.c === c && this.map.roads[e.road].name) return this.map.roads[e.road].name!; } return 'the side street'; }
  /** The junction where most time is lost, and the busy street that is hardest to cross. */
  worstJunction() { let b = -1, v = 0; this.net.jWait.forEach((w, j) => { const q = w * this.net.jq[j]; if (q > v) { v = q; b = j; } }); return b; }
  worstWalk() { let b = -1, v = 0; this.net.risk.forEach((r, i) => { const q = r * this.net.people[i]; if (q > v && this.len[i] > 40) { v = q; b = i; } }); return b; }
  /** What a crossing does where it is. */
  crossingKind(c: Cross): 'lit' | 'quiet' | 'busy' { return this.net.lightsAt(c, this.s.jn) >= 0 ? 'lit' : this.net.roadQ[c.r] < 350 ? 'quiet' : 'busy'; }
  controlCost(j: number, c: Control, main: 0 | 1) { const q = this.s.jn[j]; return c === q.c && main !== q.main ? 1000 : c === 2 ? COST.lights : (q.c === 2 ? COST.unlight : 0) + (c === 1 ? COST.signs : q.c === 1 ? 1000 : 0); }
  /** Whether this year's budget can carry new lights, including their power bill. */
  affordsControl(j: number, c: Control, main: 0 | 1) { return this.can(this.controlCost(j, c, main) + (c === 2 && this.s.jn[j].c !== 2 ? LIGHTS_YEAR * this.yearLeft() : 0)); }
  setControl(j: number, c: Control, main: 0 | 1 = 0): string | null {
    const q = this.s.jn[j]; if (q.t > 0) return 'A crew is already at work here.'; if (c === q.c && main === q.main) return null; if (!this.affordsControl(j, c, main)) return BROKE;
    const e = this.pay(this.controlCost(j, c, main), `${c === 2 ? 'Traffic lights' : c === 1 ? 'Main road signs' : 'Signs and lights removed'}, ${this.junctionName(j)}`); if (e) return e;
    q.next = c; q.main = main; q.t = c === 2 || q.c === 2 ? 21 : 2; if (c === q.c) this.stale = true; return null;
  }
  private openJunction(j: number) { const q = this.s.jn[j]; q.t = 0; q.c = q.next; this.stale = true; if (q.c === 2) this.note(`Traffic lights are working at ${this.junctionName(j)}.`, { jn: j, good: true }); }
  /** The crossings that would be painted for a click here: both sides of a divided street. */
  crossingPlan(x: number, z: number, road: number): Cross[] {
    const c = this.net.place(x, z, 30, road); if (!c) return []; const name = this.map.roads[c.r].name, all = [c];
    if (name) this.map.roads.forEach((r, k) => { if (k === c.r || r.name !== name || r.c < 2) return; for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; if (Math.abs(tx * c.tx + tz * c.tz) < 0.9) continue; const den = tx * c.tx + tz * c.tz, u = ((c.x - a[0]) * c.tx + (c.z - a[1]) * c.tz) / den, X = a[0] + tx * u, Z = a[1] + tz * u; if (u >= 0 && u <= l && Math.hypot(X - c.x, Z - c.z) < 30 && all.every((q) => Math.hypot(q.x - X, q.z - Z) > 4)) all.push({ x: X, z: Z, tx, tz, w: r.w, r: k, t: 0, k: 1 }); } });
    return all.filter((q) => !this.s.cross.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 12));
  }
  addCrossing(x: number, z: number, road: number): string | null {
    const list = this.crossingPlan(x, z, road); if (!list.length) return 'There is a crossing here already.'; if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 8) return 'Too close to the edge of the district.';
    const e = this.pay(COST.crossing * list.length, `Crossing, ${this.streetName(road)}`); if (e) return e; for (const c of list) this.s.cross.push({ ...c, t: 3 }); return null;
  }
  removeCrossing(i: number): string | null { const c = this.s.cross[i], gone = this.net.twins(c, this.s.cross), e = this.pay(COST.uncross * gone.length, `Crossing removed, ${this.streetName(c.r)}`); if (e) return e; this.s.cross = this.s.cross.filter((q) => !gone.includes(q)); this.retraffic(); return null; }
  private trafficDay() {
    const s = this.s; s.jn.forEach((q, j) => { if (q.t > 0 && --q.t === 0) this.openJunction(j); }); for (const c of s.cross) if (c.t > 0 && --c.t === 0) this.stale = true;
    const dug = s.streets.reduce((a, q, i) => (q.t > 0 && (this.map.roads[i]?.c ?? 0) > 1 ? a + i + 1 : a), 0); if (dug !== this.dug) { this.dug = dug; this.stale = true; }
    if (!this.stale && s.day % 60) return; this.retraffic();
    // Tell about one new bad junction at a time.
    s.jams = s.jams.filter((j) => this.net.jWait[j] > 25); const w = this.net.jWait.map((v, j): [number, number] => [v, j]).filter(([v, j]) => v > 45 && !s.jams.includes(j)).sort((a, b) => b[0] - a[0])[0]; if (w) { s.jams.push(w[1]); this.note(`Long queues at ${this.junctionName(w[1])}: ${Math.round(w[0])} seconds for an average car.`, { jn: w[1], good: false }); }
  }
  private dug = 0;

  tickDay() {
    const s = this.s, day = ++s.day, p = s.policy;
    if (this.date.getUTCFullYear() !== s.budget.year) this.newYear();
    s.budget.upkeep += this.upkeep() / this.yearDays();
    if (this.daysLeft() === 30 && this.free() > 20000) this.note(`€${Math.round(this.free() / 1000)}k is still unspent. It is lost on 31 December.`, { good: false });
    this.wasteDay();

    // Streets and greenery drift slowly toward what the budget supports.
    this.paintDay(); this.streetsDay();
    const greenT = [0.05, 0.4, 0.72, 1][p.greens];
    for (let i = 0; i < G * G; i++) {
      s.green[i] += (greenT - s.green[i]) * 0.006 * (0.5 + h(i, 6));
    }

    this.trafficDay(); this.busDay();
    this.graffitiDay();
    s.b.forEach((b, i) => { if (this.homes[i]) b.rich += (clamp(this.richGoal(i)) - b.rich) / 450; });
    s.b.forEach((b, i) => { this.buildingDay(b, i); if (b.works === 'none' && (day + i) % 15 === 0) b.consent = this.consentGoal(i); });
    if (day % 10 === 0) { s.hist.push({ day, m: this.metrics() }); if (s.hist.length > 12) s.hist.shift(); }
    if (day % 30 === 0) this.month();

    const m = this.mood();
    s.approval += (clamp(m) - s.approval) * 0.012;
  }

  /** Tags come back faster where the street already looks abandoned; crews take the worst walls first. */
  private graffitiDay() {
    const s = this.s, crew = [0, 3, 5][s.policy.graffiti];
    s.b.forEach((b, i) => { if (b.build < 1 || b.kind === 'site') { b.tags = b.buff = 0; return; } const p = this.prone(i) * (b.works === 'done' ? 0.5 : 1); if (b.tags < p) b.tags += (p - b.tags) * 0.0022 * (0.5 + s.litter[cellOf(...this.pos[i])]) * (0.5 + h(i, 23)); });
    if (crew) s.b.map((b, i): [number, number] => [b.tags + b.buff * (crew > 3 ? 0.5 : 0), i]).filter(([v]) => v > 0.12).sort((a, b) => b[0] - a[0]).slice(0, crew).forEach(([, i]) => { const b = s.b[i]; b.buff = crew > 3 ? 0 : Math.min(1, Math.max(b.buff, b.tags)); b.tags = 0; });
  }

  private openStreet(i: number) { const q = this.s.streets[i]; q.t = 0; q.c = 1; q.w = 1; if (q.m === 3 || q.m === 4) q.m = h(i, this.s.day) < 0.6 ? 0 : 1; q.k = 0; for (const c of this.s.cross) if (c.r === i) c.k = 0; if (this.marked(i)) q.p = PAINT_DAYS; /* markings come last */ }
  private streetsDay() {
    const s = this.s, p = s.policy.roads, n = this.map.roads.length, open: number[] = [];
    s.streets.forEach((q, i) => {
      if (q.t > 0) { if (--q.t === 0) { this.openStreet(i); if (this.map.roads[i]?.name) open.push(i); } return; }
      const wear = (this.map.roads[i]?.c ?? 1) * 0.00006 + 0.00008;
      q.c = Math.max(0, q.c - wear); q.w = Math.max(0, q.w - wear * 0.7);
      if (p > 0 && i < n) { const to = p === 1 ? 0.3 : 0.52; if (q.c < to) q.c += 0.0011 * p; if (q.w < to - 0.05) q.w += 0.0008 * p; } // patching crews keep the worst passable
    });
    const names = [...new Set(open.map((i) => this.streetName(i)))]; if (names.length) this.note(names.length < 3 ? `${names.join(' and ')}: new surface is open.` : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more: new surfaces are open.`, { street: open[0], good: true });
  }

  private openSite(i: number) {
    const b = this.s.bins[i]; b.works = 0; b.mode = b.next ?? b.mode; b.next = null; b.fill = 0;
    this.note(`${b.mode === 'underground' ? 'Underground containers' : 'Container screen'} finished${this.binDefs[i].street ? ' on ' + this.binDefs[i].street : ''}.`, { bin: i, good: true });
  }
  private wasteDay() {
    const s = this.s;
    for (const b of s.bins) {
      const cap = b.n * 45 * (b.mode === 'underground' ? 2 : 1);
      b.fill = Math.min(2.5, b.fill + (Math.max(30, b.load) / cap) * 0.3);
      b.served = Math.max(0, b.served - 1);
      if (b.works > 0 && --b.works === 0 && b.next) this.openSite(s.bins.indexOf(b));
    }
    this.collected = s.bins.map((_, i) => i).sort((a, b) => s.bins[b].fill - s.bins[a].fill).slice(0, this.sitesPerDay()).filter((i) => s.bins[i].fill > 0.35);
    for (const i of this.collected) { s.bins[i].fill = 0; s.bins[i].served = 2; }

    // Overflow spreads into the surrounding streets; crews sweep a little everywhere.
    const add = new Float32Array(G * G);
    s.bins.forEach((b, i) => {
      const over = Math.max(0, b.fill - 1) * (b.mode === 'street' ? 1 : 0.55);
      if (!over) return;
      const c = cellOf(this.binDefs[i].x, this.binDefs[i].z), cx = c % G, cz = Math.floor(c / G);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz;
        if (x >= 0 && z >= 0 && x < G && z < G) add[z * G + x] += over * (dx || dz ? 0.018 : 0.05);
      }
    });
    const sweep = 0.012 + this.s.policy.trucks * 0.006;
    for (let i = 0; i < G * G; i++) s.litter[i] = clamp(s.litter[i] + 0.006 + add[i] - s.litter[i] * sweep - 0.002);
  }

  private buildingDay(b: BState, i: number) {
    const p = this.s.policy;
    if (b.build < 0) { // cleared plot waiting for the developer
      b.build += 1 / 90;
      if (b.build >= 0) b.build = 0.01;
      return;
    }
    if (b.build < 1) {
      b.build += 1 / b.dur;
      if (b.build >= 1) { b.build = 1; b.kind = 'newb'; b.cond = 1; b.chaos = 0.05; b.derelict = false; b.rich = 0.6; this.homes[i] = Math.round((this.areas[i] * b.lv) / 95); this.s.bins[this.siteOf[i]].load += this.homes[i]; this.note(`New apartments finished: ${this.name(i)}.`, { b: i }); }
      return;
    }
    if (b.kind !== 'church') b.cond = Math.max(0, b.cond - (b.works === 'done' ? 0.00006 : 0.00012));
    // Balconies: without rules people keep improvising; with rules it reverses one flat at a time.
    if (b.kind === 'panel' || b.kind === 'brick') {
      if (b.works !== 'done') b.chaos = clamp(b.chaos + [0.0001, -0.0004, -0.0012][this.notice('balcony') ? 0 : p.balcony], 0, 0.95);
    }
    if (b.works === 'consent') {
      b.t++;
      const goal = this.consentGoal(i); b.consent += (goal - b.consent) * 0.02;
      if (b.consent >= CONSENT_NEEDED) { b.works = 'tender'; b.t = 0; this.note(`${this.name(i)}: residents agreed to the renovation. Looking for a contractor.`, { b: i, good: true }); }
    } else if (b.works === 'tender') {
      if (++b.t >= 45) {
        const c = this.renoCost(i);
        if (this.pay(c, `Renovation, ${this.name(i)}`) === null) { b.works = 'works'; b.t = 0; this.note(`${this.name(i)}: scaffolding goes up. City share €${c.toLocaleString('en')}.`, { b: i }); }
        else if (b.t === 45) this.note(`${this.name(i)}: ready to start, but this year's budget can't cover its €${c.toLocaleString('en')} share. It waits.`, { b: i, good: false });
      }
    } else if (b.works === 'works') {
      if (++b.t >= this.worksDays(i)) {
        b.works = 'done'; b.t = 0; b.cond = 1; b.chaos = 0; b.tags = b.buff = 0;
        this.note(`${this.name(i)} is renovated. Neighbours are asking about theirs.`, { b: i, good: true });
      }
    }
  }

  private month() {
    const s = this.s, p = s.policy, m = s.day / 30;
    // Shops follow the money: empty ones find a tenant where people have some, weak ones give up where they do not.
    s.b.forEach((b, i) => {
      if (!b.shops || b.build !== 1) return; const t = this.trade(i);
      b.shops.forEach((q, k) => {
        const r = h(this.defs[i].id, m, 41 + k), pick = () => NEWCOMERS[Math.floor(clamp((t - 0.25) * 1.5 + (h(this.defs[i].id, m, 71 + k) - 0.5) * 0.5, 0, 0.999) * NEWCOMERS.length)], where = this.defs[i].addr ? ` at ${this.name(i)}` : '';
        if (q === 'vacant') { if (r < Math.max(0, t - 0.4) * 0.12) { b.shops![k] = pick(); this.note(`New in the neighbourhood: ${shopName(b.shops![k]).toLowerCase()}${where}.`, { b: i, good: true }); } }
        else if (r < Math.max(0, 0.37 - t) * 0.06) { b.shops![k] = 'vacant'; this.note(`${shopName(q)}${where} has closed. Too few customers with money.`, { b: i, good: false }); }
        else if (LOW_END.includes(q) && t > 0.58 && r > 0.98) { const n = pick(); if (!LOW_END.includes(n)) { b.shops![k] = n; this.note(`${shopName(n)} replaces the ${shopName(q).toLowerCase()}${where}.`, { b: i, good: true }); } }
      });
    });
    // Abandoned houses: heirs, tax pressure, clean-ups, developers.
    s.b.forEach((b, i) => {
      if (b.kind !== 'house' || b.build !== 1) return;
      const r = h(this.defs[i].id, m, 21), cell = cellOf(...this.pos[i]);
      if (b.derelict) {
        if (p.vacant === 2 && !this.notice('vacant') && !b.clean && r > 0.88) b.clean = true;
        const nice = 1 - s.litter[cell];
        const move = [0.003, 0.02, 0.028][this.notice('vacant') ? 0 : p.vacant] * (0.5 + nice);
        if (r < move * 0.5) this.restore(i);
        else if (r < move) this.sell(i, h(this.defs[i].id, m, 22));
      } else if (b.cond < 0.2 && r < 0.002) b.derelict = true;
    });
  }

  private restore(i: number) { const b = this.s.b[i]; b.derelict = false; b.clean = false; b.cond = 0.95; this.note(`${this.name(i)}: the heirs finally agreed and restored the house.`, { b: i, good: true }); }
  private sell(i: number, r: number) {
    const b = this.s.b[i];
    this.s.bins[this.siteOf[i]].load -= this.homes[i]; this.homes[i] = 0;
    Object.assign(b, { build: -1, lv: 4 + Math.floor(r * 3), dur: 300 + Math.floor(r * 160), clean: false, derelict: false, kind: 'site' satisfies Kind });
    this.note(`${this.name(i)}: sold to a developer. The old house is coming down.`, { b: i });
  }

  /** What residents feel, 0..1, with its parts so the UI can explain it. */
  moodParts() {
    const s = this.s, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    let cond = 0, n = 0, works = 0;
    s.b.forEach((b, i) => { const w = this.homes[i]; if (b.kind === 'site' || !w) return; cond += b.cond * w; n += w; if (b.works === 'works') works += w; });
    let clean = 0, load = 0;
    s.bins.forEach((b) => { clean += clamp(1.6 - b.fill) * b.load; load += b.load; });
    return {
      clean: (clamp(clean / load) + 1 - avg(s.litter)) / 2 + (0.5 - this.tagAvg()) * 0.12, streets: this.streetAvg(), greens: avg(s.green), homes: cond / n,
      traffic: 0.06 - this.jam() * 0.1 - this.danger() * 0.25, buses: this.served() * 0.13 - 0.045 + (0.8 - PRICES[s.bus.price]) * 0.045,
      rules: -[0, 0.03, 0.09][s.policy.balcony] - [0, 0.01, 0.03][s.policy.vacant], works: -Math.min(0.12, (works / n) * 0.8),
    };
  }
  mood() { const m = this.moodParts(); return -0.2 + m.clean * 0.46 + m.streets * 0.24 + m.greens * 0.2 + m.homes * 0.3 + m.traffic + m.buses + m.rules + m.works; }
}
