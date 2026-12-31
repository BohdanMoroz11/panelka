// Takes the pictures for the README. With the dev server running: node tools/gallery.mjs [dir] [name…]
import puppeteer from 'puppeteer-core'; import fs from 'node:fs';
const [dir = 'docs', ...only] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true }); setTimeout(() => { console.log('timed out'); process.exit(1); }, 110000).unref();
const GOOD = { trucks: 5, roads: 2, greens: 3, graffiti: 2, balcony: 2, vacant: 1 };
// from, to: camera. walk: x, z, yaw, pitch. ui: keep the panels. later: days of good care, with the blocks in view renovated. bus: wait for one at a stop. find: a moving thing.
const BLOCK = { from: [330, 34, 96], to: [235, 7, 12], hour: 9 }, SCENES = {
  hero: { from: [250, 46, 150], to: [120, 6, 10], hour: 16.5 }, before: BLOCK, after: { ...BLOCK, later: 480 },
  bus: { bus: 1, hour: 10.5 }, 'bus-new': { bus: 3, hour: 16.5 }, tram: { find: 'tram', hour: 17 }, dusk: { from: [300, 26, 90], to: [200, 9, 10], hour: 19.9 },
  buses: { from: [-60, 620, 420], to: [-60, 0, -10], hour: 11, ui: 1, tab: 4, layer: 'Buses' }, block: { ui: 1, block: 1, hour: 10 },
};
const names = only.length ? only : ['hero', 'before', 'after', 'bus', 'bus-new', 'tram', 'dusk', 'buses', 'block'], br = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
for (const name of names) {
  const s = SCENES[name], ctx = await br.createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: 1600, height: 900 }); p.on('pageerror', (e) => console.log(name, e.message)); await p.goto(process.env.URL ?? 'http://localhost:5173/'); await p.waitForFunction('window.game');
  await p.evaluate((s, GOOD) => {
    const g = game, c = g.ctl, draw = g.renderer.render, fast = (n) => { g.renderer.render = () => {}; for (let i = 0; i < n; i++) g.step(0.05); g.renderer.render = draw; }; g.renderer.setAnimationLoop(null); document.getElementById('load')?.remove(); if (!s.ui) { document.getElementById('ui').style.display = 'none'; g.scene.traverse((o) => { if (o.geometry?.type === 'OctahedronGeometry') o.material.visible = false; }); } g.setSpeed(1); g.setHour(s.hour);
    if (s.later) { for (const [k, v] of Object.entries(GOOD)) g.sim.setPolicy(k, v); const near = (i) => g.sim.pos[i][0] < 330 && Math.hypot(g.sim.pos[i][0] - s.to[0], g.sim.pos[i][1] - s.to[2]) < 95; for (let k = 0; k < 8; k++) { g.sim.s.budget.tax += 3e6; g.sim.launch('streets', 25); g.sim.s.b.forEach((b, i) => { if (b.works !== 'done' && b.build === 1 && (b.kind === 'panel' || b.kind === 'brick') && near(i)) for (let n = 0; n < 4; n++) g.sim.skips({ b: i })[0]?.[1](); }); g.skip(s.later / 8); } }
    if (s.from) { c.cam.position.set(...s.from); c.map.target.set(...s.to); } if (s.walk) { c.enter(s.walk.slice(0, 2)); c.yaw = s.walk[2]; c.pitch = s.walk[3]; }
    const hold = (from, to) => { c.update = () => {}; c.walking = true; c.cam.fov = 50; c.cam.updateProjectionMatrix(); c.cam.position.set(...from); c.cam.lookAt(...to); c.cam.updateMatrixWorld(); };
    if (s.block) { const i = g.sim.s.b.findIndex((b, i) => b.kind === 'panel' && b.works === 'none' && Math.max(...g.sim.pos[i].map(Math.abs)) < 220), q = g.sim.pos[i]; c.cam.position.set(q[0] + 30, 85, q[1] + 90); c.map.target.set(q[0], 8, q[1]); g.select({ b: i }); }
    if (s.find) { fast(100); for (let i = 0; i < 4000; i++) { fast(1); const t = g.traffic.cars.find((q) => q.mode === s.find && q.alive && Math.max(Math.abs(q.x), Math.abs(q.z)) < 420 && q.v > 2); if (!t) continue; const at = [1, -1].map((k) => [t.x + t.dx * 13 + t.dz * 8 * k, t.z + t.dz * 13 - t.dx * 8 * k]).find(([x, z]) => !g.occ.near(x, z, 2) && !g.trees.some((q) => Math.hypot(q[0] - x, q[1] - z) < 6) && !g.trees.some((q) => Math.hypot(q[0] - (x + t.x) / 2, q[1] - (z + t.z) / 2) < 4)); if (at) { hold([at[0], 2.6, at[1]], [t.x - t.dx * 7, 2.2, t.z - t.dz * 7]); break; } } }
    if (s.bus) { if (s.bus === 3) g.sim.assign(g.sim.s.bus.lines[1].id, 3, 1); fast(100); for (let i = 0; i < 9000; i++) { fast(1); const r = [...g.fleet.runs.values()].find((r) => r.m === s.bus && r.open > 0.9 && r.dwell > 2.2 && r.dwell < 3.4 && Math.max(Math.abs(r.v.x), Math.abs(r.v.z)) < 450); if (!r) continue; const v = r.v, at = (f, o) => [v.x + v.dx * f - v.dz * o, v.z + v.dz * f + v.dx * o], a = at(9, 7.5), b = at(-3, 0); if (g.occ.near(a[0], a[1], 1.5)) continue; hold([a[0], 2.3, a[1]], [b[0], 1.5, b[1]]); break; } }
    fast(s.walk || s.from ? 80 : 0);
  }, s, GOOD);
  if (s.layer) await p.evaluate((s) => { [...document.querySelectorAll('.layer button')].find((b) => b.textContent === s.layer).click(); document.querySelectorAll('.tabs button')[s.tab].click(); }, s);
  await p.evaluate(() => { document.querySelectorAll('.notes').forEach((n) => (n.style.display = 'none')); for (let i = 0; i < 8; i++) game.step(0.04); }); await p.screenshot({ path: `${dir}/${name}.jpg`, type: 'jpeg', quality: 86 }); console.log(name); await ctx.close();
}
await br.close(); process.exit(0);
