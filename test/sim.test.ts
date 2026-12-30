import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim, CONSENT_NEEDED } from '../src/sim.ts';
import type { CityMap } from '../src/map.ts';

const map: CityMap = JSON.parse(readFileSync(new URL('../public/maps/banishora.json', import.meta.url), 'utf8'));
const run = (days: number, set?: (s: Sim) => void) => { const s = new Sim(map); set?.(s); for (let i = 0; i < days; i++) s.tickDay(); return s; };
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

test('garbage: neglect piles up, enough trucks clean the streets', () => {
  const none = run(120, (s) => (s.s.policy.trucks = 0)), start = run(120), many = run(120, (s) => (s.s.policy.trucks = 5));
  const over = (s: Sim) => s.s.bins.filter((b) => b.fill > 1).length;
  console.log('overflowing sites', over(none), over(start), over(many), 'litter', avg(none.s.litter), avg(start.s.litter), avg(many.s.litter));
  assert.ok(over(none) > over(start) && over(start) > over(many));
  assert.ok(avg(none.s.litter) > avg(start.s.litter) && avg(start.s.litter) > avg(many.s.litter));
});

test('renovation needs consent, then a tender, then months of works', () => {
  const s = run(0), i = s.s.b.findIndex((b) => b.kind === 'panel' && b.works === 'none'), b = s.s.b[i];
  s.s.money = 5e6;
  assert.equal(s.offerRenovation(i), null);
  const seen: string[] = []; let days = 0;
  while (b.works !== 'done' && days++ < 2000) { s.tickDay(); if (seen.at(-1) !== b.works) seen.push(b.works); if (b.works !== 'consent') assert.ok(b.consent >= CONSENT_NEEDED); }
  console.log('renovation took', days, 'days');
  assert.deepEqual(seen, ['consent', 'tender', 'works', 'done']);
  assert.ok(days > 150 && b.chaos === 0);
});

test('balcony rules work slowly and cost goodwill', () => {
  const off = run(365), strict = run(365, (s) => s.setPolicy('balcony', 2));
  const chaos = (s: Sim) => avg(s.s.b.filter((b) => b.kind === 'panel').map((b) => b.chaos));
  assert.ok(chaos(strict) < chaos(off) - 0.2 && chaos(strict) > 0.05);
  assert.ok(strict.moodParts().rules < off.moodParts().rules);
});

test('a vacancy tax moves abandoned houses, and construction finishes', () => {
  const off = run(1095), tax = run(1095, (s) => s.setPolicy('vacant', 1));
  const left = (s: Sim) => s.s.b.filter((b) => b.derelict).length;
  console.log('derelict after 3 years', left(off), 'vs with tax', left(tax));
  assert.ok(left(tax) < left(off));
  assert.ok(map.buildings.every((d, i) => d.k !== 'site' || tax.s.b[i].build === 1));
});

test('budget is playable: the starting policies neither bankrupt nor enrich the city quickly', () => {
  const s = run(365);
  console.log('money after a year', Math.round(s.s.money), 'approval', s.s.approval.toFixed(2));
  assert.ok(s.s.money > 0 && s.s.money < 4e6);
  assert.ok(s.s.approval < 0.5, 'doing nothing should not make people happy');
  const good = run(730, (g) => Object.assign(g.s.policy, { trucks: 5, roads: 2, greens: 2, reno: 2 }));
  console.log('well run for two years', good.s.approval.toFixed(2), Math.round(good.s.money));
  assert.ok(good.s.approval > s.s.approval + 0.12);
});

test('state survives saving', () => {
  const a = run(50), b = new Sim(map, JSON.parse(JSON.stringify(a.s)));
  assert.deepEqual(a.s, b.s);
});

test('renovation support explains itself and can be won', () => {
  const s = run(0), old = s.s.b.map((_, i) => i).filter((i) => ['panel', 'brick'].includes(s.s.b[i].kind) && s.s.b[i].works === 'none');
  const goals = old.map((i) => s.consentGoal(i)); console.log('would sign on day one', (avg(goals) * 100).toFixed(0) + '%', 'best', (Math.max(...goals) * 100).toFixed(0) + '%');
  old.forEach((i) => s.offerRenovation(i)); for (let d = 0; d < 365; d++) s.tickDay();
  const ok = (q: Sim) => old.filter((i) => q.s.b[i].works !== 'consent').length, half = ok(s);
  const f = run(0); old.forEach((i) => { f.offerRenovation(i); f.payInFull(i); }); for (let d = 0; d < 365; d++) f.tickDay();
  console.log('agreed within a year', half, 'of', old.length, '- with the city paying in full', ok(f)); assert.ok(half > old.length * 0.15 && half < old.length * 0.9 && ok(f) > half);
});

test('streets: varied at the start, neglect wrecks them, the programme renews them', () => {
  const s = run(0), c = s.s.streets.slice(0, map.roads.length).map((q) => q.c); assert.ok(c.filter((x) => x > 0.7).length > 25 && c.filter((x) => x < 0.3).length > 25);
  assert.equal(new Set(s.s.streets.map((q) => q.m)).size, 5);
  const none = run(730, (q) => q.setPolicy('roads', 0)), full = run(730, (q) => q.setPolicy('roads', 3)); console.log('streets start', s.metrics().roads.toFixed(2), 'neglected', none.metrics().roads.toFixed(2), 'full', full.metrics().roads.toFixed(2));
  assert.ok(none.metrics().roads < s.metrics().roads && full.metrics().roads > s.metrics().roads + 0.2);
});

test('policy status goes from notice to a measured pace', () => {
  const s = run(20); s.setPolicy('balcony', 2); s.tickDay(); assert.match(s.status('balcony').pace, /takes effect in 29 days/); const a = s.metrics().balcony;
  for (let i = 0; i < 28; i++) s.tickDay(); assert.ok(s.metrics().balcony >= a, 'nothing changes during the notice'); for (let i = 0; i < 120; i++) s.tickDay(); console.log(s.status('balcony').pace); assert.match(s.status('balcony').pace, /^Falling/);
});

test('graffiti: spreads when ignored, painting over leaves patches, proper cleaning keeps walls clear', () => {
  const at = (level: number) => run(365, (s) => { s.s.money = 5e6; s.s.policy.graffiti = level; }), start = run(0).tagAvg(), none = at(0), buff = at(1), clean = at(2), patches = (s: Sim) => avg(s.s.b.map((b) => b.buff));
  console.log('graffiti start', start.toFixed(2), 'left alone', none.tagAvg().toFixed(2), 'painted over', buff.tagAvg().toFixed(2), 'cleaned', clean.tagAvg().toFixed(2), 'patches', patches(buff).toFixed(2));
  assert.ok(none.tagAvg() > start && buff.tagAvg() < start && clean.tagAvg() < buff.tagAvg());
  assert.ok(patches(buff) > 0.05 && patches(clean) < 0.01);
  const s = run(0), i = s.s.b.reduce((m, b, k) => (b.tags > s.s.b[m].tags ? k : m), 0), money = s.s.money; assert.equal(s.cleanWalls(i), null); assert.ok(s.s.b[i].tags === 0 && s.s.money < money); assert.notEqual(s.cleanWalls(i), null);
});

test('saves from before graffiti still load', () => {
  const old = JSON.parse(JSON.stringify(run(30).s)); delete old.policy.graffiti; for (const b of old.b) { delete b.tags; delete b.buff; }
  const s = new Sim(map, old); for (let i = 0; i < 40; i++) s.tickDay(); assert.ok(Number.isFinite(s.tagAvg()) && s.tagAvg() > 0 && Number.isFinite(s.s.money)); assert.ok(s.s.b.every((b) => Number.isFinite(b.tags) && Number.isFinite(b.buff)));
});
