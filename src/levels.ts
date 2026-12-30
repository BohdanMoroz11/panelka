// The third dimension of the street: carriageways, car parks and tram beds lie a kerb lower than everything else.
import * as THREE from 'three';
import { Builder, M, rgb, type V3 } from './builder.ts';
import { HALF, type CityMap, type P } from './map.ts';
import { h } from './rng.ts';
import { KERB, SN, type Surface } from './surface.ts';

const S = SN / (HALF * 2), T = 128; // cells per tile side
/** Ground cut exactly along the kerb line: upper surface, lower surface, and the face between them. `aLv` is 1, -1 and 0. */
export function terrain(map: CityMap, sf: Surface, mat: THREE.Material): THREE.Group {
  const root = new THREE.Group(), f = sf.low, W = (i: number) => (i + 0.5) / S - HALF, last = SN - 1;
  for (let i = 0; i < SN; i++) for (const q of [i, last * SN + i, i * SN, i * SN + last]) f[q] = Math.abs(f[q]) + 0.01; // closed at the edge of the map
  // Everything about a kerb face depends only on where its corner is, so neighbouring faces always meet.
  const F = (x: number, z: number) => sf.lin(f, x, z);
  const foot = (p: P): [number, number, number] => { const e = 0.45; let x = F(p[0] - e, p[1]) - F(p[0] + e, p[1]), z = F(p[0], p[1] - e) - F(p[0], p[1] + e); const l = Math.hypot(x, z) || 1; x /= l; z /= l; const q = Math.round((p[1] + HALF) * S - 0.5) * SN + Math.round((p[0] + HALF) * S - 0.5); return [x, z, sf.roadId[q] && soft[sf.roadId[q] - 1] && sf.road[q] < 0.8 ? 0.4 : 0]; };
  const soft = map.roads.map((r) => r.s === 'dirt');
  let pos: number[] = [], nrm: number[] = [], lv: number[] = [], idx: number[] = [];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, l: number) => { pos.push(x, y, z); nrm.push(nx, ny, nz); lv.push(l); return lv.length - 1; };
  const rect = (x0: number, z0: number, x1: number, z1: number, l: number) => { const y = l > 0 ? 0 : -KERB, a = vert(x0, y, z0, 0, 1, 0, l); vert(x0, y, z1, 0, 1, 0, l); vert(x1, y, z1, 0, 1, 0, l); vert(x1, y, z0, 0, 1, 0, l); idx.push(a, a + 1, a + 2, a, a + 2, a + 3); };
  const flush = (lod = '') => { if (!idx.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('aLv', new THREE.Float32BufferAttribute(lv, 1)); g.setIndex(idx); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; m.matrixAutoUpdate = false; m.userData.lod = lod; root.add(m); pos = []; nrm = []; lv = []; idx = []; };
  const kind = new Int8Array(T * T);
  for (let tj = 0; tj < last; tj += T) for (let ti = 0; ti < last; ti += T) {
    const nx = Math.min(T, last - ti), nz = Math.min(T, last - tj); kind.fill(0);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const q = (tj + j) * SN + ti + i, v = [f[q], f[q + SN], f[q + SN + 1], f[q + 1]], up = v.filter((a) => a >= 0).length;
      if (up === 4 || up === 0) { kind[j * T + i] = up ? 1 : -1; continue; }
      const x = W(ti + i), z = W(tj + j), c: P[] = [[x, z], [x, z + 1 / S], [x + 1 / S, z + 1 / S], [x + 1 / S, z]], hi: P[] = [], lo: P[] = [], cut: P[] = [];
      for (let k = 0; k < 4; k++) { const a = v[k], b = v[(k + 1) % 4], p = c[k], o = c[(k + 1) % 4]; (a >= 0 ? hi : lo).push(p); if (a >= 0 !== b >= 0) { const t = a / (a - b), m: P = [p[0] + (o[0] - p[0]) * t, p[1] + (o[1] - p[1]) * t]; hi.push(m); lo.push(m); cut.push(m); } }
      for (const [p, l] of [[hi, 1], [lo, -1]] as const) { const a = lv.length; for (const [X, Z] of p) vert(X, l > 0 ? 0 : -KERB, Z, 0, 1, 0, l); for (let k = 1; k + 1 < p.length; k++) idx.push(a, a + k, a + k + 1); }
      let gx = v[0] + v[1] - v[2] - v[3], gz = v[0] + v[3] - v[1] - v[2]; const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl; // downhill
      for (let k = 0; k + 1 < cut.length; k += 2) {
        let [a, b] = [cut[k], cut[k + 1]]; if ((b[0] - a[0]) * gz - (b[1] - a[1]) * gx > 0) [a, b] = [b, a]; const n = lv.length;
        for (const p of [a, b]) { const [x, z, run] = foot(p), y = run ? 0.9 : 0.12, m = Math.sqrt(1 - y * y); vert(p[0], 0, p[1], x * m, y, z * m, 0); vert(p[0] + x * run, -KERB, p[1] + z * run, x * m, y, z * m, 0); }
        idx.push(n, n + 2, n + 3, n, n + 3, n + 1);
      }
    }
    // Everything flat is merged into large rectangles.
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = kind[j * T + i]; if (!k) continue; let w = 1, d = 1; while (i + w < nx && kind[j * T + i + w] === k) w++;
      grow: while (j + d < nz) { for (let a = 0; a < w; a++) if (kind[(j + d) * T + i + a] !== k) break grow; d++; }
      for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) kind[(j + b) * T + i + a] = 0; rect(W(ti + i), W(tj + j), W(ti + i + w), W(tj + j + d), k);
    }
    flush('near');
    // From far off a kerb is less than a pixel high: one flat square will do, with the kerb line painted on.
    rect(W(ti), W(tj), W(ti + nx), W(tj + nz), 1); for (let k = 0; k < 4; k++) pos[k * 3 + 1] = -KERB; flush('far');
  }
  const a = W(0), b = W(last), R = 3500; for (const [p, q, x, z] of [[[b, a], [a, a], 0, 1], [[a, b], [b, b], 0, -1], [[a, a], [a, b], 1, 0], [[b, b], [b, a], -1, 0]] as [P, P, number, number][]) { const n = lv.length; for (const o of [p, q]) { vert(o[0], 0, o[1], x, 0, z, 0); vert(o[0], -KERB, o[1], x, 0, z, 0); } idx.push(n, n + 2, n + 3, n, n + 3, n + 1); } rect(-R, -R, R, a, 1); rect(-R, b, R, R, 1); rect(-R, a, a, b, 1); rect(b, a, R, b, 1); flush();
  return root;
}

/** Asphalt and concrete wedges where feet, prams and cars get over the kerb: at the given crossings, or everywhere else. */
export function ramps(map: CityMap, sf: Surface, zebras: { x: number; z: number; tx: number; tz: number; w: number }[] | null): Builder {
  const b = new Builder(), done: P[] = [], low = (x: number, z: number) => sf.y(x, z) < 0;
  /** Kerb at (x,z), going down towards (nx,nz). */
  const wedge = (x: number, z: number, nx: number, nz: number, w: number, run: number, gap: number) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 4 || done.some((q) => Math.hypot(q[0] - x, q[1] - z) < gap)) return;
    if (low(x - nx * 0.6, z - nz * 0.6) || !low(x + nx * (run + 0.4), z + nz * (run + 0.4))) return; // not a kerb met head on
    if ([-1, 1].some((s) => { const X = x + nz * s * w * 0.45, Z = z - nx * s * w * 0.45; return low(X - nx * 0.45, Z - nz * 0.45) || !low(X + nx * 0.45, Z + nz * 0.45); })) return;
    done.push([x, z]); const tx = nz, tz = -nx, t = h(Math.round(x * 3), Math.round(z * 3), 4), col = t < 0.6 ? rgb('#5b5a57') : rgb('#8f8c84'), at = (u: number, d: number, y: number): V3 => [x + tx * u + nx * d, y, z + tz * u + nz * d], H = w / 2, B = -KERB + 0.008; b.dirt = 0.5;
    b.quad(at(H, -0.12, 0.01), at(-H, -0.12, 0.01), at(-H, 0.02, 0.01), at(H, 0.02, 0.01), col, M.plain); b.quad(at(H, 0.02, 0.01), at(-H, 0.02, 0.01), at(-H - 0.12, run, B), at(H + 0.12, run, B), col, M.plain);
    b.tri(at(-H, 0, 0.01), at(-H - 0.22, 0, B), at(-H - 0.12, run, B), col, M.plain); b.tri(at(H, 0, 0.01), at(H + 0.12, run, B), at(H + 0.22, 0, B), col, M.plain);
  };
  /** Every place a line crosses a kerb. */
  const along = (p: P[], w: number, run: number, gap: number) => { for (let i = 0; i + 1 < p.length; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (l < 0.3) continue; const dx = (p[i + 1][0] - p[i][0]) / l, dz = (p[i + 1][1] - p[i][1]) / l, end = l + (i + 2 === p.length ? 2 : 0); let was = low(p[i][0] - dx * (i ? 0 : 2), p[i][1] - dz * (i ? 0 : 2)); for (let d = i ? 0 : -2; d < end; d += 0.1) { const x = p[i][0] + dx * d, z = p[i][1] + dz * d, now = low(x, z); if (now !== was) square(x, z, now ? 1 : -1, dx, dz, w, run, gap); was = now; } } };
  // The wedge follows the kerb, not the path, unless the two are far from square.
  const square = (x: number, z: number, s: number, dx: number, dz: number, w: number, run: number, gap: number) => { const e = 0.7, g = (X: number, Z: number) => sf.lin(sf.low, X, Z); let nx = g(x - e, z) - g(x + e, z), nz = g(x, z - e) - g(x, z + e); const l = Math.hypot(nx, nz); if (l < 0.3) return; nx /= l; nz /= l; if ((nx * dx + nz * dz) * s < 0.6) return; let d = 1; if (!low(x + nx * d, z + nz * d)) return; while (d > -0.6 && low(x + nx * d, z + nz * d)) d -= 0.03; wedge(x + nx * d, z + nz * d, nx, nz, w, run, gap); };
  if (!zebras) for (const r of map.roads) if (r.depot) along(r.p, r.w, 1.1, 5);
  for (const q of zebras ?? []) for (const s of [1, -1]) { const nx = -q.tz * s, nz = q.tx * s; for (let d = q.w / 2 - 1; d < q.w / 2 + 2.5; d += 0.1) if (!low(q.x + nx * d, q.z + nz * d)) { square(q.x + nx * d, q.z + nz * d, -1, nx, nz, 1.9, 0.5, 2.6); break; } }
  if (zebras) return b;
  for (const f of map.paths) if (f.use !== 'front' && f.use !== 'shop') along(f.p, Math.max(1.1, f.w), f.w > 2 ? 0.6 : 0.42, 2.8);
  map.foot.forEach((f, i) => { if (h(i, 17) < 0.7) along(f.p, Math.min(1.7, Math.max(1.1, f.w)), 0.45, 3); });
  return b;
}

/** Soft dark patch under a car, so that it sits on the road instead of hovering. Instance scale is its size in metres. */
export function contactShadows(n: number): THREE.InstancedMesh {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
    vertexShader: 'varying vec2 p,s;varying float d;void main(){s=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz))*.5;p=position.xz*2.*s;vec4 q=modelViewMatrix*instanceMatrix*vec4(position,1.);d=-q.z;gl_Position=projectionMatrix*q;}',
    fragmentShader: 'varying vec2 p,s;varying float d;void main(){vec2 q=abs(p)-(s-.62);float e=length(max(q,0.))+min(max(q.x,q.y),0.)-.2;gl_FragColor=vec4(.015,.017,.022,.72*(1.-smoothstep(-.3,.3,e))*exp(-d*.0016));}' });
  const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, n); im.frustumCulled = false; im.renderOrder = 2; return im;
}
