// Exact distances to every road and pavement edge on a half-metre grid, plus which street each spot belongs to.
import { HALF, type CityMap, type P } from './map.ts';

export const SN = 2048, FAR = 9;
/** Height of a kerb in metres. */
export const KERB = 0.13;
const S = SN / (HALF * 2);
export class Surface {
  road = new Float32Array(SN * SN).fill(FAR); walk = new Float32Array(SN * SN).fill(FAR); tram = new Float32Array(SN * SN).fill(FAR); lot = new Float32Array(SN * SN).fill(FAR);
  /** Distance to the edge of everything that lies a kerb lower: streets, car parks, tram beds. Depot lanes are level with their yard. */
  low = new Float32Array(SN * SN).fill(FAR);
  /** 1 + index into sim.streets (roads first, then footpaths). Aprons around buildings use ids after those. */
  roadId = new Uint16Array(SN * SN); walkId = new Uint16Array(SN * SN);
  readonly aprons: number; readonly bays: { x: number; z: number; tx: number; tz: number; seed: number }[] = [];
  readonly angle: number[] = [];
  constructor(map: CityMap) {
    const nr = map.roads.length, roadRank = new Uint8Array(SN * SN), walkRank = new Uint8Array(SN * SN); this.aprons = nr + map.foot.length;
    const seg = (a: P, b: P, half: number, cb: (i: number, d: number) => void, pad = 3) => {
      const m = half + pad, x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - m + HALF) * S)), x1 = Math.min(SN - 1, Math.ceil((Math.max(a[0], b[0]) + m + HALF) * S)), z0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - m + HALF) * S)), z1 = Math.min(SN - 1, Math.ceil((Math.max(a[1], b[1]) + m + HALF) * S)), dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) { const x = (i + 0.5) / S - HALF - a[0], z = (j + 0.5) / S - HALF - a[1], u = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), ex = x - dx * u, ez = z - dz * u, d = Math.sqrt(ex * ex + ez * ez) - half; if (d < pad) cb(j * SN + i, d); }
    };
    const long = (p: P[]) => { let b = 0, a = 0; for (let i = 0; i + 1 < p.length; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (l > b) { b = l; a = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]); } } return a; };
    // The bigger road owns a junction; between equals the nearer centre line wins.
    map.roads.forEach((r, k) => {
      this.angle[k] = long(r.p);
      const side = r.c > 2 ? 3 : r.c === 2 ? 2.2 : 0;
      for (let i = 0; i + 1 < r.p.length; i++) {
        seg(r.p[i], r.p[i + 1], r.w / 2, (q, d) => { if (r.c > roadRank[q] ? d < 0.4 : r.c === roadRank[q] && d < this.road[q]) { roadRank[q] = r.c; this.roadId[q] = k + 1; } else if (!this.roadId[q]) { this.roadId[q] = k + 1; } if (d < this.road[q]) this.road[q] = d; if (!r.depot && d < this.low[q]) this.low[q] = d; });
        if (side) seg(r.p[i], r.p[i + 1], r.w / 2 + side, (q, d) => { if (r.c + 2 > walkRank[q] && d < 0.4 || (r.c + 2 === walkRank[q] && d < this.walk[q])) { walkRank[q] = r.c + 2; this.walkId[q] = k + 1; } else if (!this.walkId[q]) this.walkId[q] = k + 1; if (d < this.walk[q]) this.walk[q] = d; });
      }
    });
    map.foot.forEach((f, k) => { this.angle[nr + k] = long(f.p); if (!f.x) for (let i = 0; i + 1 < f.p.length; i++) seg(f.p[i], f.p[i + 1], f.w / 2, (q, d) => { if (walkRank[q] < 3 && d < 0.4 || !this.walkId[q]) { walkRank[q] = Math.max(walkRank[q], 2); this.walkId[q] = nr + k + 1; } if (d < this.walk[q]) this.walk[q] = d; }); });
    // Access paths share a few ids by material, wear and direction.
    map.paths.forEach((f, k) => { const l = long(f.p), a = Math.floor((((l % Math.PI) + Math.PI) % Math.PI) / (Math.PI / 8)) % 8, id = this.aprons + 401 + (f.s === 'dirt' ? 0 : f.s === 'concrete' ? 1 : 2) * 24 + (k % 3) * 8 + a; this.angle[id - 1] = (a + 0.5) * (Math.PI / 8); for (let i = 0; i + 1 < f.p.length; i++) seg(f.p[i], f.p[i + 1], f.w / 2, (q, d) => { if (!this.walkId[q] || (walkRank[q] < 1 && d < 0.4)) { walkRank[q] = Math.max(walkRank[q], 1); this.walkId[q] = id; } if (d < this.walk[q]) this.walk[q] = d; }); });
    map.buildings.forEach((b, k) => { if (b.k === 'site' || b.yard) return; const id = this.aprons + 1 + (k % 400), half = b.k === 'garage' ? 0.5 : 1.15; this.angle[id - 1] = Math.atan2(b.p[1][1] - b.p[0][1], b.p[1][0] - b.p[0][0]); b.p.forEach((q, i) => seg(q, b.p[(i + 1) % b.p.length], half, (c, d) => { if (!this.walkId[c] || (walkRank[c] < 1 && d < 0.4)) { walkRank[c] = Math.max(1, walkRank[c]); this.walkId[c] = id; } if (d < this.walk[c]) this.walk[c] = d; })); });
    for (const t of map.tram) for (let i = 0; i + 1 < t.p.length; i++) seg(t.p[i], t.p[i + 1], 1.45, (q, d) => { if (d < this.tram[q]) this.tram[q] = d; });
    for (const t of map.rail) for (let i = 0; i + 1 < t.p.length; i++) seg(t.p[i], t.p[i + 1], 2.2, (q, d) => { if (d < this.tram[q]) this.tram[q] = d; });
    this.parking(map, seg); for (let i = 0; i < this.low.length; i++) this.low[i] = Math.min(this.low[i], this.tram[i], this.lot[i]);
  }
  /** Ground height. */
  y(x: number, z: number) { return this.lin(this.low, x, z) < 0 ? -KERB : 0; }
  /** Same as near, but smooth between grid points: this is where the drawn kerb line runs. */
  lin(f: Float32Array, x: number, z: number) { const u = (x + HALF) * S - 0.5, v = (z + HALF) * S - 0.5; if (!(u >= 0 && v >= 0 && u < SN - 1 && v < SN - 1)) return FAR; const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, q = j * SN + i; return (f[q] * (1 - a) + f[q + 1] * a) * (1 - b) + (f[q + SN] * (1 - a) + f[q + SN + 1] * a) * b; }
  /** Marked bays along car-park aisles and the edges of mapped car parks. */
  private parking(map: CityMap, seg: (a: P, b: P, half: number, cb: (i: number, d: number) => void, pad?: number) => void) {
    const inPoly = (p: P[], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
    const taken = map.buildings.map((b) => ({ p: b.p, x0: Math.min(...b.p.map((q) => q[0])) - 3, x1: Math.max(...b.p.map((q) => q[0])) + 3, z0: Math.min(...b.p.map((q) => q[1])) - 3, z1: Math.max(...b.p.map((q) => q[1])) + 3 }));
    let seed = 0;
    const row = (a: P, b: P, off: number, ok: (x: number, z: number) => boolean) => { // bays of 2.5 x 5 m, nose toward `off`
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l, s = Math.sign(off), nx = -tz * s, nz = tx * s, n = Math.floor((l - 1) / 2.5), m = (l - n * 2.5) / 2;
      for (let k = 0; k < n; k++) {
        const u = m + (k + 0.5) * 2.5, x = a[0] + tx * u + nx * Math.abs(off), z = a[1] + tz * u + nz * Math.abs(off); let good = Math.max(Math.abs(x), Math.abs(z)) < HALF - 6;
        for (const [p, q] of [[-1.1, -2.3], [1.1, -2.3], [-1.1, 2.3], [1.1, 2.3], [0, 0]]) { const X = x + tx * p + nx * q, Z = z + tz * p + nz * q; if (!ok(X, Z) || this.near(this.road, X, Z) < 0.1 || this.near(this.tram, X, Z) < 0.5 || taken.some((t) => X > t.x0 && X < t.x1 && Z > t.z0 && Z < t.z1 && inPoly(t.p, X, Z))) good = false; }
        if (good && !this.bays.some((o) => Math.abs((o.x - x) * o.tx + (o.z - z) * o.tz) < 4.9 && Math.abs((o.x - x) * -o.tz + (o.z - z) * o.tx) < 2.4 && Math.hypot(o.x - x, o.z - z) < 5)) { this.bays.push({ x, z, tx: nx, tz: nz, seed: seed++ }); seg([x - nx * 2.4, z - nz * 2.4], [x + nx * 2.4, z + nz * 2.4], 1.7, (q) => { const X = ((q % SN) + 0.5) / S - HALF - x, Z = (Math.floor(q / SN) + 0.5) / S - HALF - z, u = Math.abs(X * nx + Z * nz) - 3, v = Math.abs(Z * nx - X * nz) - 1.65, d = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0); if (d < this.lot[q]) this.lot[q] = d; }); /* square bays, so a row of them has a straight kerb */ }
      }
    };
    for (const a of map.areas) if (a.a === 'lot') {
      const x0 = Math.min(...a.p.map((q) => q[0])), x1 = Math.max(...a.p.map((q) => q[0])), z0 = Math.min(...a.p.map((q) => q[1])), z1 = Math.max(...a.p.map((q) => q[1]));
      a.p.forEach((q, i) => seg(q, a.p[(i + 1) % a.p.length], 0, (c, d) => { const x = ((c % SN) + 0.5) / S - HALF, z = (Math.floor(c / SN) + 0.5) / S - HALF, v = inPoly(a.p, x, z) ? -d : d; if (Math.abs(v) < Math.abs(this.lot[c]) || (v < 0 && this.lot[c] > 0)) this.lot[c] = v; }));
      for (let j = Math.max(0, Math.floor((z0 + HALF) * S)); j < Math.min(SN, (z1 + HALF) * S); j++) for (let i = Math.max(0, Math.floor((x0 + HALF) * S)); i < Math.min(SN, (x1 + HALF) * S); i++) { const c = j * SN + i; if (this.lot[c] > 2.9 && inPoly(a.p, (i + 0.5) / S - HALF, (j + 0.5) / S - HALF)) this.lot[c] = -3; }
      a.p.forEach((q, i) => { const o = a.p[(i + 1) % a.p.length]; if (Math.hypot(o[0] - q[0], o[1] - q[1]) > 7) row(q, o, 2.7, (x, z) => inPoly(a.p, x, z)); });
    }
    for (const r of map.roads) if (r.aisle) for (let i = 0; i + 1 < r.p.length; i++) if (Math.hypot(r.p[i + 1][0] - r.p[i][0], r.p[i + 1][1] - r.p[i][1]) > 6) for (const s of [1, -1]) row(r.p[i], r.p[i + 1], s * (r.w / 2 + 2.7), () => true);
  }
  private idx(x: number, z: number) { const i = Math.floor((x + HALF) * S), j = Math.floor((z + HALF) * S); return i < 0 || j < 0 || i >= SN || j >= SN ? -1 : j * SN + i; }
  near(f: Float32Array, x: number, z: number) { const i = this.idx(x, z); return i < 0 ? FAR : f[i]; }
  /** Which street entry is underfoot: [index, is it the carriageway] or null. */
  streetAt(x: number, z: number): [number, boolean] | null { const i = this.idx(x, z); if (i < 0) return null; if (this.road[i] < 0 && this.roadId[i]) return [this.roadId[i] - 1, true]; return this.walk[i] < 0 && this.walkId[i] && this.walkId[i] <= this.aprons ? [this.walkId[i] - 1, false] : null; }
  /** On an access path to a door, gate or shop. */
  isPath(x: number, z: number) { const i = this.idx(x, z); return i >= 0 && this.walk[i] < 0.2 && this.walkId[i] > this.aprons + 400; }
  /** Direction toward the closest carriageway, as an angle in the ground plane, or null. */
  toRoad(x: number, z: number, max = 5): number | null { let b = max, a: number | null = null; for (let r = 0.75; r <= max && a === null; r += 0.75) for (let k = 0; k < 16; k++) { const t = k * 0.3927, d = this.near(this.road, x + Math.cos(t) * r, z + Math.sin(t) * r); if (d < 0 && d < b) { b = d; a = t; } } return a; }
}
