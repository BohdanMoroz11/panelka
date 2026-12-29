// Takes screenshots of the running game: node tools/shots.mjs <outdir> <scene> [scene...]
import puppeteer from 'puppeteer-core';
const [out, ...want] = process.argv.slice(2);
const url = process.env.URL ?? 'http://localhost:5173/';
// scene: walk = [x, z, yaw, pitch]; from = camera, to = target
const SCENES = {
  over: { from: [-40, 210, 390], to: [20, 0, 60] }, high: { from: [250, 420, 520], to: [0, 0, 0] }, estate: { from: [40, 70, 10], to: [-60, 5, -120] },
  street: { walk: [255, 60, 0.35, 0.08] }, yard: { walk: [-30, -140, 0.9, 0.12] }, old: { walk: [30, 330, 1.5, 0.05] }, bin: { bin: 1 }, tram: { mode: 'tram' },
  night: { walk: [255, 60, 0.35, 0.08], hour: 21.5 }, dusk: { from: [40, 70, 10], to: [-60, 5, -120], hour: 20.2 }, winter: { walk: [30, 330, 1.5, 0.05], skip: 290, hour: 12 }, south: { walk: [255, -60, 3.0, 0.1] },
  people: { ped: 1 }, granny: { ped: 330 }, bin2: { bin: 0, pause: 1 },
  street2: { walk: [300, 300, 0.6, 0.06] }, streetlater: { walk: [30, 330, 1.5, 0.05], policy: { trucks: 5, roads: 3, greens: 3, reno: 3, balcony: 2, vacant: 1 }, money: 9e6, skip: 800 },
  worse: { bin: 0, pause: 1, policy: { trucks: 0, roads: 0, greens: 0 }, skip: 200 },
  later: { from: [40, 70, 10], to: [-60, 5, -120], policy: { trucks: 5, roads: 3, greens: 3, reno: 3, balcony: 2, vacant: 1 }, money: 9e6, skip: 800 },
};
setTimeout(() => { console.log("timed out"); process.exit(1); }, 85000).unref();
const br = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
await Promise.all(want.map(async (name) => {
  const s = SCENES[name], ctx = await br.createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: 1440, height: 860 });
  p.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message)); p.on('console', (m) => { if (['error', 'warn'].includes(m.type())) console.log(name, m.type(), m.text().slice(0, 900)); });
  await p.goto(url); await p.waitForFunction('window.game', { timeout: 60000 });
  const info = await p.evaluate((s) => {
    const g = window.game; g.renderer.setAnimationLoop(null); g.setHour(s.hour ?? 10); if (s.policy) Object.assign(g.sim.s.policy, s.policy); if (s.money) g.sim.s.money = s.money; if (s.skip) g.skip(s.skip);
    if (s.bin !== undefined) { const i = g.sim.s.bins.map((b, i) => [b.fill, i]).filter(([, i]) => Math.abs(g.sim.binDefs[i].x) < 400 && Math.abs(g.sim.binDefs[i].z) < 400).sort((a, b) => b[0] - a[0])[s.bin][1], b = g.sim.binDefs[i]; s.walk = [b.x + Math.sin(b.rot) * 8 + 2, b.z + Math.cos(b.rot) * 8, b.rot, -0.05]; g.select({ bin: i }); }
    if (s.ped !== undefined) { const q = g.people.peds[s.ped]; s.walk = [q.x + 3, q.z + 3, 0.785, -0.1]; s.pause = 1; g.info = g.people.peds.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < 60).length; }
    if (s.mode) { for (let i = 0; i < 400; i++) { g.step(0.05); const t = g.traffic.cars.find((c) => c.mode === s.mode && c.alive && Math.max(Math.abs(c.x), Math.abs(c.z)) < 380 && c.v > 3); if (i > 60 && t) { s.from = [t.x + t.dx * 16 - t.dz * 16, 7, t.z + t.dz * 16 + t.dx * 16]; s.to = [t.x - t.dx * 6, 0, t.z - t.dz * 6]; break; } } s.pause = 1; }
    if (s.pause) g.setSpeed(0);
    if (s.walk) { g.ctl.enter([s.walk[0], s.walk[1]]); g.ctl.yaw = s.walk[2]; g.ctl.pitch = s.walk[3]; } else { g.ctl.cam.position.set(...s.from); g.ctl.map.target.set(...s.to); }
    for (let i = 0; i < 60; i++) g.step(0.05);
    let t; const gl = g.renderer.getContext(), px = new Uint8Array(4); t = performance.now(); for (let i = 0; i < 20; i++) { g.step(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    const t2 = performance.now(); const R = g.renderer.render; g.renderer.render = () => {}; for (let i = 0; i < 20; i++) g.step(0.016); g.renderer.render = R; const cpu = +((performance.now() - t2) / 20).toFixed(1); const c = g.ctl.cam.position, crowd = g.people.peds.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 60).length; return { crowd, renovated: g.sim.s.b.filter((b) => b.works === 'done').length, scaffold: g.sim.s.b.filter((b) => b.works === 'works').length, over: g.sim.s.bins.filter((b) => b.fill > 1).length, cpu, ms: +((t2 - t) / 20).toFixed(1), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, cam: g.ctl.cam.position.toArray().map(Math.round) };
  }, s);
  await p.evaluate(() => { document.getElementById('load').remove(); window.game.step(0.3); }); await p.screenshot({ path: `${out}/${name}.png` }); console.log(name, JSON.stringify(info)); await ctx.close();
}));
await br.close();
