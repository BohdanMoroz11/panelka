// Plays the game with real mouse and keyboard input. Needs the dev server running.
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
setTimeout(() => { console.log('timed out'); process.exit(1); }, 60000).unref();
const br = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await br.newPage(), errs = []; await p.setViewport({ width: 1440, height: 860 });
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const url = process.env.URL ?? 'http://localhost:5173/', wait = (ms) => new Promise((r) => setTimeout(r, ms)), load = async () => { await p.goto(url); await p.waitForFunction('window.game'); await wait(900); }, get = (f) => p.evaluate(f);
const button = (t) => p.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(t) && b.offsetParent); if (!b) throw new Error('no button ' + t); b.click(); }, t);
await load();
const d0 = await get(() => game.sim.s.day); await p.keyboard.press('4'); await wait(1800); assert.ok((await get(() => game.sim.s.day)) > d0, 'time runs'); await p.keyboard.press('Space'); await wait(100); const d1 = await get(() => game.sim.s.day); await wait(500); assert.equal(await get(() => game.sim.s.day), d1, 'space pauses');
await button('Take'); assert.ok(await get(() => game.sim.s.budget.grants > 0), 'funding arrives'); await button('Show taxes'); await wait(400); await button('Hide the tax'); await button('Projects'); await button('5 streets'); assert.equal(await get(() => game.sim.s.streets.filter((q) => q.t > 0).length), 5, 'project starts'); assert.ok(await get(() => game.sim.s.budget.projects > 0), 'and is paid'); await button('Rules'); await button('Restore'); assert.equal(await get(() => game.sim.s.policy.balcony), 2, 'policy buttons work');
// Click a panel block on screen.
const at = await get(() => { const { sim, ctl } = game, i = sim.s.b.findIndex((b, i) => b.kind === 'panel' && b.works === 'none' && Math.abs(sim.pos[i][0]) < 200 && Math.abs(sim.pos[i][1]) < 250); window.want = i; ctl.map.target.set(sim.pos[i][0], 0, sim.pos[i][1]); ctl.cam.position.set(sim.pos[i][0] + 10, 260, sim.pos[i][1] + 60); return i; }); await wait(400);
await p.mouse.click(720, 400); await wait(400); console.log('clicked', at, await get(() => document.querySelector('.info')?.innerText.replaceAll('\n', ' | ')));
await button('Offer renovation'); assert.equal(await get(() => game.sim.s.b.filter((b) => b.works === 'consent').length), 1, 'offer registered');
// Drag must pan, not select.
const t0 = await get(() => game.ctl.map.target.x); await p.mouse.move(800, 500); await p.mouse.down(); await p.mouse.move(600, 500, { steps: 6 }); await p.mouse.up(); await wait(400); assert.ok(Math.abs((await get(() => game.ctl.map.target.x)) - t0) > 5, 'drag pans');
// Zoom goes to the middle of the screen wherever the cursor is, is quick, and works while turning.
const view = () => get(() => { const c = game.ctl.cam.position, t = game.ctl.map.target; return { d: c.distanceTo(t), x: t.x, z: t.z, a: Math.atan2(c.x - t.x, c.z - t.z) }; });
await p.mouse.move(1000, 700); await wait(1500); const z0 = await view(); for (let i = 0; i < 3; i++) await p.mouse.wheel({ deltaY: -120 }); await wait(500); const z1 = await view();
assert.ok(z1.d < z0.d * 0.4, `three notches zoom a lot: ${z0.d} to ${z1.d}`); assert.ok(Math.hypot(z1.x - z0.x, z1.z - z0.z) < 0.5, 'zoom keeps the centre');
await p.mouse.down({ button: 'right' }); await p.mouse.move(1100, 700, { steps: 4 }); await p.mouse.wheel({ deltaY: 240 }); await p.mouse.move(1200, 700, { steps: 4 }); await wait(400); await p.mouse.up({ button: 'right' }); const z2 = await view(); assert.ok(z2.d > z1.d * 1.8 && Math.abs(z2.a - z1.a) > 0.2, 'zoom and turn together');
// Just live: the calendar and every building, street and balcony stand still while the traffic moves.
await p.keyboard.press('1'); await wait(100); const frozen = () => get(() => JSON.stringify([game.sim.s.day, game.sim.s.budget, game.sim.s.b, game.sim.s.streets, game.sim.s.bins])), cars = () => get(() => game.traffic.cars.filter((c) => c.alive).slice(0, 40).map((c) => c.x + c.z)); const f0 = await frozen(), c0 = await cars(); await wait(1500); assert.equal(await frozen(), f0, 'just live changes nothing'); const c1 = await cars(); assert.ok(c1.filter((v, i) => Math.abs(v - c0[i]) > 1).length > 15, 'traffic still moves');
// Click a street.
await get(() => { const r = game.sim.map.roads.map((r, i) => [r, i]).filter(([r]) => r.c === 4 && !r.depot && Math.abs(r.p[0][0]) < 300 && Math.abs(r.p[0][1]) < 300)[0][0], x = (r.p[0][0] + r.p[1][0]) / 2, z = (r.p[0][1] + r.p[1][1]) / 2; game.ctl.map.target.set(x, 0, z); game.ctl.cam.position.set(x + 1, 160, z + 6); }); await wait(300); await p.mouse.click(720, 430); await wait(300); const street = await get(() => document.querySelector('.info')?.innerText.replaceAll('\n', ' | ')); console.log('street card', street); assert.match(street ?? '', /Carriageway/);
// Walk.
await p.keyboard.press('Tab'); await wait(300); assert.ok(await get(() => game.ctl.walking), 'tab walks'); const a = await get(() => game.ctl.cam.position.toArray()); let moved = 0;
for (const k of ['KeyW', 'KeyD', 'KeyS', 'KeyA']) { await p.keyboard.down(k); await wait(500); await p.keyboard.up(k); const b = await get(() => game.ctl.cam.position.toArray()); moved = Math.max(moved, Math.hypot(b[0] - a[0], b[2] - a[2])); } assert.ok(moved > 0.6, 'walking moves you'); console.log('walked', moved.toFixed(1), 'm on', await get(() => document.querySelector('.hint b').textContent));
const fps = await get(() => new Promise((r) => { let n = 0; const t = performance.now(), f = () => (performance.now() - t > 2000 ? r(n / 2) : (n++, requestAnimationFrame(f))); f(); })); console.log('fps on street', fps);
await p.keyboard.press('Tab'); await wait(200); assert.ok(!(await get(() => game.ctl.walking)), 'tab leaves');
const day = await get(() => game.sim.s.day); await load(); assert.ok((await get(() => game.sim.s.day)) >= day, 'progress survives reload'); assert.equal(await get(() => game.sim.s.policy.balcony), 2);
// A lived-in game: cars, trams and trucks keep moving, not jammed.
const jam = await get(() => { const { traffic, step, renderer } = game; renderer.setAnimationLoop(null); const R = renderer.render; renderer.render = () => {}; game.setSpeed(2); for (let i = 0; i < 2400; i++) step(0.05); const s = traffic.cars.filter((c) => c.alive).map((c) => ({ m: c.mode, x: c.x, z: c.z })); for (let i = 0; i < 400; i++) step(0.05); renderer.render = R; const n = {}; let still = 0; traffic.cars.filter((c) => c.alive).forEach((c, i) => { n[c.mode] = (n[c.mode] ?? 0) + 1; if (s[i] && Math.hypot(c.x - s[i].x, c.z - s[i].z) < 2) still++; }); return { n, still }; }); console.log('traffic after 2 min', JSON.stringify(jam)); assert.ok(jam.still < 15, 'traffic flows'); assert.ok(jam.n.tram >= 3 && jam.n.truck >= 1);
assert.deepEqual(errs, []); console.log('playtest passed'); await br.close(); process.exit(0);
