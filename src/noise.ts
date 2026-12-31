// Sounds made from numbers: things that are mostly noise or a few tones, so no recording is needed.
import { clamp, h } from './rng.ts';

/** Runs a filter round a loop until its end flows into its start, so the loop has no seam. */
export function ring(d: Float32Array, kind: 'lp' | 'hp', f: number, rate: number, q = 0.707): Float32Array {
  const w = (2 * Math.PI * Math.min(f, rate * 0.45)) / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, b1 = kind === 'lp' ? 1 - c : -(1 + c), b0 = Math.abs(b1) / 2; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const src = d.slice(); for (let pass = 0; pass < 2; pass++) for (let i = 0; i < d.length; i++) { const x = src[i], y = (b0 * x + b1 * x1 + b0 * x2 + 2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y; }
  return d;
}
const level = (d: Float32Array, rms: number) => { let s = 0; for (const v of d) s += v * v; const k = rms / Math.sqrt(s / d.length || 1); for (let i = 0; i < d.length; i++) d[i] *= k; return d; };
const peak = (d: Float32Array, p: number) => { let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); const k = p / (m || 1); for (let i = 0; i < d.length; i++) d[i] *= k; return d; };
const white = (n: number, seed: number) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = h(i, seed) * 2 - 1; return d; };

/** Tyres on asphalt. */
export const tyres = (r: number) => level(ring(ring(ring(white(r * 3, 1), 'hp', 180, r), 'lp', 1100, r), 'lp', 3800, r), 0.1);
/** A four-cylinder engine at 900 turns a minute: 30 bangs a second, no two cylinders quite alike. */
export function engine(r: number): Float32Array {
  const d = new Float32Array(r * 2), T = r / 30; for (let k = 0; k < 60; k++) for (let i = 0; i < T * 3; i++) { const t = i / r, a = 0.8 + 0.12 * h(k % 4, 5) + 0.12 * h(k, 6); d[Math.floor(k * T + i) % d.length] += a * Math.exp(-t * 60) * (Math.sin(2 * Math.PI * 62 * t) + 0.5 * Math.sin(2 * Math.PI * 131 * t + 1) + 0.22 * Math.sin(2 * Math.PI * 290 * t)); }
  const n = ring(white(d.length, 7), 'lp', 900, r); for (let i = 0; i < d.length; i++) d[i] += n[i] * 0.05; return level(ring(d, 'hp', 45, r), 0.12);
}
/** Wind: slow gusts, and leaves if there are any. */
export function wind(r: number, leaves: boolean): Float32Array {
  const n = r * 12, d = leaves ? ring(ring(white(n, 11), 'hp', 1500, r), 'lp', 5200, r) : ring(ring(white(n, 12), 'lp', 420, r), 'hp', 60, r), T = 2 * Math.PI / n;
  for (let i = 0; i < n; i++) d[i] *= 0.55 + 0.25 * Math.sin(i * T * 2) + 0.2 * Math.sin(i * T * 5 + 1) + (leaves ? 0.12 * Math.sin(i * T * 17 + 2) : 0); return level(d, 0.1);
}
/** One step: the heel, then the rest of the shoe. */
export function step(r: number, soft: boolean, k: number): Float32Array {
  const d = new Float32Array(Math.floor(r * 0.28)), a = ring(ring(white(d.length, 20 + k), 'lp', soft ? 1500 : 3400, r), 'hp', soft ? 250 : 700, r), f = 85 + 30 * h(k, 21), gap = 0.07 + 0.03 * h(k, 22);
  for (let i = 0; i < d.length; i++) { const t = i / r, u = t - gap; d[i] = soft ? a[i] * (clamp(t / 0.02) * Math.exp(-t * 22) + (u > 0 ? 0.7 * clamp(u / 0.02) * Math.exp(-u * 24) : 0)) + 0.1 * Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t * 40) : a[i] * (clamp(t / 0.002) * Math.exp(-t * 95) + (u > 0 ? 0.4 * clamp(u / 0.008) * Math.exp(-u * 45) : 0)) + 0.35 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 55); }
  return peak(d, 0.7);
}
/** A flock taking off: many wings, each beating at its own pace, slowing as they get away. */
export function wings(r: number): Float32Array {
  const d = new Float32Array(Math.floor(r * 2.4)), n = ring(ring(white(d.length, 31), 'hp', 500, r), 'lp', 2600, r);
  for (let i = 0; i < d.length; i++) { const t = i / r; let a = 0; for (let b = 0; b < 9; b++) { const p = (t * (9 + 2.5 * h(b, 32)) * (1 - t * 0.06) + h(b, 33)) % 1; a += Math.exp(-p * 7) * clamp((t - h(b, 34) * 0.25) * 12); } d[i] = n[i] * a * Math.exp(-t * 1.5); }
  return peak(d, 0.7);
}
export function horn(r: number, s: number): Float32Array { const d = new Float32Array(Math.floor(r * (s + 0.08))); for (let i = 0; i < d.length; i++) { const t = i / r, e = clamp(t / 0.012) * clamp((s + 0.06 - t) / 0.05); let v = 0; for (const f of [408, 512]) for (let k = 1; k <= 7; k++) v += Math.sin(2 * Math.PI * f * k * t) / (k * 0.7 + 0.6); d[i] = v * e; } return peak(d, 0.6); }
/** Steel wheels braking on steel rails. */
export function squeal(r: number): Float32Array { const d = new Float32Array(Math.floor(r * 1.5)), n = ring(ring(white(d.length, 51), 'hp', 1800, r, 3), 'lp', 3400, r, 3); let a = 0, b = 0; for (let i = 0; i < d.length; i++) { const t = i / r, e = clamp(t / 0.25) * clamp((1.5 - t) / 0.5), w = 1 + 0.004 * Math.sin(2 * Math.PI * 23 * t) - 0.05 * t; a += (2 * Math.PI * 2240 * w) / r; b += (2 * Math.PI * 3130 * w) / r; d[i] = e * (0.5 * Math.sin(a) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 31 * t)) + 0.28 * Math.sin(b) + n[i] * 0.5); } return peak(d, 0.5); }
export function bell(r: number): Float32Array { const d = new Float32Array(Math.floor(r * 1.3)); for (const at of [0, 0.19]) for (let i = Math.floor(at * r); i < d.length; i++) { const t = i / r - at; d[i] += Math.sin(2 * Math.PI * 1180 * t) * Math.exp(-t * 6) + 0.5 * Math.sin(2 * Math.PI * 2790 * t) * Math.exp(-t * 10) + 0.25 * Math.sin(2 * Math.PI * 4620 * t) * Math.exp(-t * 18); } return peak(d, 0.5); }
/** What walls send back: a short, dull tail. */
export function echo(r: number, side: number): Float32Array { const d = new Float32Array(Math.floor(r * 1.2)); let y = 0; for (let i = 0; i < d.length; i++) { const t = i / r, x = (h(i, 41 + side) * 2 - 1) * Math.exp(-t * 6.5) * clamp((t - 0.018) / 0.02); y += (x - y) * (0.5 * Math.exp(-t * 2.5) + 0.08); d[i] = y; } return d; }
