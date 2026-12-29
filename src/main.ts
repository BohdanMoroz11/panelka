import * as THREE from 'three';
import { Occupancy, type CityMap } from './map.ts';
import { Sim, type Save } from './sim.ts';
import { cityMaterial, U } from './material.ts';
import { makeAtlas } from './atlas.ts';
import { buildBuilding, heightOf, lookKey } from './buildings.ts';
import { makeGround } from './ground.ts';
import { binKey, buildBin, furniture, lampSpots, Litter, parkedCars, trees, wires } from './props.ts';
import { Traffic } from './traffic.ts';
import { People } from './people.ts';
import { horizon, Sky } from './sky.ts';
import { Controls } from './controls.ts';
import { UI, type Pick } from './ui.ts';

const KEY = 'panelka-save-1', SPEED = [0, 0.4, 1.6, 6]; // days per second
const DAY_LENGTH = 720; // seconds for the sun to go round; independent from the calendar

const $ = (id: string) => document.getElementById(id)!;
const progress = async (f: number, msg?: string) => { $('loadbar').style.width = f * 100 + '%'; if (msg) $('loadmsg').textContent = msg; await new Promise((r) => setTimeout(r)); };

async function main() {
  const map: CityMap = await (await fetch('maps/banishora.json')).json();
  let save: Save | undefined; try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (s?.v === 1 && s.b.length === map.buildings.length && s.bins.length === map.bins.length) save = s; } catch { /* unreadable save: start fresh */ }
  const sim = new Sim(map.buildings, map.bins, save);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  $('view').append(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.12, 5000), sky = new Sky(scene);
  const occ = new Occupancy(map.buildings), setHeight = (i: number) => (occ.height[i + 1] = heightOf(sim.s.b[i])); map.buildings.forEach((_, i) => setHeight(i));
  U.uAtlas.value = makeAtlas(); const mat = cityMaterial(), mesh = (g: THREE.BufferGeometry, shadow = true) => { const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); return m; };

  await progress(0.08, 'Pouring asphalt…');
  const lamps = lampSpots(map, occ), ground = makeGround(map, lamps); scene.add(ground.mesh); mesh(ground.marks.geometry(), false);
  await progress(0.2, 'Planting lindens…');
  const props = furniture(map, occ, lamps, ground); const cables = wires(map, occ, lamps, props); scene.add(cables); mesh(props.geometry()); const plants = trees(map, occ, ground); scene.add(plants); scene.add(parkedCars(map, occ, sim, mat)); mesh(horizon().geometry(), false);

  const N = map.buildings.length, mains: THREE.Mesh[] = [], details: THREE.Mesh[] = [], keys: string[] = [];
  const build = (i: number) => {
    const b = sim.s.b[i], g = buildBuilding(map.buildings[i], b, occ, i, sim.worksDays(i)); keys[i] = lookKey(b, sim.worksDays(i));
    if (mains[i]) { mains[i].geometry.dispose(); details[i].geometry.dispose(); mains[i].geometry = g.main.geometry(); details[i].geometry = g.detail.geometry(); } else { mains[i] = mesh(g.main.geometry()); mains[i].userData.b = i; details[i] = mesh(g.detail.geometry()); }
  };
  for (let i = 0; i < N; i++) { build(i); if (i % 60 === 0) await progress(0.3 + (i / N) * 0.55, 'Stacking panels…'); }
  const binMesh: THREE.Mesh[] = [], binKeys: string[] = [];
  const buildSite = (i: number) => { const s = sim.s.bins[i], g = buildBin(map.bins[i], s, i).geometry(); binKeys[i] = binKey(s); if (binMesh[i]) { binMesh[i].geometry.dispose(); binMesh[i].geometry = g; } else { binMesh[i] = mesh(g); binMesh[i].userData.bin = i; occ.addSolid(map.bins[i].x, map.bins[i].z, s.n * 0.8 + 0.4, 0.6, map.bins[i].rot); } };
  map.bins.forEach((_, i) => buildSite(i));
  await progress(0.9, 'Waking the neighbours…');
  const litter = new Litter(map, occ, ground, sim, mat); scene.add(litter.mesh);
  const traffic = new Traffic(map, sim, mat), people = new People(map, occ, ground, map.benches.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < 500)); scene.add(traffic.root, people.root);

  // Pins over garbage sites when seen from above, so they can be found and clicked.
  const pinGeo = new THREE.OctahedronGeometry(1).scale(1, 1.4, 1), pins = new THREE.InstancedMesh(pinGeo, new THREE.MeshBasicMaterial({ fog: false }), map.bins.length); pins.frustumCulled = false; scene.add(pins);
  map.bins.forEach((_, i) => pins.setColorAt(i, new THREE.Color()));

  const ctl = new Controls(cam, renderer.domElement, occ); cam.position.set(-40, 210, 390); ctl.map.target.set(20, 0, 60);
  let speed = 1, last = 1, hour = 9.5, hold = false;
  const select = (p: Pick) => ui.select(p);
  const setSpeed = (n: number) => { if (n) last = n; speed = n; };
  const ui: UI = new UI($('ui'), sim, {
    speed: setSpeed, hour: (h) => { hold = h !== null; if (h !== null) hour = h % 24; }, walk: () => (ctl.walking ? ctl.leave() : ctl.enter()), close: () => select(null), changed: () => ui.update(speed, hour, ctl.walking),
    go: (n) => { if (n.b !== undefined) { ctl.flyTo(...sim.pos[n.b]); select({ b: n.b }); } else if (n.bin !== undefined) { ctl.flyTo(map.bins[n.bin].x, map.bins[n.bin].z, 45); select({ bin: n.bin }); } },
    reset: () => { wiped = true; localStorage.removeItem(KEY); location.reload(); },
  });
  let wiped = false; const store = () => { if (!wiped) try { localStorage.setItem(KEY, JSON.stringify(sim.s)); } catch { /* storage full or blocked: keep playing */ } };
  addEventListener('pagehide', store); setInterval(store, 15000);
  ctl.onMode = () => { document.body.classList.toggle('walking', ctl.walking); (cables.material as THREE.LineBasicMaterial).opacity = ctl.walking ? 0.75 : 0.3; }; ctl.onMode();
  addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Tab') { e.preventDefault(); ctl.walking ? ctl.leave() : ctl.enter(); } else if (e.code === 'Space' && !e.repeat) setSpeed(speed ? 0 : last); else if (e.code === 'KeyF' && ctl.walking) ui.act(); else if (/^Digit[1-3]$/.test(e.code)) setSpeed(+e.code[5]); else if (e.code === 'Escape' && !ctl.walking) select(null);
  });

  const ray = new THREE.Raycaster(); let down = [0, 0];
  const pickAt = (x: number, y: number) => {
    ray.setFromCamera(new THREE.Vector2(x, y), cam); ray.far = ctl.walking ? 60 : 3000;
    if (!ctl.walking) { const p = ray.intersectObject(pins)[0]; if (p?.instanceId !== undefined) return select({ bin: p.instanceId }); }
    const hit = ray.intersectObjects([...mains, ...binMesh], false)[0]; if (!hit) return select(null);
    // Bags and containers are small: a hit close to a site counts as the site.
    const near = map.bins.findIndex((b) => Math.hypot(b.x - hit.point.x, b.z - hit.point.z) < 2.5 && hit.point.y < 3); if (hit.object.userData.bin !== undefined) select({ bin: hit.object.userData.bin }); else if (near >= 0) select({ bin: near }); else select({ b: hit.object.userData.b });
  };
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener('click', (e) => { if (ctl.walking) pickAt(0, 0); else if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) pickAt((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); });

  const resize = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();

  /** Bring visuals in line with the simulation, nearest buildings first and only a few per frame. */
  const follow = (limit: number) => {
    const todo: [number, number][] = []; sim.s.b.forEach((b, i) => { if (lookKey(b, sim.worksDays(i)) !== keys[i]) todo.push([Math.hypot(sim.pos[i][0] - cam.position.x, sim.pos[i][1] - cam.position.z), i]); });
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, i] of todo.slice(0, limit)) { const before = occ.height[i + 1]; setHeight(i); build(i); if (Math.abs(before - occ.height[i + 1]) > 2) sim.pos.forEach(([x, z], j) => { if (j !== i && Math.hypot(x - sim.pos[i][0], z - sim.pos[i][1]) < 32) keys[j] = ''; }); }
    let n = 0; sim.s.bins.forEach((s, i) => { if (n < limit * 3 && binKey(s) !== binKeys[i]) { buildSite(i); n++; } }); return todo.length;
  };
  const streetName = () => { let best = '', bd = 26; const p = cam.position; for (const r of map.roads) if (r.name) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(ax + dx * u - p.x, az + dz * u - p.z); if (d < bd) { bd = d; best = r.name; } } return best || 'Between the blocks'; };

  let acc = 0, slow = 0, slowest = 0, time = 0, frame = 0; const focus = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color(), clock = new THREE.Timer(); clock.connect(document);
  ground.update(sim); litter.update(sim);
  const step = (dt: number) => {
    time += dt; frame++; U.uTime.value = time; acc += dt * SPEED[speed]; while (acc >= 1) { acc--; sim.tickDay(); }
    if (!hold && speed) { hour += (dt * 24) / DAY_LENGTH; if (hour > 21.5 || hour < 5.5) hour += (dt * 24 * 1.5) / DAY_LENGTH; hour %= 24; } // nights pass quicker
    ctl.update(dt); follow(2);
    const d = sim.date, doy = (d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5; let r = 130;
    if (ctl.walking) focus.copy(cam.position); else { focus.copy(ctl.map.target); r = Math.min(620, Math.max(130, cam.position.distanceTo(focus) * 1.05)); } r = Math.round(r / 40) * 40;
    sky.update(hour, doy, focus, r, cam.position);
    if (speed) { traffic.update(dt, sim, ctl.walking ? cam.position : null); people.update(dt, time, sky.night, cam.position); }
    slow += dt; if (slow > 0.25) {
      slow = 0; ui.update(speed, hour, ctl.walking); for (let i = 0; i < N; i++) { const q = Math.hypot(sim.pos[i][0] - cam.position.x, sim.pos[i][1] - cam.position.z, cam.position.y); details[i].visible = q < 480; details[i].castShadow = q < 170; }
      for (const t of plants.children as THREE.InstancedMesh[]) if (t.userData.small) t.visible = t.boundingSphere!.center.distanceTo(cam.position) < 190;
      if (ctl.walking) ui.setHint(streetName(), 'WASD walk, Shift run, click to inspect, F to act, Tab to go up'); else ui.setHint('', 'Drag to move, right-drag to turn, scroll to zoom, click anything to inspect');
      pins.visible = !ctl.walking; const s = Math.min(3.2, Math.max(0.7, cam.position.distanceTo(ctl.map.target) / 130)); sim.s.bins.forEach((b, i) => { pins.setMatrixAt(i, m4.makeScale(s, s, s).setPosition(map.bins[i].x, 4 + s * 2, map.bins[i].z)); pins.setColorAt(i, col.set(b.works > 0 ? '#5b8fc0' : b.fill > 1 ? '#c0392b' : b.fill > 0.7 ? '#d9992b' : '#4b9a68')); }); pins.instanceMatrix.needsUpdate = true; pins.instanceColor!.needsUpdate = true; pins.computeBoundingSphere();
    }
    slowest += dt; if (slowest > 1.2) { slowest = 0; ground.update(sim); litter.update(sim); }
    renderer.shadowMap.autoUpdate = false; if (frame % 2 === 0 || frame < 4) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, cam);
  };
  await progress(1); step(0.016); $('load').classList.add('gone');
  renderer.setAnimationLoop((t) => { clock.update(t); step(Math.min(0.05, clock.getDelta())); });

  // Handy from the browser console, and used by the screenshot tool.
  Object.assign(window, { game: { sim, ctl, renderer, scene, traffic, people, select, step, setSpeed, setHour: (h: number | null) => { hold = h !== null; if (h !== null) hour = h; }, skip: (days: number) => { for (let i = 0; i < days; i++) sim.tickDay(); while (follow(400)); ground.update(sim); litter.update(sim); } } });
}
main().catch((e) => { console.error(e); $('loadmsg').textContent = 'Could not start: ' + (e instanceof Error ? e.message : e); });
