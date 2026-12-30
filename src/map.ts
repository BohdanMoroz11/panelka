export type P = [number, number];
export type Kind = 'panel' | 'brick' | 'newb' | 'house' | 'garage' | 'retail' | 'public' | 'industrial' | 'church' | 'site';
export type Surf = 'asphalt' | 'sett' | 'concrete' | 'dirt' | 'tiles';
/** Plot around a house in its own axes: r = [u0,u1,d0,d1], add = how far each side reaches past the walls, gate = side with the gate. */
export interface Yard { x: number; z: number; a: number; r: [number, number, number, number]; add: number[]; gate: number }
/** `n` says who exactly: the railway, a depot operator, the city's schools. */
export interface Owner { o: 'city' | 'private' | 'state'; n: string }
/** Without `own` a building belongs to private owners. */
export interface BuildingDef { own?: Owner; id: number; k: Kind; lv: number; p: P[]; addr?: string; series?: string; yard?: Yard; shops?: [number, number, string][] }
export interface Road { n: number[]; p: P[]; c: number; w: number; ow?: 1; s?: Surf; q?: number; aisle?: 1; depot?: 1; name?: string; en?: string }
export interface BinDef { x: number; z: number; rot: number; main: 0 | 1; street: string }
export interface CityMap {
  name: string; buildings: BuildingDef[]; roads: Road[]; foot: { n: number[]; p: P[]; w: number; steps?: 1; s?: Surf; x?: 1 }[];
  /** Land whose owner is known. */
  /** Real traffic lights. */
  signals: P[];
  estates: (Owner & { use: string; p: P[] })[];
  tram: { n: number[]; p: P[] }[]; rail: { p: P[] }[]; areas: { a: 'grass' | 'play' | 'concrete' | 'lot'; p: P[] }[];
  /** Access to doors, gates and shops: belongs to no street, so nobody maintains it. */
  paths: { p: P[]; w: number; s: Surf; use: string }[]; lots: { x: number; z: number; a: number; w: number; d: number }[]; waste: P[];
  trees: P[]; bins: BinDef[]; lamps: P[]; benches: P[]; crossings: P[]; stops: { x: number; z: number; rot: number; tram?: 1 }[]; fences: { t: 'concrete' | 'school' | 'kindergarten'; p: P[]; depot?: 1 }[];
}
export const HALF = 512;
export const centroid = (p: P[]): P => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
export const area = (p: P[]) => Math.abs(p.reduce((s, q, i) => { const o = p[(i + 1) % p.length]; return s + q[0] * o[1] - o[0] * q[1]; }, 0) / 2);

/** Half-metre raster of which building stands where. Used for collisions, placement and facade adjacency. */
export class Occupancy {
  static N = HALF * 4;
  cells = new Uint16Array(Occupancy.N * Occupancy.N);
  height: Float32Array;
  constructor(defs: BuildingDef[]) {
    this.height = new Float32Array(defs.length + 1);
    const N = Occupancy.N;
    defs.forEach((d, i) => {
      const pts = d.p.map(([x, z]) => [(x + HALF) * 2, (z + HALF) * 2]);
      const z0 = Math.max(0, Math.floor(Math.min(...pts.map((q) => q[1])))), z1 = Math.min(N - 1, Math.ceil(Math.max(...pts.map((q) => q[1]))));
      for (let z = z0; z <= z1; z++) {
        const xs: number[] = [], y = z + 0.5;
        for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
          const [xa, za] = pts[a], [xb, zb] = pts[b];
          if (za > y !== zb > y) xs.push(((xb - xa) * (y - za)) / (zb - za) + xa);
        }
        xs.sort((m, n) => m - n);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(N, Math.round(xs[k + 1])); x++) this.cells[z * N + x] = i + 1;
      }
    });
  }
  /** Index of the building at a point, or -1. */
  at(x: number, z: number): number {
    const i = Math.floor((x + HALF) * 2), j = Math.floor((z + HALF) * 2);
    return i < 0 || j < 0 || i >= Occupancy.N || j >= Occupancy.N ? -1 : this.cells[j * Occupancy.N + i] - 1;
  }
  /** Parked cars and containers: walkers go around them, everything else ignores them. */
  solid = new Uint8Array(Occupancy.N * Occupancy.N);
  addSolid(x: number, z: number, hw: number, hd: number, rot: number, on: 0 | 1 = 1) { const c = Math.cos(rot), s = -Math.sin(rot); for (let u = -hw; u <= hw; u += 0.35) for (let v = -hd; v <= hd; v += 0.35) { const i = Math.floor((x + c * u - s * v + HALF) * 2), j = Math.floor((z + s * u + c * v + HALF) * 2); if (i >= 0 && j >= 0 && i < Occupancy.N && j < Occupancy.N) this.solid[j * Occupancy.N + i] = on; } }
  isSolid(x: number, z: number) { const i = Math.floor((x + HALF) * 2), j = Math.floor((z + HALF) * 2); return i >= 0 && j >= 0 && i < Occupancy.N && j < Occupancy.N && this.solid[j * Occupancy.N + i] === 1; }
  blocked(x: number, z: number, r: number) { if (this.near(x, z, r)) return true; for (let a = 0; a < 8; a++) if (this.isSolid(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r)) return true; return false; }
  heightAt(x: number, z: number): number { return this.height[this.at(x, z) + 1]; }
  /** True if any building is within roughly r metres. */
  near(x: number, z: number, r: number): boolean {
    if (this.at(x, z) >= 0) return true;
    for (let a = 0; a < 8; a++) if (this.at(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r) >= 0) return true;
    return false;
  }
}
