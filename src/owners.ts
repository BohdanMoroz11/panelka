// Who owns what. The city runs its own property; private owners and the state decide for themselves.
import { area, centroid, HALF, type CityMap, type Owner, type P } from './map.ts';
import type { Surface } from './surface.ts';

export type Who = Owner['o'];
export const WHO: Who[] = ['city', 'private', 'state'];
export const OWN: Record<Who, { name: string; color: string; text: string }> = {
  city: { name: 'City property', color: '#2f7fb5', text: 'You run it and pay for it.' },
  private: { name: 'Private property', color: '#dd9f36', text: 'The owners decide. You can set rules, make offers and improve what is around it.' },
  state: { name: 'State property', color: '#80588f', text: 'The national government decides, not you.' },
};
export interface Land { who: Who; use: string; owner: string; b?: number }
/** How far a building's own plot reaches past its walls, metres. Land between the estate blocks belongs to the city; the old quarter in the south has private courtyards. */
const PLOT: Record<string, number> = { newb: 9, site: 9, church: 9, house: 3, industrial: 8, retail: 3, garage: 1, brick: 0, panel: 0, public: 8 };
const ESTATES = 5000, OLD_QUARTER = 215, COURTYARD = 9;

/** One cell per metre: the owner, and the building or estate the land belongs to. */
export class Owners {
  static N = HALF * 2;
  who = new Uint8Array(Owners.N * Owners.N); // 1 + index in WHO
  private ref = new Uint16Array(Owners.N * Owners.N);
  readonly share: Record<Who, number>;
  private map: CityMap; private sf: Surface;
  constructor(map: CityMap, sf: Surface) {
    this.map = map; this.sf = sf; const N = Owners.N, near = new Float32Array(N * N).fill(99); this.who.fill(1);
    const inside = (p: P[], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
    const each = (p: P[], pad: number, f: (c: number, x: number, z: number) => void) => {
      const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), lo = (v: number[]) => Math.max(0, Math.floor(Math.min(...v) - pad + HALF)), hi = (v: number[]) => Math.min(N, Math.ceil(Math.max(...v) + pad + HALF));
      for (let j = lo(zs); j < hi(zs); j++) for (let i = lo(xs); i < hi(xs); i++) f(j * N + i, i + 0.5 - HALF, j + 0.5 - HALF);
    };
    const set = (c: number, w: Who, ref: number) => { this.who[c] = 1 + WHO.indexOf(w); this.ref[c] = ref; };
    // Plots around buildings: the nearest one wins.
    map.buildings.forEach((b, k) => {
      const R = b.k === 'brick' && centroid(b.p)[1] > OLD_QUARTER ? COURTYARD : PLOT[b.k], w = b.k === 'panel' || b.k === 'brick' ? 'private' : (b.own?.o ?? 'private');
      each(b.p, R, (c, x, z) => {
        let d = inside(b.p, x, z) ? 0 : 99; if (d) for (let i = 0; i < b.p.length; i++) { const [ax, az] = b.p[i], [bx, bz] = b.p[(i + 1) % b.p.length], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(ax + dx * u - x, az + dz * u - z)); }
        if (d <= R && d < near[c]) { near[c] = d; set(c, w, k + 1); }
      });
      const y = b.yard; if (y) { const co = Math.cos(y.a), s = Math.sin(y.a), P = (u: number, v: number): P => [y.x + co * u - s * v, y.z + s * u + co * v], p = [P(y.r[0], y.r[2]), P(y.r[1], y.r[2]), P(y.r[1], y.r[3]), P(y.r[0], y.r[3])]; each(p, 0, (c, x, z) => { if (near[c] > 0 && inside(p, x, z)) { near[c] = 0.01; set(c, w, k + 1); } }); }
    });
    // Land with a known owner, small estates drawn over large ones. Homes standing inside keep their footprint.
    map.estates.map((e, i) => [e, i] as const).sort((a, b) => area(b[0].p) - area(a[0].p)).forEach(([e, k]) => each(e.p, 0, (c, x, z) => { if (inside(e.p, x, z) && (near[c] > 0 || map.buildings[this.ref[c] - 1]?.own)) set(c, e.o, ESTATES + k); }));
    // Streets and pavements are always the city's.
    const n = { city: 0, private: 0, state: 0 };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = j * N + i; if (near[c] > 0 && this.street(i + 0.5 - HALF, j + 0.5 - HALF)) set(c, 'city', 0); n[WHO[this.who[c] - 1]]++; }
    this.share = { city: n.city / N / N, private: n.private / N / N, state: n.state / N / N };
  }
  private street(x: number, z: number) { const s = this.sf.streetAt(x, z), r = s && this.map.roads[s[0]]; return !!s && !r?.depot && !(r && r.c === 1 && this.ref[this.cell(x, z)] >= ESTATES); }
  private cell(x: number, z: number) { return Math.floor(z + HALF) * Owners.N + Math.floor(x + HALF); }
  /** Whose land is here, or null outside the district. */
  at(x: number, z: number): Land | null {
    if (Math.max(Math.abs(x), Math.abs(z)) >= HALF) return null; const c = this.cell(x, z), who = WHO[this.who[c] - 1], r = this.ref[c];
    if (r >= ESTATES) { const e = this.map.estates[r - ESTATES]; return { who, use: e.use, owner: e.n }; }
    return r ? { who, use: 'Building plot', owner: '', b: r - 1 } : { who, use: 'Open city land', owner: 'Sofia city' };
  }
}
