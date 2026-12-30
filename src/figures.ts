// People and dogs. Bodies are smooth skins whose joints bend in the vertex shader, so sleeves stay on shoulders and trousers on hips.
import * as THREE from 'three';
import { Builder, rgb, shade, type V3 } from './builder.ts';
import { shell } from './vehicles.ts';
import { U } from './material.ts';

/** Joint heights of a 1.76 m adult, and the hip swing the walk cycle is built on. */
const HIP = 0.92, KNEE = 0.5, SHOULDER = 1.4, ELBOW = 1.13, SWING = 0.37;
/** Radians of walk cycle per metre walked: feet that touch the ground stay where they are. */
export const STEP = Math.PI / (2 * HIP * Math.sin(SWING)), DOG_LEG = 0.42, DOG_STEP = Math.PI / (2 * DOG_LEG * Math.sin(SWING));

// aInfo: [colour class, limb (0 none, 1/2 legs, 3/4 arms), hip or shoulder weight, knee or elbow weight]; aUv: [foot weight, joint height].
// aWalk: [phase, how much of a full stride 0..1, skin tint, leg length].
const HEAD = `attribute vec4 aInfo,aWalk; attribute vec2 aUv;
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(p.x*c-p.y*s,p.x*s+p.y*c);}`;
const POSE = `float limb=aInfo.y, go=aWalk.y, isLeg=step(.5,limb)*step(limb,2.5), isArm=step(2.5,limb), sw=(limb<1.5||limb>3.5)?1.:-1.;
float ph=aWalk.x, hipA=sin(ph)*sw*go*(isLeg*${SWING}+isArm*.4)+isArm*.03, kneeA=isLeg*-(max(0.,cos(ph)*sw)*.9+.07)*go+isArm*(.14+.1*go+.12*sin(ph)*sw*go);
float wH=hipA*aInfo.z/255., wK=kneeA*aInfo.w/255., wF=-(hipA+kneeA)*.8*aUv.x;`;
const BEND = `if(limb>.5){ vec2 p=transformed.xy; float kn=isLeg>.5?${KNEE}:${ELBOW}; p=turn(p-vec2(0.,.085),wF)+vec2(0.,.085); p=turn(p-vec2(0.,kn),wK)+vec2(0.,kn); p=turn(p-vec2(0.,aUv.y),wH)+vec2(0.,aUv.y); transformed.xy=p; }
transformed.y-=aWalk.w*(1.-cos(${SWING}*sin(ph)*go))*.9;`;
export function figureMaterials(): { mat: THREE.Material; depth: THREE.Material } {
  const mat = new THREE.MeshLambertMaterial(), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aCol; attribute vec3 aTop,aLeg,aHair; varying vec3 vC,vW3;\n${HEAD}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${POSE}\nif(limb>.5) objectNormal.xy=turn(objectNormal.xy,wH+wK+wF);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}
float part=aInfo.x; vC=pow(part<.5?aCol.rgb:part<6.5&&part>5.5?aTop:part>6.5&&part<7.5?aLeg:part>7.5&&part<8.5?aHair:part>8.5?aCol.rgb*aWalk.z:aCol.rgb,vec3(2.2)); vW3=(instanceMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC,vW3; uniform sampler2D uLamps; uniform float uNight;').replace('#include <color_fragment>', 'diffuseColor.rgb=vC; totalEmissiveRadiance+=vC*texture2D(uLamps,vW3.xz/1024.+.5).rgb*vec3(1.,.66,.32)*uNight*2.;');
  };
  depth.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${POSE}\n${BEND}`); };
  return { mat, depth };
}

type Hair = 'short' | 'long' | 'bob' | 'bun' | 'bald' | 'cap' | 'beanie' | 'scarf';
export interface Look { hair?: Hair; female?: boolean; coat?: boolean; skirt?: boolean; hood?: boolean; belly?: number; slim?: number; stoop?: number; kid?: boolean; stripes?: boolean; open?: boolean; beard?: boolean; tache?: boolean; bag?: 'back' | 'plastic' | 'shoulder' | 'trolley'; cane?: boolean; sneakers?: boolean }
const TOP = 6, LEGS = 7, HAIR = 8, SKIN = 9, X: V3 = [0, 0, 0], SK = rgb('#dcab8c'), LIP = rgb('#b36a5c');
/** [height, front radius, back radius, half width, x, z] */
type Row = [number, number, number, number, number?, number?];
type Cls = [V3, number];
interface Tag { limb?: number; at?: number; hip?: (y: number) => number; knee?: (y: number) => number; foot?: number }

class Figure {
  b = new Builder(); far: boolean;
  constructor(far: boolean) { this.far = far; }
  tag(n: number, t: Tag) { const b = this.b; for (let i = n; i < b.n; i++) { const y = b.pos[i * 3 + 1]; b.info[i * 4 + 1] = t.limb ?? 0; b.info[i * 4 + 2] = (t.hip?.(y) ?? (t.limb ? 1 : 0)) * 255; b.info[i * 4 + 3] = (t.knee?.(y) ?? 0) * 255; b.uv[i * 2] = t.foot ?? 0; b.uv[i * 2 + 1] = t.at ?? 0; } }
  /** Stack of rounded outlines from bottom to top. */
  skin(rows: Row[], cls: Cls | ((row: number, front: number, y: number) => Cls | null), t: Tag = {}, sides = 12, p = 2.25, bend?: (v: V3, a: number) => V3) {
    const s = this.b.n, n = this.far ? Math.max(5, Math.round(sides * 0.5)) : sides, r = this.far && rows.length > 6 ? rows.filter((_, i) => i % 2 === 0 || i === rows.length - 1) : [...rows], pw = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / p);
    const g = r.map(([y, f, k, w, cx = 0, cz = 0]) => Array.from({ length: n }, (_, i): V3 => { const a = (i / n) * Math.PI * 2, c = pw(Math.cos(a)), q = pw(-Math.sin(a)), v: V3 = [cx + c * (c > 0 ? f : k), y, cz + q * w]; return bend ? bend(v, a) : v; })), e = r[r.length - 1]; g.push(g[0].map((): V3 => [e[4] ?? 0, e[0], e[5] ?? 0])); r.push(e); // closed on top
    shell(this.b, g, (i, j) => (typeof cls === 'function' ? cls(i, Math.cos(((j + 0.5) / n) * Math.PI * 2), (r[i][0] + r[i + 1][0]) / 2) : cls), true); this.tag(s, t);
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, col: V3, id = 0, t: Tag = {}) { const s = this.b.n; this.b.box(x, y, z, sx, sy, sz, col, id); this.tag(s, t); }
}
const ramp = (a: number, b: number) => (y: number) => Math.max(0, Math.min(1, (y - a) / (b - a)));

export function person(o: Look, far = false): THREE.BufferGeometry {
  const f = new Figure(far), fem = !!o.female, sl = o.slim ?? 1, be = o.belly ?? 0, st = o.stoop ?? 0, sh = sl * (fem ? 0.89 : 1), ID = (id: number): Cls => [X, id];
  const thigh = ramp(0.98, 0.8), shin = ramp(0.55, 0.45), upper = ramp(1.47, 1.4), fore = ramp(1.18, 1.08), bare = !!o.skirt, shoe = o.sneakers ? rgb('#e4e2dc') : rgb('#2b2522');
  for (const e of [1, -1]) {
    // ---- leg and shoe ----
    const cz = e * 0.088 * (fem ? 0.98 : 1), leg: Tag = { limb: e > 0 ? 1 : 2, at: HIP, hip: thigh, knee: shin }, k = bare ? 0.78 : 1, q = sl;
    f.skin([[0.07, 0.05 * k, 0.05 * k, 0.048 * k, -0.004], [0.12, 0.051 * k, 0.051 * k, 0.049 * k, -0.004], [0.24, 0.052 * k, 0.062 * k, 0.052 * k, -0.004], [0.35, 0.056 * k, 0.07 * k, 0.057 * k], [0.45, 0.058 * k, 0.057 * k, 0.055 * k], [0.5, 0.062 * k, 0.055 * k, 0.057 * k, 0.003], [0.55, 0.066 * k, 0.06 * k, 0.06 * k, 0.003], [0.67, 0.076 * q, 0.074 * q, 0.07 * q], [0.8, 0.086 * q, 0.092 * q, 0.083 * q], [0.89, 0.092 * q, 0.104 * q, 0.086 * q], [0.97, 0.085 * q, 0.09 * q, 0.07 * q]].map((r) => [r[0], r[1], r[2], r[3], r[4] ?? 0, cz] as Row), bare ? [rgb('#8d7263'), SKIN] : ID(LEGS), leg, 10);
    if (o.stripes && !far) for (const [y0, y1, r0, r1] of [[0.1, 0.35, 0.051, 0.058], [0.35, 0.5, 0.058, 0.058], [0.5, 0.86, 0.058, 0.086]]) { const s = f.b.n, z0 = cz + e * (r0 * 1.0 + 0.002), z1 = cz + e * (r1 * q + 0.002), A: V3 = [-0.012 * e, y0, z0], B: V3 = [0.012 * e, y0, z0]; f.b.quad(A, B, [0.012 * e, y1, z1], [-0.012 * e, y1, z1], rgb('#eceae4')); f.tag(s, leg); }
    f.skin([[0, 0.155, 0.075, 0.041], [0.02, 0.16, 0.078, 0.045], [0.026, 0.156, 0.076, 0.044], [0.052, 0.135, 0.074, 0.043], [0.078, 0.082, 0.066, 0.041], [0.112, 0.046, 0.054, 0.038]].map((r) => [r[0], r[1], r[2], r[3], 0.012, cz + e * 0.006] as Row), (i) => (i === 0 ? [o.sneakers ? rgb('#f4f2ec') : rgb('#171412'), 0] : [shoe, 0]), { limb: e > 0 ? 1 : 2, at: HIP, knee: () => 1, foot: 1 }, 12, 2.5);
    const carry = (o.bag === 'plastic' && e > 0) || (o.cane && e < 0) || (o.bag === 'trolley' && e < 0) ? 0.25 : 1; // a loaded arm hardly swings
    // ---- arm: the sleeve starts as the round of the shoulder ----
    const z = (y: number) => e * (0.178 * sh + be * 0.07 + 0.046 * ramp(1.42, 1.1)(y)), arm: Tag = { limb: e > 0 ? 3 : 4, at: SHOULDER, hip: (y) => upper(y) * carry, knee: (y) => fore(y) * carry }, hand: Tag = { ...arm, hip: () => carry, knee: () => carry }, w = 0.94 * (fem ? 0.9 : 1) * (0.5 + 0.5 * sl);
    f.skin([[0.875, 0.034, 0.034, 0.033], [0.89, 0.038, 0.038, 0.036], [0.98, 0.041, 0.041, 0.038], [1.08, 0.046, 0.046, 0.042], [1.13, 0.047, 0.05, 0.044], [1.18, 0.05, 0.051, 0.046], [1.27, 0.055, 0.056, 0.05], [1.34, 0.061, 0.063, 0.056], [1.395, 0.064, 0.067, 0.06], [1.436, 0.053, 0.058, 0.05], [1.462, 0.03, 0.036, 0.03], [1.468, 0.008, 0.01, 0.008]].map(([y, a, c, d]) => [y, a * w, c * w, d * w, st * ramp(0.9, 1.4)(y), z(y) - (y > 1.44 ? e * (y - 1.44) * 0.5 : 0)] as Row), ID(TOP), arm, 9);
    const hz = z(0.8); f.skin([[0.698, 0.012, 0.012, 0.007, 0.024], [0.715, 0.022, 0.02, 0.012, 0.018], [0.755, 0.034, 0.03, 0.015, 0.008], [0.8, 0.038, 0.034, 0.017, 0.002], [0.84, 0.03, 0.028, 0.019], [0.885, 0.024, 0.025, 0.021]].map((r) => [r[0], r[1], r[2], r[3], r[4] ?? 0, hz] as Row), [SK, SKIN], hand, 8); if (!far) f.skin([[0.752, 0.007, 0.007, 0.007, 0.052], [0.775, 0.011, 0.011, 0.01, 0.048], [0.825, 0.012, 0.014, 0.012, 0.028]].map((r) => [r[0], r[1], r[2], r[3], r[4], hz - e * 0.01] as Row), [SK, SKIN], hand, 5);
    if (o.bag === 'plastic' && e > 0) { f.skin([[0.36, 0.1, 0.09, 0.03], [0.375, 0.13, 0.125, 0.055], [0.47, 0.135, 0.14, 0.062], [0.57, 0.12, 0.125, 0.04], [0.605, 0.1, 0.1, 0.018], [0.61, 0.045, 0.045, 0.012], [0.74, 0.022, 0.022, 0.008]].map((r) => [r[0], r[1], r[2], r[3], 0.01, hz] as Row), [rgb('#e9e7df'), 0], hand, 10, 3); f.box(0.01, 0.43, hz + 0.066, 0.12, 0.08, 0.004, rgb('#c23a34'), 0, hand); }
    if (o.cane && e < 0) f.box(0.02, 0.0, hz, 0.02, 0.8, 0.02, rgb('#6b4a2c'), 0, hand);
  }
  // ---- hips and torso ----
  if (!o.skirt) f.skin([[0.8, 0.07, 0.08, 0.1], [0.85, 0.108, 0.122, 0.155], [0.94, 0.11 + be * 0.12, 0.122, (fem ? 0.165 : 0.155) * (0.5 + 0.5 * sl)], [1.03, 0.1 + be * 0.2, 0.1, 0.14]], ID(LEGS), {}, 14);
  const hem: Row[] = o.coat ? [[0.5, 0.17, 0.165, 0.195], [0.515, 0.176, 0.17, 0.2], [0.68, 0.158, 0.156, 0.19], [0.84, 0.138, 0.142, 0.18]] : [[0.845, 0.115, 0.125, 0.16], [0.855, 0.128, 0.136, 0.174]];
  const c = (y: number) => st * ramp(0.95, 1.45)(y), ch = fem ? 0.02 : 0, wa = fem ? 0.9 : 1, torso: Row[] = [...hem.map((r): Row => [r[0], r[1] + be * 0.22, r[2], r[3] * (fem ? 1 : 0.98) + be * 0.05]), [0.92, 0.13 + be * 0.33, 0.136, 0.172 + be * 0.07], [1.03, 0.122 * wa + be * 0.38, 0.118, 0.158 * wa * sl + be * 0.1], [1.14, 0.126 + be * 0.28, 0.122, 0.166 * wa * sl + be * 0.08], [1.25, 0.132 + ch + be * 0.12, 0.128, 0.18 * sh], [1.34, 0.124 + ch * 0.8, 0.128, 0.192 * sh], [1.4, 0.107, 0.122, 0.2 * sh], [1.436, 0.09, 0.11, 0.195 * sh], [1.459, 0.076, 0.096, 0.172 * sh], [1.478, 0.068, 0.085, 0.128 * sh], [1.497, 0.064, 0.077, 0.084], [1.525, 0.064, 0.074, 0.071], [1.527, 0.055, 0.064, 0.062], [1.505, 0.044, 0.05, 0.05]].map((r): Row => [r[0], r[1], r[2], r[3], c(r[0])]);
  /** Long hems follow the leg on their side, so knees never poke through. */
  const cloth = (n: number, y0: number) => { const b = f.b; for (let i = n; i < b.n; i++) { const y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2]; if (y > 0.93) continue; b.info[i * 4 + 1] = z >= 0 ? 1 : 2; b.info[i * 4 + 2] = Math.min(1, Math.abs(z) / 0.12) * ramp(0.93, y0)(y) * 200; b.info[i * 4 + 3] = 0; b.uv[i * 2 + 1] = HIP; } };
  const s0 = f.b.n; f.skin(torso, ID(TOP), {}, 18, 2.4); if (o.coat) cloth(s0, 0.55);
  if (o.skirt) { const s1 = f.b.n; f.skin([[0.46, 0.15, 0.15, 0.175], [0.475, 0.158, 0.158, 0.183], [0.65, 0.14, 0.148, 0.175], [0.82, 0.126, 0.138, 0.17], [0.95, 0.112, 0.12, 0.15]], ID(LEGS), {}, 16); cloth(s1, 0.5); }
  if (!far) { // front edge, pockets, shirt collar
    const front = (y: number) => { let i = 0; while (i + 2 < torso.length && torso[i + 1][0] < y) i++; const a = torso[i], b = torso[i + 1], t = (y - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * t + c(y); }, strip = (w: number, y0: number, y1: number, col: V3, out: number, id = 0) => { const n = 8, g = Array.from({ length: n + 1 }, (_, i) => { const y = y0 + ((y1 - y0) * i) / n; return [w, -w].map((z): V3 => [front(y) + out, y, z]); }), s = f.b.n; shell(f.b, g, () => [col, id]); f.tag(s, {}); if (o.coat) for (let i = s; i < f.b.n; i++) f.b.info[i * 4 + 1] = 0; };
    if (o.open) strip(0.036, 0.87, 1.488, rgb(fem ? '#d9cfc2' : '#c9cdd0'), 0.003); strip(0.0045, o.coat ? 0.53 : 0.87, 1.46, rgb('#cfcac0'), 0.005);
    if (!o.coat) for (const e of [1, -1]) f.box(0.112 + be * 0.33, 0.93, e * 0.1, 0.02, 0.012, 0.075, X, HAIR);
  }
  // ---- neck and head ----
  const hx = c(1.6) + 0.012, H = (r: Row[]): Row[] => r.map((q) => [q[0], q[1], q[2], q[3], (q[4] ?? 0) + hx]);
  f.skin([[1.46, 0.05, 0.056, 0.055, c(1.46)], [1.5, 0.045, 0.052, 0.049, c(1.5)], [1.56, 0.045, 0.055, 0.049, hx - 0.012]], [shade(SK, 0.93), SKIN], {}, 10); const hs = f.b.n;
  const skull: Row[] = [[1.512, 0.058, -0.02, 0.022, 0.008], [1.522, 0.078, 0.02, 0.041], [1.545, 0.087, 0.05, 0.056], [1.575, 0.09, 0.073, 0.0655], [1.605, 0.0905, 0.086, 0.071], [1.635, 0.087, 0.092, 0.0735], [1.662, 0.0935, 0.095, 0.0745], [1.69, 0.0912, 0.095, 0.0737], [1.712, 0.0845, 0.0905, 0.07], [1.733, 0.073, 0.081, 0.062], [1.751, 0.05, 0.058, 0.043], [1.761, 0.012, 0.016, 0.01]];
  f.skin(H(skull), [SK, SKIN], {}, 16, 2.2); const face = hx + 0.09;
  if (!far) {
    const b = f.b, s = b.n, nose: V3[] = [[face + 0.001, 1.652, 0.0], [face + 0.026, 1.603, 0], [face - 0.002, 1.59, 0], [face - 0.006, 1.6, 0.017], [face - 0.006, 1.6, -0.017]], N = (q: V3, y = 0.1): V3 => { const l = Math.hypot(0.9, y, q[2] * 34); return [0.9 / l, y / l, (q[2] * 34) / l]; };
    for (const [i, j, k] of [[0, 1, 4], [0, 3, 1], [3, 2, 1], [1, 2, 4]]) { const v = [i, j, k].map((q) => b.vert(nose[q], k === 1 && j === 2 ? [0.4, -0.9, 0] : N(nose[q]), shade(SK, 0.98), 0, 0, SKIN, 0)); b.idx.push(v[0], v[2], v[1], v[0], v[1], v[2]); } f.tag(s, {});
    const lay = (y0: number, y1: number, z0: number, z1: number, col: V3, id = 0, out = 0.0025) => { const at = (y: number, z: number): V3 => { let i = 0; while (i + 2 < skull.length && skull[i + 1][0] < y) i++; const p = skull[i], q = skull[i + 1], t = (y - p[0]) / (q[0] - p[0]), fr = p[1] + (q[1] - p[1]) * t, w = p[3] + (q[3] - p[3]) * t; return [hx + fr * Math.sqrt(Math.max(0, 1 - (z / w) ** 2)) ** 0.92 + out, y, z]; }, m = (z0 + z1) / 2, s2 = b.n; shell(b, [[at(y0, z1), at(y0, m), at(y0, z0)], [at(y1, z1), at(y1, m), at(y1, z0)]], () => [col, id]); f.tag(s2, {}); };
    for (const e of [1, -1]) { const z = (a: number, c2: number): [number, number] => (e > 0 ? [a, c2] : [-c2, -a]); lay(1.6305, 1.6435, ...z(0.0195, 0.044), rgb('#e9e2da'), 0, 0.002); lay(1.6305, 1.644, ...z(0.0255, 0.038), rgb('#2c2019'), 0, 0.003); lay(1.643, 1.6465, ...z(0.018, 0.046), rgb('#3a2a22'), 0, 0.0035); lay(1.662, 1.6675, ...z(0.016, 0.049), rgb('#5a4436'), 0, 0.004);
      f.skin([[1.592, 0.01, 0.01, 0.005], [1.605, 0.014, 0.014, 0.009], [1.635, 0.017, 0.02, 0.01], [1.652, 0.012, 0.014, 0.006]].map((r) => [r[0], r[1], r[2], r[3], hx - 0.008, e * 0.0755] as Row), [shade(SK, 0.94), SKIN], {}, 6); }
    lay(1.5615, 1.5715, -0.023, 0.023, fem ? rgb('#b04f4c') : LIP); lay(1.566, 1.5675, -0.024, 0.024, rgb('#7d4038'), 0, 0.0035); if (o.tache) lay(1.574, 1.587, -0.03, 0.03, X, HAIR, 0.006);
  }
  // ---- hair and hats: a second skin over the skull that leaves the face free ----
  const over = (g: number, from: number, to = 2): Row[] => H(skull.filter((r) => r[0] >= from && r[0] <= to).map((r) => [r[0] + (r[0] > 1.72 ? g * 0.9 : 0), r[1] + g, r[2] + g * 1.15, r[3] + g, r[4]])), col = ID(HAIR), kind = o.hair ?? 'short';
  const wrap = (g: number, from: number, line: number, side: number) => f.skin(over(g, from), (_, fr, y) => (y < (fr > 0.8 ? line : fr > 0.5 ? line - 0.018 : line - 0.04) && fr > side ? null : col), {}, 20, 2.2);
  const tail = (rows: Row[]) => f.skin(H(rows), (_, fr, y) => (y > 1.5 && fr > 0.12 ? null : col), {}, 16, 2.3);
  if (kind === 'short' || kind === 'bun') { wrap(0.012, 1.575, 1.715, 0.12); if (kind === 'bun') f.skin(H([[1.66, 0.01, 0.01, 0.01, -0.125], [1.672, 0.034, 0.034, 0.034, -0.125], [1.7, 0.045, 0.045, 0.045, -0.128], [1.728, 0.034, 0.034, 0.034, -0.125], [1.74, 0.008, 0.008, 0.008, -0.125]]), col, {}, 8); }
  if (kind === 'long') { wrap(0.015, 1.635, 1.712, 0.2); tail([[1.33, 0.0, 0.03, 0.05, -0.115], [1.35, 0.02, 0.045, 0.085, -0.105], [1.46, 0.045, 0.05, 0.096, -0.07], [1.53, 0.06, 0.075, 0.094, -0.036], [1.6, 0.08, 0.1, 0.09, -0.006], [1.65, 0.1, 0.108, 0.0895, 0]]); }
  if (kind === 'bob') { wrap(0.018, 1.635, 1.708, 0.25); tail([[1.5, 0.05, 0.08, 0.085, -0.012], [1.512, 0.07, 0.1, 0.098, -0.008], [1.58, 0.085, 0.108, 0.097, -0.002], [1.65, 0.1, 0.112, 0.0925, 0]]); }
  if (kind === 'bald') f.skin(over(0.006, 1.575, 1.7), (_, fr) => (fr > 0.05 ? null : col), {}, 16, 2.2);
  if (kind === 'cap' || kind === 'beanie') { const G = rgb(kind === 'cap' ? '#4b4a43' : '#39424f'), y = kind === 'cap' ? 1.682 : 1.66; f.skin(over(0.008, 1.575, 1.7), (_, fr) => (fr > 0.05 ? null : col), {}, 16, 2.2); f.skin(H([[y, 0.104, 0.108, 0.086], [y + 0.004, 0.109, 0.112, 0.091], [y + 0.04, 0.109, 0.112, 0.091], [y + 0.046, 0.105, 0.108, 0.087], [1.75, 0.092, 0.1, 0.078], [1.782, 0.055, 0.065, 0.048], [1.79, 0.01, 0.01, 0.01]]), [G, 0], {}, 16); if (kind === 'cap') f.skin(H([[y, 0.1, 0.02, 0.066, 0.075], [y + 0.006, 0.104, 0.02, 0.07, 0.075], [y + 0.012, 0.09, 0.02, 0.062, 0.075], [y + 0.02, 0.03, 0.01, 0.03, 0.075]]), [shade(G, 0.85), 0], {}, 12); }
  if (kind === 'scarf') { f.skin(H([[1.455, 0.085, 0.09, 0.105, -0.015], [1.49, 0.075, 0.095, 0.09, -0.012], [1.525, 0.074, 0.095, 0.083, -0.006], [1.56, 0.092, 0.1, 0.082], [1.6, 0.1, 0.106, 0.086], [1.65, 0.106, 0.11, 0.088], [1.7, 0.104, 0.11, 0.087], [1.735, 0.09, 0.1, 0.078], [1.765, 0.055, 0.07, 0.05], [1.776, 0.01, 0.015, 0.01]]), (_, fr, y) => (y > 1.53 && y < 1.71 && fr > 0.5 ? null : col), {}, 18, 2.2); f.skin(H([[1.47, 0.012, 0.01, 0.028, 0.076], [1.5, 0.024, 0.01, 0.022, 0.074], [1.522, 0.014, 0.01, 0.016, 0.074]]), col, {}, 6); }
  if (o.beard) f.skin(H(skull.slice(0, 5).map((r) => [r[0] - 0.006, r[1] + 0.009, r[2] + 0.004, r[3] + 0.007, r[4]])), (_, fr, y) => (fr < -0.1 || (fr > 0.88 && y > 1.553) ? null : col), {}, 16, 2.2);
  const s = o.kid ? 1.24 : 1.06; for (let i = hs; i < f.b.n; i++) { f.b.pos[i * 3] = hx + (f.b.pos[i * 3] - hx) * s; f.b.pos[i * 3 + 1] = 1.51 + (f.b.pos[i * 3 + 1] - 1.51) * s; f.b.pos[i * 3 + 2] *= s; }
  // ---- things people carry ----
  if (o.hood) f.skin([[1.41, 0.02, 0.06, 0.1, -0.09], [1.44, 0.05, 0.075, 0.13, -0.075], [1.5, 0.06, 0.08, 0.125, -0.066], [1.55, 0.05, 0.06, 0.1, -0.066], [1.545, 0.03, 0.04, 0.08, -0.066]].map((r) => [r[0], r[1], r[2], r[3], r[4] + c(1.45)] as Row), ID(TOP), {}, 12);
  if (o.bag === 'back') { const G = rgb('#33506f'); f.skin([[0.98, 0.05, 0.06, 0.11, -0.17], [1.0, 0.07, 0.085, 0.14, -0.175], [1.14, 0.075, 0.105, 0.15, -0.175], [1.32, 0.07, 0.085, 0.142, -0.17], [1.42, 0.05, 0.05, 0.11, -0.155], [1.44, 0.01, 0.01, 0.04, -0.15]], [G, 0], {}, 12, 3); if (!far) { f.skin([[1.0, 0.02, 0.03, 0.1, -0.265], [1.02, 0.03, 0.04, 0.115, -0.265], [1.16, 0.03, 0.035, 0.11, -0.262], [1.18, 0.01, 0.01, 0.08, -0.262]], [shade(G, 0.85), 0], {}, 10, 3); for (const e of [1, -1]) { const g = [[1.06, 0.14, 0.13], [1.2, 0.145, 0.125], [1.34, 0.138, 0.115], [1.43, 0.108, 0.105], [1.474, 0.03, 0.1], [1.46, -0.07, 0.1]].map(([y, x, z]) => [0.02, -0.02].map((d): V3 => [x + c(y), y, e * z * sh + d])), n = f.b.n; shell(f.b, g, () => [shade(G, 0.75), 0]); f.tag(n, {}); } } }
  if (o.bag === 'shoulder') { const G = rgb('#7d4a33'), z = -0.225; f.skin([[0.82, 0.1, 0.1, 0.025], [0.835, 0.125, 0.125, 0.042], [0.95, 0.12, 0.12, 0.045], [1.03, 0.1, 0.1, 0.025], [1.036, 0.08, 0.08, 0.008]].map((r) => [r[0], r[1], r[2], r[3], -0.03, z] as Row), [G, 0], {}, 10, 3.2); if (!far) for (const x of [0.055, -0.115]) f.b.rod([x, 1.02, z], [-0.02 + c(1.47), 1.49, -0.115], 0.008, 0.008, shade(G, 0.8), 4); }
  if (o.bag === 'trolley') { const G = rgb('#8a2f3a'); f.skin([[0.12, 0.11, 0.11, 0.14], [0.14, 0.125, 0.125, 0.155], [0.55, 0.125, 0.125, 0.155], [0.66, 0.1, 0.12, 0.14], [0.68, 0.02, 0.04, 0.06]].map((r) => [r[0], r[1], r[2], r[3], -0.46, -0.24] as Row), [G, 0], {}, 12, 4); f.b.rod([-0.33, 0.15, -0.24], [-0.05, 0.8, -0.24], 0.012, 0.012, rgb('#9da1a4'), 5); if (!far) for (const e of [0.17, -0.17]) f.b.rod([-0.42, 0.085, -0.24 + e], [-0.42, 0.085, -0.225 + e], 0.085, 0.085, rgb('#17191b'), 10, 0, rgb('#6a6e70')); }
  return f.b.geometry();
}

/** Who lives here: look, how many, walking speed, height factor. */
export const PEOPLE: { look: Look; n: number; v: number; tall: number }[] = [
  { look: { open: true }, n: 60, v: 1.35, tall: 1.01 }, { look: { hair: 'long', bag: 'shoulder', female: true, slim: 0.95 }, n: 70, v: 1.3, tall: 0.95 }, { look: { hair: 'scarf', skirt: true, coat: true, bag: 'trolley', stoop: 0.05, female: true, belly: 0.12 }, n: 45, v: 0.72, tall: 0.88 },
  { look: { hair: 'cap', cane: true, coat: true, stoop: 0.05, tache: true }, n: 45, v: 0.75, tall: 0.96 }, { look: { hair: 'short', hood: true, bag: 'back', slim: 0.95, sneakers: true }, n: 65, v: 1.45, tall: 1 }, { look: { hair: 'bald', belly: 0.3, stripes: true, bag: 'plastic', slim: 1.08, sneakers: true, tache: true }, n: 50, v: 1.05, tall: 0.99 },
  { look: { hair: 'bun', skirt: true, female: true, bag: 'plastic', open: true }, n: 50, v: 1.2, tall: 0.94 }, { look: { hair: 'beanie', bag: 'back', slim: 0.92, kid: true, sneakers: true }, n: 40, v: 1.3, tall: 0.72 }, { look: { hair: 'short', beard: true, hood: true, sneakers: true }, n: 40, v: 1.4, tall: 1.02 }, { look: { hair: 'bob', coat: true, female: true, slim: 0.96 }, n: 40, v: 1.25, tall: 0.95 }];

export function dog(far = false): THREE.BufferGeometry {
  const f = new Figure(far), b = f.b, N = rgb('#231c18'), n = far ? 6 : 12;
  // Along the spine: [x, height, vertical radius, half width]
  const tube = (p: number[][]) => { const s = b.n; shell(b, p.map(([x, y, r, w]) => Array.from({ length: n }, (_, i): V3 => { const a = (i / n) * Math.PI * 2; return [x, y + Math.cos(a) * r, -Math.sin(a) * w]; })), () => [X, HAIR], true); f.tag(s, {}); };
  tube([[-0.37, 0.45, 0.01, 0.01], [-0.355, 0.45, 0.06, 0.05], [-0.28, 0.445, 0.098, 0.08], [-0.1, 0.435, 0.092, 0.08], [0.08, 0.425, 0.118, 0.094], [0.22, 0.44, 0.118, 0.092], [0.32, 0.5, 0.09, 0.07], [0.4, 0.58, 0.065, 0.055], [0.42, 0.6, 0.01, 0.01]]);
  tube([[0.32, 0.64, 0.01, 0.01], [0.335, 0.64, 0.05, 0.045], [0.39, 0.645, 0.072, 0.064], [0.45, 0.64, 0.066, 0.058], [0.495, 0.62, 0.044, 0.038], [0.57, 0.61, 0.034, 0.029], [0.615, 0.608, 0.026, 0.023], [0.622, 0.61, 0.005, 0.005]]); tube([[-0.56, 0.7, 0.006, 0.006], [-0.53, 0.66, 0.02, 0.02], [-0.45, 0.56, 0.027, 0.025], [-0.34, 0.49, 0.032, 0.03]]);
  f.box(0.618, 0.608, 0, 0.022, 0.024, 0.03, N); for (const e of [1, -1]) { f.box(0.476, 0.655, e * 0.04, 0.016, 0.014, 0.012, N); f.skin([[0.665, 0.03, 0.03, 0.012], [0.7, 0.026, 0.024, 0.01], [0.755, 0.004, 0.004, 0.003]].map((r) => [r[0], r[1], r[2], r[3], 0.375, e * 0.05] as Row), [X, HAIR], {}, 6); }
  for (const [x, z, l] of [[0.22, 0.062, 1], [0.22, -0.062, 2], [-0.27, 0.06, 2], [-0.27, -0.06, 1]]) f.skin([[0, 0.045, 0.024, 0.024], [0.03, 0.04, 0.024, 0.023], [0.06, 0.022, 0.021, 0.019], [0.2, 0.024, 0.025, 0.02], [0.3, 0.036, 0.042, 0.028], [0.42, 0.055, 0.06, 0.036], [0.48, 0.03, 0.03, 0.02]].map((r) => [r[0], r[1], r[2], r[3], x - (x < 0 && r[0] > 0.1 && r[0] < 0.25 ? 0.03 : 0), z] as Row), [X, HAIR], { limb: l, at: DOG_LEG }, 8);
  return b.geometry();
}

/** Colours and stride for one figure; shared by the crowd and the model viewer. */
export function dress(g: THREE.BufferGeometry, n: number) { const a = (name: string, k: number) => { const t = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); g.setAttribute(name, t); return t; }; return { top: a('aTop', 3), leg: a('aLeg', 3), hair: a('aHair', 3), walk: a('aWalk', 4) }; }

export function sheet(put: (g: THREE.BufferGeometry, x: number, z: number, rot: number, color: undefined, m: THREE.Material) => THREE.InstancedMesh, walking = false) {
  const { mat, depth } = figureMaterials();
  const T = ['#365a7a', '#7a2f35', '#5a4a6a', '#4a4a45', '#4a5a3f', '#24407a', '#b5a58a', '#c25a3a', '#2d3440', '#a58a5f'], L = ['#33425a', '#22283a', '#4a3a4a', '#2b2b2b', '#33425a', '#24407a', '#5a3f3a', '#33425a', '#4a4438', '#22283a'], HR = ['#3a2618', '#6a3f22', '#a83a4a', '#a8a49c', '#1a1614', '#6a625a', '#2a1d15', '#4a3222', '#2a1d15', '#8a5a30', '#b98a52'];
  for (let i = 0; i <= PEOPLE.length; i++) { const isDog = i === PEOPLE.length, g = isDog ? dog() : person(PEOPLE[i].look), d = dress(g, 1), c = (q: string) => rgb(q).map((v) => v / 255); d.top.set(c(T[i] ?? T[0])); d.leg.set(c(L[i] ?? L[0])); d.hair.set(c(HR[i])); d.walk.set([i * 0.8 + 0.6, walking ? 1 : 0, 1, isDog ? DOG_LEG : HIP]); put(g, (i - 5) * 0.78, 0, walking ? 0.12 : [-1.1, -1.9, -1.3, -0.9, 0.9, -1.4, -1.6, -1.2, -1.75, -1.3, -0.4][i], undefined, mat).customDepthMaterial = depth; }
}
