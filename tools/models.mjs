// Close-up pictures of the models: node tools/models.mjs <outdir> <sheet> [sheet...] (cars, carsback, fronts, backs, car:0, big, people, walk, face, trees, autumn, plants)
import puppeteer from 'puppeteer-core';
const [out, ...want] = process.argv.slice(2); setTimeout(() => { console.log('timed out'); process.exit(1); }, 45000).unref();
const br = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await br.newPage(); await p.setViewport({ width: 1500, height: 800 }); const seen = new Set(); p.on('pageerror', (e) => console.log('PAGE ERROR', e.message)); p.on('console', (m) => { const t = m.text(); if (['error', 'warn'].includes(m.type()) && !seen.has(t.slice(0, 60)) && seen.add(t.slice(0, 60))) console.log(t.slice(0, 900)); });
await p.goto('http://localhost:5173/tools/viewer.html'); await p.waitForFunction('window.ready', { timeout: 15000 }); console.log(JSON.stringify(await p.evaluate(() => tris())));
for (const w of want) { await p.evaluate((w) => show(w), w); await p.screenshot({ path: `${out}/m-${w.replaceAll(':', '_')}.png` }); } await br.close();
