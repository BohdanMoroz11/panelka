// Turns a building's footprint + simulated condition into geometry. Same input, same building: every flat keeps its quirks.
import { Builder, Frame, M, rgb, shade, mix, type V3 } from './builder.ts';
import { cells, shopSigns, type Cell } from './atlas.ts';
import { h, pick, clamp } from './rng.ts';
import { area, centroid, type BuildingDef, type Occupancy, type P, type Yard } from './map.ts';
import type { BState } from './sim.ts';

export const FLOOR = { panel: 2.8, brick: 3, newb: 2.95, house: 2.9, garage: 2.5, retail: 3.8, public: 3.5, industrial: 4.2, church: 6, site: 3 } as const;
const baseH = (k: string) => (k === 'panel' ? 1.1 : k === 'house' ? 0.5 : k === 'brick' ? 0.8 : 0.15);
/** A clump of leaves: painted cards around a ball, shaded as one soft shape. Tone 0 fruit tree, 1 vine and vegetables, 2 scrub. */
function foliage(b: Builder, x: number, y: number, z: number, r: number, ry: number, tone: number, seed: number, n = 9) {
  const [u0, v0, u1, v1] = cells.leaves[tone], q = (m: number, k: number) => h(seed, k, m, 61);
  for (let k = 0; k < n; k++) {
    const e = 1 - (1.5 * (k + 0.5)) / n, a = k * 2.4 + seed, s = Math.sqrt(1 - e * e), N: V3 = [Math.cos(a) * s, e, Math.sin(a) * s], roll = q(1, k) * 6.28, S = r * (0.85 + q(2, k) * 0.35), c = [x + N[0] * r * 0.55, y + e * ry * 0.6, z + N[2] * r * 0.55];
    const f = [N[0] + (q(3, k) - 0.5) * 0.9, N[1] + 0.25, N[2] + (q(4, k) - 0.5) * 0.9], fl = Math.hypot(f[0], f[2]) || 1, U0 = [-f[2] / fl, 0, f[0] / fl], L = Math.hypot(...f), V0 = [(-f[0] * f[1]) / fl / L, fl / L, (-f[2] * f[1]) / fl / L], cr = Math.cos(roll), sr = Math.sin(roll), nl = Math.hypot(N[0], N[1] + 0.5, N[2]), nn: V3 = [N[0] / nl, (N[1] + 0.5) / nl, N[2] / nl];
    const at = (i: number, j: number) => { const m = i * cr - j * sr, o = i * sr + j * cr; return b.vert([c[0] + (U0[0] * m + V0[0] * o) * S, Math.max(0.02, c[1] + V0[1] * o * S * (ry / r)), c[2] + (U0[2] * m + V0[2] * o) * S], nn, WHITE, i < 0 ? u0 : u1, j < 0 ? v0 : v1, M.tag, 0); }, i0 = at(-1, -1); at(1, -1); at(1, 1); at(-1, 1);
    b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3, i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
  }
}
export const heightOf = (b: BState) => (b.build < 0 ? 0 : baseH(b.kind) + Math.max(b.build < 1 ? 0.2 : 1, b.build < 1 ? Math.min(1, b.build * 1.5) : 1) * b.lv * FLOOR[b.kind]);

/** Everything the look depends on, quantised. When it changes the mesh is rebuilt. */
export function lookKey(b: BState, worksDays: number): string {
  return [b.kind, b.lv, Math.floor(b.cond * 8), Math.ceil(b.tags * 9), Math.ceil(b.buff * 5), Math.floor(b.chaos * 24), b.works === 'done' ? 'd' : b.works === 'works' ? 'w' + Math.floor((b.t / worksDays) * 10) : '', b.derelict ? 1 : 0, b.clean ? 1 : 0, b.build < 0 ? 'x' : Math.floor(b.build * 24), b.shops?.join() ?? ''].join('|');
}

// Fresh paint after renovation: main wall, accent.
const RENO: [V3, V3][] = ([['#e9dfc9', '#c9743c'], ['#dfe5e3', '#4f8a8b'], ['#f0e6c8', '#d9a441'], ['#e6e1dc', '#7d8f5a'], ['#ead9cf', '#a8504a'], ['#dde3ea', '#52709e']] as const).map(([a, b]) => [rgb(a), rgb(b)]);
// What people pick when they insulate only their own flat.
const PATCH = ['#e8a45c', '#d8c45a', '#9cc28a', '#e3b7a0', '#8fb7c9', '#f0ead8', '#c98a8a', '#b7a6cc', '#e0d0a0', '#f4f2ec'].map(rgb);
const CONCRETE = ['#a9a59b', '#b3aca0', '#a09e98', '#b8b0a2'].map(rgb);
const PLASTER = ['#c9b88f', '#bfae93', '#b9b3a2', '#c7a98a', '#a9ab98', '#cfc3a4', '#b59a7c'].map(rgb);
const NEWB = ['#e8e2d6', '#d9cdb8', '#c9b7a0', '#f0eee8', '#b8a898', '#d8d8d4', '#c78f5e'].map(rgb);
const HOUSE = ['#d8c49a', '#c9d0b8', '#d9b9a0', '#c2b8a8', '#e0d6c0', '#b8c4c8', '#d4a878'].map(rgb);
const DOORS = ['#5d6b52', '#7a3b2c', '#40566b', '#8a8578', '#6b5a3a', '#9a4a34', '#4c5a5a'].map(rgb);
const WHITE = rgb('#eceae4'), WOOD = rgb('#7d5a3c'), DARK = rgb('#2e2f31'), GREY = rgb('#8d8c88'), RUST = rgb('#7a4a30'), TILE = rgb('#a8553a'), BRICK = rgb('#a8593f');
const CLOTH = ['#e8e8ee', '#b8433e', '#3f5f9e', '#e0c04c', '#5a8a5e', '#d890a8', '#2f3542', '#e88b4a'].map(rgb);

interface Edge { i: number; f: Frame; l: number; }

export function buildBuilding(def: BuildingDef, b: BState, occ: Occupancy, self: number, worksDays: number): { main: Builder; detail: Builder } {
  const main = new Builder(), detail = new Builder(), id = def.id, p = def.p;
  const r = (n: number, a = 0, c = 0) => h(id, n, a, c);
  const edges: Edge[] = p.map((q, i) => { const o = p[(i + 1) % p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]); return { i, l, f: new Frame(q[0], q[1], (o[0] - q[0]) / l, (o[1] - q[1]) / l) }; });
  const nb = (f: Frame, u: number, d = 0.9) => { const [x, , z] = f.at(u, 0, d); const at = occ.at(x, z); return at < 0 || at === self ? 0 : occ.height[at + 1]; };
  const grime = 1 - b.cond;
  main.dirt = detail.dirt = grime;

  if (b.build < 1) { construction(main, detail, def, b, edges, r); return { main, detail }; }

  const fh = FLOOR[b.kind], y0 = baseH(b.kind), top = heightOf(b);
  switch (b.kind) {
    case 'house': house(); break;
    case 'garage': garage(); break;
    case 'church': church(); break;
    case 'panel': case 'brick': case 'newb': flats(); break;
    default: hall();
  }
  return { main, detail };

  function sign(bl: Builder, f: Frame, c: Cell, u: number, y: number, w: number, d: number, glow = 0) {
    const ht = w / c[4];
    bl.quad(f.at(u + w / 2, y, d), f.at(u - w / 2, y, d), f.at(u - w / 2, y + ht, d), f.at(u + w / 2, y + ht, d), WHITE, M.sign, [c[0], c[1], c[2], c[3]], glow);
  }

  /** Paint on a wall: each stretch has its own threshold, so graffiti spread and vanish one by one. Where a crew passed, a patch of the wrong colour stays. */
  function tagWall(e: Edge, skip: [number, number][], hi: number, d: number, wall: V3) {
    const n = Math.floor(e.l / 2.7); for (let k = 0; k < n; k++) {
      const q = (m: number) => r(400 + m, e.i * 100 + k), th = 0.04 + q(0) * 0.96, on = th < b.tags, off = !on && th < b.buff; if (!on && !off) continue;
      const kind = q(1) < 0.56 ? 'tag' : q(1) < 0.93 || e.l < 9 || hi < 1.6 ? 'throwup' : 'piece', c = pick(cells[kind], q(2)), w = Math.min(e.l - 0.3, (hi - 0.1) * c[4], { tag: 1.1 + q(3) * 0.9, throwup: 2.2 + q(3) * 1.1, piece: 4.6 + q(3) }[kind]!), ht = w / c[4], u = clamp((k + 0.5) * (e.l / n) + (q(4) - 0.5) * 1.2, w / 2 + 0.1, e.l - w / 2 - 0.1), y = 0.12 + q(5) * Math.max(0, hi - ht - 0.12);
      if (skip.some(([a, z]) => u + w / 2 > a && u - w / 2 < z) || nb(e.f, u) > 1 || nb(e.f, u - w / 2) > 1 || nb(e.f, u + w / 2) > 1) continue;
      if (on) sign(main, e.f, c, u, y, w, d); else { const keep = main.dirt; main.dirt = 0; main.wall(e.f, u - w / 2 - 0.15, u + w / 2 + 0.15, Math.max(0.05, y - 0.1), y + ht + 0.08, d - 0.01, mix(shade(wall, 0.82 + q(6) * 0.32), GREY, 0.25)); main.dirt = keep; }
    }
  }

  /** What is behind the glass; the shader furnishes the room accordingly. */
  function goods(t: string) { return t === 'vacant' ? 0 : ['clothes', 'shoes', 'tailor', 'second_hand'].includes(t) ? 2 : ['cafe', 'restaurant', 'bar', 'pub', 'fast_food'].includes(t) ? 3 : ['pharmacy', 'optician', 'dentist', 'bank', 'cosmetics'].includes(t) ? 4 : ['hardware', 'car_parts', 'car_repair', 'electronics', 'pawnbroker', 'appliance', 'houseware'].includes(t) ? 5 : ['hairdresser', 'beauty'].includes(t) ? 6 : 1; }

  function shopfronts(e: Edge, y: number, hgt: number): [number, number][] {
    const used: [number, number][] = [], f = e.f;
    (def.shops ?? []).filter((s) => s[0] === e.i).sort((m, n) => m[1] - n[1]).forEach((s, k) => {
      const w = Math.min(s[2] === 'supermarket' ? 11 : 6.2, e.l - 0.5), u = clamp(s[1], w / 2 + 0.2, e.l - w / 2 - 0.2), a = u - w / 2, c = u + w / 2, t = s[2], q = (n: number, m = 0) => r(n, e.i * 50 + k, m);
      if (used.some(([m, n]) => c > m && a < n) || nb(f, u) > 2) return;
      used.push([a, c]);
      const type = goods(t), vacant = !type, g = 0.12, top1 = Math.min(3.9, y + hgt - 0.1), gl = top1 - 0.78, dw = 1.05, dl = q(40) < 0.5, d0 = dl ? a + 0.2 : c - 0.2 - dw, d1 = d0 + dw, w0 = dl ? d1 + 0.12 : a + 0.2, w1 = dl ? c - 0.2 : d0 - 0.12;
      const frame = pick([rgb('#d8d8d4'), rgb('#33373a'), rgb('#7a4a2a'), rgb('#2f5a46'), rgb('#8a2a26')], q(41)), clad = pick([rgb('#8a8276'), rgb('#6a4436'), rgb('#b5aa94'), rgb('#4a5054'), rgb('#9a5a3a')], q(42)), keep = main.dirt; main.dirt = vacant ? 0.8 : keep * 0.45;
      main.fbox(f, a, c, 0, top1, 0, 0.1, clad, q(43) < 0.4 ? M.brick : M.smooth, 0, clad, false); // cladding
      const sill = [0.45, 0.62, 0.2, 0.75, 0.55, 0.62, 0.62][type]; main.fbox(f, w0 - 0.04, w1 + 0.04, 0, sill, 0.1, 0.2, shade(clad, 0.75), 0, 0, GREY, false);
      const shut = vacant && q(44) < 0.55;
      if (shut) { main.wall(f, w0, w1, sill, gl, 0.13, rgb('#8f9498'), M.metal, 0, 0); if (q(51) < b.tags * 1.4) sign(main, f, pick(cells.throwup, q(45)), (w0 + w1) / 2, 0.7, Math.min(2.6, w1 - w0 - 0.2), 0.14); }
      else {
        main.wall(f, w0, w1, sill, gl, 0.12, frame, M.shop, (type + 0.1 + q(46) * 0.75) / 8, w0); // glass with a room behind it
        const n = Math.max(1, Math.round((w1 - w0) / 1.7)); for (let i = 0; i <= n; i++) { const m = w0 + ((w1 - w0) * i) / n; main.fbox(f, m - 0.035, m + 0.035, sill, gl, 0.1, 0.18, frame, 0, 0, frame, false); } for (const h0 of [sill, gl - 0.06]) main.fbox(f, w0, w1, h0, h0 + 0.06, 0.1, 0.18, frame, 0, 0, frame, false);
        if (type && w1 - w0 > 1.6) for (let i = 0; i < 1 + Math.floor(q(47) * 3); i++) { const pc = cells.poster[t === 'bakery' && !i ? 2 : t === 'cafe' && !i ? 3 : [1, 4, 5, 6, 7][Math.floor(q(48, i) * 5)]]; sign(detail, f, pc, w0 + 0.45 + q(49, i) * (w1 - w0 - 0.9), sill + 0.25 + q(50, i) * 0.7, 0.42, 0.14 + i * 0.004); }
      }
      // Door: recessed, with step, handle and opening hours.
      main.fbox(f, d0 - 0.07, d1 + 0.07, 0, gl, 0.1, 0.17, frame, 0, 0, frame, false); main.wall(f, d0, d1, g, 2.25, 0.175, frame, M.window, 0.02); main.wall(f, d0, d1, 2.32, gl - 0.06, 0.175, frame, M.carGlass); detail.fbox(f, dl ? d1 - 0.16 : d0 + 0.1, dl ? d1 - 0.1 : d0 + 0.16, 0.85, 1.35, 0.18, 0.25, GREY);
      main.fbox(f, d0 - 0.25, d1 + 0.25, 0, g, 0.1, 0.75, rgb('#a5a197')); if (type) { sign(detail, f, cells.poster[0], (d0 + d1) / 2, 1.35, 0.26, 0.19); sign(detail, f, cells.poster[5], (d0 + d1) / 2 + 0.28, 1.45, 0.17, 0.192); }
      // Fascia: a lit box with the name, lamps above, and a small sign facing the walkers.
      const cs = pick(shopSigns(t), q(51)), sw = Math.min(w - 0.1, 4.6), sh = 0.68; main.fbox(f, u - sw / 2 - 0.04, u + sw / 2 + 0.04, gl + 0.03, gl + 0.07 + sh, 0.1, 0.3, vacant ? GREY : DARK, 0, 0, GREY, false);
      { const p = (uu: number, yy: number) => f.at(uu, yy, 0.305); main.quad(p(u + sw / 2, gl + 0.05), p(u - sw / 2, gl + 0.05), p(u - sw / 2, gl + 0.05 + sh), p(u + sw / 2, gl + 0.05 + sh), WHITE, M.sign, [cs[0], cs[1], cs[2], cs[3]], vacant ? 0 : 0.8); }
      if (type) {
        if (q(52) < 0.5) for (const m of [-0.35, 0, 0.35]) { detail.fbox(f, u + m * sw - 0.02, u + m * sw + 0.02, gl + sh + 0.1, gl + sh + 0.14, 0.1, 0.62, DARK); detail.fbox(f, u + m * sw - 0.09, u + m * sw + 0.09, gl + sh + 0.02, gl + sh + 0.12, 0.52, 0.68, DARK); }
        const bi = ({ pharmacy: 0, hairdresser: 1, beauty: 1, cafe: 2, restaurant: 2, bar: 2, bakery: 3, fast_food: 3, greengrocer: 4, convenience: 4, clothes: 5, shoes: 5, hardware: 6, car_parts: 6, florist: 7, alcohol: 8, wine: 8, pawnbroker: 9, optician: 10, supermarket: 11 } as Record<string, number>)[t];
        if (bi !== undefined) { const bc = cells.blade[bi], bu = dl ? c - 0.12 : a + 0.12, y0 = gl - 0.25; detail.fbox(f, bu - 0.05, bu + 0.05, y0, y0 + 0.62, 0.32, 0.94, DARK); for (const sd of [1, -1]) { const m = bu + sd * 0.056, A = f.at(m, y0 + 0.02, sd > 0 ? 0.92 : 0.34), B = f.at(m, y0 + 0.02, sd > 0 ? 0.34 : 0.92), C = f.at(m, y0 + 0.6, sd > 0 ? 0.34 : 0.92), E = f.at(m, y0 + 0.6, sd > 0 ? 0.92 : 0.34); detail.quad(B, A, E, C, WHITE, M.sign, [bc[0], bc[1], bc[2], bc[3]], 0.9); } }
        if (q(53) < 0.55 || t === 'greengrocer') { const col = pick([rgb('#a83232'), rgb('#2f6b45'), rgb('#d8c890'), rgb('#36558f'), rgb('#c9732a')], q(54)), n = Math.round((w1 - w0) / 0.45), dd = 1.45; for (let i = 0; i < n; i++) { const m0 = w0 + ((w1 - w0) * i) / n, m1 = w0 + ((w1 - w0) * (i + 1)) / n, cc = i % 2 ? col : rgb('#ece6d6'); detail.quad(f.at(m1, gl - 0.5, dd), f.at(m0, gl - 0.5, dd), f.at(m0, gl, 0.2), f.at(m1, gl, 0.2), cc); detail.quad(f.at(m1, gl - 0.7, dd), f.at(m0, gl - 0.7, dd), f.at(m0, gl - 0.5, dd), f.at(m1, gl - 0.5, dd), shade(cc, 0.9)); detail.quad(f.at(m0, gl - 0.52, dd), f.at(m1, gl - 0.52, dd), f.at(m1, gl - 0.02, 0.2), f.at(m0, gl - 0.02, 0.2), shade(cc, 0.6)); } }
        if (q(55) < 0.45) acUnit(new Frame(...((): [number, number] => { const [x, , z] = f.at(0, 0, 0.1); return [x, z]; })(), f.tx, f.tz), dl ? c - 0.6 : a + 0.6, top1 + 0.02, true);
        pavement(f, t, w0, w1, q);
      } else sign(main, f, cells.poster[5], (d0 + d1) / 2, 1.2, 0.3, 0.19);
      main.dirt = keep;
    });
    return used;
  }

  /** Things each trade puts out on the pavement. */
  function pavement(f: Frame, t: string, a: number, c: number, q: (n: number, m?: number) => number) {
    const D = detail, w = c - a, ball = (u: number, y: number, d: number, s: number, col: V3, seed: number) => { const [x, , z] = f.at(u, 0, d); D.blob(x, y, z, s, s, col, seed); }, keep = D.dirt; D.dirt = 0.15;
    const chair = (u: number, d: number, col: V3) => { D.fbox(f, u - 0.2, u + 0.2, 0.43, 0.47, d - 0.2, d + 0.2, col); D.fbox(f, u - 0.2, u - 0.16, 0.47, 0.88, d - 0.2, d + 0.2, col); for (const m of [-0.18, 0.15]) for (const n of [-0.18, 0.15]) D.fbox(f, u + m, u + m + 0.03, 0, 0.43, d + n, d + n + 0.03, GREY); };
    if (['convenience', 'greengrocer', 'supermarket'].includes(t)) {
      const n = Math.min(t === 'greengrocer' ? 8 : 4, Math.floor(w / 0.62)); for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const u = a + 0.05 + i * 0.62, y = j ? 0.62 : 0.32, d = j ? 0.24 : 0.68; D.fbox(f, u, u + 0.56, y - (j ? 0.62 : 0.32), y - 0.02, d, d + 0.4, rgb('#6a4c30'), M.boards, 0.3); D.fbox(f, u, u + 0.56, y, y + 0.17, d, d + 0.42, WOOD, M.boards, 0.5); const col = pick([rgb('#c8382c'), rgb('#e0922c'), rgb('#6d9a3a'), rgb('#e8d048'), rgb('#7a3a6a'), rgb('#d8c49a')], q(60, i * 2 + j)); for (let m = 0; m < 6; m++) ball(u + 0.1 + (m % 3) * 0.18, y + 0.19, d + 0.12 + Math.floor(m / 3) * 0.18, 0.09, shade(col, 0.88 + q(61, m) * 0.24), m); }
      if (t !== 'greengrocer') { const u = c - 0.75; D.fbox(f, u, u + 0.7, 0, 0.82, 0.24, 0.84, rgb('#f0f2f4'), 0, 0, rgb('#a8c8dc')); D.fbox(f, u + 0.05, u + 0.65, 0.25, 0.62, 0.84, 0.85, rgb('#2a6ab0')); }
    } else if (['cafe', 'restaurant', 'bar', 'pub', 'fast_food', 'bakery'].includes(t)) {
      const n = Math.max(1, Math.min(3, Math.floor(w / 1.7))), col = pick([rgb('#a83232'), rgb('#2f6b45'), rgb('#d8c890'), rgb('#4a3a30')], q(62)); for (let i = 0; i < n; i++) { const u = a + 0.85 + i * 1.7, d = 1.5; D.fbox(f, u - 0.33, u + 0.33, 0.7, 0.74, d - 0.33, d + 0.33, rgb('#d8d4c8')); D.fbox(f, u - 0.03, u + 0.03, 0, 0.7, d - 0.03, d + 0.03, GREY); D.fbox(f, u - 0.06, u - 0.01, 0.74, 0.83, d, d + 0.05, WHITE); chair(u - 0.62, d, col); const [x, , z] = f.at(u + 0.62, 0, d), g = new Frame(x, z, -f.tx, -f.tz); D.fbox(g, -0.2, 0.2, 0.43, 0.47, -0.2, 0.2, col); D.fbox(g, -0.2, -0.16, 0.47, 0.88, -0.2, 0.2, col); for (const m of [-0.18, 0.15]) D.fbox(g, m, m + 0.03, 0, 0.43, -0.15, -0.12, GREY); if (q(63, i) < 0.6) { const [px, , pz] = f.at(u, 0, d), R = 1.15; D.rod([px, 0, pz], [px, 2.35, pz], 0.025, 0.025, GREY, 5); for (let m = 0; m < 8; m++) { const s0 = (m / 8) * 6.2832, s1 = ((m + 1) / 8) * 6.2832, A: V3 = [px + Math.cos(s0) * R, 2.05, pz + Math.sin(s0) * R], B: V3 = [px + Math.cos(s1) * R, 2.05, pz + Math.sin(s1) * R], cc = m % 2 ? col : rgb('#efe9da'); D.tri(A, [px, 2.42, pz], B, cc); D.tri(B, [px, 2.4, pz], A, shade(cc, 0.6)); } } }
    } else if (t === 'florist') for (let i = 0; i < Math.min(9, w / 0.4); i++) { const u = a + 0.25 + i * 0.4, d = 0.4 + (i % 2) * 0.35, [x, , z] = f.at(u, 0, d); D.rod([x, 0, z], [x, 0.32, z], 0.1, 0.14, rgb('#4a5a5a'), 7); foliage(D, x, 0.45, z, 0.2, 0.2, 1, i, 5); for (let m = 0; m < 5; m++) ball(u + (q(64, i * 5 + m) - 0.5) * 0.26, 0.56 + q(65, m) * 0.1, d + (q(66, i + m) - 0.5) * 0.26, 0.055, pick([rgb('#d83a5a'), rgb('#f2c832'), rgb('#f4f0ea'), rgb('#b45ac0'), rgb('#e8702a')], q(67, i)), m); }
    else if (t === 'car_parts' || t === 'car_repair') for (let i = 0; i < 3; i++) for (let j = 0; j < 2 + Math.floor(q(68, i) * 3); j++) { const [x, , z] = f.at(a + 0.45 + i * 0.75, 0, 0.6), y = j * 0.2; D.rod([x, y, z], [x, y + 0.19, z], 0.33, 0.33, rgb('#1c1c1d'), 12, 0, rgb('#1c1c1d')); }
    else if (t === 'clothes' || t === 'second_hand') { const u = a + 0.2, d = 0.7; for (const m of [0, 1.5]) D.fbox(f, u + m, u + m + 0.03, 0, 1.55, d, d + 0.03, GREY); D.fbox(f, u, u + 1.53, 1.53, 1.56, d, d + 0.03, GREY); for (let i = 0; i < 13; i++) D.fbox(f, u + 0.07 + i * 0.108, u + 0.12 + i * 0.108, 0.62 + q(69, i) * 0.25, 1.5, d - 0.2, d + 0.22, pick(CLOTH, q(70, i))); }
    if (q(71) < 0.45) { const u = t === 'florist' ? c + 0.15 : (a + c) / 2 + w * 0.3, pc = cells.poster[Math.floor(q(72) * 8)]; for (const sd of [1, -1]) { const A = f.at(u + 0.28, 0, 2.1 + sd * 0.2), B = f.at(u - 0.28, 0, 2.1 + sd * 0.2), C = f.at(u - 0.28, 0.85, 2.1 + sd * 0.02), E = f.at(u + 0.28, 0.85, 2.1 + sd * 0.02); sd > 0 ? D.quad(A, B, C, E, WHITE, M.sign, [pc[0], pc[1], pc[2], pc[3]]) : D.quad(B, A, E, C, WHITE, M.sign, [pc[0], pc[1], pc[2], pc[3]]); } }
    D.dirt = keep;
  }

  function acUnit(f: Frame, u: number, y: number, rusty: boolean) {
    detail.fbox(f, u - 0.4, u + 0.4, y, y + 0.55, 0.08, 0.38, rusty ? rgb('#b8b0a0') : rgb('#e4e4e0'), 0, 0, rgb('#c9c9c4'), false);
    detail.wall(f, u - 0.32, u + 0.12, y + 0.06, y + 0.49, 0.39, rgb('#55585a'), M.bars);
  }

  function balcony(e: Edge, u0: number, u1: number, y: number, fl: number, key: number, uniform: boolean, accent: V3) {
    const f = e.f, w = u1 - u0, q = (n: number) => r(n, e.i * 1000 + key, fl);
    const own = !uniform && q(60) < b.chaos; // this flat did its own thing
    const kind = own ? (q(61) < 0.34 ? 'pvc' : q(61) < 0.52 ? 'bricked' : q(61) < 0.74 ? 'metal' : q(61) < 0.86 ? 'boards' : 'wide') : 'open';
    const newb = b.kind === 'newb', deep = kind === 'wide' ? 1.75 : newb ? 1.35 : 1.15;
    const slab = uniform ? WHITE : newb ? rgb('#d6d2ca') : rgb('#98948a');
    if (kind === 'wide') { u0 -= 0.35; u1 += 0.35; }
    main.fbox(f, u0, u1, y - 0.14, y, 0, deep, slab, 0, 0, slab, false);
    main.wall(f, u0 + 0.3, u0 + 0.3 + w * 0.62, y + 0.05, y + 2.25, 0.05, uniform || newb || q(62) < 0.4 ? WHITE : WOOD, M.window, q(63));
    const ph = 1.02;
    if (kind === 'open') {
      if (newb || (uniform && r(64) < 0.5)) { // slim rails
        for (const [a, c, d0, d1] of [[u0, u1, deep, deep]] as const) detail.quad(f.at(c, y, d0), f.at(a, y, d0), f.at(a, y + ph, d1), f.at(c, y + ph, d1), uniform ? accent : DARK, M.bars, [0, 0, w, 1]);
        detail.quad(f.at(u0, y, deep), f.at(u0, y, 0), f.at(u0, y + ph, 0), f.at(u0, y + ph, deep), DARK, M.bars, [0, 0, deep, 1]);
        detail.quad(f.at(u1, y, 0), f.at(u1, y, deep), f.at(u1, y + ph, deep), f.at(u1, y + ph, 0), DARK, M.bars, [0, 0, deep, 1]);
        detail.fbox(f, u0, u1, y + ph, y + ph + 0.05, deep - 0.05, deep, GREY);
      } else {
        const pc = uniform ? accent : mix(rgb('#b0a898'), pick(PATCH, r(65)), r(66) < 0.4 ? 0.35 : 0.08);
        main.fbox(f, u0, u1, y, y + ph, deep - 0.08, deep, pc, uniform ? M.smooth : M.panel, 0, slab);
        main.fbox(f, u0, u0 + 0.07, y, y + ph, 0, deep, pc); main.fbox(f, u1 - 0.07, u1, y, y + ph, 0, deep, pc);
      }
      if (q(67) < 0.42) { // washing line
        const n = 3 + Math.floor(q(68) * 4), ly = y + ph + 0.62;
        for (let k = 0; k < n; k++) { const cw = 0.22 + q(70 + k) * 0.3, cu = u0 + 0.25 + (k / n) * (w - 0.5), hh = 0.35 + q(80 + k) * 0.4, c = pick(CLOTH, q(90 + k)); detail.quad(f.at(cu + cw, ly - hh, deep + 0.12), f.at(cu, ly - hh, deep + 0.12), f.at(cu, ly, deep + 0.05), f.at(cu + cw, ly, deep + 0.05), c); detail.quad(f.at(cu, ly - hh, deep + 0.11), f.at(cu + cw, ly - hh, deep + 0.11), f.at(cu + cw, ly, deep + 0.04), f.at(cu, ly, deep + 0.04), c); }
        detail.fbox(f, u0, u1, ly, ly + 0.02, deep, deep + 0.05, DARK);
      } else if (q(67) < 0.6) for (let k = 0; k < 3; k++) { // geraniums
        const cu = u0 + 0.3 + k * (w - 0.6) / 3; detail.fbox(f, cu, cu + 0.55, y + ph - 0.2, y + ph, deep, deep + 0.2, rgb('#9a5a3a'), 0, 0, rgb('#4a7a38')); detail.fbox(f, cu + 0.05, cu + 0.5, y + ph, y + ph + 0.2, deep + 0.02, deep + 0.2, k % 2 ? rgb('#c43a4a') : rgb('#5a8a42'), M.leaves);
      } else if (q(67) < 0.74 && !uniform) detail.fbox(f, u1 - 0.8, u1 - 0.15, y, y + 1.45 + q(69) * 0.4, 0.2, 0.75, pick([WOOD, WHITE, GREY], q(71)), M.boards, q(72)); // the balcony wardrobe
      return;
    }
    const roofY = y + 2.62, col = kind === 'bricked' ? (q(73) < 0.5 ? BRICK : rgb('#c9c7c0')) : kind === 'metal' ? pick([rgb('#7f8b8c'), rgb('#8a7a5c'), rgb('#5f7f8f'), rgb('#7c8f6a'), rgb('#9a6f50')], q(74)) : kind === 'boards' ? WOOD : kind === 'wide' ? pick(PATCH, q(75)) : q(76) < 0.55 ? WHITE : pick(PATCH, q(77));
    const mat = kind === 'bricked' && col === BRICK ? M.brick : kind === 'metal' ? M.metal : kind === 'boards' ? M.boards : 0;
    const sill = kind === 'bricked' ? 1.25 : ph;
    main.fbox(f, u0, u1, y, y + sill, 0, deep, col, mat, q(78), col, false);
    main.fbox(f, u0, u1, roofY - 0.22, roofY, 0, deep, col, mat, q(78), shade(col, 0.8), false);
    const fc = kind === 'pvc' || kind === 'wide' ? WHITE : kind === 'metal' ? rgb('#6d6a62') : q(79) < 0.5 ? WOOD : WHITE;
    if (kind === 'bricked') { main.fbox(f, u0, u1, y + sill, roofY - 0.22, 0, deep - 0.02, col, mat, 0, col, false); main.wall(f, u0 + w * 0.25, u0 + w * 0.75, y + sill, roofY - 0.35, deep + 0.02, WHITE, M.window, q(63)); }
    else {
      const a = u0 + 0.03, c = u1 - 0.03, d = deep - 0.03, s0 = y + sill, s1 = roofY - 0.22;
      main.quad(f.at(c, s0, d), f.at(a, s0, d), f.at(a, s1, d), f.at(c, s1, d), fc, M.glazing, [0, 0, c - a, s1 - s0], q(63));
      main.quad(f.at(a, s0, d), f.at(a, s0, 0), f.at(a, s1, 0), f.at(a, s1, d), fc, M.glazing, [0, 0, d, s1 - s0], q(63));
      main.quad(f.at(c, s0, 0), f.at(c, s0, d), f.at(c, s1, d), f.at(c, s1, 0), fc, M.glazing, [0, 0, d, s1 - s0], q(63));
    }
    if (q(81) < 0.3) acUnit(new Frame(...((): [number, number] => { const [x, , z] = f.at(0, 0, deep - 0.05); return [x, z]; })(), f.tx, f.tz), u0 + w * 0.5, y + 0.25, q(82) < 0.5);
  }

  function entrance(f: Frame, u: number, wallCol: V3, fresh: boolean) {
    const y = b.kind === 'panel' ? y0 : 0.3;
    main.fbox(f, u - 1.6, u + 1.6, 0, y, 0, 1.6, rgb('#8f8b82'));
    for (let s = 1; s <= 3; s++) main.fbox(f, u - 1.1, u + 1.1, 0, y * (1 - s / 4), 1.6 + (s - 1) * 0.32, 1.6 + s * 0.32, rgb('#99958b'), 0, 0, rgb('#99958b'), false);
    main.wall(f, u - 1.3, u + 1.3, y, y + 2.5, 0.06, shade(wallCol, 0.8));
    main.wall(f, u - 0.75, u + 0.75, y + 0.02, y + 2.2, 0.09, fresh ? rgb('#5a3a28') : pick(DOORS, r(100, Math.round(u))), M.window, 0.02);
    main.fbox(f, u - 1.7, u + 1.7, y + 2.55, y + 2.75, 0, 1.7, fresh ? WHITE : rgb('#8d897f'));
    if (!fresh) for (let k = 0; k < 5; k++) sign(detail, f, cells.paper[Math.floor(r(101, k, Math.round(u)) * 8)], u + (k < 3 ? -1.03 : 1.03) + (r(102, k) - 0.5) * 0.25, y + 1 + (k % 3) * 0.42 + r(103, k) * 0.1, 0.25, 0.1 + k * 0.002);
    detail.fbox(f, u + 1.62, u + 1.68, y, y + 0.95, 0, 1.6, DARK);
  }

  function roofStuff(flat: V3) {
    main.poly(p, top, flat, M.bitumen);
    for (const e of edges) main.fbox(e.f, 0, e.l, top, top + (b.kind === 'panel' ? 0.75 : 0.5), -0.25, 0.04, mix(flat, GREY, 0.6));
    const a = area(p), n = Math.floor(clamp(a / 120, 1, 8));
    for (let k = 0; k < n * 3; k++) {
      const e = pick(edges, r(110, k)); if (e.l < 6) continue;
      const u = 2 + r(111, k) * (e.l - 4), d = -2.5 - r(112, k) * 4, [x, , z] = e.f.at(u, 0, d);
      if (occ.at(x, z) !== self) continue;
      const rot = Math.atan2(-e.f.tz, e.f.tx);
      if (k % 3 === 0 && b.lv > 5) main.box(x, top, z, 3.4, 2.4, 3, mix(flat, WHITE, 0.4), 0, rot);
      else if (k % 3 === 1) { detail.box(x, top, z, 0.06, 2.6 + r(113, k) * 1.6, 0.06, GREY); for (let s = 0; s < 4; s++) detail.box(x, top + 1.9 + s * 0.25, z, 1.1 - s * 0.2, 0.04, 0.04, GREY, 0, r(114, k) * 3); }
      else detail.box(x, top, z, 0.7, 1.1, 0.7, rgb('#9a8f80'), M.brick, rot);
    }
  }

  function flats() {
    const panel = b.kind === 'panel', newb = b.kind === 'newb', done = b.works === 'done', working = b.works === 'works';
    const prog = working ? clamp((b.t / worksDays - 0.12) / 0.8) : done ? 1 : 0;
    const [renoWall, renoAccent] = RENO[b.palette % RENO.length];
    const raw = panel ? pick(CONCRETE, r(1)) : newb ? pick(NEWB, r(1)) : pick(PLASTER, r(1));
    const wallMat = panel ? M.panel : newb ? M.smooth : r(2) < 0.3 ? M.brick : M.plaster;
    const base = wallMat === M.brick ? rgb('#a8705a') : raw;
    const bayW = panel ? 3.3 : newb ? 3.5 : 3.1;
    const doneFloors = Math.floor(prog * (b.lv + 0.99));
    const accent2 = newb ? pick([rgb('#8a5a3c'), rgb('#6a6e72'), rgb('#b08a5a'), rgb('#7d4438')], r(3)) : renoAccent;
    // The entrance side: the long wall facing away from most traffic is good enough as a rule.
    const long = edges.filter((e) => e.l > 9).sort((m, n) => n.l - m.l).slice(0, 2);
    const front = long.length > 1 && r(4) < 0.5 ? long[1] : long[0];

    for (const e of edges) {
      const { f, l } = e, split = y0 + doneFloors * fh;
      main.dirt = grime;
      if (prog > 0) { main.dirt = done ? grime : 0; main.wall(f, 0, l, 0, prog >= 1 ? top : split, 0.02, renoWall, M.smooth, 0, 0); main.dirt = grime; }
      const nB = Math.floor((l - 0.4) / bayW), mg = (l - nB * bayW) / 2;
      if (prog < 1) main.wall(f, 0, l, doneFloors ? split : 0, top, 0, base, wallMat, 0, mg);
      if (l < 2.6) continue;
      const shops = shopfronts(e, 0, y0 + fh), doors: [number, number][] = [];
      const isLong = l > (panel ? 14 : 7), blind = panel && !isLong;
      if (blind && prog >= 1) main.wall(f, l * 0.32, l * 0.68, y0, top - 0.4, 0.05, renoAccent, M.smooth);
      const stair = isLong && e === front ? 6 : 0, phase = Math.floor(r(6, e.i) * 3);

      for (let k = 0; k < Math.max(nB, 1); k++) {
        const uc = nB ? mg + (k + 0.5) * bayW : l / 2, side = nb(f, uc);
        const isStair = stair > 0 && k % stair === Math.min(2, nB - 1);
        const hasBalc = !isStair && isLong && (panel ? (k + phase) % 3 === 1 : newb ? (k + phase) % 2 === 0 : (k + phase) % 4 === 1 && r(7) < 0.8);
        if (isStair && side < 1 && !shops.some(([a, c]) => uc + 1.7 > a && uc - 1.7 < c)) doors.push([uc - 1.6, uc + 1.6]), entrance(f, uc, prog >= 1 ? renoWall : base, prog >= 1);
        for (let fl = 0; fl < b.lv; fl++) {
          const y = y0 + fl * fh; if (y + 1.5 < side) continue;
          if (fl === 0 && shops.some(([a, c]) => uc + bayW / 2 > a && uc - bayW / 2 < c)) continue;
          const fresh = fl < doneFloors || prog >= 1, flat = Math.floor((k + phase) / 3), fk = e.i * 100 + flat;
          // One flat's private insulation: a coloured rectangle on a grey wall.
          const patched = !fresh && !newb && !isStair && r(8, fk, fl) < b.chaos * 0.42;
          if (patched) { main.dirt = grime * 0.35; main.fbox(f, uc - bayW / 2, uc + bayW / 2, y, y + fh, 0, 0.09, pick(PATCH, r(9, fk, fl)), M.smooth, 0, WHITE, false); main.dirt = grime; }
          const d = patched ? 0.11 : 0.045;
          if (isStair) { if (fl > 0) main.wall(f, uc - 0.55, uc + 0.55, y - 0.4, y + 0.9, d, fresh ? WHITE : rgb('#77736a'), M.window, 0.9); continue; }
          if (blind && !(k === Math.floor(nB / 2) && r(10, e.i) < 0.45)) continue;
          if (newb && fresh === false && (k + phase) % 5 === 3) main.wall(f, uc - bayW / 2, uc + bayW / 2, y, y + fh, 0.03, accent2, r(5) < 0.4 ? M.brick : M.smooth, 0, 0);
          if (hasBalc && (fl > 0 || panel) && side < 1) { balcony(e, uc - bayW / 2 + 0.12, uc + bayW / 2 - 0.12, y + 0.02, fl, k, fresh, renoAccent); continue; }
          const w = newb ? 1.9 : panel ? 1.75 : 1.35, frame = fresh || newb || r(11, fk, fl) < 0.62 ? (newb ? DARK : WHITE) : WOOD;
          const wy = newb ? y + 0.45 : y + 0.85, wt = y + 2.3;
          main.wall(f, uc - w / 2, uc + w / 2, wy, wt, d, frame, M.window, r(12, e.i * 100 + k, fl));
          detail.fbox(f, uc - w / 2 - 0.05, uc + w / 2 + 0.05, wy - 0.07, wy, 0, d + 0.12, fresh ? WHITE : rgb('#8a867c'), 0, 0, WHITE, false);
          if (fl === 0 && !newb && !fresh && r(13, k, e.i) < 0.6) detail.wall(f, uc - w / 2, uc + w / 2, wy, wt, d + 0.08, DARK, M.bars); // burglar bars
          if (r(14, e.i * 100 + k, fl) < (fresh ? 0.07 : 0.3)) acUnit(f, uc + (r(15, k, fl) < 0.5 ? -1 : 1) * (bayW / 2 - 0.35), y + 0.35, !fresh);
          if (!fresh && r(16, e.i * 100 + k, fl) < 0.07) { const [x, yy, z] = f.at(uc + bayW * 0.42, y + 1.9, 0.45); detail.box(x, yy, z, 0.7, 0.7, 0.08, rgb('#d8d6d0'), 0, r(17, k, fl) - 0.5); }
        }
      }
      // Graffiti wherever nobody repaints.
      tagWall(e, [...shops, ...doors], y0 + (newb ? 0.4 : 0.8), 0.1, prog >= 1 ? renoWall : base);
      if (e === front && b.kind !== 'newb') detail.fbox(f, 0.25, 0.37, 0.3, top, 0.02, 0.14, done ? WHITE : RUST); // rain pipe
      if (working) scaffold(e);
    }
    if (b.kind === 'brick' && b.lv <= 6 && area(p) < 520) tiled(top, 0.42, done ? TILE : mix(TILE, rgb('#6d5a4c'), grime * 0.7)); else roofStuff(rgb('#77746e'));
    if (newb && p.length < 9) { const c = centroid(p), ins = p.map(([x, z]): P => [c[0] + (x - c[0]) * 0.72, c[1] + (z - c[1]) * 0.72]); prism(main, ins, top, top + 2.6, accent2, M.smooth); }
    if (working) { const f = front ?? edges[0]; sign(detail, f.f, cells.renoboard[0], f.l / 2, 2.6, 3.4, 1.62); }
  }

  function scaffold(e: Edge) {
    const { f, l } = e; if (nb(f, l / 2, 2) > 3) return;
    const metal = rgb('#b8a24a'), n = Math.max(1, Math.round(l / 2.5));
    for (let k = 0; k <= n; k++) { const u = (k / n) * l; for (const d of [0.7, 1.45]) detail.fbox(f, u - 0.03, u + 0.03, 0, top + 0.8, d, d + 0.06, metal); }
    for (let y = 2; y < top + 0.5; y += 2) detail.fbox(f, 0, l, y, y + 0.06, 0.68, 1.5, WOOD, M.boards, 0.3);
    const [x, , z] = f.at(0, 0, 1.55); const g = new Frame(x, z, f.tx, f.tz);
    if (r(120, e.i) < 0.85) main.wall(g, 0, l, 2, top + 0.8, 0, rgb('#4f9a6a'), M.net, 0, 0);
  }

  function prism(bl: Builder, q: P[], a: number, c: number, col: V3, mat: number) {
    q.forEach((s, i) => { const o = q[(i + 1) % q.length], l = Math.hypot(o[0] - s[0], o[1] - s[1]); bl.wall(new Frame(s[0], s[1], (o[0] - s[0]) / l, (o[1] - s[1]) / l), 0, l, a, c, 0, col, mat, 0, 0); });
    bl.poly(q, c, rgb('#77746e'), M.bitumen);
  }

  /** Hipped tile roof over the footprint's best-fitting rectangle. */
  function tiled(y: number, pitch: number, col: V3, over = 0.45) {
    const e = edges.reduce((m, n) => (n.l > m.l ? n : m)), { f } = e;
    let u0 = Infinity, u1 = -Infinity, d0 = Infinity;
    for (const [x, z] of p) { const dx = x - f.x, dz = z - f.z, u = dx * f.tx + dz * f.tz, d = dx * f.tz - dz * f.tx; u0 = Math.min(u0, u); u1 = Math.max(u1, u); d0 = Math.min(d0, d); }
    main.poly(p, y, rgb('#6d6860'), M.bitumen);
    if ((u1 - u0) * -d0 > area(p) * 1.35) { for (const s of edges) main.fbox(s.f, 0, s.l, y, y + 0.35, -0.2, 0.15, col); return; }
    u0 -= over; u1 += over; d0 -= over; const d1 = over, w = u1 - u0, dp = d1 - d0, rise = (Math.min(w, dp) / 2) * pitch * 1.4, hipU = w > dp ? dp / 2 : w / 2 - 0.01, m = (d0 + d1) / 2, a = (u: number, yy: number, d: number) => f.at(u, yy, d);
    const R0 = a(u0 + hipU, y + rise, m), R1 = a(u1 - hipU, y + rise, m), sl = Math.hypot(dp / 2, rise);
    main.quad(a(u1, y, d1), a(u0, y, d1), R0, R1, col, M.tiles, [0, 0, w, sl]); main.quad(a(u0, y, d0), a(u1, y, d0), R1, R0, col, M.tiles, [0, 0, w, sl]);
    main.tri(a(u0, y, d1), a(u0, y, d0), R0, col, M.tiles, [0, 0, dp, 0, dp / 2, sl]); main.tri(a(u1, y, d0), a(u1, y, d1), R1, col, M.tiles, [0, 0, dp, 0, dp / 2, sl]);
    main.quad(a(u0, y, d1), a(u1, y, d1), a(u1, y, d0), a(u0, y, d0), WOOD);
    const ch = a(u0 + w * 0.3, y, m + dp * 0.12); detail.box(ch[0], y, ch[2], 0.55, rise + 0.7, 0.55, BRICK, M.brick, Math.atan2(-f.tz, f.tx));
  }

  function house() {
    const wall = pick(HOUSE, r(1)), ruin = b.derelict;
    main.dirt = detail.dirt = ruin ? 1 : grime * 0.8;
    const door = edges.filter((e) => e.l > 3.5 && nb(e.f, e.l / 2) < 1).sort((m, n) => n.l - m.l)[Math.floor(r(2) * 2)] ?? edges[0];
    for (const e of edges) {
      const { f, l } = e; main.wall(f, 0, l, 0, top, 0, wall, M.plaster, 0, 0); main.fbox(f, 0, l, 0, 0.5, 0, 0.06, rgb('#7d7a72'), 0, 0, GREY, false);
      const shops = shopfronts(e, 0, y0 + fh), n = Math.floor(l / 2.7);
      for (let k = 0; k < n; k++) for (let fl = 0; fl < b.lv; fl++) {
        const u = (k + 0.5) * (l / n), y = y0 + fl * fh; if (nb(f, u) > y + 1 || (fl === 0 && shops.some(([a, c]) => u + 0.8 > a && u - 0.8 < c))) continue;
        if (e === door && k === 0 && fl === 0) { main.wall(f, u - 0.5, u + 0.5, 0.25, 2.55, 0.07, ruin ? GREY : pick(DOORS, r(3)), M.boards, 0.2); detail.fbox(f, u - 0.7, u + 0.7, 0, 0.25, 0, 0.7, GREY); continue; }
        const s = r(4, e.i * 10 + k, fl);
        if (ruin && (b.clean || s < 0.55)) main.wall(f, u - 0.55, u + 0.55, y + 0.8, y + 2.2, 0.05, b.clean ? rgb('#b8b4a8') : WOOD, b.clean ? M.smooth : M.boards, s);
        else if (ruin) main.wall(f, u - 0.5, u + 0.5, y + 0.8, y + 2.2, 0.05, rgb('#1a1a1a'));
        else { main.wall(f, u - 0.52, u + 0.52, y + 0.8, y + 2.2, 0.05, r(5) < 0.5 ? WHITE : WOOD, M.window, s); detail.fbox(f, u - 0.6, u + 0.6, y + 0.72, y + 0.8, 0, 0.16, WHITE, 0, 0, WHITE, false); }
      }
    }
    tiled(top, 0.55, ruin ? rgb('#6f4a3a') : mix(TILE, rgb('#7a5a48'), grime * 0.6));
    if (ruin && !b.clean) { // ivy, weeds, a hole in the roof
      const e = door, g = (u: number, w: number, y1: number) => { const seed = Math.round(u * 40); for (let y = 0.25, i = 0; y < y1; y += 0.42, i++) { const n = 1 - 0.6 * (y / y1), [x, , z] = e.f.at(u + w / 2 + (h(seed, i) - 0.5) * w * n, 0, 0.06); foliage(main, x, y, z, 0.3 + w * 0.22 * n, 0.42, 1, seed + i, 6); } };
      for (let k = 0; k < 5; k++) g(r(6, k) * Math.max(0.5, e.l - 1.5), 0.6 + r(7, k) * 1.2, 0.8 + r(8, k) * top * 0.8);
      const c = centroid(p); main.box(c[0], top + 0.35, c[1], 1.8, 0.9, 1.5, rgb('#15130f'), 0, r(9) * 3);
      if (e.l > 3) sign(detail, e.f, cells[r(10) < 0.6 ? 'forsale' : 'danger'][0], e.l / 2, 1.5, 1.7, 0.3);
    }
    if (def.yard) yard(def.yard, ruin && !b.clean, door);
  }

  /** The plot: fence, gate, path, vegetables, vines, and forty years of things that might still be useful. */
  function yard(Y: Yard, wild: boolean, door: Edge) {
    const f = new Frame(Y.x, Y.z, Math.cos(Y.a), Math.sin(Y.a)), [u0, u1, d0, d1] = Y.r, B = detail, w0 = u0 + Y.add[0], w1 = u1 - Y.add[1], e0 = d0 + Y.add[2], e1 = d1 - Y.add[3];
    B.dirt = main.dirt = wild ? 0.9 : grime * 0.5;
    main.quad(f.at(u1, 0.035, d1), f.at(u0, 0.035, d1), f.at(u0, 0.035, d0), f.at(u1, 0.035, d0), wild ? rgb('#76805a') : rgb('#8a9a5e'), M.yard, [0, 0, 1, 1], wild ? 0.95 : r(130) * 0.6);
    // Fence on all four sides, leaving the gate open.
    const style = Math.floor(r(131) * 5), fc = pick([rgb('#4a6a52'), rgb('#6a4a34'), rgb('#7a8086'), rgb('#5a6f86'), rgb('#8a3f34')], r(132)), gateW = 1.25;
    const side = (p: V3, q: V3, gate: boolean) => {
      const l = Math.hypot(q[0] - p[0], q[2] - p[2]), g = new Frame(p[0], p[2], (q[0] - p[0]) / l, (q[2] - p[2]) / l), n = Math.max(1, Math.round(l / 2.2)), gm = l / 2, runs: [number, number][] = gate && l > 2.6 ? [[0, gm - gateW / 2], [gm + gateW / 2, l]] : [[0, l]];
      for (let i = 0; i <= n; i++) { const u = (i / n) * l; if (gate && Math.abs(u - gm) < gateW / 2 + 0.05) continue; B.fbox(g, u - 0.035, u + 0.035, 0, style === 2 ? 1.75 : 1.6, -0.035, 0.035, style === 3 ? rgb('#a5a197') : shade(fc, 0.8)); }
      for (const [a, c] of runs) for (let u = a; u < c - 0.05; u += 2.2) {
        const v = Math.min(c, u + 2.2); if (wild && h(id, 133, Math.round(u * 10), Math.round(p[0])) < 0.22) continue; // missing panel
        const both = (y0: number, y1: number, col: V3, mat: number) => { B.wall(g, u, v, y0, y1, 0.012, col, mat, 0.4, 0); const k = new Frame(...((): [number, number] => { const [x, , z] = g.at(0, 0, 0); return [x, z]; })(), g.tx, g.tz); B.quad(k.at(u, y0, -0.012), k.at(v, y0, -0.012), k.at(v, y1, -0.012), k.at(u, y1, -0.012), col, mat, [u, y0, v, y1], 0.4); };
        if (style === 0) { both(0.08, 1.45, rgb('#8d9290'), M.mesh); B.fbox(g, u, v, 1.43, 1.46, -0.012, 0.012, GREY); }
        else if (style === 1) { for (let m = u + 0.06; m < v - 0.05; m += 0.17) B.fbox(g, m, m + 0.11, 0.05, 1.25 + h(id, 134, Math.round(m * 9)) * 0.12, 0, 0.025, WOOD, M.boards, h(id, Math.round(m * 9))); for (const y of [0.35, 1]) B.fbox(g, u, v, y, y + 0.07, -0.04, 0, WOOD); }
        else if (style === 2) both(0.02, 1.7, pick([rgb('#7f8b8c'), rgb('#5f7f6f'), rgb('#8a5a44')], r(135)), M.metal);
        else if (style === 3) { B.fbox(g, u, v, 0, 0.6, -0.1, 0.1, rgb('#b5ad9c'), M.plaster, 0, rgb('#a5a197')); for (let m = u + 0.1; m < v; m += 0.15) B.fbox(g, m, m + 0.02, 0.6, 1.45, -0.01, 0.01, DARK); B.fbox(g, u, v, 1.42, 1.46, -0.015, 0.015, DARK); }
        else { B.fbox(g, u, v, 0, 0.35, -0.08, 0.08, rgb('#a5a197')); for (let y = 0.45; y < 1.4; y += 0.24) B.fbox(g, u, v, y, y + 0.16, -0.012, 0.012, fc, M.boards, 0.6); }
      }
      if (gate && l > 2.6) { const [x, , z] = g.at(gm - gateW / 2, 0, 0), k = new Frame(x, z, g.tx * 0.35 - g.tz * 0.94, g.tz * 0.35 + g.tx * 0.94); for (const s of [0, 1]) B.fbox(k, 0, gateW - 0.05, 0.1 + s * 1.3, 0.16 + s * 1.3, -0.02, 0.02, fc); for (let m = 0; m < gateW; m += 0.13) B.fbox(k, m, m + 0.025, 0.1, 1.5, -0.012, 0.012, fc); for (const s of [-1, 1]) B.fbox(g, gm + s * (gateW / 2 + 0.08) - 0.08, gm + s * (gateW / 2 + 0.08) + 0.08, 0, 1.75, -0.08, 0.08, rgb('#b5ad9c')); }
    };
    const P: V3[] = [f.at(u0, 0, d0), f.at(u1, 0, d0), f.at(u1, 0, d1), f.at(u0, 0, d1)], S: [V3, V3][] = [[P[3], P[0]], [P[1], P[2]], [P[0], P[1]], [P[2], P[3]]];
    S.forEach(([p, q], s) => { if (Y.add[s] >= 0.5) side(p, q, s === Y.gate); });
    { const s = Y.gate, a = s < 2 ? [s ? u1 : u0, (d0 + d1) / 2] : [(u0 + u1) / 2, s === 3 ? d1 : d0], A = f.at(a[0], 0, a[1]), D0 = door.f.at(door.l / Math.max(1, Math.floor(door.l / 2.7)) / 2, 0, 0.6), l = Math.hypot(D0[0] - A[0], D0[2] - A[2]); if (l > 1) { const g = new Frame(A[0], A[2], (D0[0] - A[0]) / l, (D0[2] - A[2]) / l); for (let u = 0; u < l; u += 0.62) B.fbox(g, u, u + 0.55, 0.03, 0.07, -0.38, 0.38, rgb('#a8a498')); } }
    // Fill each side of the house that has room.
    const zones: [number, number, number, number][] = [[u0, w0, d0, d1], [w1, u1, d0, d1], [w0, w1, d0, e0], [w0, w1, e1, d1]];
    zones.forEach(([a, c, m, n], zi) => {
      const w = c - a, d = n - m; if (Math.min(w, d) < 1.5) return; const R = (q: number, i = 0) => r(140 + q, zi, i), gate = zi === Y.gate, pt = (u: number, v: number) => f.at(a + u * w, 0, m + v * d), clear = (x: number, z: number) => { const i = occ.at(x, z); return i < 0; };
      if (wild) { for (let i = 0; i < (w * d) / 2.2; i++) { const [x, , z] = pt(R(1, i), R(2, i)); if (clear(x, z)) foliage(B, x, 0.3, z, 0.35 + R(3, i) * 0.45, 0.4 + R(4, i) * 0.7, 2, i, 6); } const [x, , z] = pt(0.5, 0.3); if (clear(x, z) && R(6) < 0.6) { B.box(x, 0, z, 0.7, 1.5, 0.65, rgb('#d8d6cc'), 0, R(7) * 3); B.box(x + 0.9, 0, z + 0.3, 1.2, 0.35, 0.8, WOOD, M.boards, R(8) * 3); } return; }
      const along = w > d, L = along ? w : d, T = along ? d : w, at = (u: number, v: number) => (along ? pt(u / L, v / T) : pt(v / T, u / L)), rot = Math.atan2(-(along ? f.tz : -f.tx), along ? f.tx : f.tz), k = R(9);
      const from = gate ? L * 0.62 : 0.4, to = L - 0.4;
      if (k < 0.5 && T > 1.8) for (let v = 0.55; v < T - 0.4; v += 0.72) { // vegetable rows
        const kind = Math.floor(R(10, Math.round(v * 3)) * 4), A = at(from, v), C = at(to, v); if (to - from < 1) break; const l = to - from, g = new Frame(A[0], A[2], (C[0] - A[0]) / l, (C[2] - A[2]) / l); B.fbox(g, 0, l, 0.03, 0.12, -0.2, 0.2, rgb('#5a4430'));
        for (let u = 0.2; u < l; u += kind === 0 ? 0.55 : 0.36) { const [x, , z] = g.at(u, 0, 0), s = Math.round(u * 7 + v * 50); if (kind === 0) { B.rod([x, 0, z], [x, 1.25, z], 0.012, 0.012, WOOD, 3); foliage(B, x, 0.6, z, 0.22, 0.55, 1, s, 5); for (let i = 0; i < 3; i++) B.blob(x + (R(11, s + i) - 0.5) * 0.3, 0.35 + i * 0.22, z + (R(12, s + i) - 0.5) * 0.3, 0.045, 0.045, rgb('#cf3a28'), i); } else foliage(B, x, 0.16, z, kind === 1 ? 0.2 : 0.15, kind === 3 ? 0.26 : 0.15, kind === 1 ? 0 : 1, s, 4); }
      } else if (k < 0.75 && T > 2) { // asma: the vine over a table
        const pl = Math.min(3.6, to - from), pw = Math.min(T - 0.5, 2.6); for (const u of [0, pl]) for (const v of [0.3, 0.3 + pw]) { const [x, , z] = at(from + u, v); B.rod([x, 0, z], [x, 2.3, z], 0.035, 0.035, rgb('#5a6b5a'), 5); } for (let i = 0; i < 16; i++) { const [x, , z] = at(from + R(13, i) * pl, 0.3 + R(14, i) * pw); foliage(B, x, 2.38, z, 0.6, 0.24, 1, i, 5); if (i % 3 === 0) B.blob(x, 2.12, z, 0.07, 0.14, rgb('#5a2a4a'), i); } const [x, , z] = at(from + pl / 2, 0.3 + pw / 2); B.box(x, 0.68, z, 1.4, 0.05, 0.75, WHITE, 0, rot); B.box(x, 0, z, 0.1, 0.68, 0.5, WOOD, 0, rot); const f2 = new Frame(x, z, Math.cos(rot), -Math.sin(rot)); for (const s of [-1, 1]) B.fbox(f2, -0.7, 0.7, 0.4, 0.45, s * 0.62 - 0.14, s * 0.62 + 0.14, WOOD, M.boards, 0.2);
      }
      const [tx, , tz] = at(to - 0.7, T * 0.55); if (R(16) < 0.55 && clear(tx, tz)) { B.rod([tx, 0, tz], [tx, 1.5, tz], 0.07, 0.05, rgb('#6a5242'), 5); for (let i = 0; i < 5; i++) { const X = tx + (R(17, i) - 0.5) * 1.1, Y = 1.9 + R(18, i) * 0.7, Z = tz + (R(19, i) - 0.5) * 1.1; B.rod([tx, 1.35, tz], [X, Y, Z], 0.04, 0.015, rgb('#6a5242'), 4); foliage(B, X, Y, Z, 0.68, 0.6, 0, i + k * 90, 12); } const fr = pick([rgb('#d8402e'), rgb('#e8a03a'), rgb('#5a2a5a')], R(20)); for (let i = 0; i < 12; i++) B.blob(tx + (R(21, i) - 0.5) * 1.7, 1.6 + R(22, i) * 0.9, tz + (R(23, i) - 0.5) * 1.7, 0.06, 0.06, fr, i); }
      if (R(24) < 0.5 && T > 1.9 && !gate) { const [x, , z] = at(1, T - 1); if (clear(x, z) && !occ.near(x, z, 1)) { B.box(x, 0, z, 1.7, 1.9, 1.4, pick([WOOD, rgb('#7f8b8c'), rgb('#8a7a5c')], R(25)), R(25) < 0.5 ? M.boards : M.metal, rot, 0.3); B.box(x, 1.9, z, 1.95, 0.08, 1.65, rgb('#8a8a86'), M.metal, rot); } }
      if (R(26) < 0.5) { const [x, , z] = at(to - 0.5, 0.5); if (clear(x, z)) B.rod([x, 0, z], [x, 0.9, z], 0.3, 0.3, pick([rgb('#2f5f9a'), rgb('#7a4030')], R(27)), 9, 0, rgb('#2a3a42')); }
      if (R(28) < 0.4) for (let i = 0; i < 14; i++) { const [x, , z] = at(from + 0.2 + (i % 5) * 0.2, 0.15); if (!clear(x, z)) break; B.box(x, Math.floor(i / 5) * 0.2, z, 0.18, 0.18, 0.5, rgb('#a07a4e'), 0, rot); }
    });
    B.dirt = main.dirt = grime;
  }

  function garage() {
    main.dirt = 0.3 + grime * 0.7;
    const e0 = edges.reduce((m, n) => (n.l > m.l ? n : m));
    for (const e of edges) {
      main.wall(e.f, 0, e.l, 0, top, 0, pick(CONCRETE, r(1)), M.plaster, 0, 0);
      if (e.l > 2.8 && e.l > e0.l * 0.7 && nb(e.f, e.l / 2) < 1) { const n = Math.floor(e.l / 2.8); for (let k = 0; k < n; k++) { const u = (k + 0.5) * (e.l / n); main.wall(e.f, u - 1.15, u + 1.15, 0.05, 2.15, 0.05, pick(DOORS, r(2, k, e.i)), M.metal, 0, 0); } }
      tagWall(e, [], 2, 0.07, CONCRETE[0]);
    }
    main.poly(p, top, rgb('#6a6660'), M.bitumen);
  }

  function hall() {
    const ind = b.kind === 'industrial', retail = b.kind === 'retail', wall = ind ? pick([...CONCRETE, rgb('#8fa0a8'), rgb('#a88a70')], r(1)) : retail ? pick(NEWB, r(1)) : pick(PLASTER, r(1));
    const mat = ind ? (r(2) < 0.35 ? M.metal : r(2) < 0.7 ? M.panel : M.brick) : retail ? M.smooth : M.plaster;
    for (const e of edges) {
      const { f, l } = e; main.wall(f, 0, l, 0, top, 0, wall, mat, 0, 0);
      const shops = shopfronts(e, 0, y0 + fh), n = Math.floor(l / 3.4);
      for (let k = 0; k < n; k++) for (let fl = 0; fl < b.lv; fl++) {
        const u = (k + 0.5) * (l / n), y = y0 + fl * fh; if (nb(f, u) > y + 1 || (fl === 0 && shops.some(([a, c]) => u + 1.6 > a && u - 1.6 < c))) continue;
        if (ind && fl === 0 && r(3, k, e.i) < 0.16) { main.wall(f, u - 1.5, u + 1.5, 0.05, 3.3, 0.05, pick(DOORS, r(4, k)), M.metal, 0, 0); continue; }
        if (!ind || r(7, e.i) < 0.7) main.wall(f, u - 1.05, u + 1.05, y + (ind ? 2 : 1), y + (ind ? 3.4 : 2.8), 0.05, ind || r(8) < 0.4 ? rgb('#6a6c68') : WHITE, M.window, r(9, e.i * 100 + k, fl));
      }
      tagWall(e, shops, ind ? 1.95 : 1.0, 0.08, wall);
    }
    if (retail) { const band = pick([rgb('#8a3a2e'), rgb('#3a5f78'), rgb('#4a6a4a'), rgb('#b8863a'), rgb('#6a625a')], r(13)); for (const e of edges) { main.fbox(e.f, 0, e.l, top - 0.55, top + 0.12, 0, 0.16, band, M.smooth, 0, shade(band, 0.8), false); if ((def.shops ?? []).some((q) => q[0] === e.i)) main.fbox(e.f, 0, e.l, top - 0.62, top - 0.55, 0, 0.9, rgb('#c9c5bb'), 0, 0, GREY, false); } }
    roofStuff(ind ? rgb('#7d7a74') : rgb('#86827a'));
  }

  function church() {
    const wall = rgb('#efe6d2'), c = centroid(p);
    for (const e of edges) { main.wall(e.f, 0, e.l, 0, top * 0.75, 0, wall, M.smooth, 0, 0); if (e.l > 3) main.wall(e.f, e.l / 2 - 0.5, e.l / 2 + 0.5, 2.5, 5.5, 0.05, WOOD, M.window, 0.3); }
    main.poly(p, top * 0.75, TILE, M.tiles);
    const ring = (rad: number): P[] => Array.from({ length: 12 }, (_, i): P => [c[0] + Math.cos((i / 12) * 6.283) * rad, c[1] + Math.sin((i / 12) * 6.283) * rad]);
    prism(main, ring(3), top * 0.75, top * 0.75 + 4, wall, M.smooth);
    for (let k = 0; k < 5; k++) { const a = k / 5, z = (k + 1) / 5, R = (t: number) => ring(3.3 * Math.sqrt(Math.max(0.001, 1 - t * t))), A = R(a), B = R(z); A.forEach((q, i) => { const j = (i + 1) % 12, y = top * 0.75 + 4; main.quad([A[j][0], y + a * 3.2, A[j][1]], [q[0], y + a * 3.2, q[1]], [B[i][0], y + z * 3.2, B[i][1]], [B[j][0], y + z * 3.2, B[j][1]], rgb('#c9a23a')); }); }
    main.box(c[0], top * 0.75 + 7.2, c[1], 0.12, 1.8, 0.12, rgb('#d9b64a')); main.box(c[0], top * 0.75 + 8.2, c[1], 0.9, 0.12, 0.12, rgb('#d9b64a'));
  }
}

function construction(main: Builder, detail: Builder, def: BuildingDef, b: BState, edges: Edge[], r: (n: number, a?: number, c?: number) => number) {
  main.dirt = detail.dirt = 0.25;
  // Hoarding around the plot.
  for (const e of edges) if (e.l > 1) { detail.fbox(e.f, 0, e.l, 0, 2, 0.9, 0.98, r(30) < 0.5 ? rgb('#7f95a3') : rgb('#a8a294'), M.metal); if (e.l > 5 && r(31, e.i) < 0.6) { const c = cells.siteboard[0]; detail.quad(e.f.at(e.l / 2 + 1.4, 0.4, 1.02), e.f.at(e.l / 2 - 1.4, 0.4, 1.02), e.f.at(e.l / 2 - 1.4, 1.8, 1.02), e.f.at(e.l / 2 + 1.4, 1.8, 1.02), WHITE, M.sign, [c[0], c[1], c[2], c[3]]); } }
  main.poly(def.p, 0.06, rgb('#7a6248'));
  const c = centroid(def.p);
  if (b.build < 0.06) { for (let k = 0; k < 9; k++) main.box(c[0] + (r(32, k) - 0.5) * 7, 0, c[1] + (r(33, k) - 0.5) * 7, 1 + r(34, k) * 2, 0.4 + r(35, k), 1 + r(36, k) * 1.6, b.build < 0 ? BRICK : rgb('#6b553e'), b.build < 0 ? M.brick : 0, r(37, k) * 3); return; }
  const fh = FLOOR.newb, frame = clamp(b.build / 0.55), floors = Math.max(0, Math.floor(frame * b.lv)), wallsUp = Math.floor(clamp((b.build - 0.35) / 0.5) * b.lv), grey = rgb('#a5a39e');
  for (let k = 0; k <= floors; k++) { const y = 0.15 + k * fh; main.poly(def.p, y + 0.2, grey); main.poly(def.p, y, shade(grey, 0.75), 0, false); for (const e of edges) main.wall(e.f, 0, e.l, y, y + 0.2, 0, grey); }
  // The top deck is where the work is: formwork, column starters, material, and a crane on big sites.
  const size = Math.abs(area(def.p)), deck = 0.36 + floors * fh, xs = def.p.map((q) => q[0]), zs = def.p.map((q) => q[1]), e0 = edges.reduce((m, e) => (e.l > m.l ? e : m)), rot = Math.atan2(-e0.f.tz, e0.f.tx), inP = (x: number, z: number) => { let o = false; for (let i = 0, j = def.p.length - 1; i < def.p.length; j = i++) { const [ax, az] = def.p[i], [bx, bz] = def.p[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) o = !o; } return o; };
  const R = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2, mx = (Math.max(...xs) + Math.min(...xs)) / 2, mz = (Math.max(...zs) + Math.min(...zs)) / 2, st = size > 4000 ? 7.5 : 5, N = Math.floor(R / st);
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
    const u = i * st, v = j * st, c0 = Math.cos(rot), s0 = Math.sin(rot), x = mx + u * c0 + v * s0, z = mz - u * s0 + v * c0, q = r(50, i + 60, j + 60), far = (a: number) => [[a, a], [-a, a], [a, -a], [-a, -a]].every(([m, n]) => inP(x + m, z + n)); if (!far(1.2)) continue;
    if (frame < 1) { main.box(x, deck, z, 0.45, 0.5 + r(51, i, j) * 0.5, 0.45, shade(grey, 0.9), 0, rot); for (const [a, d] of [[0.15, 0.15], [-0.15, 0.15], [0.15, -0.15], [-0.15, -0.15]]) detail.box(x + a, deck, z + d, 0.04, 1.7, 0.04, RUST); }
    if (!far(st * 0.72)) continue; const X = x + st / 2 * (c0 + s0), Z = z + st / 2 * (c0 - s0); if (!inP(X, Z)) continue;
    if (r(52, Math.floor(i / 3), Math.floor(j / 2)) < 0.4) main.box(X, deck - 0.01, Z, st * 0.97, 0.08, st * 0.97, shade(rgb('#a98a5c'), 0.8 + q * 0.35), M.boards, rot);
    else if (q < 0.12) for (let k = 0; k < 5; k++) main.box(X, deck + k * 0.14, Z, 3, 0.1, 1.2, shade(rgb('#a98a5c'), 0.8 + r(53, i, k) * 0.3), M.boards, rot + 0.1);
    else if (q < 0.22) main.box(X, deck, Z, 1.2, 1, 1, rgb('#b8674a'), M.brick, rot); else if (q < 0.3) for (let k = 0; k < 7; k++) detail.box(X + k * 0.12, deck + 0.05, Z, 0.05, 0.05, 5, RUST, 0, rot); else if (q < 0.33) main.box(X, deck, Z, 4.5, 2.4, 2.2, rgb('#c9a23a'), M.metal, rot);
  }
  if (size > 700 && b.build < 0.95) {
    const cx = e0.f.at(e0.l * 0.4, 0, 2.6), Y = b.lv * fh + 14, yel = rgb('#d8a62a'), a = r(54) * 6.28, dx = Math.cos(a), dz = Math.sin(a), J = size > 4000 ? 46 : 30, P = (t: number, y: number): V3 => [cx[0] + dx * t, y, cx[2] + dz * t];
    main.box(cx[0], 0, cx[2], 3, 0.8, 3, grey); for (const [m, n] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) main.box(cx[0] + m, 0.8, cx[2] + n, 0.16, Y, 0.16, yel);
    for (let y = 1; y < Y - 1; y += 1.6) for (const [m, n, o, w] of [[-0.7, 0.7, 0.7, 0.7], [0.7, -0.7, 0.7, 0.7], [-0.7, -0.7, 0.7, -0.7], [-0.7, -0.7, -0.7, 0.7]]) detail.rod([cx[0] + m, y, cx[2] + n], [cx[0] + o, y + 1.6, cx[2] + w], 0.05, 0.05, yel, 4);
    for (const o of [-0.55, 0.55]) main.rod([cx[0] - dx * 13 - dz * o, Y, cx[2] - dz * 13 + dx * o], [cx[0] + dx * J - dz * o, Y, cx[2] + dz * J + dx * o], 0.1, 0.1, yel, 4); main.rod(P(0, Y + 1.3), P(J, Y + 1.1), 0.1, 0.1, yel, 4);
    for (let t = 0; t < J; t += 1.6) for (const o of [-0.55, 0.55]) detail.rod([cx[0] + dx * t - dz * o, Y, cx[2] + dz * t + dx * o], P(t + 0.8, Y + 1.25), 0.05, 0.05, yel, 4);
    main.box(cx[0], Y - 1, cx[2], 1.3, 6, 1.3, yel, 0, -a); detail.rod(P(0, Y + 5), P(J * 0.7, Y + 1.2), 0.05, 0.05, GREY, 4); detail.rod(P(0, Y + 5), P(-12, Y), 0.05, 0.05, GREY, 4); const w = P(-11.5, Y - 1.8); main.box(w[0], w[1], w[2], 2.6, 2, 1.3, grey, 0, -a); const cab = P(1.4, Y - 2.1); main.box(cab[0] - dz, cab[1], cab[2] + dx, 1.5, 1.9, 1.2, WHITE, 0, -a); const hk = P(J * 0.6, 0); detail.rod([hk[0], Y, hk[2]], [hk[0], Y - 9, hk[2]], 0.04, 0.04, GREY, 4); main.box(hk[0], Y - 9.7, hk[2], 0.4, 0.7, 0.4, yel);
  }
  for (const e of edges) {
    const n = Math.max(1, Math.round(e.l / 4));
    for (let k = 0; k < n; k++) { main.fbox(e.f, (k / n) * e.l + 0.1, (k / n) * e.l + 0.45, 0, floors * fh + (frame < 1 ? 1.1 : 0), -0.45, -0.1, grey); }
    for (let k = 0; k < wallsUp; k++) { const y = 0.35 + k * fh, m = Math.max(1, Math.floor(e.l / 3.5)); main.wall(e.f, 0, e.l, y, y + fh - 0.2, -0.03, r(38) < 0.6 ? rgb('#b8674a') : rgb('#d2d0c8'), M.brick, 0, 0); for (let q = 0; q < m; q++) { const u = (q + 0.5) * (e.l / m); main.wall(e.f, u - 0.9, u + 0.9, y + 0.5, y + 2.2, 0.0, b.build > 0.8 ? DARK : rgb('#161514'), b.build > 0.8 ? M.window : 0, 0.95); } }
    if (frame < 1) for (let k = 0; k < e.l / 0.5; k++) detail.fbox(e.f, k * 0.5, k * 0.5 + 0.03, 0.2 + floors * fh, 1 + floors * fh + r(39, k) * 0.4, -0.3, -0.27, RUST);
  }
}
