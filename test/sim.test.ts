import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim, CONSENT_NEEDED } from '../src/sim.ts';
import type { CityMap } from '../src/map.ts';

const map: CityMap = JSON.parse(readFileSync(new URL('../public/maps/banishora.json', import.meta.url), 'utf8'));
const run = (days: number, set?: (s: Sim) => void) => { const s = new Sim(map.buildings, map.bins); set?.(s); for (let i = 0; i < days; i++) s.tickDay(); return s; };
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
  const off = run(365), strict = run(365, (s) => (s.s.policy.balcony = 2));
  const chaos = (s: Sim) => avg(s.s.b.filter((b) => b.kind === 'panel').map((b) => b.chaos));
  assert.ok(chaos(strict) < chaos(off) - 0.2 && chaos(strict) > 0.05);
  assert.ok(strict.moodParts().rules < off.moodParts().rules);
});

test('a vacancy tax moves abandoned houses, and construction finishes', () => {
  const off = run(1095), tax = run(1095, (s) => (s.s.policy.vacant = 1));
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
  const a = run(50), b = new Sim(map.buildings, map.bins, JSON.parse(JSON.stringify(a.s)));
  assert.deepEqual(a.s, b.s);
});
