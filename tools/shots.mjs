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
  depot: { from: [-150, 75, -270], to: [-215, 0, -360] }, edge: { from: [380, 90, 380], to: [505, 0, 470] }, edgewalk: { from: [478, 5, 120], to: [512, 1, 80], fix: 1 },
  shop: { shop: 0 }, shop2: { shop: 5 }, shop3: { shop: 11 }, shopnight: { shop: 0, hour: 21.5 }, yards: { yard: 3 }, yards2: { yard: 40 }, yards3: { yard: 75 }, yards4: { yard: 101 }, stop: { stop: 2 }, car: { car: 1 }, works: { from: [40, 70, 10], to: [-60, 5, -120], policy: { roads: 3 }, skip: 75 },
  truck: { mode: 'truck' }, tram2: { mode: 'tram', far: 0.6 }, block: { block: 1 }, junction: { from: [330, 34, 78], to: [310, 0, 45] },
  street2: { walk: [300, 300, 0.6, 0.06] }, streetlater: { walk: [30, 330, 1.5, 0.05], policy: { trucks: 5, roads: 2, greens: 3, balcony: 2, vacant: 1 }, busy: 1, skip: 800 },
  lots: { from: [-330, 46, -40], to: [-400, 0, -130] }, waste: { from: [-300, 26, 60], to: [-380, 0, -10] }, west: { from: [-260, 120, 120], to: [-420, 0, -60] }, houses: { from: [60, 62, 400], to: [0, 0, 330] }, houses2: { from: [-60, 40, 300], to: [-110, 0, 250] }, pick: { block: 1 }, pickroad: { from: [330, 60, 130], to: [300, 0, 50], sel: 12 }, tags: { tag: 1 }, tagsoff: { tag: 1, policy: { graffiti: 2 }, skip: 260 }, tagsbuff: { tag: 1, policy: { graffiti: 1 }, skip: 260 },
  worse: { bin: 0, pause: 1, policy: { trucks: 0, roads: 0, greens: 0 }, skip: 200 },
  later: { from: [40, 70, 10], to: [-60, 5, -120], policy: { trucks: 5, roads: 2, greens: 3, balcony: 2, vacant: 1 }, busy: 1, skip: 800 },
};
setTimeout(() => { console.log("timed out"); process.exit(1); }, 85000).unref();
const br = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
// Scenes that only look around share one loaded game; scenes that change the city get their own, one after another.
const quiet = want.filter((n) => !SCENES[n].skip && !SCENES[n].policy && !SCENES[n].hour), groups = [quiet, ...want.filter((n) => !quiet.includes(n)).map((n) => [n])].filter((g) => g.length);
for (const g of groups) {
  let name = g[0]; const ctx = await br.createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: 1440, height: 860 });
  p.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message)); const seen = new Set(); p.on('console', (m) => { if (['error', 'warn'].includes(m.type()) && !seen.has(m.text().slice(0, 60)) && seen.add(m.text().slice(0, 60))) console.log(name, m.type(), m.text().slice(0, 900)); });
  const t0 = Date.now(); await p.goto(url); await p.waitForFunction('window.game', { timeout: 60000 }); console.log('loaded in', Date.now() - t0, 'ms');
  await p.evaluate(() => { document.getElementById('load').remove(); game.camUpdate = game.ctl.update; });
  for (name of g) {
  const s = SCENES[name];
  const info = await p.evaluate((s) => {
    const g = window.game; g.renderer.setAnimationLoop(null); g.ctl.update = g.camUpdate; g.ctl.leave(); g.setSpeed(2); g.select(null); g.setHour(s.hour ?? 10); for (const [k, v] of Object.entries(s.policy ?? {})) g.sim.setPolicy(k, v); if (s.busy) for (let k = 0; k < 8; k++) { g.sim.s.budget.tax += 2e6; g.sim.launch('blocks', 10); g.sim.launch('streets', 15); g.skip(s.skip / 8); } else if (s.skip) g.skip(s.skip);
    if (s.bin !== undefined) { const i = g.sim.s.bins.map((b, i) => [b.fill, i]).filter(([, i]) => Math.abs(g.sim.binDefs[i].x) < 400 && Math.abs(g.sim.binDefs[i].z) < 400).sort((a, b) => b[0] - a[0])[s.bin][1], b = g.sim.binDefs[i]; s.walk = [b.x + Math.sin(b.rot) * 8 + 2, b.z + Math.cos(b.rot) * 8, b.rot, -0.05]; g.select({ bin: i }); }
    if (s.ped !== undefined) { const q = g.people.peds[s.ped]; s.walk = [q.x + 3, q.z + 3, 0.785, -0.1]; s.pause = 1; g.info = g.people.peds.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < 60).length; }
    if (s.shop !== undefined) { const L = []; g.sim.map.buildings.forEach((b) => (b.shops ?? []).forEach(([e, u, t]) => { const q = b.p[e], o = b.p[(e + 1) % b.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]), tx = (o[0] - q[0]) / l, tz = (o[1] - q[1]) / l, x = q[0] + tx * u, z = q[1] + tz * u; if (t !== 'vacant' && Math.max(Math.abs(x), Math.abs(z)) < 450) L.push([x, z, tz, -tx]); })); const [x, z, nx, nz] = L[(s.shop * 17) % L.length]; s.from = [x + nx * 9 + nz * 4, 2.2, z + nz * 9 - nx * 4]; s.to = [x, 1.8, z]; s.fix = 1; }
    if (s.yard !== undefined) { const Y = g.sim.map.buildings.filter((b) => b.yard)[s.yard].yard; s.from = [Y.x + 20, 17, Y.z + 24]; s.to = [Y.x, 0, Y.z]; }
    if (s.stop !== undefined) { const o = g.sim.map.stops.filter((o) => Math.max(Math.abs(o.x), Math.abs(o.z)) < 450)[s.stop], c = Math.sin(o.rot), d = Math.cos(o.rot); s.from = [o.x + c * 9 + d * 5, 4, o.z + d * 9 - c * 5]; s.to = [o.x, 1, o.z]; s.fix = 1; }
    if (s.car !== undefined) { const m = g.sf.bays.filter((b) => Math.max(Math.abs(b.x), Math.abs(b.z)) < 400)[40]; s.from = [m.x + 6, 2.4, m.z + 7]; s.to = [m.x, 0.3, m.z]; s.fix = 1; }
    if (s.block) { const i = g.sim.s.b.findIndex((b, i) => b.kind === 'panel' && b.works === 'none' && Math.abs(g.sim.pos[i][0]) < 200 && Math.abs(g.sim.pos[i][1]) < 250), q = g.sim.pos[i]; s.from = [q[0] + 30, 95, q[1] + 90]; s.to = [q[0], 5, q[1]]; g.select({ b: i }); }
    if (s.sel) { g.select({ street: s.sel }); }
    if (s.tag) { const B = g.sim.s.b, M = g.sim.map.buildings; let best = null; M.forEach((d, i) => { if (!['panel', 'brick'].includes(d.k) || Math.max(...g.sim.pos[i].map(Math.abs)) > 330) return; d.p.forEach((q, e) => { const o = d.p[(e + 1) % d.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]); if (l < 16) return; const nx = (o[1] - q[1]) / l, nz = -(o[0] - q[0]) / l, x = (q[0] + o[0]) / 2, z = (q[1] + o[1]) / 2; for (const t of [2, 5, 9, 13, 16]) if (g.occ.at(x + nx * t, z + nz * t) >= 0 || g.occ.near(x + nx * t, z + nz * t, 1)) return; const v = Math.sin(i * 37.7) * 0.1 + (d.shops?.length ? -0.5 : 0) - Math.abs(l - 24) * 0.02; if (!best || v > best.v) best = { v, x, z, nx, nz }; }); }); s.from = [best.x + best.nx * 13 - best.nz * 6, 2.2, best.z + best.nz * 13 + best.nx * 6]; s.to = [best.x, 2.6, best.z]; s.fix = 1; }
    if (s.mode) { for (let i = 0; i < 400; i++) { g.step(0.05); const t = g.traffic.cars.find((c) => c.mode === s.mode && c.alive && Math.max(Math.abs(c.x), Math.abs(c.z)) < 380 && c.v > 3); if (i > 60 && t) { s.from = [t.x + t.dx * 16 - t.dz * 16, 7, t.z + t.dz * 16 + t.dx * 16]; s.to = [t.x - t.dx * 6, 0, t.z - t.dz * 6]; break; } } s.pause = 1; }
    if (s.pause) g.setSpeed(0);
    if (s.walk) { g.ctl.enter([s.walk[0], s.walk[1]]); g.ctl.yaw = s.walk[2]; g.ctl.pitch = s.walk[3]; } else { g.ctl.cam.position.set(...s.from); g.ctl.map.target.set(...s.to); }
    for (let i = 0; i < 60; i++) g.step(0.05);
    if (s.fix) { const o = g.ctl.update; g.ctl.update = () => {}; const c = g.ctl.cam; c.position.set(...s.from); c.lookAt(...s.to); c.updateMatrixWorld(); g.step(0.05); }
    let t; const gl = g.renderer.getContext(), px = new Uint8Array(4); t = performance.now(); for (let i = 0; i < 20; i++) { g.step(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    const t2 = performance.now(); const R = g.renderer.render; g.renderer.render = () => {}; for (let i = 0; i < 20; i++) g.step(0.016); g.renderer.render = R; const cpu = +((performance.now() - t2) / 20).toFixed(1); const c = g.ctl.cam.position, crowd = g.people.peds.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 60).length; return { crowd, renovated: g.sim.s.b.filter((b) => b.works === 'done').length, scaffold: g.sim.s.b.filter((b) => b.works === 'works').length, over: g.sim.s.bins.filter((b) => b.fill > 1).length, cpu, ms: +((t2 - t) / 20).toFixed(1), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, cam: g.ctl.cam.position.toArray().map(Math.round) };
  }, s);
  await p.evaluate(() => window.game.step(0.3)); await p.screenshot({ path: `${out}/${name}.png` }); console.log(name, JSON.stringify(info));
  }
  await ctx.close();
}
await br.close(); process.exit(0);
