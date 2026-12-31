import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Owners } from '../src/owners.ts';
import { Surface } from '../src/surface.ts';
import { centroid } from '../src/map.ts';
import { Sim, CONSENT_NEEDED, PAINT_DAYS } from '../src/sim.ts';
import type { CityMap } from '../src/map.ts';

const map: CityMap = JSON.parse(readFileSync(new URL('../public/maps/banishora.json', import.meta.url), 'utf8'));
const run = (days: number, set?: (s: Sim) => void) => { const s = new Sim(map); set?.(s); for (let i = 0; i < days; i++) s.tickDay(); return s; };
/** Ticket income moves a little every day; leave the buses in the depot where a test counts every euro. */
const noBuses = (s: Sim) => { for (const b of s.s.bus.buses) b.line = -1; s.setPrice(2); return s; };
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
  s.s.budget.tax += 5e6;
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

const spend = (s: Sim, days: number, yearly: (s: Sim) => void) => { yearly(s); for (let i = 0, y = s.s.budget.year; i < days; i++) { s.tickDay(); if (s.s.budget.year !== y) { y = s.s.budget.year; yearly(s); } } return s; };

test('a budget year: the total is fixed, upkeep is set aside, leftovers vanish on 1 January', () => {
  const s = noBuses(run(0)), total = s.total(), free = s.free(); assert.ok(free > 0 && Math.abs(s.s.budget.tax + s.s.budget.grants - s.upkeep() * (s.daysLeft() / 365) - free) < 1);
  for (let i = 0; i < 100; i++) s.tickDay(); assert.equal(s.total(), total); assert.ok(Math.abs(s.free() - free) < 1, 'paying the planned upkeep does not touch free money');
  while (s.s.budget.year === 2027) s.tickDay(); assert.equal(s.date.toISOString().slice(0, 10), '2028-01-01'); assert.ok(Math.abs(s.s.past[0].lost - free) < 2); assert.ok(Math.abs(s.total() - s.taxes().total) < s.total() * 0.01); assert.equal(s.s.budget.projects, 0);
});

test('spending can never exceed the budget', () => {
  const s = run(0); assert.equal(s.launch('streets', 5), null); while (s.launch('streets', 15) === null); assert.ok(s.free() >= 0);
  for (let v = 6; v > 0; v--) s.setPolicy('trucks', v); assert.ok(s.free() >= -1); assert.ok(s.s.budget.paid.length > 0 && s.s.budget.paid.reduce((a, p) => a + p.cost, 0) === s.s.budget.projects);
  s.s.policy.trucks = 6; s.s.policy.greens = 3; s.s.policy.roads = 2; s.s.policy.graffiti = 2; s.s.b.forEach((b) => { b.rich = 0; b.shops &&= b.shops.map(() => 'vacant'); }); while (s.s.budget.year === 2027) s.tickDay(); assert.ok(s.upkeep() <= s.total(), 'services shrink to fit a poor year');
});

test('funding pays at once and then every January until it ends', () => {
  const s = run(0), f = s.free(); assert.equal(s.takeGrant('roads'), null); assert.equal(Math.round(s.free() - f), 300000); assert.notEqual(s.takeGrant('roads'), null);
  const got: number[] = []; for (let y = 2027; y < 2030; ) { s.tickDay(); if (s.s.budget.year !== y) { y = s.s.budget.year; got.push(s.s.budget.grants); } } assert.deepEqual(got, [300000, 0, 0]);
});

test('tax follows the neighbourhood', () => {
  const s = run(0), t = (k: string) => { const a = s.s.b.map((_, i) => i).filter((i) => s.s.b[i].kind === k && s.homes[i] > 20); return a.reduce((n, i) => n + s.taxOf(i).homes, 0) / a.reduce((n, i) => n + s.homes[i], 0); }; assert.ok(t('newb') > t('panel') * 1.6, 'new flats bring more than old ones');
  const empty = (q: Sim) => q.s.b.flatMap((b) => b.shops ?? []).filter((x) => x === 'vacant').length, left = run(1500, (q) => { for (const k of ['trucks', 'roads', 'greens'] as const) q.setPolicy(k, 0); });
  const good = spend(run(0), 1500, (q) => { q.setPolicy('trucks', 4); q.setPolicy('greens', 2); q.launch('blocks', 10); for (let i = 0; i < 4; i++) q.launch('streets', 5); });
  const k = (q: Sim) => Math.round(q.taxes().total / 1000); console.log('tax a year, thousand euro: start', k(s), 'neglected', k(left), 'cared for', k(good), '| empty shops', empty(s), empty(left), empty(good), '| approval', left.s.approval.toFixed(2), good.s.approval.toFixed(2));
  assert.ok(k(left) < k(s) && k(good) > k(s) * 1.3 && empty(good) < empty(s) && empty(left) > empty(s)); assert.ok(good.s.approval > left.s.approval + 0.2);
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

test('streets: varied at the start, neglect wrecks them, projects renew them', () => {
  const s = run(0), c = s.s.streets.slice(0, map.roads.length).map((q) => q.c); assert.ok(c.filter((x) => x > 0.7).length > 25 && c.filter((x) => x < 0.3).length > 25);
  assert.equal(new Set(s.s.streets.map((q) => q.m)).size, 5);
  const none = run(730, (q) => q.setPolicy('roads', 0)), full = spend(run(0), 730, (q) => { q.setPolicy('roads', 2); while (q.launch('streets', 5) === null); }); console.log('streets start', s.metrics().roads.toFixed(2), 'neglected', none.metrics().roads.toFixed(2), 'full', full.metrics().roads.toFixed(2));
  assert.ok(none.metrics().roads < s.metrics().roads && full.metrics().roads > s.metrics().roads + 0.15);
});

test('policy status goes from notice to a measured pace', () => {
  const s = run(20); s.setPolicy('balcony', 2); s.tickDay(); assert.match(s.status('balcony').pace, /takes effect in 29 days/); const a = s.metrics().balcony;
  for (let i = 0; i < 28; i++) s.tickDay(); assert.ok(s.metrics().balcony >= a, 'nothing changes during the notice'); for (let i = 0; i < 120; i++) s.tickDay(); console.log(s.status('balcony').pace); assert.match(s.status('balcony').pace, /^Falling/);
});

test('graffiti: spreads when ignored, painting over leaves patches, proper cleaning keeps walls clear', () => {
  const at = (level: number) => run(365, (s) => { s.s.policy.graffiti = level; }), start = run(0).tagAvg(), none = at(0), buff = at(1), clean = at(2), patches = (s: Sim) => avg(s.s.b.map((b) => b.buff));
  console.log('graffiti start', start.toFixed(2), 'left alone', none.tagAvg().toFixed(2), 'painted over', buff.tagAvg().toFixed(2), 'cleaned', clean.tagAvg().toFixed(2), 'patches', patches(buff).toFixed(2));
  assert.ok(none.tagAvg() > start && buff.tagAvg() < start && clean.tagAvg() < buff.tagAvg());
  assert.ok(patches(buff) > 0.05 && patches(clean) < 0.01);
  const s = run(0), i = s.s.b.reduce((m, b, k) => (b.tags > s.s.b[m].tags ? k : m), 0), money = s.free(); assert.equal(s.cleanWalls(i), null); assert.ok(s.s.b[i].tags === 0 && s.free() < money); assert.notEqual(s.cleanWalls(i), null);
});

test('saves from before graffiti and yearly budgets still load', () => {
  const old = JSON.parse(JSON.stringify(run(30).s)); delete old.policy.graffiti; for (const k of ['budget', 'past', 'grants', 'taken']) delete old[k]; old.money = 123; old.policy.reno = 2; old.policy.roads = 3; for (const b of old.b) { delete b.tags; delete b.buff; delete b.rich; delete b.shops; }
  const s = new Sim(map, old); for (let i = 0; i < 40; i++) s.tickDay(); assert.ok(Number.isFinite(s.tagAvg()) && s.tagAvg() > 0 && Number.isFinite(s.free()) && s.total() > 0 && s.s.policy.roads === 2 && !('reno' in s.s.policy)); assert.ok(s.s.b.every((b) => Number.isFinite(b.tags) && Number.isFinite(b.buff)));
});

test('every place has an owner, and only private owners pay property tax', () => {
  const s = run(0), o = new Owners(map, new Surface(map)), mid = (use: string) => { const e = map.estates.find((q) => q.use === use && Math.max(...centroid(q.p).map(Math.abs)) < 500)!; return centroid(e.p); };
  assert.ok(o.who.every((w) => w >= 1 && w <= 3)); console.log('land', Object.entries(o.share).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', '));
  const at = (use: string) => { const e = map.estates.filter((q) => q.use === use), hits = [0, 0, 0]; e.forEach((q) => { const [x, z] = centroid(q.p), l = o.at(x, z); if (l) hits[['city', 'private', 'state'].indexOf(l.who)]++; }); return hits; };
  assert.equal(o.at(...mid('Public car park'))!.who, 'city'); const jail = at('Prison grounds'), rail = at('Railway land'); assert.ok(jail[0] + jail[1] + rail[0] + rail[1] === 0, 'state land is state land');
  map.buildings.forEach((b, i) => { const [x, z] = s.pos[i]; if (b.k === 'house' && Math.max(Math.abs(x), Math.abs(z)) < 500) assert.equal(o.at(x, z)!.who, 'private', 'a house stands on its own land'); if (s.who(i) !== 'private') { assert.equal(s.taxOf(i).homes + s.taxOf(i).other, 0); assert.ok(!s.homes[i], 'homes are private'); } });
  const r = map.roads.find((q) => q.c === 4 && Math.max(...q.p[1].map(Math.abs)) < 400)!; assert.equal(o.at(...r.p[1])!.who, 'city'); assert.equal(o.at(600, 0), null);
});

test('dev mode skips end each stage the way waiting does', () => {
  const s = run(0), step = (p: Parameters<Sim['skips']>[0], n = 0) => { const q = s.skips(p)[n]; assert.ok(q, 'something to skip'); return q[1](); }, i = s.s.b.findIndex((b) => b.kind === 'panel' && b.works === 'none'), b = s.s.b[i];
  step({ b: i }); assert.equal(b.works, 'tender'); const poor = s.s.budget.tax; s.s.budget.tax = 0; assert.ok(step({ b: i }), 'works still need money'); assert.equal(b.works, 'tender'); s.s.budget.tax = poor; const f = s.free(), c = s.renoCost(i); assert.equal(step({ b: i }), null); assert.equal(b.works, 'works'); assert.ok(Math.abs(f - c - s.free()) < 1); step({ b: i }); assert.equal(b.works, 'done'); assert.equal(b.cond, 1); assert.equal(s.skips({ b: i }).length, 0);
  const j = s.s.b.findIndex((q) => q.derelict), site = s.s.b[j]; step({ b: j }); assert.equal(site.build, -1); step({ b: j }); assert.equal(site.build, 0.01); step({ b: j }); assert.ok(site.build === 1 && site.kind === 'newb' && s.homes[j] > 0);
  const k = s.s.b.findIndex((q) => q.derelict); step({ b: k }, 1); assert.ok(!s.s.b[k].derelict);
  s.testMoney(3e6); s.launch('streets', 5); s.launch('bins', 2); assert.ok(s.finishWorks() >= 7); assert.ok(s.s.streets.every((q) => q.t === 0) && s.s.bins.every((q) => q.works === 0) && s.s.b.every((q) => q.build === 1)); assert.equal(s.s.bins.filter((q) => q.mode === 'underground').length >= 2, true); assert.equal(s.s.day, 0);
});
test('traffic: big streets carry more, and controls at junctions change the queues', () => {
  const s = noBuses(new Sim(map)), flow = (c: number) => { let a = 0, l = 0; map.roads.forEach((r, i) => { if (r.c === c && !r.depot) { a += s.net.roadQ[i] * s.len[i]; l += s.len[i]; } }); return a / l; };
  console.log('cars an hour by class', flow(1), flow(2), flow(3), flow(4)); assert.ok(flow(4) > flow(3) && flow(3) > flow(2) && flow(2) > flow(1));
  assert.ok(map.roads.every((r, i) => r.c !== 4 || r.depot || s.len[i] < 80 || s.net.roadQ[i] > 40), 'no empty boulevards');
  const j = s.worstJunction(), before = s.net.jWait[j], cost = s.controlCost(j, 2, 0), free = s.free(), year = s.upkeep(); assert.equal(s.s.jn[j].c, 0, 'the worst place has no signs yet');
  assert.equal(s.setControl(j, 2), null); assert.ok(free - s.free() >= cost); for (let i = 0; i < 10; i++) s.tickDay(); assert.equal(s.s.jn[j].c, 0, 'lights take time'); for (let i = 0; i < 12; i++) s.tickDay();
  assert.equal(s.s.jn[j].c, 2); assert.equal(s.upkeep(), year + 5000, 'lights cost money every year'); assert.ok(s.net.jWait[j] < before / 2, `${before} to ${s.net.jWait[j]}`);
  assert.equal(s.setControl(j, 0), null); for (let i = 0; i < 22; i++) s.tickDay(); assert.equal(s.s.jn[j].c, 0); assert.equal(s.upkeep(), year);
});
test('crossings: they matter on busy streets, hardly on quiet ones', () => {
  const s = new Sim(map); s.testMoney(1e6); const d0 = s.danger(), w = s.worstWalk(), r = map.roads[w], k = Math.floor(r.p.length / 2), at: [number, number] = [(r.p[k][0] + r.p[k - 1][0]) / 2, (r.p[k][1] + r.p[k - 1][1]) / 2], n = s.crossingPlan(...at, w).length, risk = s.net.risk[w];
  assert.ok(n > 0); assert.equal(s.addCrossing(...at, w), null); s.skips({ cross: s.s.cross.length - 1 })[0][1](); assert.ok(s.net.risk[w] < risk * 0.9, 'a new crossing makes the street safer'); assert.ok(s.danger() < d0 + 0.03, 'and does not just move the danger elsewhere');
  const quiet = s.s.cross.findIndex((c) => s.crossingKind(c) === 'quiet'), qr = s.s.cross[quiet].r, q0 = s.net.risk[qr]; assert.equal(s.removeCrossing(quiet), null); assert.ok(s.net.risk[qr] - q0 < 0.12, 'a quiet street does without');
  const busy = s.s.cross.findIndex((c) => Math.hypot(c.x - at[0], c.z - at[1]) < 3), b0 = s.net.risk[w]; assert.equal(s.removeCrossing(busy), null); assert.ok(s.net.risk[w] > b0 + 0.03, 'a busy street does not');
});
test('bad traffic makes the district worse, and old saves get their streets', () => {
  const bad = run(200, (s) => { for (const q of s.s.jn) { q.c = q.next = 0; } s.s.cross = []; }), same = run(200); assert.ok(bad.jam() > same.jam() + 0.05 && bad.danger() > same.danger()); assert.ok(bad.s.approval < same.s.approval - 0.01); assert.ok(avg(map.buildings.map((_, i) => bad.disturbed(i))) > avg(map.buildings.map((_, i) => same.disturbed(i))));
  const old = JSON.parse(JSON.stringify(same.s)); delete old.jn; delete old.cross; delete old.jams; const s = new Sim(map, old); assert.equal(s.s.jn.length, s.net.junctions.length); assert.ok(s.s.cross.length > 50); s.tickDay();
});
test('road markings: separate from the asphalt, painted last, wear with traffic, can be renewed', () => {
  const s = new Sim(map); s.testMoney(3e6); const lines = map.roads.map((r, i) => ({ r, i })).filter(({ r }) => r.c > 2 && !r.depot && (r.s ?? 'asphalt') === 'asphalt').map(({ i }) => i), k = lines.map((i) => s.s.streets[i].k);
  assert.ok(k.some((v) => v < 0.08) && k.some((v) => v > 0.2 && v < 0.6) && k.some((v) => v > 0.75), 'missing, worn and fresh at the start');
  const i = lines.find((q) => s.s.cross.some((c) => c.r === q))!, q = s.s.streets[i]; q.k = 0.5; assert.equal(s.resurface(i), null); while (q.t > 0) s.tickDay(); assert.equal(q.c, 1); assert.equal(q.k, 0, 'new asphalt is bare'); assert.equal(q.p, PAINT_DAYS); assert.ok(s.s.cross.filter((c) => c.r === i).every((c) => c.k === 0));
  for (let d = 0; d < PAINT_DAYS; d++) s.tickDay(); assert.equal(q.p, 0); assert.equal(q.k, 1); assert.ok(s.s.cross.filter((c) => c.r === i).every((c) => c.k > 0.99));
  const j = lines.find((v) => v !== i && s.s.streets[v].k < 0.08 && s.s.streets[v].c < 0.8)!, c = s.s.streets[j].c; assert.equal(s.repaint(j), null); s.finishWorks(); assert.equal(s.s.streets[j].k, 1); assert.equal(s.s.streets[j].c, c, 'repainting leaves the asphalt alone');
  const none = run(500), some = run(500, (v) => (v.s.policy.paint = 1)), all = run(500, (v) => (v.s.policy.paint = 2)); console.log('paint left', new Sim(map).paintAvg(), none.paintAvg(), some.paintAvg(), all.paintAvg()); assert.ok(none.paintAvg() < new Sim(map).paintAvg() - 0.1 && some.paintAvg() > none.paintAvg() && all.paintAvg() > some.paintAvg() + 0.2);
  const old = JSON.parse(JSON.stringify(none.s)); delete old.policy.paint; for (const v of old.streets) { delete v.k; delete v.p; } for (const v of old.cross) delete v.k; const o = new Sim(map, old); for (let d = 0; d < 20; d++) o.tickDay(); assert.ok(o.s.streets.every((v) => Number.isFinite(v.k)) && o.s.cross.every((v) => Number.isFinite(v.k))); assert.ok(o.metrics().paint > 0);
});
test('buses: two lines run from the start, and every stop, shelter and line can be changed', () => {
  const s = new Sim(map), T = s.transit, S = s.s.bus; assert.equal(S.lines.length, 2); assert.ok(S.lines.every((l) => { const f = T.flows.get(l.id)!; return f.ok && f.n > 0 && f.riders > 500 && f.full > 0.1 && f.full < 1.1 && f.gap > 5 && f.gap < 30; })); assert.equal(new Set(S.buses.map((b) => b.m)).size, 4, 'all four models are in the depot'); assert.ok(new Set(S.stops.map((q) => q.k)).size === 3, 'all three kinds of stop'); assert.ok(T.bays.length > 16);
  s.testMoney(3e6); let at: [number, number, number] | null = null; map.roads.forEach((r, i) => { if (!at && r.c === 3 && r.name) for (let k = 1; k < r.p.length && !at; k++) { const x = (r.p[k][0] + r.p[k - 1][0]) / 2, z = (r.p[k][1] + r.p[k - 1][1]) / 2; if (typeof s.stopPlan(x, z, i) !== 'string') at = [x, z, i]; } }); assert.ok(at, 'somewhere there is room for a stop');
  const n = S.stops.length; assert.equal(s.addStop(...(at as [number, number, number])), null); assert.equal(S.stops.length, n + 1); assert.match(s.addStop(...(at as [number, number, number]))!, /already/); const q = S.stops.at(-1)!; for (let i = 0; i < 4; i++) s.tickDay(); assert.equal(q.t, 0); assert.equal(s.shelter(q.id), null); for (let i = 0; i < 13; i++) s.tickDay(); assert.equal(q.k, 2); assert.ok(q.c > 0.99); assert.equal(s.removeStop(q.id), null); assert.equal(s.s.bus.stops.length, n);
  assert.match(s.saveLine([S.stops[0].id])!, /two/); const north = -1 - T.exits.findIndex((e) => e.side === 'north'), west = -1 - T.exits.findIndex((e) => e.side === 'west'), mid = S.stops.find((q) => T.leg(west, q.id) && T.leg(q.id, north))!; assert.equal(s.saveLine([north, west, mid.id]), null); const l = s.s.bus.lines.at(-1)!; assert.equal(T.flows.get(l.id)!.riders, 0, 'no buses, no riders'); assert.equal(s.assign(l.id, 3, 1), null); assert.ok(T.flows.get(l.id)!.riders > 0); assert.match(s.assign(l.id, 3, 1)!, /free/); s.removeLine(l.id); assert.equal(s.spare(3).length, 1, 'its bus is back in the depot');
});
test('buses: riders leave their cars, tickets have a price, and money and mood answer', () => {
  const at = (p: number, extra = 0) => { const s = new Sim(map); s.testMoney(9e6); for (let i = 0; i < extra; i++) s.buyBus(3); s.finishWorks(); for (let i = 0; i < extra; i++) assert.equal(s.assign(s.s.bus.lines[i % 2].id, 3, 1), null); s.setPrice(p); return s; }, cars = (s: Sim) => s.net.trips.reduce((a, t) => a + t.q, 0);
  const none = noBuses(new Sim(map)), P = [0, 1, 2, 3, 4].map((p) => at(p)), good = at(2, 8); console.log('riders', P.map((s) => Math.round(s.transit.riders)), 'cost', P.map((s) => Math.round(s.transit.cost() / 1000)), 'cars', cars(none), cars(P[2]), cars(good));
  for (let i = 1; i < 5; i++) { assert.ok(P[i].transit.riders < P[i - 1].transit.riders, 'dearer, fewer riders'); assert.ok(P[i].mood() < P[i - 1].mood(), 'and less happy'); assert.ok(cars(P[i]) > cars(P[i - 1]), 'and more cars'); } for (let i = 1; i < 4; i++) assert.ok(P[i].transit.cost() < P[i - 1].transit.cost(), 'but cheaper for the city');
  assert.ok(cars(P[2]) < cars(none) * 0.95 && cars(good) < cars(P[2]) * 0.98, 'good lines take cars off the streets'); assert.ok(good.jam() < none.jam()); assert.ok(good.mood() > P[2].mood() + 0.02 && P[2].mood() > none.mood() + 0.02);
  const packed = new Sim(map); for (const b of packed.s.bus.buses) b.line = -1; packed.setPrice(0); packed.assign(packed.s.bus.lines[1].id, 0, 1); const f = packed.transit.flows.get(packed.s.bus.lines[1].id)!; assert.ok(f.riders < P[0].transit.flows.get(P[0].s.bus.lines[1].id)!.riders * 0.6, 'few wait for a single bus'); assert.ok(P[0].transit.flows.get(P[0].s.bus.lines[1].id)!.full > 0.95, 'free buses get packed'); assert.ok(packed.served() > 0 && packed.served() < P[0].served(), 'crowded is better than nothing, worse than enough'); assert.ok(good.transit.flows.get(good.s.bus.lines[0].id)!.full < P[2].transit.flows.get(P[2].s.bus.lines[0].id)!.full + 0.1);
});
test('buses: upkeep decides how they look; old ones never become new again; old saves still load', () => {
  const s = [0, 1, 2].map((w) => { const v = new Sim(map); v.testMoney(9e6); v.buyBus(3); v.finishWorks(); for (const q of v.s.bus.buses) if (q.line < 0) q.line = v.s.bus.lines[0].id; v.s.policy.buses = w; for (let i = 0; i < 600; i++) v.transit.day(w); return v; }), of = (v: Sim, m: number) => { const l = v.s.bus.buses.filter((b) => b.m === m); return Math.min(...l.map((b) => b.k)); };
  assert.ok(of(s[0], 3) < 0.4, 'a neglected new bus looks bad'); assert.ok(of(s[2], 3) > 0.95); assert.ok(of(s[2], 0) > 0.68 && of(s[2], 0) <= 0.72, 'a cared for old bus is okay, not pristine'); assert.ok(of(s[0], 0) < 0.05);
  const v = s[0], n = v.s.bus.buses.length; assert.equal(v.overhaul(2), null); assert.equal(v.s.bus.buses.length, n); while (v.s.bus.buses.length < v.transit.bays.length) assert.equal(v.buyBus(0), null); assert.match(v.buyBus(0)!, /full/); for (let i = 0; i < 31; i++) v.tickDay(); assert.ok(v.spare(0).length > 0); assert.equal(v.sellBus(0), null);
  const old = JSON.parse(JSON.stringify(new Sim(map).s)); delete old.bus; delete old.policy.buses; const o = new Sim(map, old); assert.equal(o.s.bus.lines.length, 2); for (let i = 0; i < 30; i++) o.tickDay(); assert.ok(Number.isFinite(o.free()) && o.metrics().buses > 0);
});
