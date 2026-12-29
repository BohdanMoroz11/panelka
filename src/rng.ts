/** Deterministic hash of up to four numbers to [0,1). The same place always looks the same. */
export function h(a: number, b = 0, c = 0, d = 0): number {
  let x = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul((c | 0) + 0x165667b1, 0xc2b2ae35) ^ Math.imul((d | 0) + 0x27d4eb2f, 0x2545f491)) | 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  x = Math.imul(x ^ (x >>> 15), 0x5bd1e995);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
export const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
