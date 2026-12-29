// The city as numbers. No rendering in here: visuals read this state and follow it.
import { h, clamp } from './rng.ts';
import { area, centroid, HALF, type BinDef, type BuildingDef, type Kind } from './map.ts';

export type Works = 'none' | 'consent' | 'tender' | 'works' | 'done';
export interface BState {
  kind: Kind; lv: number;
  cond: number;      // 1 = fresh, 0 = falling apart
  chaos: number;     // share of flats with their own balcony/insulation idea
  works: Works; t: number; consent: number; palette: number;
  derelict: boolean; clean: boolean;
  build: number;     // 1 = standing, below 1 = construction progress, below 0 = cleared plot
  dur: number;       // days the construction takes
}
export interface BinState { fill: number; n: number; mode: 'street' | 'screened' | 'underground'; works: number; next: 'screened' | 'underground' | null; load: number; served: number }
export interface Policy { trucks: number; roads: number; greens: number; reno: number; balcony: number; vacant: number }
export interface Note { day: number; text: string; b?: number; bin?: number; good?: boolean }
export interface Save { v: 1; day: number; money: number; approval: number; policy: Policy; b: BState[]; bins: BinState[]; litter: number[]; road: number[]; green: number[]; notes: Note[] }

export const G = 32, CELL = (HALF * 2) / G;
export const cellOf = (x: number, z: number) => clamp(Math.floor((z + HALF) / CELL), 0, G - 1) * G + clamp(Math.floor((x + HALF) / CELL), 0, G - 1);
export const COST = { truck: 14000, roads: [0, 14000, 32000, 60000], greens: [0, 8000, 18000, 34000], screened: 6000, underground: 45000, clean: 3500 };
export const CONSENT_NEEDED = 0.67;
export const SITES_PER_TRUCK = 6;
const START = Date.UTC(2027, 4, 3);
export const dateOf = (day: number) => new Date(START + day * 864e5);
const HOMES: Kind[] = ['panel', 'brick', 'newb', 'house'];

export class Sim {
  s: Save;
  readonly homes: number[]; // households per building
  readonly siteOf: number[]; // garbage site each building uses
  readonly pos: [number, number][];
  readonly areas: number[];
  /** Sites emptied on the latest day, so trucks on the street know where to go. */
  collected: number[] = [];

  readonly defs: BuildingDef[];
  readonly binDefs: BinDef[];

  constructor(defs: BuildingDef[], binDefs: BinDef[], save?: Save) {
    this.defs = defs; this.binDefs = binDefs;
    this.pos = defs.map((d) => centroid(d.p));
    this.areas = defs.map((d) => area(d.p));
    this.homes = defs.map((d, i) => (HOMES.includes(d.k) ? Math.max(1, Math.round((this.areas[i] * d.lv) / 95)) : 0));
    this.siteOf = this.pos.map(([x, z]) => {
      let b = 0, bd = Infinity;
      binDefs.forEach((s, i) => { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = i; } });
      return b;
    });
    this.s = save ?? this.fresh();
    if (save) save.b.forEach((b, i) => { this.homes[i] = HOMES.includes(b.kind) && b.build === 1 ? Math.max(1, Math.round((this.areas[i] * b.lv) / 95)) : 0; });
  }

  private fresh(): Save {
    const b = this.defs.map((d): BState => {
      const r = (n: number) => h(d.id, n);
      const old = { panel: 0.12 + r(1) * 0.45, brick: 0.15 + r(1) * 0.5, newb: 0.7 + r(1) * 0.3, house: 0.1 + r(1) * 0.7, garage: r(1) * 0.6, retail: 0.3 + r(1) * 0.5, public: 0.25 + r(1) * 0.5, industrial: r(1) * 0.5, church: 0.85, site: 1 }[d.k];
      const renovated = d.k === 'panel' && r(2) < 0.13;
      return {
        kind: d.k, lv: d.lv, cond: renovated ? 0.9 : old, chaos: renovated ? 0 : { panel: 0.55 + r(3) * 0.35, brick: 0.3 + r(3) * 0.4, newb: 0.08 }[d.k as string] ?? 0,
        works: renovated ? 'done' : 'none', t: 0, consent: 0.1 + r(4) * 0.4, palette: Math.floor(r(5) * 6),
        derelict: d.k === 'house' && r(6) < 0.3, clean: false, build: d.k === 'site' ? 0.1 + r(7) * 0.7 : 1, dur: 480,
      };
    });
    const load = this.binDefs.map(() => 0);
    this.homes.forEach((n, i) => (load[this.siteOf[i]] += n));
    const bins = this.binDefs.map((_, i): BinState => {
      const n = clamp(Math.round(load[i] / 45), 2, 5);
      return { fill: 0.4 + h(i, 91) * 1.1, n, mode: 'street', works: 0, next: null, load: load[i], served: 0 };
    });
    const grid = (seed: number, lo: number, hi: number) => Array.from({ length: G * G }, (_, i) => lo + h(i, seed) * (hi - lo));
    return { v: 1, day: 0, money: 420000, approval: 0.36, policy: { trucks: 2, roads: 1, greens: 1, reno: 0, balcony: 0, vacant: 0 }, b, bins, litter: grid(11, 0.25, 0.7), road: grid(12, 0.2, 0.6), green: grid(13, 0.2, 0.55), notes: [] };
  }

  get date() { return dateOf(this.s.day); }
  note(text: string, extra: Partial<Note> = {}) { this.s.notes.unshift({ day: this.s.day, text, ...extra }); this.s.notes.length = Math.min(this.s.notes.length, 30); }
  name(i: number) { return this.defs[i].addr ?? { panel: 'Unnamed panelka', brick: 'Old block', newb: 'New block', house: 'Small house', garage: 'Garages', retail: 'Shop building', public: 'Public building', industrial: 'Workshop', church: 'Church', site: 'Building site' }[this.s.b[i].kind]; }

  monthlyIncome() { return Math.round(85000 + this.s.approval * 90000); }
  monthlyCosts() { const p = this.s.policy; return p.trucks * COST.truck + COST.roads[p.roads] + COST.greens[p.greens]; }
  renoCost(i: number) { return Math.round((this.homes[i] * 1500) / 1000) * 1000; }
  worksDays(i: number) { return 110 + this.s.b[i].lv * 9; }
  sitesPerDay() { return this.s.policy.trucks * SITES_PER_TRUCK; }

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
    if (this.s.money < COST[mode]) return 'Not enough money.';
    this.s.money -= COST[mode];
    b.next = mode; b.works = mode === 'underground' ? 45 : 10;
    return null;
  }

  tickDay() {
    const s = this.s, day = ++s.day, p = s.policy;
    this.wasteDay();

    // Streets and greenery drift slowly toward what the budget supports.
    const roadT = [0, 0.38, 0.7, 0.97][p.roads], greenT = [0.05, 0.4, 0.72, 1][p.greens];
    for (let i = 0; i < G * G; i++) {
      s.road[i] += (roadT - s.road[i]) * 0.0035 * (0.4 + h(i, 5) * 1.6);
      s.green[i] += (greenT - s.green[i]) * 0.006 * (0.5 + h(i, 6));
    }

    s.b.forEach((b, i) => this.buildingDay(b, i));
    if (day % 30 === 0) this.month();

    const m = this.mood();
    s.approval += (clamp(m) - s.approval) * 0.012;
  }

  private wasteDay() {
    const s = this.s;
    for (const b of s.bins) {
      const cap = b.n * 45 * (b.mode === 'underground' ? 2 : 1);
      b.fill = Math.min(2.5, b.fill + (Math.max(30, b.load) / cap) * 0.3);
      b.served = Math.max(0, b.served - 1);
      if (b.works > 0 && --b.works === 0 && b.next) {
        b.mode = b.next; b.next = null; b.fill = 0;
        const i = s.bins.indexOf(b);
        this.note(`${b.mode === 'underground' ? 'Underground containers' : 'Container screen'} finished${this.binDefs[i].street ? ' on ' + this.binDefs[i].street : ''}.`, { bin: i, good: true });
      }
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
      if (b.build >= 1) { b.build = 1; b.kind = 'newb'; b.cond = 1; b.chaos = 0.05; b.derelict = false; this.homes[i] = Math.round((this.areas[i] * b.lv) / 95); this.s.bins[this.siteOf[i]].load += this.homes[i]; this.note(`New apartments finished: ${this.name(i)}.`, { b: i }); }
      return;
    }
    if (b.kind !== 'church') b.cond = Math.max(0, b.cond - (b.works === 'done' ? 0.00006 : 0.00012));
    // Balconies: without rules people keep improvising; with rules it reverses one flat at a time.
    if (b.kind === 'panel' || b.kind === 'brick') {
      if (b.works !== 'done') b.chaos = clamp(b.chaos + [0.0001, -0.0004, -0.0012][p.balcony], 0, 0.95);
    }
    if (b.works === 'consent') {
      b.t++;
      b.consent = Math.min(1, b.consent + 0.0022 * (0.5 + this.s.approval) * (1 + p.reno * 0.5));
      if (b.consent >= CONSENT_NEEDED) { b.works = 'tender'; b.t = 0; this.note(`${this.name(i)}: residents agreed to the renovation. Looking for a contractor.`, { b: i, good: true }); }
    } else if (b.works === 'tender') {
      if (++b.t >= 45) {
        const c = this.renoCost(i);
        if (this.s.money >= c) { this.s.money -= c; b.works = 'works'; b.t = 0; this.note(`${this.name(i)}: scaffolding goes up. City share €${c.toLocaleString('en')}.`, { b: i }); }
        else if (b.t === 45) this.note(`${this.name(i)}: ready to start, but the city can't pay its €${c.toLocaleString('en')} share yet.`, { b: i, good: false });
      }
    } else if (b.works === 'works') {
      if (++b.t >= this.worksDays(i)) {
        b.works = 'done'; b.t = 0; b.cond = 1; b.chaos = 0;
        // Neighbours see the result and warm to the idea.
        const [x, z] = this.pos[i];
        this.pos.forEach(([X, Z], j) => { if (Math.hypot(X - x, Z - z) < 130) this.s.b[j].consent = Math.min(1, this.s.b[j].consent + 0.12); });
        this.note(`${this.name(i)} is renovated. Neighbours are asking about theirs.`, { b: i, good: true });
      }
    }
  }

  private month() {
    const s = this.s, p = s.policy, m = s.day / 30;
    s.money += this.monthlyIncome() - this.monthlyCosts();
    if (s.money < 0 && p.trucks + p.roads + p.greens > 1) this.note('The budget is in the red. No new projects can start.', { good: false });

    // The renovation programme invites the worst blocks on its own.
    const active = s.b.filter((b) => b.works === 'consent' || b.works === 'tender').length;
    if (p.reno && active < p.reno * 4) {
      const worst = s.b.map((_, i) => i).filter((i) => ['panel', 'brick'].includes(s.b[i].kind) && s.b[i].works === 'none' && s.b[i].build === 1).sort((a, b) => s.b[a].cond - s.b[a].consent * 0.4 - (s.b[b].cond - s.b[b].consent * 0.4));
      for (const i of worst.slice(0, p.reno)) this.offerRenovation(i);
    }
    // Abandoned houses: heirs, tax pressure, clean-ups, developers.
    s.b.forEach((b, i) => {
      if (b.kind !== 'house' || b.build !== 1) return;
      const r = h(this.defs[i].id, m, 21), cell = cellOf(...this.pos[i]);
      if (b.derelict) {
        if (p.vacant === 2 && !b.clean && s.money > COST.clean * 4 && r > 0.88) { b.clean = true; s.money -= COST.clean; }
        const nice = 1 - s.litter[cell];
        const move = [0.003, 0.02, 0.028][p.vacant] * (0.5 + nice);
        if (r < move * 0.5) { b.derelict = false; b.clean = false; b.cond = 0.95; this.note(`${this.name(i)}: the heirs finally agreed and restored the house.`, { b: i, good: true }); }
        else if (r < move) this.sell(i, h(this.defs[i].id, m, 22));
      } else if (b.cond < 0.2 && r < 0.002) b.derelict = true;
    });
  }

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
      clean: (clamp(clean / load) + 1 - avg(s.litter)) / 2, streets: avg(s.road), greens: avg(s.green), homes: cond / n,
      rules: -[0, 0.03, 0.09][s.policy.balcony] - [0, 0.01, 0.03][s.policy.vacant], works: -Math.min(0.12, (works / n) * 0.8),
    };
  }
  mood() { const m = this.moodParts(); return -0.2 + m.clean * 0.46 + m.streets * 0.24 + m.greens * 0.2 + m.homes * 0.3 + m.rules + m.works; }
}
