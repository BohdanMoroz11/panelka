// Cars, trolleybuses, people and dogs. Rounded shapes are lofted from cross-sections with smooth normals.
import * as THREE from 'three';
import { Builder, Frame, M, rgb, shade, type V3 } from './builder.ts';

const D = rgb('#17191b'), W = rgb('#ffffff'), GR = rgb('#9da1a4'), RED = rgb('#a3161a');

/** Grid of points turned into a smooth skin. Rows run around the shape, columns along it. */
export function skin(b: Builder, g: V3[][], col: V3, mat = 0, flip = false, wrap = false, seed = 0) {
  const R = g.length, C = g[0].length, base = b.n;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
    const a = g[Math.max(0, i - 1)][j], c = g[Math.min(R - 1, i + 1)][j], l = wrap ? g[i][(j - 1 + C) % C] : g[i][Math.max(0, j - 1)], r = wrap ? g[i][(j + 1) % C] : g[i][Math.min(C - 1, j + 1)];
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [r[0] - l[0], r[1] - l[1], r[2] - l[2]]; let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const m = (Math.hypot(...n) || 1) * (flip ? -1 : 1); n = [n[0] / m, n[1] / m, n[2] / m];
    b.vert(g[i][j], n, col, j / C, i / R, mat, seed);
  }
  for (let i = 0; i + 1 < R; i++) for (let j = 0; j < (wrap ? C : C - 1); j++) { const k = (j + 1) % C, p = base + i * C + j, q = base + i * C + k, r = p + C, s = q + C; if (flip) b.idx.push(p, q, s, p, s, r); else b.idx.push(p, s, q, p, r, s); }
}

interface Car { L: number; hw: number; belt: number; roof: number; hood: number; boot: number; cab: [number, number, number, number]; pillars: number[]; axle: number; r: number; box?: boolean; van?: boolean; rails?: boolean; taxi?: boolean }
const CARS: Car[] = [
  { L: 1.98, hw: 0.85, belt: 0.86, roof: 1.43, hood: 0.8, boot: 0.86, cab: [-1.86, 0.95, -1.5, 0.22], pillars: [-0.98, -0.12], axle: 1.24, r: 0.31 }, // hatchback
  { L: 2.24, hw: 0.88, belt: 0.86, roof: 1.42, hood: 0.8, boot: 0.88, cab: [-1.5, 0.98, -0.98, 0.25], pillars: [-0.92, -0.12], axle: 1.36, r: 0.32 }, // sedan
  { L: 2.45, hw: 0.97, belt: 1.12, roof: 2.12, hood: 0.98, boot: 1.12, cab: [-2.42, 1.72, -2.36, 1.02], pillars: [0.12], axle: 1.58, r: 0.34, van: true }, // delivery van
  { L: 2.04, hw: 0.8, belt: 0.84, roof: 1.42, hood: 0.84, boot: 0.84, cab: [-1.22, 0.78, -0.86, 0.34], pillars: [-0.78, -0.1], axle: 1.2, r: 0.31, box: true }, // the undying Lada
  { L: 2.22, hw: 0.93, belt: 1.0, roof: 1.68, hood: 0.97, boot: 1.0, cab: [-2.1, 0.98, -1.86, 0.34], pillars: [-1.05, -0.1], axle: 1.36, r: 0.37, rails: true }, // SUV
  { L: 2.28, hw: 0.88, belt: 0.87, roof: 1.45, hood: 0.8, boot: 0.87, cab: [-2.16, 0.98, -1.88, 0.24], pillars: [-1.0, -0.12], axle: 1.38, r: 0.32, rails: true }, // estate
  { L: 2.24, hw: 0.88, belt: 0.86, roof: 1.42, hood: 0.8, boot: 0.88, cab: [-1.5, 0.98, -0.98, 0.25], pillars: [-0.92, -0.12], axle: 1.36, r: 0.32, taxi: true },
];
export const CAR_TYPES = CARS.length;
export const CAR_COLORS = ['#c8c9cb', '#e9e9e7', '#2b2d30', '#5b6066', '#7a1f22', '#23395f', '#8d9092', '#3f5a48', '#b9a57e', '#a43a2a', '#5f83a6', '#3a3d42', '#d9d9d6', '#4a5a78'];
export const carColor = (type: number, r: number) => (type === 6 ? '#f2c21a' : type === 3 ? ['#d8d2b8', '#a8402e', '#5f8aa0', '#7f9a6a', '#e0b84a'][Math.floor(r * 5)] : type === 2 && r < 0.6 ? '#e9e9e7' : CAR_COLORS[Math.floor(r * CAR_COLORS.length)]);
/** Which model a parked or driving car is. */
export const carType = (r: number) => (r < 0.33 ? 0 : r < 0.56 ? 1 : r < 0.64 ? 2 : r < 0.71 ? 3 : r < 0.84 ? 4 : r < 0.96 ? 5 : 6);

/** Front is +x. Body panels are pure white and tinted per car. */
export function carGeometry(type: number, far = false): THREE.BufferGeometry {
  const c = CARS[type], b = new Builder(); b.dirt = 0.12; const { L, hw, belt, roof, hood, boot } = c, [c0, c1, r0, r1] = c.cab, k = c.box ? 0.35 : 1, iw = hw - (c.van ? 0.1 : c.box ? 0.12 : 0.17), low = 0.24;
  // Body: cross-sections from tail to nose.
  const sec = (x: number, top: number, w: number, lo = low): V3[] => { const h: [number, number][] = [[w * 0.9, lo], [w, lo + 0.1], [w * 1.0, (lo + top) / 2 + 0.05], [w * 0.985, top - 0.1], [w * (1 - 0.055 * k), top - 0.02], [w * 0.8, top + 0.012], [w * 0.4, top + 0.03 * k], [0, top + 0.04 * k]]; return [...h.map(([z, y]): V3 => [x, y, z]), ...h.slice(0, -1).reverse().map(([z, y]): V3 => [x, y, -z])]; };
  const rows = far ? [sec(-L, boot, hw), sec(c0, belt, hw), sec(c1, belt, hw), sec(L, hood - 0.1, hw)] : [sec(-L, boot - 0.13 * k, hw * (1 - 0.09 * k), 0.34), sec(-L + 0.09, boot - 0.03 * k, hw * (1 - 0.03 * k), 0.27), sec(-L + 0.3, boot, hw), sec(c0 + 0.05, belt, hw), sec((c0 + c1) / 2, belt, hw * (1 + 0.008 * k)), sec(c1, Math.max(belt, hood + 0.03), hw), sec(c1 + (L - c1) * 0.5, hood + 0.01, hw), sec(L - 0.24, hood - 0.045 * k, hw * (1 - 0.02 * k)), sec(L - 0.08, hood - 0.12 * k, hw * (1 - 0.06 * k), 0.27), sec(L, hood - 0.24 * k, hw * (1 - 0.13 * k), 0.36)];
  skin(b, rows, W, 0, false, true);
  for (const [r, s] of [[rows[0], 1], [rows.at(-1)!, -1]] as const) for (let i = 1; i + 1 < r.length; i++) s > 0 ? b.tri(r[0], r[i], r[i + 1], W) : b.tri(r[0], r[i + 1], r[i], W);
  // Cabin: painted shell first, glass slightly proud of it.
  const q = (x: number, y: number, z: number): V3 => [x, y, z], y0 = belt - 0.005, panel = (A: V3, B: V3, C: V3, E: V3, inset: [number, number, number, number], glass: boolean, seam = true) => {
    if (seam) b.quad(A, B, C, E, W); if (!glass) return;
    const at = (u: number, v: number): V3 => { const p: V3 = [0, 0, 0]; for (let i = 0; i < 3; i++) p[i] = (A[i] * (1 - u) + B[i] * u) * (1 - v) + (E[i] * (1 - u) + C[i] * u) * v; return p; }, [l, r, lo, hi] = inset;
    const nx = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).cross(new THREE.Vector3(E[0] - A[0], E[1] - A[1], E[2] - A[2])).normalize().multiplyScalar(0.008), o = (p: V3): V3 => [p[0] + nx.x, p[1] + nx.y, p[2] + nx.z];
    b.quad(o(at(l, lo)), o(at(1 - r, lo)), o(at(1 - r, 1 - hi)), o(at(l, 1 - hi)), D, M.carGlass);
  };
  for (const s of [1, -1]) {
    const z0 = (hw - 0.05) * s, z1 = iw * s, xs = [c0, ...c.pillars, c1], xr = (x: number) => r0 + ((x - c0) / (c1 - c0)) * (r1 - r0) , rx = xs.map((x, i) => (i === 0 ? r0 : i === xs.length - 1 ? r1 : c.van ? Math.min(x, r1) : Math.max(r0 + 0.05, Math.min(r1 - 0.05, x * 0.6 + xr(x) * 0.4))));
    for (let i = 0; i + 1 < xs.length; i++) { const A = q(xs[i], y0, z0), B = q(xs[i + 1], y0, z0), C = q(rx[i + 1], roof - 0.03, z1), E = q(rx[i], roof - 0.03, z1), g = !c.van || i > 0, ins: [number, number, number, number] = [0.05, 0.05, 0.06, 0.1]; if (s > 0) panel(A, B, C, E, ins, g); else panel(B, A, E, C, ins, g); }
  }
  const z = hw - 0.05; panel(q(c1, y0, z), q(c1, y0, -z), q(r1, roof - 0.03, -iw), q(r1, roof - 0.03, iw), [0.05, 0.05, 0.03, 0.08], true); panel(q(c0, y0, -z), q(c0, y0, z), q(r0, roof - 0.03, iw), q(r0, roof - 0.03, -iw), [0.08, 0.08, 0.12, 0.12], !c.van);
  const rf = [0, 0.5, 1].map((t): V3[] => [iw, iw * 0.92, iw * 0.45, 0, -iw * 0.45, -iw * 0.92, -iw].map((w, i): V3 => [r0 + (r1 - r0) * t, roof - (i === 0 || i === 6 ? 0.03 : i === 1 || i === 5 ? 0.004 : -0.015) - (t === 0.5 ? 0 : 0.012), w])); skin(b, rf, W);
  for (const x of [-c.axle, c.axle]) for (const s of [1, -1]) {
    const w = s * (hw + 0.004); if (!far) for (let i = 0; i < 10; i++) { const a0 = (i / 10) * Math.PI, a1 = ((i + 1) / 10) * Math.PI, R = c.r + 0.055, p = (a: number): V3 => [x + Math.cos(a) * R, Math.max(low, c.r + Math.sin(a) * R), w]; s > 0 ? b.tri([x, c.r, w], p(a0), p(a1), D) : b.tri([x, c.r, w], p(a1), p(a0), D); }
    b.rod([x, c.r, s * (hw - 0.17)], [x, c.r, s * (hw + 0.022)], c.r, c.r * 0.97, rgb('#1b1b1c'), far ? 6 : 14, 0, far ? GR : rgb('#1b1b1c'));
    if (!far) { const f = s * (hw + 0.024), rim = c.box ? 0.13 : c.r * 0.66; for (let i = 0; i < 12; i++) { const a0 = (i / 12) * 6.2832, a1 = ((i + 1) / 12) * 6.2832, p = (a: number, R: number): V3 => [x + Math.cos(a) * R, c.r + Math.sin(a) * R, f], col = c.box || i % 2 ? GR : rgb('#3c3f42'); s > 0 ? b.tri([x, c.r, f + 0.012 * s], p(a0, rim), p(a1, rim), col) : b.tri([x, c.r, f + 0.012 * s], p(a1, rim), p(a0, rim), col); } }
  }
  if (far) { for (const s of [-0.6, 0.6]) { b.box(L, hood - 0.25, s, 0.05, 0.13, 0.3, rgb('#f4efd8')); b.box(-L, boot - 0.25, s, 0.05, 0.15, 0.28, RED); } return b.geometry(); }
  // Trim: lights, grille, bumpers, plates, seams, handles, mirrors, wipers.
  const trim = c.box ? rgb('#b4b8ba') : D, ly = hood - (c.van ? 0.3 : 0.27), xn = L - 0.045;
  b.box(L - 0.05, 0.3, 0, 0.16, 0.15, hw * 1.72, trim); b.box(-L + 0.05, 0.34, 0, 0.16, 0.15, hw * 1.76, trim);
  for (const s of [-1, 1]) {
    if (c.box) { b.rod([xn - 0.05, ly + 0.03, s * 0.56], [xn + 0.055, ly + 0.03, s * 0.56], 0.095, 0.09, rgb('#f6f1dc'), 10, 0, rgb('#f6f1dc')); b.box(xn + 0.02, ly - 0.03, s * 0.73, 0.06, 0.1, 0.1, rgb('#e08a2a')); }
    else { b.box(xn - 0.05, ly - 0.02, s * (hw - 0.26), 0.15, 0.15, 0.34, rgb('#e9edf0'), 0, s * 0.22); b.box(xn - 0.005, ly + 0.02, s * (hw - 0.31), 0.08, 0.075, 0.1, rgb('#fffbe6'), 0, s * 0.22); b.box(xn - 0.13, ly - 0.01, s * (hw - 0.075), 0.1, 0.12, 0.06, rgb('#e59a3a'), 0, s * 0.5); }
    const ty = c.van || c.rails ? boot - 0.12 : boot - 0.27, th = c.van || c.rails ? 0.34 : 0.18; b.box(-L + 0.035, ty - th * 0.3, s * (hw - 0.2), 0.12, th, c.rails || c.van ? 0.13 : 0.3, RED, 0, -s * 0.12); b.box(-L + 0.02, ty - th * 0.3 + 0.01, s * (hw - 0.2), 0.11, 0.05, c.rails || c.van ? 0.13 : 0.29, rgb('#f0e8e0'), 0, -s * 0.12);
    const sx = c.van ? [1.55, 0.35, -0.75] : [c1 - 0.1, ...c.pillars.toReversed(), c.pillars[0] - 0.62]; // door gaps
    sx.forEach((x, i) => { if (c.box && i > 2) return; const y1 = belt - 0.03, z2 = s * (hw + 0.006); const u = 0.011; if (x > -c.axle + 0.38 && x < c.axle - 0.3 || i < 3) { const A: V3 = [x - u, 0.34, z2], B: V3 = [x + u, 0.34, z2], C: V3 = [x + u, y1, z2 * 0.985 + s * 0.004], E: V3 = [x - u, y1, z2 * 0.985 + s * 0.004]; s > 0 ? b.quad(A, B, C, E, D) : b.quad(B, A, E, C, D); } });
    for (const x of c.van ? [0.55] : [c.pillars[1] + 0.13, c.pillars[0] + 0.13]) b.box(x, belt - 0.16, s * (hw + 0.012), 0.17, 0.035, 0.035, c.box ? GR : W);
    b.box(c1 - 0.22, belt + 0.02, s * (hw + 0.1), 0.1, 0.13, 0.19, W); b.box(c1 - 0.28, belt + 0.035, s * (hw + 0.1), 0.02, 0.1, 0.16, D, M.carGlass); b.box(c1 - 0.2, belt - 0.01, s * hw, 0.05, 0.05, 0.12, D);
    b.box(0, 0.24, s * (hw - 0.02), (c.axle - 0.36) * 2, 0.07, 0.07, D); if (c.rails) b.rod([r0 + 0.12, roof + 0.05, s * (iw - 0.09)], [r1 - 0.12, roof + 0.05, s * (iw - 0.09)], 0.018, 0.018, D, 4);
    b.rod([c1 - 0.02, y0 + 0.03, s * 0.05], [c1 - 0.2, y0 + 0.14, s * 0.05 + 0.5], 0.011, 0.008, D, 3);
  }
  if (!c.box) b.box(xn + 0.005, ly + 0.0, 0, 0.09, 0.11, 0.62, D); else b.box(xn + 0.02, ly - 0.04, 0, 0.05, 0.15, 0.9, rgb('#4a4d50')); if (!c.box) b.box(xn + 0.05, ly + 0.03, 0, 0.02, 0.05, 0.09, GR);
  for (const s of [1, -1]) { const x = s * (L + (s > 0 ? 0.032 : 0.034)), y = s > 0 ? 0.33 : c.van ? 0.62 : 0.52; b.box(x, y, 0, 0.018, 0.105, 0.5, rgb('#f4f4f2')); b.box(x + s * 0.004, y, s * 0.23, 0.018, 0.105, 0.045, rgb('#1f4fa8')); for (let i = 0; i < 6; i++) b.box(x + s * 0.006, y + 0.028, s * (0.14 - i * 0.062 - (i > 1 ? 0.02 : 0)), 0.016, 0.052, 0.032, D); }
  b.rod([-L - 0.02, 0.3, 0.5], [-L + 0.2, 0.3, 0.5], 0.03, 0.03, GR, 6); if (!c.van) b.rod([r0 + 0.1, roof, 0], [r0 - 0.12, roof + 0.2, 0], 0.008, 0.004, D, 3);
  if (c.taxi) { b.box(-0.1, roof + 0.01, 0, 0.2, 0.15, 0.6, rgb('#fff6d0')); b.box(-0.1, roof + 0.05, 0, 0.21, 0.06, 0.44, D); for (const s of [1, -1]) for (let i = 0; i < 16; i++) b.box(-0.85 + i * 0.12, 0.56 + (i % 2) * 0.06, s * (hw + 0.008), 0.12, 0.06, 0.01, D); }
  if (c.van) b.box(-L - 0.012, 0.5, 0, 0.012, 1.5, 0.02, D);
  return b.geometry();
}

/** Twelve metres of parked trolleybus, poles down. */
export function trolleybus(): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = 0.4; const f = new Frame(0, 0, 1, 0), Y = rgb('#e2ab22'), C = rgb('#e8e5da'), L = 5.9, w = 1.25;
  b.fbox(f, -L, L, 0.35, 1.15, -w, w, Y); b.fbox(f, -L, L, 1.15, 2.85, -w + 0.02, w - 0.02, C); b.fbox(f, -L + 0.3, L - 0.3, 2.85, 3.05, -w + 0.25, w - 0.25, rgb('#bfc1bd')); b.fbox(f, -3.5, 1, 3.05, 3.32, -0.7, 0.7, rgb('#8d9293'));
  for (const s of [1, -1]) { for (let i = 0; i < 7; i++) { const u = -L + 0.35 + i * 1.62; const door = s > 0 && (i === 0 || i === 3 || i === 6), y = door ? 0.45 : 1.25, z = s * (w + 0.004), A: V3 = [u, y, z], B: V3 = [u + 1.42, y, z], E: V3 = [u + 1.42, 2.6, z], G: V3 = [u, 2.6, z]; s > 0 ? b.quad(A, B, E, G, D, M.carGlass) : b.quad(B, A, G, E, D, M.carGlass); if (door) b.box(u + 0.71, 0.45, z, 0.05, 2.15, 0.03, C); }
    for (const x of [-3.2, 3.5]) { b.rod([x, 0.48, s * (w - 0.25)], [x, 0.48, s * (w + 0.02)], 0.48, 0.47, D, 14, 0, D); b.rod([x, 0.48, s * w], [x, 0.48, s * (w + 0.03)], 0.27, 0.25, GR, 10, 0, GR); }
    b.quad([s * (L + 0.01), 1.1, s * 1.1], [s * (L + 0.01), 1.1, -s * 1.1], [s * (L + 0.01), 2.5, -s * 1.05], [s * (L + 0.01), 2.5, s * 1.05], D, M.carGlass); b.box(s * L, 2.55, 0, 0.06, 0.24, 1.6, rgb('#1a1a14')); for (const z of [-0.85, 0.85]) b.box(s * (L + 0.01), 0.7, z, 0.06, 0.16, 0.34, s > 0 ? rgb('#fff6da') : RED); }
  for (const z of [-0.3, 0.3]) b.rod([0.6, 3.35, z], [-5.9, 3.55, z], 0.035, 0.025, D, 5);
  return b.geometry();
}

// ---- people ----
// Colour classes: 6 top, 7 trousers, 8 hair or fur; anything else keeps its own colour. uv = [hip or shoulder height, knee or elbow height].
interface Limb { hip?: number; knee?: number; swing?: number; arm?: boolean }
class Figure {
  b = new Builder();
  private tag(n: number, l: Limb) { for (let i = n; i < this.b.n; i++) { this.b.uv[i * 2] = l.hip ?? 0; this.b.uv[i * 2 + 1] = l.knee ?? 0; this.b.info[i * 4 + 1] = l.arm ? 255 : 0; this.b.info[i * 4 + 2] = !l.swing ? 0 : l.swing > 0 ? 255 : 128; } }
  /** Stack of ellipses [y, forward radius, side radius, forward offset] around a vertical axis at side offset z. */
  body(rings: number[][], z: number, col: V3, id: number, l: Limb = {}, n = 9) { const s = this.b.n, g = [[rings[0][0], 0.001, 0.001, rings[0][3] ?? 0], ...rings, [rings.at(-1)![0], 0.001, 0.001, rings.at(-1)![3] ?? 0]].map(([y, rx, rz, ox = 0]): V3[] => Array.from({ length: n }, (_, i): V3 => { const a = (i / n) * 6.2832; return [ox + Math.cos(a) * rx, y, z + Math.sin(a) * rz]; })); skin(this.b, g, col, id, false, true); this.tag(s, l); return this; }
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: V3, id = 0, l: Limb = {}) { const s = this.b.n; this.b.box(x, y, z, w, h, d, col, id); this.tag(s, l); return this; }
}
export interface Look { h?: number; belly?: number; skirt?: boolean; coat?: boolean; hair?: 'short' | 'long' | 'bald' | 'bun' | 'scarf' | 'cap' | 'hood' | 'beanie'; bag?: 'plastic' | 'back' | 'shoulder' | 'trolley'; stripes?: boolean; cane?: boolean; stoop?: number; slim?: number }
export function person(o: Look): THREE.BufferGeometry {
  const f = new Figure(), SK = rgb('#d9a98a'), X = rgb('#222222'), SH = rgb('#26221f'), s = o.slim ?? 1, be = o.belly ?? 0, st = o.stoop ?? 0;
  for (const e of [1, -1]) {
    const z = e * 0.092 * s, hip = 0.9, knee = 0.48, leg: Limb = { hip, swing: e }, low: Limb = { hip, knee, swing: e }, bare = !!o.skirt;
    f.body([[knee - 0.03, 0.062, 0.058], [0.7, 0.078 * s, 0.072 * s], [0.93, 0.092 * s, 0.088 * s]], z, bare ? SK : X, bare ? 0 : 7, leg, 7);
    f.body([[0.07, bare ? 0.036 : 0.056, bare ? 0.036 : 0.05], [0.3, bare ? 0.052 : 0.06, bare ? 0.048 : 0.055, -0.012], [knee + 0.02, 0.06, 0.056]], z, bare ? SK : X, bare ? 0 : 7, low, 7);
    f.body([[0.0, 0.13, 0.046, 0.045], [0.045, 0.128, 0.047, 0.045], [0.09, 0.075, 0.042, 0.01], [0.11, 0.05, 0.04, 0]], z, o.stripes ? rgb('#e8e8e8') : SH, 0, low, 8);
    if (o.stripes) for (const y of [0.13, 0.52]) f.box(0, y, z + e * (y < 0.5 ? 0.057 : 0.074), 0.03, 0.34, 0.006, rgb('#f2f2f2'), 0, y < 0.5 ? low : leg);
    const az = e * (0.205 * s + be * 0.1), arm: Limb = { hip: 1.4, swing: -e, arm: true }, fore: Limb = { hip: 1.4, knee: 1.14, swing: -e, arm: true };
    f.body([[1.12, 0.043, 0.041], [1.3, 0.052 * s, 0.048 * s], [1.41, 0.058 * s, 0.05 * s], [1.45, 0.035, 0.03]], az, X, 6, arm, 7); f.body([[0.9, 0.034, 0.032], [1.15, 0.044, 0.042]], az, X, 6, fore, 7); f.body([[0.79, 0.022, 0.015, 0.006], [0.85, 0.036, 0.022, 0.004], [0.91, 0.026, 0.022]], az, SK, 0, fore, 6);
    if (o.bag === 'plastic' && e > 0) { f.body([[0.42, 0.1, 0.05], [0.5, 0.125, 0.07], [0.66, 0.1, 0.05], [0.8, 0.018, 0.012]], az, rgb('#e6e4da'), 0, fore, 7); f.box(0, 0.5, az + 0.062, 0.12, 0.09, 0.006, rgb('#c23a34'), 0, fore); }
  }
  const x = st, T: number[][] = o.coat ? [[0.55, 0.165, 0.2], [0.75, 0.15, 0.185], [1.0, 0.128 + be * 0.3, 0.168 + be * 0.2, be * 0.15], [1.2, 0.128 + be * 0.2, 0.18 * s + be * 0.1, x * 0.4 + be * 0.1], [1.38, 0.108, 0.192 * s, x * 0.8], [1.47, 0.06, 0.1, x]] : [[0.84, 0.112 + be * 0.25, 0.158 * s + be * 0.12, be * 0.12], [0.98, 0.112 + be * 0.42, 0.15 * s + be * 0.2, be * 0.22], [1.18, 0.122 + be * 0.28, 0.172 * s + be * 0.12, x * 0.4 + be * 0.14], [1.36, 0.108, 0.19 * s, x * 0.8], [1.45, 0.068, 0.125, x], [1.48, 0.05, 0.06, x]];
  f.body(T, 0, X, 6, {}, 11);
  if (o.skirt) f.body([[0.46, 0.17, 0.2], [0.7, 0.145, 0.18], [0.92, 0.112, 0.152]], 0, X, 7, {}, 11); else if (!o.coat) f.body([[0.82, 0.105 * s, 0.15 * s], [0.92, 0.112 * s + be * 0.1, 0.155 * s]], 0, X, 7, {}, 10);
  if (!o.coat && !o.skirt) f.box(be * 0.2, 0.875, 0, 0.2 * s, 0.035, 0.3 * s, rgb('#2e2620'));
  f.box(x + 0.105, 1.0, 0, 0.012, 0.42, 0.014, rgb('#cfc9bd')); // zip
  if (o.hair !== 'scarf') f.body([[1.43, 0.075, 0.09, x], [1.49, 0.064, 0.074, x]], 0, X, 6, {}, 9);
  const hx = x + 0.015; f.body([[1.44, 0.046, 0.045, x], [1.53, 0.046, 0.045, hx]], 0, SK, 0, {}, 8); f.body([[1.505, 0.04, 0.035, hx + 0.03], [1.54, 0.078, 0.06, hx + 0.012], [1.6, 0.094, 0.073, hx + 0.004], [1.67, 0.098, 0.077, hx], [1.73, 0.08, 0.064, hx - 0.005], [1.76, 0.03, 0.03, hx - 0.01]], 0, SK, 0, {}, 10);
  f.box(hx + 0.1, 1.592, 0, 0.03, 0.04, 0.02, shade(SK, 0.93)); for (const e of [1, -1]) { f.box(hx + 0.09, 1.637, e * 0.033, 0.014, 0.014, 0.021, rgb('#231c18')); f.box(hx + 0.09, 1.661, e * 0.034, 0.013, 0.007, 0.034, rgb('#4a382a')); f.box(hx - 0.005, 1.6, e * 0.077, 0.035, 0.05, 0.016, shade(SK, 0.92)); } f.box(hx + 0.082, 1.558, 0, 0.012, 0.008, 0.042, rgb('#9c5a50'));
  const cap = (id: number, col: V3, g = 0.012, y = 1.655) => f.body([[y, 0.1 + g, 0.08 + g, hx - 0.012], [1.71, 0.1 + g, 0.08 + g, hx - 0.012], [1.755, 0.076 + g, 0.06 + g, hx - 0.014], [1.785, 0.03, 0.03, hx - 0.016]], 0, col, id, {}, 10);
  const back = (y: number) => f.body([[y, 0.05, 0.07, hx - 0.055], [1.6, 0.066, 0.084, hx - 0.045], [1.7, 0.07, 0.084, hx - 0.03]], 0, X, 8, {}, 9);
  switch (o.hair ?? 'short') {
    case 'short': cap(8, X); back(1.565); break; case 'long': cap(8, X, 0.016); back(1.36); break; case 'bun': cap(8, X); back(1.56); f.body([[1.66, 0.03, 0.03, hx - 0.11], [1.7, 0.045, 0.045, hx - 0.115], [1.74, 0.03, 0.03, hx - 0.11]], 0, X, 8, {}, 7); break;
    case 'bald': back(1.6); break; case 'beanie': cap(0, rgb('#39424f'), 0.02, 1.645); back(1.57); break;
    case 'cap': cap(0, rgb('#4d4a42'), 0.02, 1.68); f.box(hx + 0.13, 1.678, 0, 0.11, 0.014, 0.14, rgb('#3c3a34')); back(1.57); break;
    case 'hood': f.body([[1.4, 0.09, 0.11, x - 0.05], [1.5, 0.1, 0.11, x - 0.06], [1.56, 0.05, 0.08, x - 0.075]], 0, X, 6, {}, 9); cap(8, X); back(1.565); break;
    case 'scarf': f.body([[1.42, 0.085, 0.1, x], [1.5, 0.082, 0.084, hx - 0.012], [1.6, 0.09, 0.09, hx - 0.03], [1.7, 0.1, 0.088, hx - 0.018], [1.765, 0.06, 0.05, hx - 0.014], [1.785, 0.02, 0.02, hx - 0.014]], 0, X, 8, {}, 11); f.box(hx + 0.052, 1.5, 0, 0.05, 0.045, 0.05, X, 8); break;
  }
  if (o.bag === 'back') { f.body([[0.98, 0.07, 0.13, -0.17], [1.1, 0.095, 0.15, -0.18], [1.32, 0.085, 0.14, -0.165], [1.42, 0.04, 0.1, -0.14]], 0, rgb('#2f4a6a'), 0, {}, 8); for (const e of [1, -1]) f.box(0.1, 1.08, e * 0.1, 0.02, 0.33, 0.035, rgb('#22364e')); }
  if (o.bag === 'shoulder') { f.body([[0.84, 0.1, 0.03], [0.9, 0.12, 0.045], [1.04, 0.1, 0.035]], 0.255, rgb('#7a4630'), 0, {}, 7); f.box(0, 1.03, 0.235, 0.02, 0.42, 0.014, rgb('#5a3322')); }
  if (o.bag === 'trolley') { f.box(-0.42, 0.14, -0.22, 0.24, 0.52, 0.3, rgb('#8a2f3a')); f.box(-0.3, 0.62, -0.22, 0.03, 0.3, 0.22, GR); for (const e of [0.13, -0.13]) f.b.rod([-0.44, 0.08, -0.22 + e], [-0.44, 0.08, -0.2 + e], 0.08, 0.08, D, 8, 0, D); }
  if (o.cane) f.box(0.1, 0, -0.25, 0.022, 0.84, 0.022, rgb('#6b4a2c'));
  if (o.h) for (let i = 0; i < f.b.n; i++) for (let k = 0; k < 3; k++) f.b.pos[i * 3 + k] *= k === 1 ? 1 : o.h; // children: same height scale comes from the instance
  return f.b.geometry();
}
export const PEOPLE: { look: Look; n: number; v: number; tall: number }[] = [
  { look: {}, n: 90, v: 1.3, tall: 1 }, { look: { hair: 'long', bag: 'shoulder', slim: 0.88 }, n: 85, v: 1.25, tall: 0.95 }, { look: { hair: 'scarf', skirt: true, coat: true, bag: 'trolley', stoop: 0.05 }, n: 45, v: 0.7, tall: 0.87 },
  { look: { hair: 'cap', cane: true, coat: true, stoop: 0.04 }, n: 45, v: 0.7, tall: 0.95 }, { look: { hair: 'hood', bag: 'back', slim: 0.95 }, n: 80, v: 1.4, tall: 0.99 }, { look: { hair: 'bald', belly: 0.32, stripes: true, bag: 'plastic', slim: 1.08 }, n: 55, v: 1.05, tall: 0.99 },
  { look: { hair: 'bun', skirt: true, slim: 0.88, bag: 'plastic' }, n: 60, v: 1.15, tall: 0.94 }, { look: { hair: 'beanie', bag: 'back', slim: 0.9, h: 0.78 }, n: 40, v: 1.35, tall: 0.7 }];
export function dog(): THREE.BufferGeometry {
  const f = new Figure(), X = rgb('#000000'), N = rgb('#231c18'), b = f.b, tube = (pts: number[][], id = 8) => { const s = b.n, g = pts.map(([x, y, r, rz = r]): V3[] => Array.from({ length: 8 }, (_, i): V3 => { const a = (i / 8) * 6.2832; return [x, y + Math.cos(a) * r, Math.sin(a) * rz]; })); skin(b, g, X, id, pts.at(-1)![0] > pts[0][0], true); for (let i = s; i < b.n; i++) { b.uv[i * 2] = b.uv[i * 2 + 1] = 0; b.info[i * 4 + 1] = b.info[i * 4 + 2] = 0; } };
  tube([[-0.36, 0.44, 0.01], [-0.34, 0.44, 0.085], [-0.15, 0.43, 0.105, 0.09], [0.1, 0.43, 0.125, 0.1], [0.28, 0.46, 0.11, 0.09], [0.38, 0.53, 0.075, 0.07], [0.42, 0.57, 0.01]]); tube([[0.33, 0.62, 0.01], [0.35, 0.62, 0.075, 0.07], [0.45, 0.62, 0.075, 0.065], [0.52, 0.6, 0.045, 0.038], [0.62, 0.59, 0.034, 0.03], [0.64, 0.59, 0.005]]); tube([[-0.34, 0.5, 0.03], [-0.46, 0.6, 0.028], [-0.52, 0.72, 0.012]]);
  f.box(0.64, 0.59, 0, 0.03, 0.03, 0.035, N); for (const e of [1, -1]) { f.box(0.38, 0.67, e * 0.055, 0.05, 0.09, 0.02, N); f.box(0.5, 0.64, e * 0.035, 0.015, 0.015, 0.015, N); }
  for (const [x, z, s] of [[0.24, 0.065, 1], [0.24, -0.065, -1], [-0.26, 0.065, -1], [-0.26, -0.065, 1]]) f.body([[0, 0.034, 0.026, x + 0.012], [0.04, 0.026, 0.022, x], [0.22, 0.026, 0.024, x], [0.42, 0.055, 0.04, x]], z, X, 8, { hip: 0.42, swing: s }, 6);
  return b.geometry();
}

/** One of three tram sections: cab 1 leads, 0 is the middle, -1 trails. */
export function tramCar(cab: number): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = 0.3; const f = new Frame(0, 0, 1, 0), Y = rgb('#edb91c'), C = rgb('#f0ece0'), K = rgb('#2f3336'), L = 3.3, w = 1.17, nose = cab ? 0.55 : 0, e = L - nose, x0 = cab === 1 ? -L : cab ? -e : -L, x1 = cab === -1 ? L : cab ? e : L;
  b.fbox(f, x0, x1, 0.32, 0.55, -w + 0.06, w - 0.06, K); b.fbox(f, x0, x1, 0.55, 1.3, -w, w, Y); b.fbox(f, x0, x1, 1.3, 2.62, -w + 0.02, w - 0.02, C); b.fbox(f, x0, x1, 2.62, 2.95, -w, w, Y); b.fbox(f, x0 + 0.1, x1 - 0.1, 2.95, 3.12, -w + 0.22, w - 0.22, rgb('#b9bbb6'));
  b.fbox(f, x0, x1, 1.24, 1.3, -w - 0.012, w + 0.012, rgb('#a8332a'));
  for (const s of [1, -1]) {
    const pane = (a: number, c: number, y0: number, y1: number) => { const z = s * (w + 0.018), A: V3 = [a, y0, z], B: V3 = [c, y0, z], G: V3 = [c, y1, z], H: V3 = [a, y1, z]; s > 0 ? b.quad(A, B, G, H, D, M.carGlass) : b.quad(B, A, H, G, D, M.carGlass); };
    const n = 4, st = (x1 - x0 - 0.2) / n; for (let i = 0; i < n; i++) { const a = x0 + 0.15 + i * st, door = i === (cab === 1 ? 2 : 1); if (door) { b.box(a + st / 2, 0.42, s * (w - 0.02), st - 0.06, 2.24, 0.06, K); pane(a + 0.08, a + st / 2 - 0.05, 0.62, 2.5); pane(a + st / 2 + 0.03, a + st - 0.13, 0.62, 2.5); b.box(a + st / 2, 0.36, s * (w + 0.03), st - 0.1, 0.05, 0.12, rgb('#d8c030')); } else { pane(a, a + st - 0.12, 1.42, 2.5); b.box(a + (st - 0.12) / 2, 2.2, s * (w + 0.01), st - 0.12, 0.03, 0.02, C); } }
    for (const x of [-1.7, -0.6, 0.6, 1.7]) { const X = x > 0 ? x + 0.3 : x - 0.3; if (Math.abs(X) > e - 0.2) continue; b.rod([X, 0.33, s * 0.62], [X, 0.33, s * 0.8], 0.33, 0.33, rgb('#3a3835'), 12, 0, rgb('#6a6660')); } b.fbox(f, -2.2, -0.7, 0.18, 0.4, s * 0.82 - 0.04, s * 0.82 + 0.04, K); b.fbox(f, 0.7, 2.2, 0.18, 0.4, s * 0.82 - 0.04, s * 0.82 + 0.04, K);
  }
  if (cab) { // rounded, raked nose with a big windscreen
    const c = cab, row = (t: number, y0: number, y1: number, k: number): V3[] => Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 8 - 0.5) * Math.PI, z = Math.sin(a) * w * -c; return [c * (e + (nose - k) * Math.max(0, Math.cos(a)) ** 0.45), y0 + (y1 - y0) * t, z]; });
    skin(b, [row(0, 0.4, 1.3, 0), row(1, 0.4, 1.3, 0)], Y, 0, true); skin(b, [row(0, 1.3, 2.55, 0), row(1, 1.3, 2.55, 0.2)], rgb('#22292e'), M.carGlass, true); skin(b, [row(0, 2.55, 2.95, 0.2), row(1, 2.55, 2.95, 0.3)], Y, 0, true);
    const top = row(1, 2.55, 2.95, 0.3); for (let i = 0; i + 1 < top.length; i++) b.tri([c * e, 2.95, 0], top[i], top[i + 1], rgb('#b9bbb6')); const X = c * (L - 0.02); b.box(c * (L - 0.24), 2.6, 0, 0.14, 0.26, 1.1, rgb('#15161a')); for (let i = 0; i < 5; i++) b.box(c * (L - 0.165), 2.66, -0.36 + i * 0.18, 0.02, 0.14, 0.09, rgb('#f0a83a')); for (const s of [1, -1]) { b.box(X, 0.72, s * 0.72, 0.09, 0.17, 0.3, c > 0 ? rgb('#fff6da') : RED); b.box(c * (e + 0.2), 1.75, s * (w + 0.18), 0.05, 0.38, 0.2, K); } b.box(c * (L + 0.02), 0.42, 0, 0.12, 0.14, 1.5, K); b.box(X + c * 0.01, 0.95, 0, 0.05, 0.16, 0.3, C);
  } else { // pantograph
    b.fbox(f, -1.3, 1.3, 3.12, 3.3, -0.55, 0.55, rgb('#8f9493')); for (const s of [1, -1]) { b.rod([-0.6, 3.3, s * 0.4], [0.55, 4.2, s * 0.25], 0.03, 0.03, K, 5); b.rod([0.55, 4.2, s * 0.25], [-0.3, 5.1, s * 0.4], 0.025, 0.025, K, 5); } b.box(-0.3, 5.1, 0, 0.12, 0.05, 1.5, K);
  }
  if (cab !== 1) for (let i = 0; i < 5; i++) b.box(L + 0.04 + i * 0.1, 0.45, 0, 0.05, 2.45, 2.1 - (i % 2) * 0.12, K); // bellows
  return b.geometry();
}

/** The orange truck everyone gets stuck behind. */
export function garbageTruck(): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = 0.6; const f = new Frame(0, 0, 1, 0), O = rgb('#d8782a'), w = 1.18, K = rgb('#26292b');
  b.fbox(f, -3.5, 3.55, 0.55, 0.78, -0.45, 0.45, K); b.fbox(f, 2.05, 3.68, 0.6, 1.62, -w, w, W); const A = (s: number): V3[] => [[2.05, 1.62, s * w], [3.68, 1.62, s * w], [3.5, 2.68, s * (w - 0.05)], [2.05, 2.72, s * (w - 0.05)]], P = A(1), Q = A(-1);
  b.quad(P[0], P[1], P[2], P[3], W); b.quad(Q[1], Q[0], Q[3], Q[2], W); b.quad(P[1], Q[1], Q[2], P[2], W); b.quad(P[2], Q[2], Q[3], P[3], W); b.quad(Q[0], P[0], P[3], Q[3], W);
  b.quad([3.692, 1.66, 1.08], [3.692, 1.66, -1.08], [3.522, 2.58, -1.02], [3.522, 2.58, 1.02], D, M.carGlass); b.fbox(f, 3.6, 3.76, 0.45, 0.85, -w, w, K); b.box(3.7, 1.05, 0, 0.04, 0.34, 1.5, K);
  for (const s of [1, -1]) { const z = s * (w + 0.008), G: V3[] = [[2.3, 1.62, z], [3.4, 1.62, z], [3.28, 2.5, z - s * 0.04], [2.3, 2.52, z - s * 0.04]]; s > 0 ? b.quad(G[0], G[1], G[2], G[3], D, M.carGlass) : b.quad(G[1], G[0], G[3], G[2], D, M.carGlass); b.box(2.28, 0.7, s * w, 0.02, 1.9, 0.02, K); b.box(3.7, 0.9, s * 0.9, 0.08, 0.18, 0.34, rgb('#fff6da')); b.box(3.62, 1.7, s * (w + 0.2), 0.06, 0.55, 0.24, K);
    for (const x of [2.8, -1.35, -2.45]) { b.rod([x, 0.5, s * (w - 0.32)], [x, 0.5, s * (w + 0.0)], 0.5, 0.49, rgb('#1b1b1c'), 14, 0, rgb('#1b1b1c')); b.rod([x, 0.5, s * w], [x, 0.5, s * (w + 0.03)], 0.27, 0.22, GR, 10, 0, GR); }
    for (let x = -2.6; x < 1.8; x += 0.62) b.box(x, 1, s * (w + 0.0), 0.08, 1.95, 0.08, shade(O, 0.85)); b.box(-0.4, 0.62, s * (w - 0.05), 1.3, 0.35, 0.06, K); b.fbox(f, -3.9, -3.5, 0.45, 0.52, s * 0.95 - 0.2, s * 0.95 + 0.2, GR); b.rod([-3.75, 0.52, s * 1.15], [-3.75, 2, s * 1.15], 0.025, 0.025, GR, 5); b.box(-3.72, 0.75, s * 0.85, 0.06, 0.16, 0.3, RED); }
  b.fbox(f, -2.75, 1.85, 0.98, 3, -w + 0.02, w - 0.02, O, M.metal); b.fbox(f, -2.7, 1.8, 3, 3.12, -w + 0.15, w - 0.15, shade(O, 0.9));
  const T: V3[] = [[-2.75, 0.9, 0], [-3.6, 1.0, 0], [-3.85, 2, 0], [-3.45, 3.1, 0], [-2.75, 3.15, 0]], sd = (s: number) => T.map((p): V3 => [p[0], p[1], s * (w - 0.06)]), a = sd(1), c = sd(-1), dk = rgb('#b8621f'); for (let i = 1; i + 1 < T.length; i++) { b.tri(a[0], a[i + 1], a[i], dk); b.tri(c[0], c[i], c[i + 1], dk); } for (let i = 0; i + 1 < T.length; i++) b.quad(c[i], a[i], a[i + 1], c[i + 1], i === 1 ? K : dk);
  b.box(2.6, 2.72, 0, 0.25, 0.16, 1.3, rgb('#f0a020')); return b.geometry();
}
