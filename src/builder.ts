// Packs quads into one compact mesh. Every vertex carries a material id so a whole building is a single draw call.
import * as THREE from 'three';

export const M = { plain: 0, panel: 1, brick: 2, window: 3, plaster: 4, metal: 5, tiles: 6, bitumen: 7, sign: 8, net: 9, smooth: 10, glazing: 11, shop: 12, boards: 13, bars: 14, leaves: 15, carGlass: 16, yard: 17, mesh: 18, glass: 19, paint: 20, lens: 21, tag: 22 } as const;
export type V3 = [number, number, number];

const cache = new Map<string, V3>();
export function rgb(hex: string): V3 {
  let c = cache.get(hex);
  if (!c) { const n = parseInt(hex.slice(1), 16); c = [n >> 16, (n >> 8) & 255, n & 255]; cache.set(hex, c); }
  return c;
}
export const shade = (c: V3, f: number): V3 => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const BALL = new THREE.IcosahedronGeometry(1, 0);

export class Builder {
  n = 0; cap = 1024;
  pos = new Float32Array(this.cap * 3); nrm = new Int8Array(this.cap * 4); col = new Uint8Array(this.cap * 4);
  uv = new Float32Array(this.cap * 2); info = new Uint8Array(this.cap * 4); idx: number[] = [];
  /** Current grime level 0..1, applied to everything added next. */
  dirt = 0;

  private grow() {
    this.cap *= 2;
    const up = <T extends Float32Array | Int8Array | Uint8Array>(a: T, k: number): T => { const b = new (a.constructor as new (n: number) => T)(this.cap * k); b.set(a as never); return b; };
    this.pos = up(this.pos, 3); this.nrm = up(this.nrm, 4); this.col = up(this.col, 4); this.uv = up(this.uv, 2); this.info = up(this.info, 4);
  }
  vert(p: V3, n: V3, c: V3, u: number, v: number, mat: number, seed: number): number {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.pos.set(p, i * 3); this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    this.nrm[i * 4] = n[0] * 127; this.nrm[i * 4 + 1] = n[1] * 127; this.nrm[i * 4 + 2] = n[2] * 127;
    this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = 255;
    this.info[i * 4] = mat; this.info[i * 4 + 1] = this.dirt * 255; this.info[i * 4 + 2] = seed * 255;
    return i;
  }
  /** Let whatever stands on the ground reach down to it where the ground is lower. */
  settle(y: (x: number, z: number) => number): this { const p = this.pos; for (let i = 0; i < this.n * 3; i += 3) if (p[i + 1] < 0.03 && p[i + 1] > -0.05) p[i + 1] += y(p[i], p[i + 2]); return this; }
  /** Four corners counter-clockwise as seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3, col: V3, mat = 0, uv: [number, number, number, number] = [0, 0, 1, 1], seed = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const n: V3 = [nx, ny, nz];
    const i = this.vert(a, n, col, uv[0], uv[1], mat, seed);
    this.vert(b, n, col, uv[2], uv[1], mat, seed); this.vert(c, n, col, uv[2], uv[3], mat, seed); this.vert(d, n, col, uv[0], uv[3], mat, seed);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a: V3, b: V3, c: V3, col: V3, mat = 0, uvs: number[] = [0, 0, 1, 0, 0.5, 1], seed = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const i = this.vert(a, n, col, uvs[0], uvs[1], mat, seed);
    this.vert(b, n, col, uvs[2], uvs[3], mat, seed); this.vert(c, n, col, uvs[4], uvs[5], mat, seed);
    this.idx.push(i, i + 1, i + 2);
  }
  /** Flat polygon facing up (or down). */
  poly(p: [number, number][], y: number, col: V3, mat = 0, up = true) {
    const tris = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
    const base = this.n;
    for (const [x, z] of p) this.vert([x, y, z], [0, up ? 1 : -1, 0], col, x, z, mat, 0);
    for (const [a, b, c] of tris) {
      const cross = (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
      if (cross < 0 === up) this.idx.push(base + a, base + b, base + c); else this.idx.push(base + a, base + c, base + b);
    }
  }
  /** Tapered prism between two points; good for poles, trunks, branches and wheels. */
  rod(a: V3, b: V3, r0: number, r1: number, col: V3, sides = 6, mat = 0, caps: V3 | null = null) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), e = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), p = new THREE.Vector3().crossVectors(d, e).normalize(), q = new THREE.Vector3().crossVectors(d, p);
    const at = (o: V3, r: number, i: number): V3 => { const t = (i / sides) * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r; return [o[0] + p.x * c + q.x * s, o[1] + p.y * c + q.y * s, o[2] + p.z * c + q.z * s]; };
    for (let i = 0; i < sides; i++) {
      this.quad(at(a, r0, i), at(a, r0, i + 1), at(b, r1, i + 1), at(b, r1, i), col, mat);
      if (caps) { this.tri(b, at(b, r1, i), at(b, r1, i + 1), caps, mat); this.tri(a, at(a, r0, i + 1), at(a, r0, i), caps, mat); }
    }
  }
  /** Lumpy low-poly ball: garbage bags, mostly. */
  blob(x: number, y: number, z: number, r: number, ry: number, col: V3, seed: number) {
    const p = BALL.getAttribute('position');
    const at = (i: number): V3 => { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), w = 0.82 + (Math.abs(Math.sin(X * 12.9 + Y * 78.2 + Z * 37.7 + seed * 9)) * 0.36); return [x + X * r * w, Math.max(y - ry * 0.75, y + Y * ry * w), z + Z * r * w]; };
    for (let i = 0; i < p.count; i += 3) this.tri(at(i), at(i + 1), at(i + 2), col);
  }
  /** Axis-aligned box, optionally turned around the vertical axis. */
  box(x: number, y: number, z: number, w: number, ht: number, d: number, col: V3, mat = 0, rot = 0, seed = 0, top = col) {
    const f = new Frame(x, z, Math.cos(rot), -Math.sin(rot));
    this.fbox(f, -w / 2, w / 2, y, y + ht, -d / 2, d / 2, col, mat, seed, top);
  }
  /** Box in a wall frame: u along the wall, d outward from it. */
  fbox(f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, col: V3, mat = 0, seed = 0, top = col, back = true) {
    const p = (u: number, y: number, d: number) => f.at(u, y, d), w = u1 - u0, ht = y1 - y0, dd = d1 - d0;
    this.quad(p(u1, y0, d1), p(u0, y0, d1), p(u0, y1, d1), p(u1, y1, d1), col, mat, [0, 0, w, ht], seed);
    this.quad(p(u0, y0, d1), p(u0, y0, d0), p(u0, y1, d0), p(u0, y1, d1), col, mat, [0, 0, dd, ht], seed);
    this.quad(p(u1, y0, d0), p(u1, y0, d1), p(u1, y1, d1), p(u1, y1, d0), col, mat, [0, 0, dd, ht], seed);
    if (back) this.quad(p(u0, y0, d0), p(u1, y0, d0), p(u1, y1, d0), p(u0, y1, d0), col, mat, [0, 0, w, ht], seed);
    const m = mat === M.brick || mat === M.panel || mat === M.metal ? 0 : mat;
    this.quad(p(u1, y1, d1), p(u0, y1, d1), p(u0, y1, d0), p(u1, y1, d0), top, m, [0, 0, w, dd], seed);
    this.quad(p(u0, y0, d1), p(u1, y0, d1), p(u1, y0, d0), p(u0, y0, d0), shade(col, 0.7), m, [0, 0, w, dd], seed);
  }
  /** Flat rectangle on a wall, d metres out. Material coordinates are 0..1, or metres from `metric` when given. */
  wall(f: Frame, u0: number, u1: number, y0: number, y1: number, d: number, col: V3, mat = 0, seed = 0, metric: number | null = null) {
    this.quad(f.at(u1, y0, d), f.at(u0, y0, d), f.at(u0, y1, d), f.at(u1, y1, d), col, mat, metric !== null ? [u1 - metric, y0, u0 - metric, y1] : [0, 0, 1, 1], seed);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, n * 4), 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true));
    g.setAttribute('aUv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    g.setAttribute('aInfo', new THREE.BufferAttribute(this.info.slice(0, n * 4), 4));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Local coordinates of a wall: origin at its start, u along it, d outward. */
export class Frame {
  readonly x: number; readonly z: number; readonly tx: number; readonly tz: number;
  constructor(x: number, z: number, tx: number, tz: number) { this.x = x; this.z = z; this.tx = tx; this.tz = tz; }
  at(u: number, y: number, d: number): V3 { return [this.x + this.tx * u + this.tz * d, y, this.z + this.tz * u - this.tx * d]; }
}
