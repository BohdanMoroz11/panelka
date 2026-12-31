// Four city buses, after real ones from Sofia: Ikarus 260 and 280 in red and white, an orange Yutong and a white MAN Lion's City G.
// A bus is made of stiff sections. Sections are built around their own origin: front is +x, doors are on the kerb side (+z).
import * as THREE from 'three';
import { Builder, M, rgb, shade, type V3 } from './builder.ts';
import { cells } from './atlas.ts';
import { h } from './rng.ts';
import { shell, vehicleMaterial, wheel, takeHubs } from './vehicles.ts';

/** Number board drawn by the bus shader. */
const BOARD = 23;
const D = rgb('#141618'), PL = rgb('#26292b'), WHT = rgb('#ebe8e0'), RED = rgb('#c1281f'), DKR = rgb('#3b3634'), GREY = rgb('#a9adae'), LAMP = rgb('#eef2f4'), AMB = rgb('#d9822a'), TAIL = rgb('#a5141a'), OR = rgb('#e8691b'), W2 = rgb('#eceeec'), TAN = rgb('#b5793d'), BLU = rgb('#34588a'), YEL = rgb('#e2b521'), LEAF = rgb('#7fae45');
export interface Section {
  /** From nose to tail, axles, doors (front edge, rear edge), all in metres from the origin. */
  f: number; r: number; ax: number[]; doors: [number, number][]; nose: boolean; tail: boolean;
}
export interface BusModel { old: boolean; w: number; wr: number; floor: number; top: number; sections: Section[]; /** From the nose back to: first axle, second axle, joint, last axle, tail. */ a1: number; a2: number; joint: number; a3: number; len: number }
const sec = (nose: number, tail: number, o: number, ax: number[], doors: [number, number][], n: boolean, t: boolean): Section => ({ f: o - nose, r: o - tail, ax: ax.map((a) => o - a), doors: doors.map(([p, q]) => [o - p, o - q]), nose: n, tail: t });
/** All measures count back from the nose; the origin of a front section lies between its axles, that of a rear section at the joint. */
export const BUSES: BusModel[] = [
  { old: true, w: 1.25, wr: 0.5, floor: 0.88, top: 3.04, a1: 2.55, a2: 7.95, joint: 0, a3: 0, len: 11, sections: [sec(0, 11, 5.25, [2.55, 7.95], [[0.42, 1.72], [4.85, 6.15], [9.2, 10.5]], true, true)] },
  { old: true, w: 1.25, wr: 0.5, floor: 0.88, top: 3.04, a1: 2.55, a2: 7.95, joint: 9.75, a3: 14.0, len: 16.5, sections: [sec(0, 9.2, 5.25, [2.55, 7.95], [[0.42, 1.72], [4.85, 6.15]], true, false), sec(10.3, 16.5, 9.75, [14.0], [[10.75, 12.05], [14.75, 16.05]], false, true)] },
  { old: false, w: 1.275, wr: 0.48, floor: 0.36, top: 2.95, a1: 2.7, a2: 8.65, joint: 0, a3: 0, len: 12, sections: [sec(0, 12, 5.68, [2.7, 8.65], [[0.5, 1.8], [5.3, 6.65], [9.7, 11.0]], true, true)] },
  { old: false, w: 1.275, wr: 0.48, floor: 0.36, top: 2.95, a1: 2.7, a2: 8.55, joint: 10.4, a3: 15.0, len: 18, sections: [sec(0, 9.8, 5.63, [2.7, 8.55], [[0.5, 1.8], [5.25, 6.6]], true, false), sec(11.0, 18, 10.4, [15.0], [[11.75, 13.1], [15.95, 17.25]], false, true)] },
];
/** Middle of every door: which section, and metres from its origin. */
export const doorsOf = (m: number) => BUSES[m].sections.flatMap((s, i) => s.doors.map(([p, q]) => ({ s: i, x: (p + q) / 2 })));

/** One section. `far` leaves out what nobody sees from a distance. */
export function busSection(m: number, si: number, far = false): THREE.BufferGeometry {
  const B = BUSES[m], S = B.sections[si], { old, w, wr } = B, man = m === 3, b = new Builder(); b.dirt = 0.05; const ra = wr + 0.09, low = old ? 0.36 : 0.3, body = old ? RED : man ? W2 : OR, H = B.top;
  const doorAttr: [number, number, V3][] = [], seats: [number, number, number][] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: V3, mat = 0) => b.box((x0 + x1) / 2, y0, (z0 + z1) / 2, Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0), c, mat);
  const arch = (x: number) => { let y = 0; for (const a of S.ax) { const d = Math.abs(x - a); if (d < ra) y = Math.max(y, wr + Math.sqrt(ra * ra - d * d)); } return y; };
  const belt = old ? 1.56 : 1.22, head = old ? 2.5 : 2.62, dl = old ? 0.44 : 0.34, dt = old ? 2.5 : 2.61, inDoor = (x: number) => S.doors.some(([p, q]) => x < p - 0.001 && x > q + 0.001);
  // ---- windows: between doors, posts every metre and a half ----
  const panes: [number, number][] = [], walls = [S.nose ? S.f - (old ? 0.3 : 0.45) : S.f - 0.1, ...S.doors.flatMap(([p, q]) => [p + 0.07, q - 0.07]), S.r + (S.tail ? 0.28 : 0.1)]; const spans = (skip: boolean) => { const out: [number, number][] = [], e = skip ? [walls[0], walls.at(-1)!] : walls; for (let i = 0; i + 1 < e.length; i += 2) { const L = e[i] - e[i + 1]; if (L < 0.5) continue; const n = Math.max(1, Math.round(L / 1.5)); for (let k = 0; k < n; k++) out.push([e[i] - (L * k) / n - 0.05, e[i] - (L * (k + 1)) / n + 0.05]); } return out; }, kerb = spans(false), road = spans(true); panes.push(...kerb);
  const xs = new Set<number>(); for (const [p, q] of [...kerb, ...road, ...S.doors]) { xs.add(p); xs.add(q); } for (const a of S.ax) for (const t of far ? [1.01, 0.99, 0.5, 0] : [1.012, 0.999, 0.93, 0.76, 0.5, 0.25, 0]) { xs.add(a + ra * t); xs.add(a - ra * t); }
  const cr = S.nose ? (old ? 0.16 : 0.34) : 0.05, bow = S.nose ? (old ? 0.07 : 0.16) : 0, crT = S.tail ? (old ? 0.14 : 0.16) : 0.05, bowT = S.tail ? 0.05 : 0;
  const X = [...xs].filter((x) => x < S.f - bow - cr - 0.02 && x > S.r + bowT + crT + 0.02).sort((p, q) => q - p).filter((x, i, a) => !i || a[i - 1] - x > 0.004);
  type St = ['F' | 'c' | 'S' | 'C' | 'R', number]; const st: St[] = [['F', 0], ['F', 0.5], ['F', 1], ...(far ? [0.5] : [0.25, 0.5, 0.75]).map((t): St => ['c', t]), ['c', 1], ...X.map((x): St => ['S', x]), ['C', 1], ...(far ? [0.5] : [0.66, 0.33]).map((t): St => ['C', t]), ['R', 1], ['R', 0]], n = st.length;
  // Levels: height, how far the nose, tail and flanks step back.
  const LV: [number, number, number, number][] = old ? [[low, 0.1, 0.06, 0.05], [0.44, 0.03, 0.02, 0.01], [0.86, 0, 0, 0], [0.94, 0, 0, 0], [1.2, 0, 0, 0], [1.24, 0, 0, 0], [belt - 0.06, 0.01, 0, 0.002], [belt, 0.015, 0.005, 0.006], [2.12, 0.05, 0.02, 0.018], [head, 0.08, 0.035, 0.03], [2.6, 0.09, 0.04, 0.035], [2.84, 0.14, 0.07, 0.07], [2.97, 0.24, 0.16, 0.18], [H, 0.42, 0.34, 0.4]]
    : [[low, 0.1, 0.06, 0.045], [0.4, 0.02, 0.01, 0.008], [0.7, 0, 0, 0], [0.96, 0.015, 0, 0], [belt - 0.06, 0.04, 0, 0], [belt, 0.05, 0.005, 0.004], [1.9, 0.14, 0.02, 0.014], [2.32, 0.21, 0.03, 0.026], [head, 0.27, 0.04, 0.036], [2.72, 0.3, 0.045, 0.04], [2.86, 0.38, 0.09, 0.1], [H, 0.62, 0.34, 0.36]];
  const pt = ([k, t]: St, l: typeof LV[number]): V3 => { const [y, df, dr, dw] = l, W = w - dw, F = S.f - (S.nose ? df : 0), R = S.r + (S.tail ? dr : 0), yy = k === 'S' ? Math.max(y, y < 1.24 ? Math.min(1.2, arch(t)) : 0) : y, a = (t * Math.PI) / 2;
    if (k === 'F') return [F - bow * t * t, y, (W - cr) * t]; if (k === 'R') return [R + bowT * t * t, y, (W - crT) * t]; if (k === 'c') return [F - bow - cr + Math.cos(a) * cr, y, W - cr + Math.sin(a) * cr]; if (k === 'C') return [R + bowT + crT - Math.cos(a) * crT, y, W - crT + Math.sin(a) * crT]; return [t, yy, W]; };
  const rows = LV.map((l) => { const half = st.map((s) => pt(s, l)); return [...[...half].reverse(), ...half.slice(1).map(([x, y, z]): V3 => [x, y, -z])]; }), col = (j: number) => (j < n - 1 ? n - 2 - j : j - n + 1);
  const isPane = (list: [number, number][], x: number) => list.some(([p, q]) => x < p + 0.002 && x > q - 0.002);
  shell(b, rows, (i, j) => {
    const A = st[col(j)], Q = st[col(j) + 1] ?? A, right = j < n - 1, y = LV[i][0], flank = A[0] === 'S' && Q[0] === 'S', mid = flank ? (A[1] + Q[1]) / 2 : 0, front = A[0] === 'F' || A[0] === 'c', back = A[0] === 'C' || A[0] === 'R', y1 = LV[i + 1][0];
    if (flank && right && inDoor(mid) && y >= dl - 0.05 && y1 <= dt + 0.02) return null; if (!S.nose && front) return [PL, 0]; if (!S.tail && back) return [PL, 0];
    if (y < 0.4 || (old && y < 0.44)) return [old ? DKR : PL, 0]; const glassY = y >= belt - 0.001 && y1 <= head + 0.001;
    if (front) { // windscreen; the old one stops at the corner post, the new one wraps around
      if (old) return y < 0.86 ? [DKR, 0] : y >= belt - 0.001 && y1 <= head + 0.001 && !(A[0] === 'c' && A[1] >= 0.74) ? [D, M.carGlass] : y >= belt - 0.07 ? [WHT, M.paint] : [RED, M.paint];
      if (y >= 0.95 && y < 2.71) return [D, y < belt - 0.07 && A[0] === 'c' && A[1] > 0.4 ? M.paint : M.carGlass]; return [body, M.paint]; }
    if (A[0] === 'R') { if (glassY && (old || y > 1.5)) return [D, M.carGlass]; if (old) return y >= belt - 0.07 ? [WHT, M.paint] : [RED, M.paint]; return [body, M.paint]; }
    if (old) { if (glassY && flank && isPane(right ? kerb : road, mid)) return [D, M.carGlass]; if (y >= belt - 0.07) return [WHT, M.paint]; if (y >= 0.94 && y < 1.2) return [DKR, M.paint]; return [RED, M.paint]; }
    if (y >= belt - 0.07 && y < 2.61 && (flank || A[0] === 'S')) return [D, isPane(right ? kerb : road, mid) || y > 2.3 ? M.carGlass : M.paint]; return [body, M.paint];
  });
  const lid = rows.at(-1)!.slice(0, n).reverse(), fr = far ? [1, 0, -1] : [1, 0.5, 0, -0.5, -1]; shell(b, lid.map(([x, y, z]) => fr.map((q): V3 => [x, y + (1 - q * q) * 0.06 * Math.min(1, z), z * q])), () => [old ? WHT : body, M.paint]);
  // ---- inside: only ever seen through open doors ----
  const x0 = S.r + 0.12, x1 = S.f - (S.nose ? 0.5 : 0.12), fl = B.floor, iw = w - 0.07, beige = rgb('#c9bfa6'), dim = rgb('#a9b4b8');
  box(x0, x1, low + 0.02, 0.34, -iw + 0.3, iw - 0.3, D); if (!far) { b.quad([x0, fl, iw - 0.02], [x1, fl, iw - 0.02], [x1, fl, -iw], [x0, fl, -iw], rgb('#4a4d4e')); b.quad([x0, 2.62, -iw], [x1, 2.62, -iw], [x1, 2.62, iw], [x0, 2.62, iw], rgb('#d8d2c2')); b.quad([x0, fl, -iw], [x1, fl, -iw], [x1, belt, -iw], [x0, belt, -iw], beige); b.quad([x0, belt, -iw], [x1, belt, -iw], [x1, 2.62, -iw], [x0, 2.62, -iw], dim); for (const x of [x0, x1]) { const s = x === x0 ? 1 : -1; b.quad([x, fl, s * iw], [x, fl, -s * iw], [x, 2.62, -s * iw], [x, 2.62, s * iw], beige); }
    for (const [p, q] of S.doors) { const c = (p + q) / 2; // door well: steps in the old ones, seats across the aisle, a pole to hold on to
      for (const e of [p, q]) { const s = e === p ? -1 : 1, z0 = w - 0.42, z1 = w - 0.03; b.quad([e, low, s > 0 ? z1 : z0], [e, low, s > 0 ? z0 : z1], [e, fl + 0.7, s > 0 ? z0 : z1], [e, fl + 0.7, s > 0 ? z1 : z0], beige); }
      if (old) { box(q, p, low, 0.44, w - 0.42, w - 0.06, rgb('#55595a')); box(q, p, low, 0.66, w - 0.72, w - 0.42, rgb('#4f5354')); box(q, p, 0.62, 0.665, w - 0.45, w - 0.415, YEL); box(q, p, fl - 0.04, fl + 0.004, w - 0.75, w - 0.715, YEL); } else box(q, p, fl - 0.02, fl + 0.006, w - 0.16, w - 0.06, YEL);
      for (const u of [-0.75, 0.05, 0.85]) { box(c + u - 0.2, c + u + 0.2, fl + 0.38, fl + 0.46, -iw + 0.02, -iw + 0.86, old ? TAN : BLU); box(c + u - 0.24, c + u - 0.17, fl + 0.44, fl + 0.98, -iw + 0.02, -iw + 0.86, old ? TAN : BLU); }
      b.rod([c, fl, 0.42], [c, 2.6, 0.42], 0.018, 0.018, old ? D : YEL, 6); b.rod([p + 0.1, 2.05, 0.3], [q - 0.1, 2.05, 0.3], 0.014, 0.014, old ? D : YEL, 5); } }
  for (const a of S.ax) { box(a - 0.62, a + 0.62, low, 1.12, -w + 0.34, w - 0.34, D); for (const s of [1, -1]) { wheel(b, a, s * (w - 0.03), wr, 0.28, far ? 5 : 0, far); if (!far) box(a - ra, a + ra, wr, 1.18, s * (w - 0.36), s * (w - 0.3), D); if (!far) { const k = 12, q = (t: number, r: number, d: number): V3 => { const v = (t / k) * Math.PI; return [a + Math.cos(v) * r * -s, wr + Math.sin(v) * r, s * (w + d)]; }; shell(b, [Array.from({ length: k + 1 }, (_, t) => q(t, ra - 0.015, 0.002)), Array.from({ length: k + 1 }, (_, t) => q(t, ra + 0.035, 0.012))], () => [old ? shade(RED, 0.72) : PL, 0]); } } }
  // ---- doors: two leaves that fold inwards around the outer edges ----
  for (const [p, q] of S.doors) for (const e of [1, -1]) { const hx = e > 0 ? p : q, inner = (p + q) / 2, from = b.n, z = w - 0.035, L = Math.min(hx, inner) + 0.012, R = Math.max(hx, inner) - 0.012, cL = old ? WHT : D;
    box(L, R, dl, dt, z - 0.02, z + 0.012, cL, old ? M.paint : 0); if (old) { const half = (R - L) / 2; for (let k = 0; k < 2; k++) { const a = L + half * k + 0.055, c = L + half * (k + 1) - 0.055; for (const s of [1, -1]) { const zz = s > 0 ? z + 0.016 : z - 0.024; s > 0 ? b.quad([a, 1.02, zz], [c, 1.02, zz], [c, 2.36, zz], [a, 2.36, zz], D, M.carGlass) : b.quad([c, 1.02, zz], [a, 1.02, zz], [a, 2.36, zz], [c, 2.36, zz], D, M.carGlass); } } if (!far) { box((L + R) / 2 - 0.012, (L + R) / 2 + 0.012, dl, dt, z, z + 0.018, PL); box(L, L + 0.016, dl, dt, z, z + 0.018, PL); box(R - 0.016, R, dl, dt, z, z + 0.018, PL); } }
    else { b.quad([L + 0.06, 0.52, z + 0.016], [R - 0.06, 0.52, z + 0.016], [R - 0.06, 2.5, z + 0.016], [L + 0.06, 2.5, z + 0.016], D, M.carGlass); b.quad([R - 0.06, 0.52, z - 0.024], [L + 0.06, 0.52, z - 0.024], [L + 0.06, 2.5, z - 0.024], [R - 0.06, 2.5, z - 0.024], D, M.carGlass); if (!far) b.rod([inner + e * 0.1, 0.9, z - 0.07], [inner + e * 0.1, 1.7, z - 0.07], 0.014, 0.014, YEL, 5); }
    doorAttr.push([from, b.n, [hx, z, e]]); }
  // ---- trim ----
  if (!far) {
    for (const s of [1, -1]) for (const [p, q] of s > 0 ? kerb : road) { const z = s * (w - 0.004); if (old) { box(q, p, 2.12, 2.145, z - 0.012, z + 0.012, GREY); box((p + q) / 2 - 0.012, (p + q) / 2 + 0.012, 2.14, head, z - 0.02, z + 0.004, GREY); box(q, p, belt - 0.012, belt + 0.014, z - 0.01, z + 0.012, D); } else box(q, p, 2.2, 2.212, z - 0.03, z - 0.012, PL); }
    // Passengers behind the glass. Each shows only once the bus is that full.
    let k = 0; for (const s of [1, -1]) for (const [p, q] of s > 0 ? kerb : road) for (let u = Math.max(p, q) - 0.36; u > Math.min(p, q) + 0.25; u -= 0.52) { const r = h(m, si, k++, 5), t = 0.06 + 0.94 * h(k, m, 7), y = (old ? 1.6 : 1.3) + r * (t > 0.45 ? 0.42 : 0.1), z = s * (w + 0.004), from = b.n, c = [rgb('#2f2a28'), rgb('#33302f'), rgb('#25292f'), rgb('#382d28')][Math.floor(r * 4)], skin = rgb('#55433a'), P: [number, number][] = [[-0.2, 0], [0.2, 0], [0.17, 0.2], [0.06, 0.27], [-0.06, 0.27], [-0.17, 0.2]], face = (dx: number, dy: number): V3 => [u + dx * s, Math.min(head - 0.02, y + dy), z];
      const base = Math.max(belt + 0.02, y - 0.1) - y; b.quad(face(-0.2, base), face(0.2, base), face(0.17, 0.2), face(-0.17, 0.2), c); b.quad(face(P[5][0], 0.2), face(P[2][0], 0.2), face(P[3][0], 0.27), face(P[4][0], 0.27), c); for (let a = 0; a < 7; a++) b.tri(face(0, 0.38), face(Math.cos((a / 7) * 6.283) * 0.085, 0.38 + Math.sin((a / 7) * 6.283) * 0.115), face(Math.cos(((a + 1) / 7) * 6.283) * 0.085, 0.38 + Math.sin(((a + 1) / 7) * 6.283) * 0.115), a < 4 ? c : skin); seats.push([from, b.n, t]); }
    for (const x of S.ax) for (const s of [1, -1]) box(x + ra + 0.12, x + ra + 0.2, 0.98, 1.05, s * w - 0.01, s * w + 0.012, AMB);
    if (old) for (const s of [1, -1]) { for (const [p, q] of s > 0 ? kerb : road) box(q - 0.05, p + 0.05, 1.205, 1.225, s * (w + 0.002) - 0.008, s * (w + 0.002) + 0.008, GREY); if (s < 0) for (let i = 0; i < 5; i++) box((S.ax[0] + S.r) / 2 - 0.4, (S.ax[0] + S.r) / 2 + 0.4, 0.55 + i * 0.05, 0.57 + i * 0.05, -w - 0.006, -w + 0.004, DKR); for (const x of [S.f - 2.2, S.r + 2.2]) b.box(x, H + 0.02, 0, 0.75, 0.13, 0.75, WHT); }
    else { const c = man ? LEAF : W2; for (const s of [1, -1]) for (let x = S.f - 1.1, k = 0; x > S.r + 0.6; x -= 0.24, k++) { const y0 = man ? 0.62 + 0.32 * h(k, si, 3) : 1.12 - 0.3 * h(k, si, 3), l = 0.1 + 0.07 * h(k, 4), a = (h(k, si, 6) - 0.5) * 2.4 + 1.57, dx = Math.cos(a) * l, dy = Math.sin(a) * l, z = s * (w + 0.005); if ((s > 0 && S.doors.some(([p, q]) => x < p + 0.2 && x > q - 0.2)) || arch(x) || arch(x + 0.15) || arch(x - 0.15)) continue; if (man && Math.abs(x - (S.f + S.r) / 2) > (S.f - S.r) * 0.36) continue; const P: V3[] = [[x - dx, y0 - dy, z], [x + dy * 0.42, y0 - dx * 0.42, z], [x + dx, y0 + dy, z], [x - dy * 0.42, y0 + dx * 0.42, z]]; s > 0 ? b.quad(P[0], P[1], P[2], P[3], c) : b.quad(P[3], P[2], P[1], P[0], c); } // leaves
      for (const s of [1, -1]) for (const x of [(S.f + S.r) / 2 + 1.8, S.r + 1.0]) if (!arch(x) && !(s > 0 && inDoor(x))) box(x - 0.005, x + 0.005, 0.42, belt - 0.06, s * w - 0.004, s * w + 0.004, shade(body, 0.6)); }
    // Neglect: tags that only show on buses nobody looks after.
    for (const [x, s, k] of [[(S.f + S.r) / 2 + 0.6, -1, 1], [S.r + 2.1, 1, 2], [S.r + 1.7, -1, 3]] as const) { const g = cells.tag[Math.floor(h(m, si, k) * cells.tag.length)], wd = 1.25, ht = Math.min(0.85, wd / g[4]), y = old ? 0.62 : 0.5, z = s * (w + 0.009); if (arch(x - 0.6) || arch(x + 0.6) || arch(x) || (s > 0 && (inDoor(x) || inDoor(x - 0.6) || inDoor(x + 0.6)))) continue; const q = (u: number, v: number): V3 => [x + u * s * wd / 2, y + v * ht, z]; b.quad(q(-1, 0), q(1, 0), q(1, 1), q(-1, 1), GREY, M.tag, [g[0], g[1], g[2], g[3]], 0.42 + k * 0.12); }
  }
  const board = (x: number, y: number, z: number, wd: number, ht: number, d: 'f' | 'r' | 's') => { const q = (u: number, v: number): V3 => (d === 's' ? [x + u * wd / 2, y + v * ht, z] : [x, y + v * ht, d === 'f' ? -u * wd / 2 + z : u * wd / 2 + z]); b.quad(q(-1, 0), q(1, 0), q(1, 1), q(-1, 1), D, BOARD, [0, 0, 1, 1], old ? 1 : 0); };
  if (S.nose) {
    const F = S.f; if (old) { // black grille with round lamps, white bumper, two flat screens with a white bar between them
      box(F - 0.12, F + 0.012, 0.88, 1.2, -1.06, 1.06, D); for (let i = 0; i < (far ? 0 : 6); i++) box(F + 0.01, F + 0.02, 0.93 + i * 0.045, 0.945 + i * 0.045, -0.72, 0.72, PL); box(F - 0.2, F + 0.09, 0.54, 0.8, -1.2, 1.2, WHT); for (const s of [1, -1]) { b.rod([F - 0.02, 1.04, s * 0.88], [F + 0.04, 1.04, s * 0.88], 0.125, 0.115, GREY, far ? 8 : 16, 0, LAMP); box(F - 0.25, F + 0.012, 1.3, 1.38, s * 0.68, s * 0.95, AMB); if (!far) { box(F + 0.085, F + 0.1, 0.62, 0.72, s * 0.7, s * 0.9, LAMP); box(F - 0.22, F + 0.1, 0.54, 0.8, s * 0.4, s * 0.52, D); } }
      const lean = (y: number) => F - (y - belt) * 0.085; b.quad([lean(belt) - 0.0, belt, 0.035], [lean(belt), belt, -0.035], [lean(head) + 0.012, head, -0.035], [lean(head) + 0.012, head, 0.035], WHT); box(F - 0.1, F - 0.058, 2.16, 2.44, -0.98, -0.22, WHT); board(F - 0.05, 2.18, -0.72, 0.42, 0.24, 'f'); }
    else { box(F - 0.3, F - 0.27, 2.3, 2.64, -0.95, 0.95, D); board(F - 0.225, 2.33, 0.55, 0.52, 0.27, 'f'); if (!far) for (let i = 0; i < 9; i++) box(F - 0.235, F - 0.222, 2.38 + (i % 2) * 0.0, 2.52, 0.18 - i * 0.12, 0.25 - i * 0.12, rgb('#ff9a2c'), M.lens); // the rest of the sign: a place name you cannot quite read
      for (const s of [1, -1]) { box(F - 0.5, F - 0.075, 0.62, 0.8, s * 0.72, s * 1.13, rgb('#2c3033'), M.lens); if (!far) { b.rod([F - 0.1, 0.71, s * 0.84], [F - 0.055, 0.71, s * 0.82], 0.07, 0.066, GREY, 12, 0, LAMP); b.rod([F - 0.14, 0.71, s * 1.0], [F - 0.095, 0.71, s * 0.98], 0.06, 0.056, GREY, 12, 0, LAMP); box(F - 0.3, F - 0.055, 0.47, 0.55, s * 0.72, s * 0.95, man ? AMB : PL); } }
      if (!far) { box(F - 0.05, F + 0.006, 0.86, 0.9, -0.42, 0.42, man ? GREY : D); box(F - 0.05, F + 0.004, 0.42, 0.5, -0.62, 0.62, PL); if (man) for (const [i, z] of [0.17, 0, -0.17].entries()) box(F, F + 0.012, 0.74, 0.8, z - 0.055, z + 0.055, i === 1 ? PL : PL); else b.rod([F - 0.02, 0.95, 0], [F + 0.01, 0.95, 0], 0.07, 0.066, GREY, 14, 0, PL); } }
    if (!far) { box(F + (old ? 0.09 : 0.004), F + (old ? 0.104 : 0.02), old ? 0.61 : 0.54, old ? 0.73 : 0.65, -0.27, 0.27, rgb('#f4f4f2')); box(F + (old ? 0.1 : 0.016), F + (old ? 0.107 : 0.023), old ? 0.61 : 0.54, old ? 0.73 : 0.65, 0.22, 0.268, rgb('#1f4fa8')); for (const z of old ? [0.35, -0.75] : [0.25, -0.85]) b.rod([F - 0.02, belt + 0.0, z], [F - 0.075, belt + 0.62, z + 0.42], 0.014, 0.009, D, 5); }
    for (const s of [1, -1]) { b.rod([F - 0.25, 2.5, s * (w - 0.12)], [F + (old ? 0.08 : 0.2), 2.46, s * (w + 0.14)], 0.02, 0.018, D, 5); box(F + (old ? 0.04 : 0.15), F + (old ? 0.13 : 0.26), 1.92, 2.45, s * (w + 0.14) - 0.12, s * (w + 0.14) + 0.12, D); }
    const [p, q] = S.doors[0]; if (!far) board((p + q) / 2 - 1.35, old ? 1.62 : 2.32, w + 0.008, 0.46, 0.25, 's');
  }
  if (S.tail) { const R = S.r; for (const s of [1, -1]) { if (old) { box(R - 0.012, R + 0.1, 0.92, 1.36, s * 0.92, s * 1.08, TAIL, M.lens); box(R - 0.014, R + 0.1, 1.36, 1.48, s * 0.92, s * 1.08, AMB, M.lens); } else { box(R - 0.012, R + 0.12, 0.85, 1.5, s * 0.98, s * 1.13, TAIL, M.lens); box(R - 0.014, R + 0.1, 1.5, 1.62, s * 0.98, s * 1.13, AMB, M.lens); } } box(R - 0.03, R + 0.1, 0.48, 0.66, -1.16, 1.16, old ? WHT : body, old ? 0 : M.paint); box(R - 0.006, R + 0.05, 0.78, 1.18, -0.7, 0.7, shade(body, 0.72), 0); if (!far) { for (let i = 0; i < 6; i++) box(R - 0.012, R, 0.83 + i * 0.055, 0.85 + i * 0.055, -0.62, 0.62, D); box(R - 0.045, R, 0.51, 0.62, -0.26, 0.26, rgb('#f4f4f2')); } board(R + (old ? 0.012 : 0.02), old ? 2.18 : 2.3, 0.55, 0.42, 0.24, 'r'); }
  // Roofs: gas bottles under a long white hump on the MAN, an air conditioner and a pack on the Yutong.
  const pod = (a: number, c: number, wd: number, ht: number, co: V3) => { const ring = (x: number, k: number): V3[] => [[-wd, 0], [-wd + 0.03, ht * 0.55], [-wd + 0.2, ht * 0.92], [-wd * 0.4, ht], [wd * 0.4, ht], [wd - 0.2, ht * 0.92], [wd - 0.03, ht * 0.55], [wd, 0]].map(([z, y]): V3 => [x, H - 0.03 + y * k, z * (0.86 + 0.14 * k)]); shell(b, [ring(a, 0.05), ring(a + 0.12, 0.7), ring(a + 0.4, 1), ring(c - 0.4, 1), ring(c - 0.12, 0.7), ring(c, 0.05)], () => [co, M.paint]); };
  if (man && S.nose) pod(S.r + 1.9, S.f - 0.75, 1.08, 0.42, W2); if (man && !S.nose) { pod(S.r + 0.5, S.r + 2.4, 0.95, 0.24, W2); } if (m === 2) { pod(0.2, S.f - 1.7, 0.95, 0.26, OR); pod(S.r + 0.3, S.r + 2.7, 0.95, 0.24, OR); }
  const g = b.geometry(), N = b.n, door = new Float32Array(N * 3), show = new Float32Array(N); for (const [i, j, v] of doorAttr) for (let k = i; k < j; k++) door.set(v, k * 3); for (const [i, j, t] of seats) for (let k = i; k < j; k++) show[k] = t; g.setAttribute('aHub', new THREE.BufferAttribute(takeHubs(N), 3)); g.setAttribute('aDoor', new THREE.BufferAttribute(door, 3)); g.setAttribute('aShow', new THREE.BufferAttribute(show, 1)); return g;
}
/** One fold of the bellows between the two halves. Several of them, each turned a little more, make the joint. */
export function bellows(old: boolean): THREE.BufferGeometry {
  const b = new Builder(), c = old ? rgb('#8f8a80') : rgb('#33373a'), T = 0.062, ring = (x: number, e: number): V3[] => [[1.1, 0.5], [1.13, 2.62], [1.02, 2.8], [0.84, 2.88], [-0.84, 2.88], [-1.02, 2.8], [-1.13, 2.62], [-1.1, 0.5]].map(([z, y]): V3 => [x, y + (y > 1 ? e : 0), z + Math.sign(z) * e]); b.dirt = 0.25;
  shell(b, [ring(-T, -0.05), ring(0, 0.05), ring(T, -0.05)], (i) => [i ? c : shade(c, 0.8), 0]); b.box(0, 0.48, 0, T * 2.4, 0.06, 2.0, D); const g = b.geometry(); g.setAttribute('aHub', new THREE.BufferAttribute(new Float32Array(b.n * 3), 3)); g.setAttribute('aDoor', new THREE.BufferAttribute(new Float32Array(b.n * 3), 3)); g.setAttribute('aShow', new THREE.BufferAttribute(new Float32Array(b.n), 1)); return g;
}

/** Per bus: aDrive = metres driven, steering; aBus = doors open, how full, how worn, line number. */
export function busMaterial(): THREE.Material {
  const m = vehicleMaterial(), base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 aDoor; attribute float aShow; attribute vec4 aBus; varying vec4 vBus; varying vec3 vB;`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif(aDoor.z!=0.){ float a=-aDoor.z*aBus.x*1.5, c=cos(a), n=sin(a); objectNormal.xz=vec2(objectNormal.x*c+objectNormal.z*n,-objectNormal.x*n+objectNormal.z*c); }')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBus=aBus; vB=position; if(aDoor.z!=0.){ float a=-aDoor.z*aBus.x*1.5, c=cos(a), n=sin(a); vec2 p=transformed.xz-aDoor.xy; transformed.xz=vec2(p.x*c+p.y*n,-p.x*n+p.y*c)+aDoor.xy; }
if(aShow>aBus.y) transformed*=0.;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vBus; varying vec3 vB;')
      .replace('float dirt=vInfo.y,', 'float dirt=max(vInfo.y,vBus.z*.8),').replace('step(sd,uTags)', 'step(sd,vBus.z)')
      .replace('if(vWN.y>.55&&m!=9)', `{ float wr=vBus.z, age=step(99.5,vBus.w); vec2 q=vec2(vB.x+vBus.w*3.1+sign(vB.z)*17.,vB.y); float low=smoothstep(1.35,.35,vB.y);
if(m==20){ float pn=h21(vec2(floor(q.x/1.45),floor(vB.y/.82)+vBus.w)); c=mix(c,vec3(dot(c,vec3(.34)))*1.1+.02,wr*.38); c*=mix(1.,.78+.4*pn,wr*.8); // faded, with panels from other buses
 float rf=fbm(q*vec2(6.3,5.1))*.7+vn(q*vec2(1.1,1.6))*.3+low*.17+wr*.3-1.02-age*.05, ru=smoothstep(.0,.05,rf); c=mix(c,vec3(.4,.2,.1),smoothstep(-.07,.0,rf)*.45*smoothstep(.3,.5,wr)); c=mix(c,vec3(.15,.06,.026)*(.7+.7*vn(q*23.)),ru*smoothstep(.3,.5,wr)); // rust at the seams and low down; newer bodies mostly just get filthy
 float bad=age*smoothstep(.35,.8,wr); c=mix(c,vec3(.2,.21,.215)*(.8+.3*pn),bad*step(.74,pn)*.85); c*=1.-bad*.45*smoothstep(.35,.75,vn(q*vec2(1.3,1.9)+7.)); c=mix(c,vec3(.03),bad*.75*smoothstep(.62,.66,vn(q*vec2(.9,14.)))*step(vB.y,1.2)); // dull patches, bare panels, scrapes along the side
 float st=vn(vec2(q.x*7.,vB.y*.5))*vn(vec2(q.x*2.3+3.,vB.y*.3)); c=mix(c,c*vec3(.45,.41,.36),wr*smoothstep(.16,.5,st)*.8); }
if(m==20||m==0||m==23) c=mix(c,vec3(.115,.095,.072),wr*(.1+age*.12+.62*low)*(.55+.6*fbm(q*1.7)));
if(m==16){ c=mix(c,vec3(.2,.185,.16),wr*(.16+.3*fbm(q*2.3))*(1.-.4*fres)); if(wr<.99) glow+=vec3(.95,.86,.62)*uNight*.13; } }
if(m==23){ vec2 g=vU*vec2(9.,7.); ivec2 i=ivec2(floor(g))-ivec2(1,1); int row=4-i.y, num=int(mod(vBus.w,100.)+.5), dg=i.x/4, sb=i.x-dg*4, v=dg==0?num/10:num-(num/10)*10; int F[10]=int[10](31599,11415,29671,29647,23497,31183,31215,29257,31727,31695);
 bool on=num>0&&i.x>=0&&i.x<8&&row>=0&&row<5&&sb<3&&!(dg==0&&v==0)&&((F[v]>>(14-(row*3+sb)))&1)==1; vec2 cl=fract(g)-.5; float dt=smoothstep(.52,.36,length(cl)), far=smoothstep(.25,.8,fwidth(g.x)); if(sd<.5){ c=on?vec3(1.,.42,.06)*mix(dt,.8,far):vec3(.012); glow+=on?c*1.1:vec3(0.); } else c=on?vec3(.03,.035,.05):vec3(.72,.71,.66)*(1.-.3*vBus.z); }
if(vWN.y>.55&&m!=9)`);
  };
  return m;
}
