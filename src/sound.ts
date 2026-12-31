// What the city sounds like from where you are. Every sound belongs to something that is really there:
// a car, a bus door, a group of people, a tree with a sparrow in it, a street with traffic on it.
import type * as THREE from 'three';
import { clamp, h, pick } from './rng.ts';
import { centroid, HALF, type CityMap, type Occupancy, type P } from './map.ts';
import { rush, type Traffic, type Vehicle } from './traffic.ts';
import type { Fleet } from './buses.ts';
import type { People, Ped } from './people.ts';
import { PEOPLE } from './figures.ts';
import type { Ground } from './ground.ts';
import type { Sim } from './sim.ts';
import { bell, echo, engine, horn, squeal, step, tyres, wind, wings } from './noise.ts';
import { LOOPS, SHOTS } from './sounds.ts';

const TICK = 0.05, CARS = 12, DOG = PEOPLE.length;
/** Loudness by distance: 1 up close, half at `ref` metres, silent at `max`. */
export const fade = (d: number, ref: number, max: number) => (d >= max ? 0 : (1 / (1 + (d / ref) ** 1.5)) * (1 - (d / max) ** 2));
type V3 = { x: number; y: number; z: number };

/** One place a sound comes from: up to two loops, dulled by distance and walls, heard from its direction. */
class Voice {
  readonly lp: BiquadFilterNode; readonly pan: PannerNode; readonly out: GainNode; private loops: { src: AudioBufferSourceNode; g: GainNode }[] = []; private ctx: AudioContext; private fresh = true; wall = 0;
  constructor(ctx: AudioContext, to: AudioNode, wet: AudioNode, bufs: (AudioBuffer | undefined)[], seed: number) {
    this.ctx = ctx; this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.3; this.out = ctx.createGain(); this.out.gain.value = 0; this.pan = panner(ctx); this.lp.connect(this.out).connect(this.pan).connect(to); this.out.connect(wet);
    for (const b of bufs) { if (!b) continue; const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.loop = true; const [a, z] = seam(b); src.loopStart = a; src.loopEnd = z; g.gain.value = 0; src.connect(g).connect(this.lp); src.start(0, a + h(seed, 91) * (z - a)); this.loops.push({ src, g }); }
  }
  set(p: V3, gain: number, cut: number, ...mix: [gain: number, rate: number][]) {
    const t = this.ctx.currentTime, k = this.fresh ? 0.001 : 0.06; this.out.gain.setTargetAtTime(gain, t, this.fresh ? 0.12 : 0.08); this.lp.frequency.setTargetAtTime(clamp(cut, 120, 19000), t, k * 2);
    move(this.pan, p, t, k); mix.forEach(([g, r], i) => { const l = this.loops[i]; if (!l) return; l.g.gain.setTargetAtTime(g, t, k); l.src.playbackRate.setTargetAtTime(clamp(r, 0.2, 4), t, k); }); this.fresh = false;
  }
  end() { const t = this.ctx.currentTime; this.out.gain.setTargetAtTime(0, t, 0.1); for (const l of this.loops) l.src.stop(t + 0.7); setTimeout(() => this.pan.disconnect(), 900); }
}
const panner = (ctx: AudioContext) => { const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.rolloffFactor = 0; return p; };
const move = (p: PannerNode, q: V3, t: number, k: number) => { p.positionX.setTargetAtTime(q.x, t, k); p.positionY.setTargetAtTime(q.y, t, k); p.positionZ.setTargetAtTime(q.z, t, k); };
/** Recorded loops carry a little of their other end on both sides, so what the file format adds is never heard. */
const seam = (b: AudioBuffer): [number, number] => { const l = Math.floor(b.duration); return b.duration - l > 0.3 ? [0.25, 0.25 + l] : [0, b.duration]; };

export interface World { map: CityMap; sim: Sim; occ: Occupancy; ground: Ground; traffic: Traffic; people: People; fleet: Fleet; trees: [number, number, number][] }
export interface Now { hour: number; night: number; day: number; walking: boolean; running: boolean; cam: THREE.PerspectiveCamera; target: V3 }

export class Sound {
  on = true; volume = 0.7; ctx: AudioContext | null = null; master!: GainNode; /** Loudness of everything that moves; goes down on pause. */ private life!: GainNode; private wet!: GainNode; private room!: GainNode; private w: World;
  private buf = new Map<string, AudioBuffer>(); private cars = new Map<Vehicle, Voice>(); private spots = new Map<string, Voice>(); private beds = new Map<string, GainNode>();
  private ear: V3 = { x: 0, y: 0, z: 0 }; private acc = 0; private seed = 1; private slow = 0; private doors = new Map<number, number>(); private brakes = new WeakMap<Vehicle, number>(); private feet = new WeakMap<Ped, number>(); private flying: boolean[] = [];
  private roads: { x: number; z: number; r: number; w: number }[] = []; private near: [number, number, number][] = []; private mine: P | null = null; private walked = 0; private shut = 0; private next = { bird: 2, coo: 8, bark: 6, horn: 20 }; private want = new Set<string>(); /** For checks: what was played lately. */ log = new Map<string, number>();
  constructor(w: World) {
    this.w = w; w.map.roads.forEach((r, i) => { if (r.depot) return; for (let k = 1; k < r.p.length; k++) { const [a, b] = [r.p[k - 1], r.p[k]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 18)); for (let j = 0; j < n; j++) this.roads.push({ x: a[0] + ((b[0] - a[0]) * (j + 0.5)) / n, z: a[1] + ((b[1] - a[1]) * (j + 0.5)) / n, r: i, w: l / n / 18 }); } });
    const wake = () => { if (this.on) void this.start(); }; for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake); document.addEventListener('visibilitychange', () => { if (!this.ctx) return; if (document.hidden) void this.ctx.suspend(); else if (this.on) void this.ctx.resume(); });
  }
  /** Browsers allow sound only after the first click or key. */
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) await this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'balanced' })), r = c.sampleRate, limit = c.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 5; limit.knee.value = 12; limit.release.value = 0.3;
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(limit).connect(c.destination); this.life = c.createGain(); this.life.connect(this.master); this.level();
    const conv = c.createConvolver(), ir = c.createBuffer(2, Math.floor(r * 1.2), r); for (const s of [0, 1]) ir.getChannelData(s).set(echo(r, s).subarray(0, ir.length)); conv.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 1; this.room = c.createGain(); this.room.gain.value = 0; this.wet.connect(conv).connect(this.room).connect(this.life);
    const make = (k: string, d: Float32Array) => { const b = c.createBuffer(1, d.length, r); b.getChannelData(0).set(d); this.buf.set(k, b); };
    const jobs: [string, () => Float32Array][] = [['tyres', () => tyres(r)], ['engine', () => engine(r)], ['wind', () => wind(r, false)], ['leaves', () => wind(r, true)], ['wings', () => wings(r)], ['horn0', () => horn(r, 0.22)], ['horn1', () => horn(r, 0.7)], ['bell', () => bell(r)], ['squeal', () => squeal(r)]]; for (let k = 0; k < 6; k++) jobs.push(['hard' + k, () => step(r, false, k)], ['soft' + k, () => step(r, true, k)]);
    for (const [k, f] of jobs) { make(k, f()); await new Promise((q) => setTimeout(q)); } // a little at a time, so the picture never stops
    const files = [...LOOPS, ...Object.entries(SHOTS).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => k + i))];
    await Promise.all(files.map(async (k) => { try { this.buf.set(k, await c.decodeAudioData(await (await fetch(`sounds/${k}.m4a`)).arrayBuffer())); } catch { console.warn('No sound: ' + k); } }));
  }
  set(on: boolean, volume: number) { this.on = on; this.volume = volume; if (on) void this.start(); this.level(); }
  private level() { if (this.ctx) this.master.gain.setTargetAtTime(this.on ? this.volume ** 1.6 * 2.5 : 0, this.ctx.currentTime, 0.15); }

  /** How much stands between you and a sound: 0 nothing, 1 a whole building. */
  private wall(p: V3): number {
    const e = this.ear, dx = p.x - e.x, dy = p.y - e.y, dz = p.z - e.z, d = Math.hypot(dx, dz), n = Math.min(60, Math.ceil(d / 3)) || 1; let m = 0; for (let i = 1; i < n; i++) { const t = i / n, b = this.w.occ.at(e.x + dx * t, e.z + dz * t); if (b >= 0 && this.w.occ.height[b + 1] > e.y + dy * t && ++m > 2) break; } return clamp((m * Math.max(3, d / n)) / 8);
  }
  private dist(p: V3) { return Math.hypot(p.x - this.ear.x, p.y - this.ear.y, p.z - this.ear.z); }
  private dull(d: number, wall: number) { return 19000 * Math.exp(-d / 110) * (1 - 0.965 * Math.sqrt(wall)) + 260; }
  /** A single sound, once. */
  private shot(k: string, p: V3, gain: number, ref: number, max: number, rate = 1) {
    const c = this.ctx!, b = this.buf.get(k), d = this.dist(p), wall = d < max ? this.wall(p) : 1, g = gain * fade(d, ref, max) * (1 - 0.6 * wall); if (!b || g < 0.002) return; const s = c.createBufferSource(), f = c.createBiquadFilter(), o = c.createGain(), pan = panner(c), t = c.currentTime;
    s.buffer = b; s.playbackRate.value = rate; f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.value = this.dull(d, wall); o.gain.value = g; pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z; s.connect(f).connect(o).connect(pan).connect(this.life); o.connect(this.wet); s.start(t); s.onended = () => { pan.disconnect(); o.disconnect(); }; const n = k.replace(/\d+$/, ''); this.log.set(n, (this.log.get(n) ?? 0) + 1);
  }
  private some(k: string, n: number) { return k + Math.floor(this.r() * n); }
  private r() { return h(this.seed++, 555); }
  /** A lasting sound at a place. Whatever is not asked for again fades away. */
  private spot(id: string, bufs: string[], p: V3, gain: number, ref: number, max: number, ...mix: [number, number][]) {
    const d = this.dist(p), wall = d < max ? this.wall(p) : 1, g = gain * fade(d, ref, max) * (1 - 0.72 * wall); if (g < 0.0015 || bufs.some((b) => !this.buf.has(b))) return; let v = this.spots.get(id); if (!v) this.spots.set(id, (v = new Voice(this.ctx!, this.life, this.wet, bufs.map((b) => this.buf.get(b)), this.seed++)));
    this.want.add(id); v.wall += (wall - v.wall) * 0.15; v.set(p, g, this.dull(d, v.wall), ...(mix.length ? mix : bufs.map((): [number, number] => [1, 1])));
  }
  /** A sound from everywhere: two unrelated copies, one for each ear. */
  private bed(k: string, gain: number, cut = 0) {
    const c = this.ctx!, b = this.buf.get(k); let g = this.beds.get(k); if (!g) { if (!b || gain < 0.001) return; g = c.createGain(); g.gain.value = 0; g.connect(this.master); this.beds.set(k, g); const [a, z] = seam(b); for (const s of [-1, 1]) { const src = c.createBufferSource(), pan = c.createStereoPanner(), f = c.createBiquadFilter(); src.buffer = b; src.loop = true; src.loopStart = a; src.loopEnd = z; src.playbackRate.value = 1 + s * 0.013; pan.pan.value = s * 0.8; f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.value = cut || 18000; src.connect(f).connect(pan).connect(g); src.start(0, a + (z - a) * (0.5 + s * 0.27)); } }
    g.gain.setTargetAtTime(gain, c.currentTime, 0.7);
  }

  update(dt: number, n: Now) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.on) return; this.acc += dt; if (this.acc < TICK) return; const el = this.acc; this.acc = 0; const t = c.currentTime, q = n.cam.position, L = c.listener, m = n.cam.matrixWorld.elements;
    // On foot you hear with your own ears. From above you listen from halfway down to what you look at.
    const k = n.walking ? 0 : 0.5; this.ear = { x: q.x + (n.target.x - q.x) * k, y: q.y + (n.target.y - q.y) * k, z: q.z + (n.target.z - q.z) * k }; const e = this.ear, high = n.walking ? 0 : clamp((e.y - 12) / 160);
    if (L.positionX) { L.positionX.setTargetAtTime(e.x, t, 0.03); L.positionY.setTargetAtTime(e.y, t, 0.03); L.positionZ.setTargetAtTime(e.z, t, 0.03); L.forwardX.setTargetAtTime(-m[8], t, 0.03); L.forwardY.setTargetAtTime(-m[9], t, 0.03); L.forwardZ.setTargetAtTime(-m[10], t, 0.03); L.upX.setTargetAtTime(m[4], t, 0.03); L.upY.setTargetAtTime(m[5], t, 0.03); L.upZ.setTargetAtTime(m[6], t, 0.03); } else { L.setPosition(e.x, e.y, e.z); L.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]); }
    this.life.gain.setTargetAtTime(n.running ? 1 : 0.12, t, 0.4); this.want.clear(); const summer = clamp(0.5 - 0.5 * Math.cos(((n.day - 15) / 365) * 2 * Math.PI) * 1.4), leafy = clamp((summer - 0.3) * 3);
    if ((this.slow -= el) < 0) { this.slow = 0.5; this.surroundings(n, high, leafy); this.streets(n); }
    this.vehicles(n, el); if (n.running) { this.crowd(n); this.steps(n, el); this.wild(n, el, summer); } this.building(n);
    for (const [id, v] of this.spots) if (!this.want.has(id) && !id.startsWith('road')) { v.end(); this.spots.delete(id); }
  }
  /** Wind, leaves, the hum of the rest of Sofia, and how much the walls around you echo. */
  private surroundings(n: Now, high: number, leafy: number) {
    const e = this.ear, w = this.w; this.near = w.trees.filter(([x, z]) => Math.abs(x - e.x) < 60 && Math.abs(z - e.z) < 60); let green = 0; for (const [x, z, s] of this.near) green += s * fade(Math.hypot(x - e.x, z - e.z), 9, 45); green = clamp(green / 3.5) * (1 - high);
    let r = 0; for (let a = 0; a < 12; a++) for (let d = 3; d < 32; d += 3) if (w.occ.at(e.x + Math.cos(a * 0.5236) * d, e.z + Math.sin(a * 0.5236) * d) >= 0) { r += 1 - d / 40; break; } this.shut = n.walking ? clamp(r / 7) : 0; this.room.gain.setTargetAtTime(0.1 + this.shut * 0.55, this.ctx!.currentTime, 0.6);
    const busy = clamp(w.sim.net.total / 4500, 0.3, 1.2) * (0.3 + 0.7 * rush(n.hour)); this.bed('city', busy * (0.09 + high * 0.24), 420); this.bed('wind', 0.05 + high * 0.28); this.bed('leaves', green * (0.05 + leafy * 0.26)); this.bed('birds', green * (0.3 + leafy * 0.7) * (1 - n.night) * 0.4);
  }
  /** Streets further off: the traffic they carry, heard from four sides. */
  private streets(n: Now) {
    const e = this.ear, busy = rush(n.hour), Q = this.w.sim.net.roadQ, sum = [0, 1, 2, 3].map(() => ({ g: 0, x: 0, z: 0, wall: 0 })), v = { x: 0, y: 0.6, z: 0 };
    for (const r of this.roads) { const dx = r.x - e.x, dz = r.z - e.z, d2 = dx * dx + dz * dz; if (d2 > 48400) continue; const i = Q[r.r] * r.w * clamp((Math.sqrt(d2 + e.y * e.y) - 35) / 60); if (i < 12) continue; /* close by you hear the cars themselves */ const p = i / (d2 + e.y * e.y + 500); if (p < 0.002) continue; v.x = r.x; v.z = r.z; const wall = this.wall(v), a = p * (1 - 0.85 * wall), s = sum[Math.floor((Math.atan2(dz, dx) / Math.PI + 1) * 2) & 3]; s.g += a; s.x += r.x * a; s.z += r.z * a; s.wall += wall * a; }
    sum.forEach((s, i) => { const id = 'road' + i; let o = this.spots.get(id); if (s.g < 0.003) { o?.set({ x: e.x, y: 0, z: e.z }, 0, 400); return; } if (!this.buf.has('city')) return; if (!o) this.spots.set(id, (o = new Voice(this.ctx!, this.life, this.wet, [this.buf.get('city')], this.seed++))); const x = s.x / s.g, z = s.z / s.g, d = Math.hypot(x - e.x, z - e.z); o.set({ x, y: 1, z }, Math.min(0.4, Math.sqrt(s.g * busy) * 0.2), this.dull(d * 0.8, (s.wall / s.g) * 0.7), [1, 1 + i * 0.02]); });
  }
  private vehicles(n: Now, el: number) {
    const e = this.ear, list: { c: Vehicle; g: number; d: number; p: V3; wall: number }[] = [], runs = new Map([...this.w.fleet.runs.values()].map((r) => [r.v, r]));
    this.next.horn -= el; if (n.running) for (const c of this.w.traffic.cars) { if (!c.alive || Math.max(Math.abs(c.x), Math.abs(c.z)) > HALF + 40) continue; const p = { x: c.x, y: 0.6, z: c.z }, d = this.dist(p), big = c.mode === 'tram' ? 2.4 : c.mode === 'car' ? 1 : 2, max = 90 + big * 35; if (d > max) continue; const f = fade(d, 4 + big * 2.5, max); if (f * big * (0.25 + c.v / 8) > 0.012) list.push({ c, d, p, wall: 0, g: f }); 
      // Brakes, bells and impatient drivers.
      const was = this.brakes.get(c) ?? c.v; this.brakes.set(c, c.v); if (d < 80) { if (c.mode === 'tram') { const T = this.rail.get(c) ?? { a: 0, sing: 0, ring: 5 + this.r() * 25 }, a = Math.atan2(c.dz, c.dx), turn = Math.abs(Math.atan2(Math.sin(a - T.a), Math.cos(a - T.a))) / el; T.a = a; T.sing -= el; T.ring -= el; if (T.sing < 0 && ((c.v > 1.5 && turn > 0.1 && turn < 2) || (was >= 2.2 && c.v < 2.2))) { T.sing = 4 + this.r() * 5; this.shot('squeal', p, 0.24, 14, 90, 0.9 + this.r() * 0.2); } if (T.ring < 0) { T.ring = 20 + this.r() * 40; this.shot('bell', p, 0.35, 12, 90); } this.rail.set(c, T); } }
      if (c.mode === 'car' && c.v < 0.4 && c.stuck > 3 && d < 100 && this.next.horn < 0 && n.hour > 7 && n.hour < 22) { this.next.horn = 25 + this.r() * 60; this.shot(this.r() < 0.7 ? 'horn0' : 'horn1', p, 0.32, 13, 110, 0.86 + h(c.salt, 3) * 0.3); } }
    for (const [id, was] of this.doors) if (!this.w.fleet.runs.has(id) || was < 0) this.doors.delete(id);
    for (const [v, r] of runs) { const was = this.doors.get(r.id) ?? 0, side = { x: v.x - v.dz * 1.4, y: 1.3, z: v.z + v.dx * 1.4 }; if (n.running) { if (was === 0 && r.open > 0) this.shot('open0', side, 0.5, 8, 70, r.m < 2 ? 0.92 : 1.12); if (was === 1 && r.open < 1) this.shot('close0', side, 0.5, 8, 70, r.m < 2 ? 0.92 : 1.12); } this.doors.set(r.id, r.open); }
    list.sort((a, b) => b.g - a.g); const top = new Set(list.slice(0, CARS).map((o) => o.c)); for (const [c, v] of this.cars) if (!top.has(c)) { v.end(); this.cars.delete(c); }
    for (const { c, d, g, p } of list.slice(0, CARS)) {
      const old = c.mode === 'car' && c.model === 3, run = runs.get(c), kind = c.mode === 'tram' ? 'tram' : c.mode === 'car' ? (old ? 'lada' : 'engine') : 'bus'; let v = this.cars.get(c); if (!v) { if (!this.buf.has(kind) || !this.buf.has('tyres')) continue; this.cars.set(c, (v = new Voice(this.ctx!, this.life, this.wet, [this.buf.get(kind), this.buf.get('tyres')], this.seed++))); v.wall = this.wall(p); }
      v.wall += (this.wall(p) - v.wall) * 0.2; const wall = v.wall, was = this.pace.get(c) ?? c.v, pull = clamp((c.v - was) / el / 2.4); this.pace.set(c, was + (c.v - was) * 0.5);
      const toward = d > 2 ? (c.v * (c.dx * (e.x - c.x) + c.dz * (e.z - c.z))) / d : 0, dop = 340 / (340 - toward), own = 0.93 + h(c.salt, 12) * 0.14, s = clamp(c.v / 11), base = 2.1 * g * (1 - 0.72 * wall), cut = this.dull(d, wall);
      if (kind === 'tram') { v.set(p, base, cut, [0.12 + s * 0.85, (0.72 + s * 0.4) * dop * own], [s * 0.35, 0.55 * dop]); continue; }
      const gear = c.v < 3 ? 0 : c.v < 6 ? 1 : c.v < 9.5 ? 2 : 3, lo = [0, 2, 4.4, 7][gear], hi = [3, 6, 9.5, 15][gear], rev = c.v < 0.3 ? 0 : 0.35 + 0.65 * clamp((c.v - lo) / (hi - lo)), heavy = kind === 'bus', quiet = run ? (run.m > 1 ? 0.6 : 1) : c.mode === 'truck' ? 1.1 : old ? 0.95 : c.model === 2 ? 0.75 : 0.4;
      v.set(p, base, cut, [quiet * (heavy ? 0.5 : 0.42) * (0.55 + 0.3 * rev + 0.6 * pull), (1 + rev * (heavy ? 0.75 : 1.5)) * dop * own * (run && run.m > 1 ? 1.12 : 1)], [(heavy ? 1.1 : 0.9) * s ** 1.4, (0.75 + s * 0.35) * dop * own * (heavy ? 0.8 : 1)]);
    }
  }
  private pace = new WeakMap<Vehicle, number>(); /** Trams ring now and then, and their wheels sing in curves. */ private rail = new WeakMap<Vehicle, { a: number; sing: number; ring: number }>();
  private awake(p: Ped, night: number) { return p.job ? p.job.k !== 'ride' : h(p.salt, 30) >= night * 0.72; }
  /** Voices come from where people stand together: the more of them, the louder. */
  private crowd(n: Now) {
    const e = this.ear, cells = new Map<number, { n: number; x: number; z: number }>(); for (const p of this.w.people.peds) { if (p.m === DOG || Math.abs(p.x - e.x) > 45 || Math.abs(p.z - e.z) > 45 || !this.awake(p, n.night)) continue; const k = Math.floor(p.x / 14) * 1000 + Math.floor(p.z / 14); let c = cells.get(k); if (!c) cells.set(k, (c = { n: 0, x: 0, z: 0 })); c.n++; c.x += p.x; c.z += p.z; }
    const top = [...cells.entries()].filter(([, c]) => c.n > 2).map(([k, c]) => { const p = { x: c.x / c.n, y: 1.5, z: c.z / c.n }; return { k, p, n: c.n, s: c.n * fade(this.dist(p), 8, 60) * (this.spots.has('talk' + k) ? 1.5 : 1) }; }).sort((a, b) => b.s - a.s).slice(0, 4);
    for (const c of top) this.spot('talk' + c.k, ['crowd'], c.p, 0.62 * clamp(((c.n - 2) / 6) ** 0.8, 0, 1.3), 7, 45, [1, 0.94 + h(c.k, 8) * 0.12]);
    const play = clamp((n.hour - 9) * 1.5) * clamp((20 - n.hour) * 1.5); if (play > 0) this.yards.map(([x, z]) => ({ x, y: 1, z })).map((p) => ({ p, d: this.dist(p) })).filter((q) => q.d < 110).sort((a, b) => a.d - b.d).slice(0, 2).forEach(({ p }) => this.spot('kids' + p.x.toFixed(), ['kids'], p, 0.5 * play, 14, 110));
  }
  private get yards(): P[] { return (this.yard ??= [...this.w.map.areas.filter((a) => a.a === 'play').map((a) => centroid(a.p)), ...this.w.map.estates.filter((a) => /Kindergarten|School/.test(a.use)).map((a) => centroid(a.p))]); } private yard: P[] | null = null;
  private floor(x: number, z: number): 'hard' | 'soft' | 'gravel' { const k = this.w.ground.kind(x, z); return k.road || k.walk || k.hard ? 'hard' : k.grass ? 'soft' : 'gravel'; }
  private tread(x: number, z: number, gain: number, rate: number, y: number) { const f = this.floor(x, z); this.shot(f === 'gravel' ? 'gravel0' : this.some(f, 6), { x, y, z }, gain * (f === 'soft' ? 0.55 : f === 'gravel' ? 0.5 : 1), 2.5, 24, rate * (0.93 + this.r() * 0.14)); }
  /** Your own feet, and those of whoever walks past you. */
  private steps(n: Now, el: number) {
    const e = this.ear; if (!n.walking) { this.mine = null; return; } if (this.mine) { const d = Math.hypot(e.x - this.mine[0], e.z - this.mine[1]); if (d < 3) this.walked += d; const run = d / el > 4.5; if (this.walked > (run ? 1.55 : 0.82)) { this.walked = 0; this.tread(e.x, e.z, run ? 0.6 : 0.42, 1, e.y - 1.6); } } this.mine = [e.x, e.z];
    const by = this.w.people.peds.filter((p) => Math.abs(p.x - e.x) < 16 && Math.abs(p.z - e.z) < 16).sort((a, b) => (a.x - e.x) ** 2 + (a.z - e.z) ** 2 - (b.x - e.x) ** 2 - (b.z - e.z) ** 2).slice(0, 6); for (const p of by) { const k = Math.floor(p.ph / Math.PI), was = this.feet.get(p); this.feet.set(p, k); if (was === undefined || was === k || p.still || p.m === DOG || p.go < 0.25 || !this.awake(p, n.night)) continue; const L = PEOPLE[p.m].look as { female?: boolean; kid?: boolean }; this.tread(p.x, p.z, 0.6, L.kid ? 1.25 : L.female ? 1.14 : 0.95, p.y); }
  }
  /** Birds, pigeons, dogs and crickets. */
  private wild(n: Now, el: number, summer: number) {
    const e = this.ear, day = 1 - n.night, dawn = clamp(1 - Math.abs(n.hour - 6) / 2.5) + clamp(1 - Math.abs(n.hour - 20) / 2), low = e.y < 45;
    if ((this.next.bird -= el) < 0) { const N = this.near.length; this.next.bird = 0.7 + (this.r() * 7) / (0.6 + Math.min(N, 40) / 12); if (N && low && this.r() < day + dawn * 0.4) { const [x, z, s] = pick(this.near, this.r()), sing = summer > 0.15 && n.day < 215 && this.r() < 0.12 + dawn * 0.5, crow = !sing && this.r() < 0.05 + 0.16 * (1 - summer); this.shot(sing ? this.some('blackbird', SHOTS.blackbird) : crow ? this.some('crow', SHOTS.crow) : this.some('sparrow', SHOTS.sparrow), { x, y: 3 + s * 3, z }, sing ? 0.5 : crow ? 0.4 : 0.42, 12, 75, 0.95 + this.r() * 0.1); } }
    if ((this.next.coo -= el) < 0) { this.next.coo = 9 + this.r() * 22; if (low && day > 0.6 && summer > 0.1) { const a = this.r() * 6.28, d = 14 + this.r() * 30, x = e.x + Math.cos(a) * d, z = e.z + Math.sin(a) * d; if (this.w.occ.at(x, z) >= 0) this.shot('coo0', { x, y: Math.max(e.y, Math.min(20, this.w.occ.heightAt(x, z)) + 1), z }, 0.32, 16, 80, 0.95 + this.r() * 0.08); } }
    if ((this.next.bark -= el) < 0) { this.next.bark = 7 + this.r() * 20; const dogs = this.w.people.peds.filter((p) => p.m === DOG && this.dist(p) < 75 && this.awake(p, n.night)); if (dogs.length) { const p = pick(dogs, this.r()), big = h(p.salt, 6) < 0.5, times = 1 + Math.floor(this.r() * 4), rate = 0.88 + h(p.salt, 7) * 0.24, k = (big ? 'woof' : 'yap') + Math.floor(this.r() * 3); for (let i = 0; i < times; i++) setTimeout(() => { if (this.ctx && this.on) this.shot(k, { x: p.x, y: 0.6, z: p.z }, 0.6, 10, 85, rate); }, i * (330 + 260 * h(p.salt, 9 + i))); } }
    this.w.people.flocks.forEach((f, i) => { const up = f.fly > 0; if (up && !this.flying[i]) this.shot('wings', { x: f.x, y: 1.2, z: f.z }, 0.7, 7, 50); this.flying[i] = up; });
    const warm = clamp((summer - 0.6) * 3.5) * n.night; if (warm > 0 && low) this.near.filter(([x, z]) => this.w.ground.kind(x, z).grass).sort((a, b) => (a[0] - e.x) ** 2 + (a[1] - e.z) ** 2 - (b[0] - e.x) ** 2 - (b[1] - e.z) ** 2).slice(0, 2).forEach(([x, z], i) => this.spot(`cricket${x.toFixed()},${z.toFixed()}`, ['crickets'], { x, y: 0.2, z }, 0.3 * warm, 10, 60, [1, 0.96 + i * 0.07]));
  }
  /** Building sites and roadworks, in working hours. */
  private building(n: Now) {
    if (n.hour < 7.5 || n.hour > 18.5 || !n.running) return; const { sim, map } = this.w, e = this.ear, all: V3[] = []; sim.s.b.forEach((b, i) => { if (b.works === 'works') all.push({ x: sim.pos[i][0], y: 6, z: sim.pos[i][1] }); });
    map.roads.forEach((r, i) => { if (!(sim.s.streets[i].t > 0)) return; let best: P | null = null, bd = 1e9; for (const q of r.p) { const d = (q[0] - e.x) ** 2 + (q[1] - e.z) ** 2; if (d < bd) { bd = d; best = q; } } if (best) all.push({ x: best[0], y: 1, z: best[1] }); }); map.bins.forEach((b, i) => { if (sim.s.bins[i].works > 0) all.push({ x: b.x, y: 1, z: b.z }); });
    // A site's own walls do not muffle it: work goes on outside, on the scaffolding.
    all.map((p) => ({ p, d: this.dist(p) })).filter((q) => q.d < 130).sort((a, b) => a.d - b.d).slice(0, 2).forEach(({ p, d }) => { const k = Math.min(1, 14 / (d || 1)), at = p.y > 2 ? { x: p.x + (e.x - p.x) * k, y: 5, z: p.z + (e.z - p.z) * k } : p; this.spot(`works${p.x.toFixed()},${p.y}`, ['works'], at, 0.5, 14, 130); });
  }
}
