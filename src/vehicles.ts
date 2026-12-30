// Cars and trolleybuses. A vehicle is two shells of stacked outlines (body, cabin) with lights, seams and trim laid onto their curves.
import * as THREE from 'three';
import { Builder, Frame, M, rgb, type V3 } from './builder.ts';
import { cityMaterial } from './material.ts';

const D = rgb('#131517'), PL = rgb('#25282a'), W = rgb('#ffffff'), GR = rgb('#a9adb0'), RED = rgb('#9c1218'), LAMP = rgb('#eef2f4');
type Cell = [V3, number] | null;

/** Smooth surface over a grid of points. Every cell picks its own colour and material; null leaves a hole. */
export function shell(b: Builder, g: V3[][], cell: (r: number, c: number) => Cell, wrap = false) {
  const R = g.length, C = g[0].length, N: V3[][] = g.map((row) => row.map(() => [0, 0, 0]));
  const tri = (i: number, j: number, k: number, l: number, m: number, n: number) => { const a = g[i][j], p = g[k][l], q = g[m][n], ux = p[0] - a[0], uy = p[1] - a[1], uz = p[2] - a[2], vx = q[0] - a[0], vy = q[1] - a[1], vz = q[2] - a[2], v = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; for (const [r, c] of [[i, j], [k, l], [m, n]]) for (let t = 0; t < 3; t++) N[r][c][t] += v[t]; };
  const J = wrap ? C : C - 1; for (let i = 0; i + 1 < R; i++) for (let j = 0; j < J; j++) { const k = (j + 1) % C; tri(i, j, i, k, i + 1, k); tri(i, j, i + 1, k, i + 1, j); }
  if (!wrap) for (let i = 0; i < R; i++) { const p = g[i][0], q = g[i][C - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-6) for (let t = 0; t < 3; t++) N[i][0][t] = N[i][C - 1][t] = N[i][0][t] + N[i][C - 1][t]; } // closed by hand: no seam
  for (const row of N) for (const n of row) { const l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  for (let i = 0; i + 1 < R; i++) for (let j = 0; j < J; j++) { const c = cell(i, j); if (!c) continue; const k = (j + 1) % C, v = (r: number, q: number, u: number, w: number) => b.vert(g[r][q], N[r][q], c[0], u, w, c[1], 0), s = v(i, j, 0, 0); v(i, k, 1, 0); v(i + 1, k, 1, 1); v(i + 1, j, 0, 1); b.idx.push(s, s + 1, s + 2, s, s + 2, s + 3); }
}

/** An outline seen from above: gently bowed front and rear, rounded corners, slightly barrelled sides. */
interface Plan { f: number; r: number; w: number; bow: number; cr: number }
type St = ['F' | 'c' | 'S' | 'C' | 'R', number];
const place = ([k, t]: St, p: Plan): [number, number] => {
  const zc = p.w - p.cr;
  if (k === 'F') return [p.f - p.bow * t * t, zc * t]; if (k === 'R') return [p.r + p.bow * t * t, zc * t];
  if (k === 'c') { const a = (t * Math.PI) / 2; return [p.f - p.bow - p.cr + Math.cos(a) * p.cr, zc + Math.sin(a) * p.cr]; }
  if (k === 'C') { const a = (t * Math.PI) / 2; return [p.r + p.bow + p.cr - Math.cos(a) * p.cr, zc + Math.sin(a) * p.cr]; }
  return [t, p.w];
};
/** Mirror one side's points into a closed ring that runs counter-clockwise seen from outside. */
const ring = (half: V3[]): V3[] => [...[...half].reverse(), ...half.slice(1).map(([x, y, z]): V3 => [x, y, -z])];

export interface Spec {
  f: number; r: number; w: number; bow: number; cr: number; ax: [number, number]; wr: number; low: number;
  nose: number; cowl: number; belt: number; tail: number; c: [number, number, number, number]; roof: number; iw: number; pillars: number[];
  trim?: 'chrome' | 'plastic'; box?: boolean; van?: boolean; rails?: boolean; taxi?: boolean; rims: number; lamps: 'slim' | 'tall' | 'round' | 'square';
}
const CARS: Spec[] = [
  { f: 2.08, r: -2.02, w: 0.87, bow: 0.13, cr: 0.3, ax: [1.3, -1.25], wr: 0.315, low: 0.2, nose: 0.74, cowl: 0.93, belt: 0.95, tail: 0.95, c: [0.98, -1.93, 0.12, -1.42], roof: 1.47, iw: 0.62, pillars: [-0.12, -0.98], rims: 5, lamps: 'slim' }, // hatchback
  { f: 2.28, r: -2.24, w: 0.89, bow: 0.13, cr: 0.32, ax: [1.42, -1.35], wr: 0.32, low: 0.19, nose: 0.72, cowl: 0.91, belt: 0.94, tail: 0.96, c: [1.02, -1.62, 0.12, -0.98], roof: 1.44, iw: 0.61, pillars: [-0.1, -0.98], rims: 7, lamps: 'slim' }, // saloon
  { f: 2.5, r: -2.5, w: 0.97, bow: 0.12, cr: 0.24, ax: [1.62, -1.55], wr: 0.34, low: 0.24, nose: 0.98, cowl: 1.2, belt: 1.22, tail: 1.22, c: [1.78, -2.46, 0.98, -2.4], roof: 2.2, iw: 0.83, pillars: [0.72], van: true, trim: 'plastic', rims: 6, lamps: 'tall' }, // delivery van
  { f: 2.04, r: -2.0, w: 0.81, bow: 0.03, cr: 0.09, ax: [1.24, -1.18], wr: 0.31, low: 0.24, nose: 0.84, cowl: 0.9, belt: 0.9, tail: 0.89, c: [0.84, -1.36, 0.34, -0.96], roof: 1.44, iw: 0.64, pillars: [-0.12, -0.86], trim: 'chrome', box: true, rims: 0, lamps: 'round' }, // the undying Lada
  { f: 2.24, r: -2.2, w: 0.94, bow: 0.12, cr: 0.27, ax: [1.38, -1.35], wr: 0.37, low: 0.28, nose: 0.93, cowl: 1.07, belt: 1.09, tail: 1.1, c: [0.98, -2.14, 0.26, -1.86], roof: 1.71, iw: 0.7, pillars: [-0.08, -1.05], rails: true, trim: 'plastic', rims: 5, lamps: 'slim' }, // SUV
  { f: 2.28, r: -2.3, w: 0.89, bow: 0.12, cr: 0.28, ax: [1.42, -1.38], wr: 0.32, low: 0.2, nose: 0.74, cowl: 0.92, belt: 0.95, tail: 0.96, c: [1.0, -2.24, 0.12, -1.96], roof: 1.49, iw: 0.63, pillars: [-0.1, -1.08], rails: true, rims: 7, lamps: 'square' }, // estate
  { f: 2.28, r: -2.24, w: 0.89, bow: 0.13, cr: 0.32, ax: [1.42, -1.35], wr: 0.32, low: 0.19, nose: 0.72, cowl: 0.91, belt: 0.94, tail: 0.96, c: [1.02, -1.62, 0.12, -0.98], roof: 1.44, iw: 0.61, pillars: [-0.1, -0.98], rims: 5, lamps: 'slim', taxi: true },
];
export const CAR_TYPES = CARS.length;
/** Length and width, for the shadow underneath. */
export const carSize = (type: number): [number, number] => [CARS[type].f - CARS[type].r, CARS[type].w * 2];
export const CAR_COLORS = ['#b9bcbf', '#dfe0de', '#232629', '#50565c', '#6d1a1d', '#1f355a', '#7d8285', '#2f4a3a', '#a08c64', '#96301f', '#4d7299', '#33373c', '#cfd0cc', '#3c4c6c', '#7b6a58', '#1d4a4f'];
export const carColor = (type: number, r: number) => (type === 6 ? '#efb810' : type === 3 ? ['#cfc7a6', '#94301f', '#4f7a92', '#6d8a58', '#d3a93a', '#dcdcd4'][Math.floor(r * 6)] : type === 2 && r < 0.6 ? '#e3e4e1' : CAR_COLORS[Math.floor(r * CAR_COLORS.length)]);
export const carType = (r: number) => (r < 0.33 ? 0 : r < 0.56 ? 1 : r < 0.64 ? 2 : r < 0.71 ? 3 : r < 0.84 ? 4 : r < 0.96 ? 5 : 6);

let hubs: [number, number, number, number, number][] = [];
/** Remembers which vertices belong to which wheel, so the shader can turn them. */
function wheel(b: Builder, x: number, z: number, r: number, width: number, spokes: number, far: boolean, chrome = false) { const from = b.n; rim(b, x, z, r, width, spokes, far, chrome); hubs.push([from, b.n, x, r, z]); }
function finish(b: Builder): THREE.BufferGeometry { const g = b.geometry(), a = new Float32Array(b.n * 3); for (const [i, j, x, y, z] of hubs) for (let k = i; k < j; k++) a.set([x, y, z], k * 3); hubs = []; g.setAttribute('aHub', new THREE.BufferAttribute(a, 3)); return g; }
/** Paint and glass like everything else, but with wheels that roll and steer: aDrive is metres driven and steering angle. */
export function vehicleMaterial(): THREE.Material {
  const m = cityMaterial(), base = m.onBeforeCompile; m.shadowSide = THREE.DoubleSide; // bodies are open underneath
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 aHub; attribute vec2 aDrive;
vec3 roll(vec3 p){ float a=-aDrive.x/aHub.y, c=cos(a), s=sin(a); p=vec3(p.x*c-p.y*s,p.x*s+p.y*c,p.z); if(aHub.x>0.){ c=cos(aDrive.y); s=sin(aDrive.y); p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); } return p; }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif(aHub.y>0.) objectNormal=roll(objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif(aHub.y>0.) transformed=roll(transformed-aHub)+aHub;').replace('vWN=normal;', 'vWN=aHub.y>0.?roll(normal):normal;');
  };
  return m;
}
function rim(b: Builder, x: number, z: number, r: number, width: number, spokes: number, far: boolean, chrome = false) {
  const s = Math.sign(z), n = far ? 10 : 20, o = (k: number, rad: number, d: number): V3 => { const a = (k / n) * Math.PI * 2 * s; return [x + Math.cos(a) * rad, r + Math.sin(a) * rad, z + s * d]; };
  const rows = (far ? [[r, -width], [r, 0], [r * 0.6, 0.0]] : [[r * 0.9, -width], [r, -width + 0.03], [r, -0.025], [r * 0.955, 0], [r * 0.7, 0.004], [r * 0.665, -0.012]]).map(([a, d]) => Array.from({ length: n }, (_, k) => o(k, a, d)));
  shell(b, rows, () => [rgb('#1a1b1c'), 0], true);
  if (far) { for (let k = 0; k < n; k++) b.tri(o(0, 0, 0.01), o(k, r * 0.6, 0), o(k + 1, r * 0.6, 0), GR); return; }
  const face = chrome ? rgb('#c9cbcc') : rgb('#b2b6b9'), dish: V3[][] = [Array.from({ length: n }, (_, k) => o(k, r * 0.665, -0.012)), Array.from({ length: n }, (_, k) => o(k, r * 0.6, -0.03))]; shell(b, dish, () => [face, 0], true);
  if (!spokes) { shell(b, [dish[1], Array.from({ length: n }, (_, k) => o(k, r * 0.34, 0.012)), Array.from({ length: n }, (_, k) => o(k, r * 0.18, 0.02)), Array.from({ length: n }, (_, k) => o(k, 0.001, 0.028))], (i) => [i ? face : rgb('#8f9294'), 0], true); for (let q = 0; q < 8; q++) { const a = (q / 8) * n; b.quad(o(a - 0.42, r * 0.44, 0.012), o(a - 0.32, r * 0.53, 0.002), o(a + 0.32, r * 0.53, 0.002), o(a + 0.42, r * 0.44, 0.012), D); } return; } // slots, or you would not see it turn
  for (let k = 0; k < n; k++) b.tri(o(0, 0, -0.055), o(k, r * 0.6, -0.055), o(k + 1, r * 0.6, -0.055), rgb('#232527'));
  for (let q = 0; q < spokes; q++) { const a = (q / spokes) * n, w0 = 0.62, w1 = spokes > 5 ? 0.42 : 0.62; b.quad(o(a - w0 * 2, r * 0.13, 0.0), o(a - w1, r * 0.61, -0.026), o(a + w1, r * 0.61, -0.026), o(a + w0 * 2, r * 0.13, 0.0), face); }
  for (let k = 0; k < n; k += 2) b.tri(o(0, 0, 0.012), o(k, r * 0.17, 0.004), o(k + 2, r * 0.17, 0.004), face);
}

/** Front is +x. Panels are pure white and tinted per car. */
export function carGeometry(type: number, far = false): THREE.BufferGeometry { return build(CARS[type], far); }
function build(c: Spec, far: boolean): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = 0.1; const plastic = c.trim === 'plastic', bx = !!c.box, ra = c.wr + (plastic ? 0.075 : 0.055), len = c.f - c.r;
  const top = (x: number) => (x > c.c[0] ? c.cowl + (c.nose - c.cowl) * Math.min(1, (x - c.c[0]) / (c.f - c.c[0])) ** (bx ? 1 : 1.7) : x < c.c[1] ? c.belt + (c.tail - c.belt) * Math.min(1, (c.c[1] - x) / Math.max(0.01, c.c[1] - c.r)) : c.cowl + (c.belt - c.cowl) * Math.min(1, (c.c[0] - x) / 1.2));
  const arch = (x: number) => { let y = 0; for (const a of c.ax) { const d = Math.abs(x - a); if (d < ra) y = Math.max(y, c.wr + Math.sqrt(ra * ra - d * d)); } return y; };
  // Stations along one side, dense around the wheels.
  const sx = new Set<number>(); for (const a of c.ax) for (const t of far ? [1.01, 0.99, 0.5] : [1.012, 0.999, 0.93, 0.76, 0.52, 0.26]) { sx.add(a + ra * t); sx.add(a - ra * t); } if (!far) for (const a of c.ax) sx.add(a); for (const x of [0.62, 0.05, -0.5]) sx.add(x); const SEAMS = [c.c[0] - 0.13, ...c.pillars, ...(c.van ? [-0.55] : [])].filter((x) => !arch(x)); if (!far) SEAMS.forEach((x) => sx.add(x)); sx.add(c.c[0]); if (c.c[1] > c.r + 0.5) sx.add(c.c[1]);
  const x1 = c.f - c.bow - c.cr - 0.02, x0 = c.r + c.bow + c.cr + 0.02, S = [...sx].filter((x) => x < x1 && x > x0).sort((p, q) => q - p);
  const st: St[] = [['F', 0], ...(far ? [] : [['F', 0.55] as St]), ['F', 1], ...(far ? [0.5] : [0.25, 0.5, 0.75]).map((t): St => ['c', t]), ['c', 1], ...S.map((x): St => ['S', x]), ['C', 1], ...(far ? [0.5] : [0.75, 0.5, 0.25]).map((t): St => ['C', t]), ['R', 1], ...(far ? [] : [['R', 0.55] as St]), ['R', 0]];
  // Levels: height fraction, how far nose, tail and flanks step back.
  const LV = bx ? [[0, 0.03, 0.03, 0.035], [0.12, 0.01, 0.01, 0.01], [0.62, 0, 0, 0], [0.66, 0, 0, 0.006], [0.95, 0.01, 0.01, 0.012], [1, 0.035, 0.03, 0.04]]
    : [[0, 0.11, 0.1, 0.075], [0.08, 0.04, 0.04, 0.03], [0.2, 0, 0, 0.012], [0.42, 0.0, 0.01, 0], [0.56, 0.03, 0.035, 0.004], [0.72, 0.045, 0.04, 0.012], [0.9, 0.1, 0.06, 0.034], [1, c.van ? 0.13 : 0.2, 0.09, 0.075]];
  const lv = far ? LV.filter((_, i) => i !== 1 && i !== 4) : LV, plan = (l: number[]): Plan => ({ f: c.f - l[1], r: c.r + l[2], w: c.w - l[3], bow: c.bow, cr: c.cr }), half = (l: number[]) => st.map((s): V3 => { const p = plan(l), e = p.bow + p.cr + 0.004; let [x, z] = place(s, p); if (s[0] === 'S' && l[0] > 0.5) x = Math.max(p.r + e, Math.min(p.f - e, x)); /* stay behind the corners, or the surface folds over itself */ const lo = Math.max(c.low + (s[0] === 'S' ? 0 : 0.03), s[0] === 'S' ? arch(s[1]) : 0), hi = top(x); return [x, lo + (hi - lo) * l[0], z]; });
  const rows = lv.map((l) => ring(half(l))), n = st.length, col = (j: number) => (j < n - 1 ? n - 2 - j : j - n + 1);
  shell(b, rows, (i, j) => { const s = st[col(j)], low = lv[i][0] < 0.2; return [(plastic && (low || (s[0] !== 'S' && lv[i][0] < 0.42))) || (!plastic && !bx && lv[i][0] < 0.08) ? PL : W, (plastic && low) || lv[i][0] < 0.08 ? 0 : M.paint]; });
  // The bonnet and boot lid rise gently from their edge. Where the rear window comes down to the tail there is no lid to speak of.
  const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); }, swell = (x: number) => (x > 0 ? ease((c.f - 0.2 - x) / 0.75) : c.c[1] - c.r < 0.35 ? 0 : ease((x - c.r - 0.09) / 0.5));
  const lid = half(lv.at(-1)!), fr = far ? [1, 0, -1] : [1, 0.82, 0.42, 0, -0.42, -0.82, -1], crown = bx ? 0.015 : 0.045, cap = lid.map(([x, y, z]) => fr.map((q): V3 => [x, y + (1 - q ** 4) * crown * swell(x), z * q]));
  shell(b, cap, () => [W, M.paint]);
  b.box((c.f + c.r) / 2, c.low + 0.02, 0, len - 0.5, 0.32, c.w * 2 - 0.42, D);
  for (const x of c.ax) b.box(x, c.low + 0.02, 0, 0.84, 0.68 - c.low, c.w * 2 - 0.5, D); // nothing to see through the wheel arches
  for (const a of c.ax) for (const s of [1, -1]) { wheel(b, a, s * (c.w - 0.028), c.wr, 0.2, c.rims, far, bx); if (!far) b.box(a, c.wr - 0.02, s * (c.w - 0.3), ra * 2, ra + 0.04, 0.1, D); }
  if (plastic && !far) for (const a of c.ax) for (const s of [1, -1]) { const m = 10, q = (k: number, r: number, d: number): V3 => { const t = (k / m) * Math.PI; return [a + Math.cos(t) * r * -s, c.wr + Math.sin(t) * r, s * (c.w + d)]; }; shell(b, [Array.from({ length: m + 1 }, (_, k) => q(k, ra, 0.0)), Array.from({ length: m + 1 }, (_, k) => q(k, ra + 0.01, 0.022)), Array.from({ length: m + 1 }, (_, k) => q(k, ra + 0.075, 0.008))], () => [PL, 0]); }

  // ---- cabin ----
  const [a0, a1, r0, r1] = c.c, yb = Math.min(c.cowl, c.belt) - 0.02, yt = c.roof - (bx ? 0.05 : 0.075), P = c.pillars, cbow = bx ? 0.05 : 0.14, ccr = 0.09;
  const side = P.flatMap((_, i) => [i + 0.25, i + 0.75]); // door posts: quarter marks before and behind each one
  const cs: St[] = [['F', 0], ...(far ? [] : [['F', 0.5] as St]), ['F', 1], ['c', 0.5], ['c', 1], ...side.map((t): St => ['S', t]), ['C', 1], ['C', 0.5], ['R', 1], ...(far ? [] : [['R', 0.5] as St]), ['R', 0]];
  const wb = c.w - (bx ? 0.05 : 0.085), glass = [0, 0.09, 0.9, 1].map((v) => { const y = yb + (yt - yb) * v, k = bx ? v : v ** 1.12, p: Plan = { f: a0 + (r0 - a0) * v + 0.04, r: a1 + (r1 - a1) * v - 0.02, w: wb + (c.iw - wb) * k, bow: cbow, cr: ccr }, m = cbow + ccr + 0.03, post = (t: number) => Math.max(p.r + m + 0.04, Math.min(p.f - m - 0.04, P[Math.floor(t)] - v * 0.05)) + (t % 1 < 0.5 ? 0.032 : -0.032); return cs.map((s): V3 => { const [x, z] = place(s[0] === 'S' ? ['S', post(s[1])] : s, p); return [x, y, z]; }); });
  const roofRow = glass[3].map(([x, , z]): V3 => { const m = (r0 + r1) / 2; return [m + (x - m) * 0.965, c.roof - 0.022, z * 0.93]; }), G = [...glass, roofRow].map(ring), m = cs.length, cc = (j: number) => (j < m - 1 ? m - 2 - j : j - m + 1);
  const seal = rgb('#0f1113');
  shell(b, G, (i, j) => {
    const k = cc(j), A = cs[k], B = cs[k + 1]; if (i === 3) return [W, M.paint]; const front = A[0] === 'F' && B[0] === 'F', back = A[0] === 'R' && B[0] === 'R', flank = A[0] === 'S' && B[0] === 'S';
    const edge = (A[0] === 'c' && B[0] === 'S') || (A[0] === 'S' && B[0] === 'C'), postCell = flank && Math.floor(A[1]) === Math.floor(B[1]);
    let g = front || (back && !c.van) || (flank && !postCell) || edge; if (c.van && A[0] === 'S' && !(A[1] < 0.5)) g = false; if (c.van && A[0] === 'S') g = false;
    if (i === 1 && g) return [D, M.carGlass]; if (g || (postCell && !c.van && !bx)) return [seal, 0]; return [W, M.paint];
  });
  shell(b, roofRow.map(([x, y, z]) => fr.map((q): V3 => [x, y + (1 - q ** 4) * 0.022 * Math.min(1, z / 0.3), z * q])), () => [W, M.paint]);

  // ---- things laid on the surface ----
  const w = c.w, lvl = (v: number) => { let i = 0; while (i + 2 < LV.length && LV[i + 1][0] < v) i++; const p = LV[i], q = LV[i + 1], t = Math.max(0, Math.min(1, (v - p[0]) / (q[0] - p[0]))); return p.map((e, k) => e + (q[k] - e) * t); };
  /** Body surface at height y: for the ends given z, for the flanks given x. */
  const end = (e: 1 | -1, z: number, y: number, out: number): V3 => { let x = e > 0 ? c.f : c.r; for (let k = 0; k < 2; k++) { const hi = top(Math.max(c.r, Math.min(c.f, x))), p = plan(lvl((y - c.low - 0.03) / (hi - c.low - 0.03))), zc = p.w - p.cr, az = Math.abs(z), t = Math.min(0.999, (az - zc) / p.cr), back = az <= zc ? p.bow * (az / zc) ** 2 : p.bow + p.cr * (1 - Math.sqrt(Math.max(0, 1 - t * t))); x = e > 0 ? p.f - back : p.r + back; } const az = Math.abs(z), t = Math.min(0.98, Math.max(0, (az - (w - c.cr)) / c.cr)); return [x + e * out * Math.sqrt(1 - t * t), y, z + Math.sign(z) * out * t]; };
  const flank = (x: number, y: number, s: number, out: number): V3 => { const lo = Math.max(c.low, arch(x)), p = plan(lvl((y - lo) / (top(x) - lo))); return [x, y, s * (p.w + out)]; };
  /** Patch between four corners [across, height], bent to the surface. */
  const patch = (at: (u: number, y: number, o: number) => V3, q: [number, number][], co: V3, mat = 0, out = 0.012, nu = far ? 3 : 10, nv = far ? 1 : 4, flip = false) => shell(b, Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => { const u = flip ? 1 - i / nu : i / nu, v = j / nv, f = (k: 0 | 1) => (q[0][k] * (1 - u) + q[1][k] * u) * (1 - v) + (q[3][k] * (1 - u) + q[2][k] * u) * v; return at(f(0), f(1), out); })), () => [co, mat]);
  const nose = (z: number, y: number, o: number) => end(1, z, y, o), tail = (z: number, y: number, o: number) => end(-1, z, y, o), yl = c.nose - (bx ? 0.2 : c.van ? 0.27 : 0.205);
  for (const s of [1, -1]) { // z grows to the left when looking at the nose, so mirror the winding
    const F = (q: [number, number][], co: V3, mat = 0, o = 0.012, nu = 4) => patch(nose, q.map(([z, y]) => [z * s, y]), co, mat, o, nu, far ? 1 : 3, s > 0), T = (q: [number, number][], co: V3, mat = 0, o = 0.012, nu = 4) => patch(tail, q.map(([z, y]) => [z * s, y]), co, mat, o, nu, far ? 1 : 3, s < 0);
    if (c.lamps === 'round') { F([[w * 0.38, yl - 0.09], [w * 0.99, yl - 0.09], [w * 0.99, yl + 0.13], [w * 0.38, yl + 0.13]], rgb('#3a3d40')); const p = end(1, s * w * 0.68, yl + 0.02, 0); b.rod([p[0] - 0.03, p[1], p[2]], [p[0] + 0.03, p[1], p[2]], 0.1, 0.092, GR, 14, 0, rgb('#f3efdc')); F([[w * 0.86, yl - 0.05], [w * 0.985, yl - 0.05], [w * 0.985, yl + 0.09], [w * 0.86, yl + 0.09]], rgb('#d9822a'), 0, 0.014, 2); }
    else { const h = c.lamps === 'tall' ? 0.24 : c.lamps === 'square' ? 0.15 : 0.125, i0 = w * (c.lamps === 'slim' ? 0.5 : 0.56); F([[i0, yl - h * 0.3], [w * 0.985, yl - h * 0.25], [w * 0.985, yl + h * 0.85], [i0 + 0.05, yl + h * 0.55]], rgb('#2c3033'), M.lens, 0.012, far ? 3 : 14); if (!far) { F([[i0 + 0.06, yl - h * 0.12], [i0 + 0.17, yl - h * 0.12], [i0 + 0.17, yl + h * 0.45], [i0 + 0.08, yl + h * 0.4]], LAMP, 0, 0.017, 4); F([[i0 + 0.2, yl - h * 0.1], [w * 0.93, yl - h * 0.05], [w * 0.93, yl + h * 0.5], [i0 + 0.2, yl + h * 0.46]], rgb('#c9d0d5'), 0, 0.017, 10); F([[w * 0.62, c.low + 0.13], [w * 0.84, c.low + 0.13], [w * 0.84, c.low + 0.2], [w * 0.62, c.low + 0.2]], D, 0, 0.014, 4); } }
    const ty = c.van ? 0.9 : c.tail - (c.rails ? 0.3 : 0.27), th = c.van ? 0.36 : c.rails && !bx ? 0.26 : 0.15, ti = c.van ? 0.82 : c.rails ? 0.66 : 0.5; T([[w * ti, ty], [w * 0.985, ty], [w * 0.985, ty + th], [w * (ti + 0.03), ty + th]], RED, M.lens, 0.014, far ? 3 : 14);
    if (!far) { T([[w * (ti + 0.05), ty + th * 0.36], [w * 0.95, ty + th * 0.36], [w * 0.95, ty + th * 0.62], [w * (ti + 0.05), ty + th * 0.62]], rgb('#d9d2cb'), 0, 0.019, 10);
      // Door gaps, handles, side repeater strip.
      for (const x of SEAMS) { const lo = Math.max(c.low, arch(x)), hi = top(x), at = (l: number[], e: number): V3 => [x + e * 0.006 * s, lo + (hi - lo) * l[0], s * (c.w - l[3] + 0.0035)]; shell(b, LV.filter((l) => l[0] > 0.07).map((l) => [at(l, -1), at(l, 1)]), () => [D, 0]); }
      for (const x of c.van ? [P[0] + 0.14] : [P[0] + 0.15, P[1] + 0.15]) { const p = flank(x, c.belt - 0.13, s, 0.012); b.box(p[0], p[1] - 0.016, p[2], 0.19, 0.032, 0.03, bx ? GR : W, bx ? 0 : M.paint); }
      if (bx || plastic) shell(b, [0, 1].map((t) => [c.ax[0] - ra - 0.02, 0, c.ax[1] + ra + 0.02].map((x) => flank(x, c.low + 0.24 + t * (bx ? 0.035 : 0.1), s, 0.012))).map((r) => (s > 0 ? r.reverse() : r)), () => [bx ? GR : PL, 0]);
      const mx = a0 - 0.2, my = c.belt + 0.05, mz = s * (wb + 0.1); b.box(mx, my - 0.02, s * (wb + 0.01), 0.05, 0.03, 0.12, PL); shell(b, [[0.055, 0], [0.075, 0.03], [0.07, 0.1], [0.04, 0.13], [0.002, 0.132]].map(([r, y]) => Array.from({ length: 8 }, (_, k): V3 => { const t = (k / 8) * Math.PI * -2; return [mx + 0.02 + Math.cos(t) * r * 0.8, my - 0.01 + y, mz + Math.sin(t) * r * 1.25]; })), () => [bx ? PL : W, bx ? 0 : M.paint], true); b.box(mx - 0.042, my + 0.012, mz, 0.012, 0.085, 0.13, D, M.carGlass);
      if (c.rails) { b.rod([r0 - 0.12, c.roof + 0.035, s * (c.iw - 0.07)], [r1 + 0.12, c.roof + 0.035, s * (c.iw - 0.07)], 0.014, 0.014, GR, 5); for (const x of [r0 - 0.12, (r0 + r1) / 2, r1 + 0.12]) b.box(x, c.roof - 0.03, s * (c.iw - 0.07), 0.06, 0.065, 0.025, GR); } }
  }
  if (bx) { b.box(c.f + 0.035, 0.36, 0, 0.09, 0.11, w * 2 + 0.02, GR); b.box(c.r - 0.035, 0.36, 0, 0.09, 0.11, w * 2 + 0.02, GR); patch(nose, [[w * 0.36, yl - 0.09], [-w * 0.36, yl - 0.09], [-w * 0.36, yl + 0.13], [w * 0.36, yl + 0.13]], rgb('#3a3d40')); if (!far) for (let i = 0; i < 5; i++) b.box(c.f + 0.008, yl - 0.07 + i * 0.043, 0, 0.012, 0.012, w * 0.72, GR); }
  else { // grille and lower intake
    patch(nose, [[w * 0.42, yl - 0.02], [-w * 0.42, yl - 0.02], [-w * 0.46, yl + 0.075], [w * 0.46, yl + 0.075]], D, 0, 0.012); patch(nose, [[w * 0.5, c.low + 0.1], [-w * 0.5, c.low + 0.1], [-w * 0.44, c.low + 0.215], [w * 0.44, c.low + 0.215]], D, 0, 0.014); if (!far) { patch(nose, [[w * 0.42, yl + 0.02], [-w * 0.42, yl + 0.02], [-w * 0.43, yl + 0.034], [w * 0.43, yl + 0.034]], GR, 0, 0.018, 10, 1); const e = end(1, 0, yl + 0.028, 0.0); b.rod(e, [e[0] + 0.018, e[1], e[2]], 0.045, 0.042, GR, 12, 0, rgb('#d5d8da')); } }
  // Plates, wipers, exhaust, the lid's edge.
  for (const s of [1, -1] as const) { const y = s > 0 ? (bx ? 0.37 : c.low + 0.235) : c.van ? 0.62 : bx ? 0.55 : c.tail - 0.4, p = end(s, 0, y, bx ? (s > 0 ? 0.085 : 0.012) : 0.014); b.box(p[0], y - 0.055, 0, 0.016, 0.11, 0.52, rgb('#f4f4f2')); if (far) continue; b.box(p[0] + s * 0.004, y - 0.055, s * 0.24, 0.016, 0.11, 0.045, rgb('#1f4fa8')); for (let i = 0; i < 7; i++) if (i !== 1 && i !== 6) b.box(p[0] + s * 0.006, y - 0.03, s * (0.16 - i * 0.056), 0.014, 0.056, 0.03, D); }
  if (far) return finish(b);
  for (const z of [0.06, -0.5]) b.rod([a0 + 0.05, yb + 0.05, z], [a0 - 0.12, yb + 0.14, z + 0.5], 0.011, 0.007, D, 4);
  b.rod([c.r + 0.1, c.low + 0.02, 0.5], [c.r + 0.4, c.low + 0.04, 0.5], 0.028, 0.028, GR, 8, 0, D);
  if (c.van) { const p = end(-1, 0, 0.8, 0.004); b.box(p[0], 0.5, 0, 0.01, 0.72, 0.014, D); b.box(a1 - 0.005, 1.24, 0, 0.03, 0.88, 0.014, D); for (const s of [0.42, -0.42]) b.box(a1 + 0.0, 1.45, s, 0.05, 0.5, 0.56, D, M.carGlass); }
  else { patch(tail, [[-w * 0.6, c.tail - 0.42], [w * 0.6, c.tail - 0.42], [w * 0.6, c.tail - 0.412], [-w * 0.6, c.tail - 0.412]], D, 0, 0.006, 10, 1); }
  if (c.taxi) { shell(b, [[0.1, 0.3, 0], [0.1, 0.3, 0.11], [0.05, 0.25, 0.15], [0.001, 0.001, 0.15]].map(([x, z, y]) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([p, q]): V3 => [-0.28 + p * x, c.roof + 0.0 + y, q * z])), () => [rgb('#fff3c4'), 0], true); for (const s of [1, -1]) for (let i = 0; i < 18; i++) for (const k of [0, 1]) if ((i + k) % 2) { const x = -0.9 + i * 0.11, q = (dx: number, dy: number) => flank(x + dx, 0.6 + k * 0.055 + dy, s, 0.006); s > 0 ? b.quad(q(0, 0), q(0.11, 0), q(0.11, 0.055), q(0, 0.055), D) : b.quad(q(0.11, 0), q(0, 0), q(0, 0.055), q(0.11, 0.055), D); } }
  return finish(b);
}

/** Twelve metres of city bus. Trolleybuses carry their poles tied down. Front is +x, doors on the kerb side (+z). */
export function busGeometry(kind: 'trolley' | 'bus', far = false): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = kind === 'trolley' ? 0.35 : 0.15; const Y = kind === 'trolley' ? rgb('#d9a21c') : rgb('#c8202a'), C = rgb('#ece8dc'), L = 6, w = 1.26, wr = 0.48, ax = [3.45, -2.75], ra = 0.56, low = 0.3, H = 3.0;
  const arch = (x: number) => { let y = 0; for (const a of ax) { const d = Math.abs(x - a); if (d < ra) y = wr + Math.sqrt(ra * ra - d * d); } return y; };
  const doors: [number, number][] = [[5.35, 4.2], [0.85, -0.5], [-4.05, -5.3]], xs = new Set<number>([2.45, 1.6, -1.55, -3.75]); for (const [p, q] of doors) { xs.add(p); xs.add(q); } for (const a of ax) for (const t of far ? [1.01, 0.99, 0.5] : [1.012, 0.999, 0.92, 0.72, 0.42, 0]) { xs.add(a + ra * t); xs.add(a - ra * t); }
  const S = [...xs].sort((p, q) => q - p), st: St[] = [['F', 0], ['F', 0.5], ['F', 1], ['c', 0.35], ['c', 0.7], ['c', 1], ...S.map((x): St => ['S', x]), ['C', 1], ['C', 0.5], ['R', 1], ['R', 0]], n = st.length, col = (j: number) => (j < n - 1 ? n - 2 - j : j - n + 1);
  const LV: [number, number, number][] = [[low, 0.05, 0.03], [0.42, 0, 0], [0.95, 0, 0], [1.12, 0, 0], [1.2, 0.0, 0.004], [2.5, 0.12, 0.03], [2.58, 0.13, 0.035], [2.86, 0.2, 0.075], [H, 0.34, 0.2]];
  const rows = LV.map(([y, f, dw]) => ring(st.map((s): V3 => { const [x, z] = place(s, { f: L - f, r: -L + f * 0.3, w: w - dw, bow: 0.12, cr: 0.3 }); return [x, s[0] === 'S' ? Math.max(y, y < 1.2 ? Math.min(1.2, arch(s[1])) : 0) : y, z]; })));
  shell(b, rows, (i, j) => { const A = st[col(j)], B = st[col(j) + 1] ?? A, right = j < n - 1, y = LV[i][0], flank = A[0] === 'S' && B[0] === 'S', mid = flank ? (A[1] + B[1]) / 2 : 0, door = flank && right && doors.some(([p, q]) => mid < p && mid > q);
    if (door && y >= 0.42 && y < 2.5) return [D, M.carGlass]; if (y >= 1.2 && y < 2.5) { if (A[0] === 'C' || B[0] === 'C' || A[0] === 'R') return A[0] === 'R' ? [D, M.carGlass] : [C, M.paint]; return [D, M.carGlass]; } if (y >= 2.5 && y < 2.58) return [D, 0]; if (y >= 2.58) return [y < 2.86 ? Y : C, M.paint]; if (y < 0.42) return [PL, 0]; return [y >= 0.95 ? C : Y, M.paint]; });
  const top = rows.at(-1)!.slice(0, n).reverse(), fr = [1, 0.6, 0, -0.6, -1]; shell(b, top.map(([x, y, z]) => fr.map((q): V3 => [x, y + (1 - q * q) * 0.05, z * q])), () => [C, 0]); b.box(0, low + 0.02, 0, 11.2, 0.5, 2.1, D);
  for (const a of ax) for (const s of [1, -1]) wheel(b, a, s * (w - 0.02), wr, 0.28, far ? 5 : 0, far);
  b.box(L - 0.09, 2.6, 0, 0.05, 0.24, 1.7, D); for (let i = 0; i < 3; i++) b.box(L - 0.062, 2.65, 0.5 - i * 0.12, 0.012, 0.14, 0.08, rgb('#ffb02e')); for (let i = 0; i < 7; i++) b.box(L - 0.062, 2.66, 0.05 - i * 0.1, 0.012, 0.1, 0.06, rgb('#ffb02e')); b.box(2.3, 2.6, w - 0.02, 1.3, 0.2, 0.04, D);
  if (kind === 'trolley') { b.fbox(new Frame(0, 0, 1, 0), -3.4, 1.4, H - 0.02, H + 0.3, -0.75, 0.75, rgb('#8d9293')); for (const z of [-0.3, 0.3]) b.rod([0.4, H + 0.35, z], [-6.3, H + 0.5, z], 0.035, 0.022, D, 5); } else { b.fbox(new Frame(0, 0, 1, 0), 0.6, 3.2, H - 0.02, H + 0.22, -0.7, 0.7, rgb('#d7d5cd')); b.fbox(new Frame(0, 0, 1, 0), -3.6, -1.6, H - 0.02, H + 0.2, -0.7, 0.7, rgb('#d7d5cd')); }
  for (const s of [1, -1]) { b.box(L - 0.08, 0.62, s * 0.86, 0.1, 0.16, 0.36, LAMP); b.box(-L - 0.0, 0.8, s * 1.0, 0.06, 0.5, 0.16, RED, M.lens); if (far) continue; b.rod([L - 0.2, 2.5, s * 1.1], [L + 0.18, 2.42, s * 1.3], 0.02, 0.02, D, 4); b.box(L + 0.18, 1.95, s * 1.32, 0.06, 0.48, 0.24, D);
    for (const x of [2.45, 1.6, -1.55, -3.75]) b.box(x, 1.2, s * (w - 0.008), 0.05, 1.32, 0.03, D); }
  if (!far) { for (const [p, q] of doors) { const m = (p + q) / 2; for (const x of [p, m, q]) b.box(x, 0.42, w + 0.002, 0.06, 2.1, 0.035, PL); b.box(m, 0.36, w + 0.02, p - q, 0.05, 0.1, rgb('#d8c030')); } b.box(L + 0.01, 0.34, 0, 0.03, 0.12, 0.52, W); for (let i = 0; i < 3; i++) b.box(-L - 0.02, 0.9 + i * 0.09, 0, 0.02, 0.03, 1.2, D); }
  return finish(b);
}

/** The orange truck everyone gets stuck behind. Front is +x. */
export function garbageTruck(): THREE.BufferGeometry {
  const b = new Builder(); b.dirt = 0.45; const f = new Frame(0, 0, 1, 0), O = rgb('#dd7a26'), O2 = rgb('#b9611c'), w = 1.2, wr = 0.5, ax = 2.75, ra = 0.6, F = 3.75, B0 = 1.95;
  const arch = (x: number) => { const d = Math.abs(x - ax); return d < ra ? wr + Math.sqrt(ra * ra - d * d) : 0; };
  // cab
  const st: St[] = [['F', 0], ['F', 0.5], ['F', 1], ['c', 0.5], ['c', 1], ...[1.0, 0.98, 0.85, 0.6, 0.3, 0, -0.3, -0.6, -0.85, -0.98, -1.0].map((t): St => ['S', ax + ra * t]).filter((s) => (s[1] as number) < F - 0.27), ['C', 1], ['R', 1], ['R', 0]], n = st.length, col = (j: number) => (j < n - 1 ? n - 2 - j : j - n + 1), LV: [number, number, number][] = [[0.5, 0.06, 0.03], [0.62, 0, 0], [1.12, 0, 0], [1.56, 0.02, 0], [1.64, 0.03, 0.005], [2.44, 0.17, 0.05], [2.52, 0.19, 0.06], [2.74, 0.36, 0.12]];
  const rows = LV.map(([y, d, dw]) => ring(st.map((s): V3 => { const [x, z] = place(s, { f: F - d, r: B0, w: w - dw, bow: s[0] === 'F' || s[0] === 'c' ? 0.07 : 0, cr: s[0] === 'C' || s[0] === 'R' ? 0.03 : 0.17 }); return [x, s[0] === 'S' ? Math.max(y, y < 1.12 ? Math.min(1.12, arch(s[1])) : 0) : y, z]; })));
  shell(b, rows, (i, j) => { const A = st[col(j)], B = st[col(j) + 1] ?? A, y = LV[i][0]; if (y < 0.62 && A[0] !== 'S') return [PL, 0]; if (y >= 1.64 && y < 2.44) { if (A[0] === 'F' && B[0] === 'F') return [D, M.carGlass]; if (A[0] === 'S' && B[0] === 'S' && A[1] < ax + ra * 0.9 && B[1] > ax - ra * 0.9) return [D, M.carGlass]; } return [W, M.paint]; });
  const roof = rows.at(-1)!.slice(0, n).reverse(); shell(b, roof.map(([x, y, z]) => [1, 0.5, 0, -0.5, -1].map((q): V3 => [x, y + (1 - q * q) * 0.04 * Math.min(1, z), z * q])), () => [W, M.paint]);
  b.box(F + 0.03, 1.0, 0, 0.06, 0.4, 1.5, PL); for (let i = 0; i < 4; i++) b.box(F + 0.065, 1.05 + i * 0.085, 0, 0.012, 0.022, 1.4, GR); b.box(F + 0.04, 0.45, 0, 0.16, 0.24, 2.3, PL); b.box(F + 0.125, 0.5, 0, 0.012, 0.11, 0.52, W); b.box(2.5, 2.76, 0, 0.22, 0.13, 1.2, rgb('#f0a020')); b.fbox(f, -3.4, 3.4, 0.55, 0.8, -0.45, 0.45, D);
  for (const s of [1, -1]) { b.box(F + 0.02, 0.74, s * 0.88, 0.08, 0.18, 0.36, LAMP); b.box(F + 0.02, 0.74, s * 1.1, 0.075, 0.18, 0.08, rgb('#d9822a')); b.box(3.62, 1.62, s * (w + 0.17), 0.07, 0.6, 0.24, D); b.rod([3.5, 2.2, s * 1.1], [3.62, 2.16, s * (w + 0.17)], 0.018, 0.018, D, 4); b.box(2.18, 1.3, s * (w + 0.012), 0.16, 0.035, 0.03, PL); b.box(ax, 0.5, s * 0.86, 1.2, 0.62, 0.1, D);
    for (const x of [ax, -1.35, -2.45]) wheel(b, x, s * (w - 0.02), wr, 0.3, 0, false);
    for (const x of [-1.9]) { const m = 12, q = (k: number, r: number, d: number): V3 => { const t = (k / m) * Math.PI; return [x + Math.cos(t) * r * -s * 1.0, 0.62 + Math.sin(t) * 0.5, s * (w + d)]; }; shell(b, [Array.from({ length: m + 1 }, (_, k) => q(k, 1.15, -0.3)), Array.from({ length: m + 1 }, (_, k) => q(k, 1.17, 0.03))], () => [PL, 0]); }
    b.box(0.35, 0.5, s * (w - 0.08), 1.7, 0.34, 0.06, GR); for (let x = -2.5; x < 1.8; x += 0.7) b.box(x, 1.12, s * (w - 0.0), 0.09, 1.8, 0.07, O2); b.box(-0.35, 1.08, s * w, 4.3, 0.1, 0.09, O2); b.box(-0.35, 2.86, s * w, 4.3, 0.1, 0.09, O2); b.fbox(f, -4.1, -3.7, 0.45, 0.5, s * 0.95 - 0.22, s * 0.95 + 0.22, GR); b.rod([-3.98, 0.5, s * 1.12], [-3.98, 2, s * 1.12], 0.025, 0.025, rgb('#e8c02a'), 6); b.box(-3.72, 0.72, s * 0.85, 0.06, 0.16, 0.34, RED); }
  // body: a rounded box, then the loading hopper with its curved back
  const sec = (x: number, h0: number, h1: number, hw: number): V3[] => [[hw, h0], [hw, h1 - 0.22], [hw - 0.06, h1 - 0.08], [hw - 0.2, h1], [0, h1 + 0.05], [-hw + 0.2, h1], [-hw + 0.06, h1 - 0.08], [-hw, h1 - 0.22], [-hw, h0]].map(([z, y]): V3 => [x, y, z]); shell(b, [sec(1.8, 0.95, 3.02, w - 0.02), sec(-2.5, 0.95, 3.02, w - 0.02)], () => [O, M.paint]); b.quad([1.8, 0.95, w - 0.02], [1.8, 0.95, -w + 0.02], [1.8, 2.98, -w + 0.12], [1.8, 2.98, w - 0.12], O2);
  const T = [[-2.5, 0.85], [-3.45, 0.85], [-3.8, 1.05], [-3.86, 1.45], [-3.72, 1.75], [-3.95, 2.1], [-3.8, 2.75], [-3.4, 3.08], [-2.5, 3.12]], hw = w - 0.04; for (const s of [1, -1]) for (let i = 1; i + 1 < T.length; i++) { const P = [T[0], T[i], T[i + 1]].map(([x, y]): V3 => [x, y, s * hw]); s > 0 ? b.tri(P[0], P[2], P[1], O2) : b.tri(P[0], P[1], P[2], O2); }
  for (let i = 0; i + 1 < T.length; i++) { const [x, y] = T[i], [X, Y] = T[i + 1]; b.quad([x, y, -hw], [x, y, hw], [X, Y, hw], [X, Y, -hw], i > 1 && i < 4 ? D : i > 4 ? O : O2, i > 4 ? M.paint : 0); } b.box(-3.9, 2.2, 0, 0.06, 0.5, 1.2, rgb('#f0ede4'));
  return finish(b);
}
