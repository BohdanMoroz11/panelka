// Trees, bushes and weeds: real branches carrying cards of painted leaves, shaded as one soft crown.
import * as THREE from 'three';
import { Builder, mix, rgb, type V3 } from './builder.ts';
import { NOISE, U } from './material.ts';
import { h } from './rng.ts';

const UT = { uLeaf: { value: 1 }, uAutumn: { value: 0 }, uLeaves: { value: null as THREE.Texture | null } };
export const seasonUniforms = UT;

/** Four painted sprays: broad leaves, small leaves, needles, grass. Red is brightness, green is the outline. */
function leafTexture(): THREE.Texture {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 2; const x = c.getContext('2d')!; x.fillStyle = 'rgb(105,0,0)'; x.fillRect(0, 0, S * 2, S * 2); let k = 0; const r = () => h(k++, 911);
  const cell = (i: number, draw: () => void) => { x.save(); x.beginPath(); x.rect((i % 2) * S, Math.floor(i / 2) * S, S, S); x.clip(); x.translate((i % 2) * S + S / 2, Math.floor(i / 2) * S + S / 2); draw(); x.restore(); };
  const leaf = (px: number, py: number, a: number, l: number, w: number, lum: number) => { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = `rgb(${lum},255,0)`; x.beginPath(); x.moveTo(-l * 0.5, 0); x.bezierCurveTo(-l * 0.35, -w, l * 0.15, -w * 0.9, l * 0.5, 0); x.bezierCurveTo(l * 0.15, w * 0.9, -l * 0.35, w, -l * 0.5, 0); x.fill(); x.strokeStyle = `rgb(${lum * 0.82},255,0)`; x.lineWidth = 1.5; x.beginPath(); x.moveTo(-l * 0.45, 0); x.lineTo(l * 0.4, 0); x.stroke(); x.restore(); };
  const spray = (n: number, l: number, w: number, R: number) => { for (let i = 0; i < n; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * R * (0.72 + 0.28 * Math.sin(a * 3 + 1)); leaf(Math.cos(a) * d, Math.sin(a) * d, a + (r() - 0.5) * 1.8, l * (0.75 + r() * 0.5), w * (0.8 + r() * 0.4), 45 + (i / n) * 130 + r() * 80); } };
  cell(0, () => spray(120, 30, 12, 112)); cell(1, () => spray(150, 21, 8, 114));
  cell(2, () => { const twig = (ax: number, ay: number, bx: number, by: number, l: number) => { const n = Math.hypot(bx - ax, by - ay) / 3, a = Math.atan2(by - ay, bx - ax); for (let i = 0; i < n; i++) { const t = i / n, px = ax + (bx - ax) * t, py = ay + (by - ay) * t; for (const s of [-1, 1]) { const q = a + s * (0.75 + r() * 0.3), L = l * (1 - t * 0.45) * (0.8 + r() * 0.4); x.strokeStyle = `rgb(${60 + r() * 150 + t * 40},255,0)`; x.lineWidth = 3.4; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(q) * L, py + Math.sin(q) * L); x.stroke(); } } }; // a bough, trunk on the left and tip on the right
    for (let i = 0; i < 9; i++) { const t = i / 9, L = 92 * (1 - t * 0.72); for (const s of [-1, 1]) twig(-122 + t * 205, 0, -122 + t * 205 + L * 0.75, s * L * 0.95, 13); } twig(-126, 0, 118, 0, 15); });
  cell(3, () => { for (let i = 0; i < 46; i++) { const px = (r() - 0.5) * 150, lean = (r() - 0.5) * 90 + px * 0.35, H = 90 + r() * 140, lum = 110 + r() * 120, w = 3 + r() * 3.5; x.fillStyle = `rgb(${lum},255,0)`; x.beginPath(); x.moveTo(px - w, 128); x.quadraticCurveTo(px - w * 0.6 + lean * 0.2, 128 - H * 0.6, px + lean, 128 - H); x.quadraticCurveTo(px + w + lean * 0.25, 128 - H * 0.55, px + w, 128); x.fill(); } });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; return t;
}

const LEAF = 15, EVER = 16; // material ids: leaves that fall, and needles or grass that stay
/** A painted card. Its normal comes from the crown, not from the card, which is what makes a crown look soft. */
function card(b: Builder, p: V3, n: V3, size: number, cell: number, col: V3, id: number, seed: number, roll: number, facing: V3) {
  const f = new THREE.Vector3(...facing).normalize(), u = new THREE.Vector3(0, 1, 0).cross(f); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize(); const v = new THREE.Vector3().crossVectors(f, u), c = Math.cos(roll), s = Math.sin(roll), U1 = u.clone().multiplyScalar(c).addScaledVector(v, s), V1 = v.clone().multiplyScalar(c).addScaledVector(u, -s), e = 0.5 / 256, cu = (cell % 2) * 0.5, cv = cell < 2 ? 0.5 : 0;
  const at = (i: number, j: number) => b.vert([p[0] + (U1.x * i + V1.x * j) * size, p[1] + (U1.y * i + V1.y * j) * size, p[2] + (U1.z * i + V1.z * j) * size], n, col, cu + (i < 0 ? e : 0.5 - e), cv + (j < 0 ? e : 0.5 - e), id, seed), a = at(-0.5, -0.5); at(0.5, -0.5); at(0.5, 0.5); at(-0.5, 0.5); b.idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
}

interface Kind { bark: string; bark2: string; lo: string; hi: string; cell: number; lobes: [number, number, number, number, number][]; trunk: number; r: number; top: number; cards: number; size: number; seed: number }
const KINDS: Kind[] = [
  { bark: '#54504a', bark2: '#6b665d', lo: '#3f5a2a', hi: '#7c9a45', cell: 0, trunk: 2.3, r: 0.19, top: 5.8, cards: 330, size: 1.2, seed: 1, lobes: [[0, 5.6, 0, 2.0, 1.9], [1.2, 4.4, 0.5, 1.55, 1.3], [-1.15, 4.5, 0.8, 1.6, 1.35], [0.1, 4.2, -1.3, 1.6, 1.3], [0.2, 7.0, 0.1, 1.25, 1.2]] }, // linden
  { bark: '#5e564c', bark2: '#7a7062', lo: '#34522a', hi: '#6b8c40', cell: 0, trunk: 2.6, r: 0.25, top: 6.4, cards: 400, size: 1.35, seed: 2, lobes: [[0, 6.2, 0, 2.5, 2.0], [2.0, 5.1, 0.4, 1.9, 1.5], [-1.7, 5.3, 1.3, 1.9, 1.5], [-0.4, 5.0, -1.9, 1.95, 1.45], [0.8, 7.4, -0.5, 1.6, 1.3], [0.5, 4.8, 1.9, 1.5, 1.2]] }, // horse chestnut
  { bark: '#6d665a', bark2: '#8d8676', lo: '#456233', hi: '#7f9d4d', cell: 1, trunk: 1.6, r: 0.2, top: 12, cards: 250, size: 1.15, seed: 3, lobes: [[0, 3.6, 0, 0.85, 1.7], [0.1, 6.2, 0, 1.15, 2.2], [0, 9, 0.1, 1.05, 2.2], [0.05, 11.6, 0, 0.6, 1.7]] }, // poplar
  { bark: '#d8d4ca', bark2: '#4a4743', lo: '#587539', hi: '#96ad55', cell: 1, trunk: 2.4, r: 0.12, top: 7.4, cards: 190, size: 1.1, seed: 4, lobes: [[0, 5.2, 0, 1.4, 1.6], [0.7, 4.0, 0.4, 1.1, 1.1], [-0.7, 4.3, -0.3, 1.1, 1.2], [0.1, 7.1, 0, 0.9, 1.3]] }, // birch
];
export const TREE_KINDS = KINDS.length + 1;

export function tree(kind: number): THREE.BufferGeometry {
  const b = new Builder(); if (kind === KINDS.length) return spruce(b); const k = KINDS[kind], r = (i: number, j = 0) => h(k.seed, i, j), bark = rgb(k.bark), b2 = rgb(k.bark2);
  const limb = (p: V3[], r0: number, r1: number, sides: number) => { for (let i = 0; i + 1 < p.length; i++) { const t = i / (p.length - 1), u = (i + 1) / (p.length - 1); b.rod(p[i], p[i + 1], r0 + (r1 - r0) * t, r0 + (r1 - r0) * u, mix(bark, b2, r(i, sides) * 0.6), sides); } };
  const spine: V3[] = [[0, -0.1, 0]]; for (let i = 1; i <= 6; i++) { const t = i / 6; spine.push([Math.sin(i * 0.8 + k.seed) * 0.05 * i * 0.6, t * k.top, Math.cos(i * 0.9 + k.seed) * 0.05 * i * 0.6]); }
  b.rod([0, -0.1, 0], [0, 0.22, 0], k.r * 1.5, k.r * 1.02, bark, 8); limb(spine, k.r, 0.03, 7);
  if (kind === 3) for (let i = 0; i < 9; i++) b.box(0, 0.4 + i * 0.42, 0, k.r * (1.95 - i * 0.12), 0.035, k.r * (1.95 - i * 0.12), rgb('#3a3835'), 0, i * 1.3);
  // Boughs reach into every lobe of the crown, then fork.
  k.lobes.forEach(([x, y, z, rx, ry], li) => { for (let j = 0; j < (kind === 2 ? 5 : 4); j++) {
    const a = (j / 4) * 6.283 + li * 1.1, y0 = Math.max(k.trunk * (0.85 + r(li, j) * 0.3), y - ry * (0.9 + r(li, j + 9) * 0.5)), base: V3 = [0, Math.min(y0, k.top - 0.4), 0], tip: V3 = [x + Math.cos(a) * rx * 0.68, y + (r(li, j + 20) - 0.25) * ry * 0.7, z + Math.sin(a) * rx * 0.68], mid: V3 = [base[0] + (tip[0] - base[0]) * 0.5, base[1] + (tip[1] - base[1]) * 0.36, base[2] + (tip[2] - base[2]) * 0.5];
    b.rod(base, mid, k.r * 0.34, k.r * 0.2, bark, 4); b.rod(mid, tip, k.r * 0.2, 0.012, bark, 3); for (const q of [-0.7, 0.7]) b.rod([(mid[0] + tip[0]) / 2, (mid[1] + tip[1]) / 2, (mid[2] + tip[2]) / 2], [x + Math.cos(a + q) * rx * 0.75, tip[1] + 0.35, z + Math.sin(a + q) * rx * 0.75], 0.018, 0.006, bark, 3);
  } });
  const cy = k.lobes.reduce((s, l) => s + l[1], 0) / k.lobes.length, tot = k.lobes.reduce((s, l) => s + l[3] * l[4], 0), lo = rgb(k.lo), hi = rgb(k.hi), y0 = Math.min(...k.lobes.map((l) => l[1] - l[4])), y1 = Math.max(...k.lobes.map((l) => l[1] + l[4])); let n = 0;
  k.lobes.forEach(([x, y, z, rx, ry], li) => { const m = Math.round((k.cards * rx * ry) / tot); for (let i = 0; i < m; i++, n++) {
    const v = 1 - (2 * (i + 0.5)) / m, a = i * 2.39996 + li, s = Math.sqrt(1 - v * v), q = 0.62 + 0.36 * Math.sqrt(r(n, 1)), d: V3 = [Math.cos(a) * s, v, Math.sin(a) * s], p: V3 = [x + d[0] * rx * q, y + d[1] * ry * q, z + d[2] * rx * q]; if (k.lobes.some((o, oi) => oi !== li && Math.hypot((p[0] - o[0]) / o[3], (p[1] - o[1]) / o[4], (p[2] - o[2]) / o[3]) < 0.55)) continue;
    const out = new THREE.Vector3(p[0] * 0.5 + d[0], (p[1] - cy) * 0.35 + d[1] + 0.35, p[2] * 0.5 + d[2]).normalize(), t = (p[1] - y0) / (y1 - y0); card(b, p, [out.x, out.y, out.z], k.size * (0.8 + r(n, 2) * 0.45), k.cell, mix(lo, hi, Math.max(0, Math.min(1, t * 0.75 + (q - 0.62) * 0.9 + (r(n, 3) - 0.5) * 0.3))), LEAF, r(n, 4), r(n, 5) * 6.28, [d[0] + (r(n, 6) - 0.5) * 1.5, d[1] * 0.7 + (r(n, 7) - 0.35) * 1.2, d[2] + (r(n, 8) - 0.5) * 1.5]);
  } });
  return b.geometry();
}
function spruce(b: Builder): THREE.BufferGeometry {
  b.rod([0, -0.1, 0], [0, 8.6, 0], 0.17, 0.02, rgb('#5a4638'), 7); const lo = rgb('#2c4a38'), hi = rgb('#5d8060'); let n = 0;
  const bough = (y: number, a: number, R: number, droop: number, tone: number) => {
    const c = Math.cos(a), q = Math.sin(a), w = R * 0.52, col = mix(lo, hi, tone), e = 0.004, row = (t: number, s: number): V3 => [c * R * t - q * w * s, y - droop * R * t * t + (1 - Math.abs(s)) * 0.3 * R, q * R * t + c * w * s];
    for (const s of [-1, 1]) { const nr: V3 = new THREE.Vector3(c * 0.7 - q * s * 0.35, 0.7, q * 0.7 + c * s * 0.35).normalize().toArray() as V3, v = (t: number, z: number) => b.vert(row(t, z), nr, col, 0.002 + t * 0.496, 0.25 + z * 0.246 - e * z, EVER, 0); for (const [t0, t1] of [[0, 0.5], [0.5, 1]]) { const i = v(t0, 0); v(t1, 0); v(t1, s); v(t0, s); b.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); } }
  };
  for (let l = 0; l < 20; l++) { const t = l / 19, y = 0.75 + t * 7.55, R = 2.35 * (1 - t) ** 0.8 + 0.28, m = Math.round(9 - t * 4); for (let i = 0; i < m; i++, n++) bough(y + (h(n, 1) - 0.5) * 0.3, (i / m) * 6.283 + l * 0.9 + (h(n, 2) - 0.5) * 0.4, R * (0.78 + h(n, 3) * 0.36), 0.5 - t * 0.2 + (h(n, 4) - 0.5) * 0.12, 0.15 + t * 0.45 + h(n, 5) * 0.35); }
  for (let i = 0; i < 4; i++) bough(8.2, i * 1.57, 0.55, -1.1, 0.8); return b.geometry();
}
export function bush(): THREE.BufferGeometry {
  const b = new Builder(), lo = rgb('#3f5c2c'), hi = rgb('#7f9c48'); let n = 0; for (let i = 0; i < 7; i++) { const a = i * 0.9; b.rod([0, 0, 0], [Math.cos(a) * 0.5, 0.75, Math.sin(a) * 0.4], 0.018, 0.006, rgb('#55483a'), 3); }
  for (const [x, z, r] of [[0, 0, 0.72], [0.75, 0.2, 0.55], [-0.62, 0.3, 0.52]]) for (let i = 0; i < 17; i++, n++) { const v = 1 - (1.6 * (i + 0.5)) / 17, a = i * 2.4, s = Math.sqrt(Math.max(0, 1 - v * v)), d: V3 = [Math.cos(a) * s, v, Math.sin(a) * s]; card(b, [x + d[0] * r * 0.72, r * 0.8 + d[1] * r * 0.66, z + d[2] * r * 0.72], new THREE.Vector3(d[0], d[1] + 0.5, d[2]).normalize().toArray() as V3, 0.68, 1, mix(lo, hi, 0.25 + v * 0.45 + h(n, 1) * 0.3), LEAF, h(n, 2), h(n, 3) * 6, [d[0] + (h(n, 4) - 0.5), d[1] + 0.2, d[2] + (h(n, 5) - 0.5)]); }
  return b.geometry();
}
/** Weeds: 0 plain grass, 1 with dandelions, 2 tall dry stalks. */
export function tuft(kind: number): THREE.BufferGeometry {
  const b = new Builder(), H = kind === 2 ? 0.85 : 0.42, col = kind === 2 ? rgb('#b3a468') : rgb('#7f9a45'); for (let i = 0; i < 3; i++) { const a = i * 1.047; card(b, [0, H / 2 - 0.01, 0], [0, 1, 0], H, 3, mix(col, rgb(kind === 2 ? '#8f8a4c' : '#5c7f36'), i * 0.4), EVER, 0, 0, [Math.cos(a), 0, Math.sin(a)]); }
  if (kind === 1) for (let i = 0; i < 4; i++) { const x = (h(i, 1) - 0.5) * 0.3, z = (h(i, 2) - 0.5) * 0.3, y = 0.16 + h(i, 3) * 0.14; b.rod([x, 0, z], [x, y, z], 0.004, 0.004, rgb('#6f8f45'), 3); b.box(x, y, z, 0.034, 0.016, 0.034, rgb(i % 3 ? '#efc62a' : '#efece2'), 0, i); } return b.geometry();
}

export function plantMaterials(): { mat: THREE.Material; depth: THREE.Material } {
  UT.uLeaves.value ??= leafTexture();
  const FADE = 'float vis(float sd,float r){return sd>uLeaf*1.45-r*.4?0.:1.;}', MASK = `float mask(vec2 uv){ float g=texture2D(uLeaves,uv).g, l=max(0.,log2(max(length(dFdx(uv)),length(dFdy(uv)))*512.)); return clamp((g*(1.+l*.22)-.45)/max(fwidth(g),.05)+.5,0.,1.); }`;
  const VERT = `vKind=aInfo.x; vSd=aInfo.z/255.; vUv2=aUv; vR=fract(sin(dot(instanceMatrix[3].xz,vec2(12.9,78.2)))*437.5);\ntransformed.xz+=vec2(sin(uTime*1.1+vR*30.+transformed.y),cos(uTime*.9+vR*20.))*.026*max(0.,transformed.y-2.);\nif(vKind>14.5) transformed+=vec3(sin(uTime*2.3+position.x*3.+vR*9.),sin(uTime*1.9+position.z*4.),cos(uTime*2.1+position.y*3.))*.018*min(1.,transformed.y);`, HEAD = 'attribute vec4 aCol,aInfo; attribute vec2 aUv; varying float vKind,vSd,vR; varying vec2 vUv2; uniform float uTime;';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, U, UT); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vKind,vSd,vR; varying vec2 vUv2; uniform float uLeaf; uniform sampler2D uLeaves;\n${FADE}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(vKind>14.5&&(texture2D(uLeaves,vUv2).g<.4||(vKind<15.5&&vis(vSd,vR)<.5)))discard;'); };
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, UT);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEAD} varying vec3 vC,vW2; varying float vUp;`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}\nvC=aCol.rgb; vUp=normal.y; vW2=(instanceMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vC,vW2; varying vec2 vUv2; varying float vKind,vR,vUp,vSd; uniform float uNight,uSnow,uAutumn,uLeaf; uniform sampler2D uLamps,uLeaves;\n${NOISE}\n${FADE}\n${MASK}`)
      .replace('#include <color_fragment>', `vec3 c=lin(vC); float cov=1.;
if(vKind>14.5){ cov=mask(vUv2); if(vKind<15.5)cov*=vis(vSd,vR); if(cov<.03)discard; c*=.2+1.45*texture2D(uLeaves,vUv2).r; c*=.85+.3*vR;
  if(vKind<15.5){ vec3 au=mix(vec3(.55,.33,.05),vec3(.45,.14,.03),smoothstep(.3,.9,vR+vSd*.3-.15)); c=mix(c,au*(.25+1.3*texture2D(uLeaves,vUv2).r),uAutumn); c=mix(c,c*vec3(1.2,1.28,.8),(1.-uLeaf)*(1.-uAutumn)); } }
else c*=.75+.5*vn(vec2(atan(vW2.x,vW2.z)*9.,vW2.y*7.));
c=mix(c,vec3(.8,.84,.9),step(.3,vUp)*smoothstep(.3,.7,uSnow)*.85); totalEmissiveRadiance+=c*texture2D(uLamps,vW2.xz/1024.+.5).rgb*vec3(1.,.66,.32)*uNight*1.6*smoothstep(10.,2.,vW2.y); diffuseColor=vec4(c,cov);`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif(vKind>14.5) normal=normalize(vNormal);');
  };
  return { mat, depth };
}

export function sheet(put: (g: THREE.BufferGeometry, x: number, z: number, rot: number, color: undefined, m: THREE.Material) => THREE.InstancedMesh, what: string) {
  UT.uAutumn.value = what === 'autumn' ? 1 : 0; UT.uLeaf.value = what === 'autumn' ? 0.6 : 1; const { mat, depth } = plantMaterials(), add = (g: THREE.BufferGeometry, x: number, z: number) => { put(g, x, z, 0, undefined, mat).customDepthMaterial = depth; };
  if (what === 'plants') { add(bush(), -2.5, 0); add(bush(), 2.6, -0.5); for (let i = 0; i < 24; i++) add(tuft(i % 3), (h(i, 1) - 0.5) * 6, 1 + (h(i, 2) - 0.5) * 3); } else for (let i = 0; i < TREE_KINDS; i++) add(tree(i), (i - 2) * 6.4, 0);
}
