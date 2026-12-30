// The tram. Rounded shapes are lofted from cross-sections with smooth normals.
import * as THREE from 'three';
import { Builder, Frame, M, rgb, type V3 } from './builder.ts';

const D = rgb('#17191b'), RED = rgb('#a3161a');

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
