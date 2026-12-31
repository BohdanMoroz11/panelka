import * as THREE from 'three';
import { HALF, Occupancy, type CityMap } from './map.ts';
import { Sim, type Note, type Save } from './sim.ts';
import { cityMaterial, U } from './material.ts';
import { makeAtlas } from './atlas.ts';
import { buildBuilding, heightOf, lookKey } from './buildings.ts';
import { makeGround, PX, SEL } from './ground.ts';
import { Surface } from './surface.ts';
import { binKey, buildBin, fences, furniture, roadworks, lampSpots, Litter, parkedCars, trees, wires } from './props.ts';
import { ramps } from './levels.ts';
import { industry } from './industry.ts';
import { OWN, Owners, WHO } from './owners.ts';
import { Street } from './control.ts';
import { Traffic } from './traffic.ts';
import { People } from './people.ts';
import { Fleet } from './buses.ts';
import { Riders } from './riders.ts';
import { Stops } from './stops.ts';
import { BusLayer } from './buslayer.ts';
import { Sound } from './sound.ts';
import { boundary, horizon, Sky } from './sky.ts';
import { Controls } from './controls.ts';
import { SERVE_STEPS, TAX_STEPS, UI, WAIT_STEPS, type Layer, type Pick } from './ui.ts';

const KEY = 'panelka-save-2', SPEED = [0, 0, 0.1, 0.4, 1.5]; // days per second: at 1x a year takes an hour
const DEV_KEY = 'panelka-dev', SOUND_KEY = 'panelka-sound', DAY_LENGTH = 720; // seconds for the sun to go round; independent from the calendar

const $ = (id: string) => document.getElementById(id)!;
const progress = async (f: number, msg?: string) => { $('loadbar').style.width = f * 100 + '%'; if (msg) $('loadmsg').textContent = msg; await new Promise((r) => setTimeout(r)); };

async function main() {
  const map: CityMap = await (await fetch('maps/banishora.json')).json();
  let save: Save | undefined; try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (s?.v === 2 && s.streets.length === map.roads.length + map.foot.length && s.b.length === map.buildings.length && s.bins.length === map.bins.length) save = s; } catch { /* unreadable save: start fresh */ }
  const sim = new Sim(map, save);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  $('view').append(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.12, 5000), sky = new Sky(scene);
  const occ = new Occupancy(map.buildings), setHeight = (i: number) => (occ.height[i + 1] = heightOf(sim.s.b[i])); map.buildings.forEach((_, i) => setHeight(i));
  U.uAtlas.value = makeAtlas(); const mat = cityMaterial(), mesh = (g: THREE.BufferGeometry, shadow = true) => { const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); return m; };

  await progress(0.08, 'Pouring asphalt…');
  const sf = new Surface(map), owners = new Owners(map, sf), lamps = lampSpots(map, occ).filter(([x, z]) => sf.near(sf.road, x, z) > 0.25 && sf.near(sf.tram, x, z) > 0.2), shops = map.buildings.flatMap((b) => (b.shops ?? []).filter((q) => q[2] !== 'vacant').map(([e, u]): [number, number] => { const q = b.p[e], o = b.p[(e + 1) % b.p.length], l = Math.hypot(o[0] - q[0], o[1] - q[1]), tx = (o[0] - q[0]) / l, tz = (o[1] - q[1]) / l; return [q[0] + tx * u + tz * 1.8, q[1] + tz * u - tx * 1.8]; })), ground = makeGround(map, lamps, sf, owners, shops); scene.add(ground.mesh, ground.root, ground.marks, boundary());
  await progress(0.2, 'Planting lindens…');
  const props = furniture(map, occ, lamps, ground); const cables = wires(map, occ, lamps, props); scene.add(cables); mesh(props.settle(sf.y.bind(sf)).geometry()); mesh(ramps(map, sf, null).geometry(), false); for (const b of industry(map, occ)) mesh(b.settle(sf.y.bind(sf)).geometry()); const plants = trees(map, occ, ground, sf); scene.add(plants); const parked = parkedCars(map, occ, sim, sf); scene.add(parked, horizon()); mesh(fences(map, occ, sf).settle(sf.y.bind(sf)).geometry());
  const works = mesh(roadworks(map, sim).geometry()); let worksKey = ''; const digKey = () => sim.s.streets.reduce((a, q, i) => (q.t > 0 ? a + i + ':' + Math.ceil(q.t / 4) + ' ' : q.p > 0 ? a + i + 'p' + q.p + ' ' : a), '');

  const N = map.buildings.length, mains: THREE.Mesh[] = [], details: THREE.Mesh[] = [], keys: string[] = [];
  const build = (i: number) => {
    const b = sim.s.b[i], g = buildBuilding({ ...map.buildings[i], shops: map.buildings[i].shops?.map(([e, u, t], k) => [e, u, b.shops?.[k] ?? t]) }, b, occ, i, sim.worksDays(i)); g.main.settle(sf.y.bind(sf)); g.detail.settle(sf.y.bind(sf)); keys[i] = lookKey(b, sim.worksDays(i));
    if (mains[i]) { mains[i].geometry.dispose(); details[i].geometry.dispose(); mains[i].geometry = g.main.geometry(); details[i].geometry = g.detail.geometry(); } else { mains[i] = mesh(g.main.geometry()); mains[i].userData.b = i; details[i] = mesh(g.detail.geometry()); details[i].userData.b = i; }
  };
  for (let i = 0; i < N; i++) { build(i); if (i % 60 === 0) await progress(0.3 + (i / N) * 0.55, 'Stacking panels…'); }
  const binMesh: THREE.Mesh[] = [], binKeys: string[] = [];
  const buildSite = (i: number) => { const s = sim.s.bins[i], g = buildBin(map.bins[i], s, i, sf.y.bind(sf)).settle(sf.y.bind(sf)).geometry(); binKeys[i] = binKey(s); if (binMesh[i]) { binMesh[i].geometry.dispose(); binMesh[i].geometry = g; } else { binMesh[i] = mesh(g); binMesh[i].userData.bin = i; occ.addSolid(map.bins[i].x, map.bins[i].z, s.n * 0.8 + 0.4, 0.6, map.bins[i].rot); } };
  map.bins.forEach((_, i) => buildSite(i));
  await progress(0.9, 'Waking the neighbours…');
  const litter = new Litter(map, occ, ground, sim, mat); scene.add(litter.root);
  const traffic = new Traffic(map, sim, mat), people = new People(map, occ, ground, map.benches.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < 500)); const street = new Street(map, sim, sf, occ, mat, ground.paint, parked); const fleet = new Fleet(map, sim, traffic), riders = new Riders(sim, people, occ, ground), stops = new Stops(sim, occ, sf, mat), busMap = new BusLayer(sim); scene.add(busMap.root, traffic.root, people.root, street.root, fleet.root, stops.root);

  // Pins over garbage sites when seen from above, so they can be found and clicked.
  const pinGeo = new THREE.OctahedronGeometry(1).scale(1, 1.4, 1), pins = new THREE.InstancedMesh(pinGeo, new THREE.MeshBasicMaterial({ fog: false }), map.bins.length); pins.frustumCulled = false; scene.add(pins);
  map.bins.forEach((_, i) => pins.setColorAt(i, new THREE.Color()));

  const jpins = new THREE.InstancedMesh(pinGeo, new THREE.MeshBasicMaterial({ fog: false }), sim.net.junctions.length); jpins.frustumCulled = jpins.visible = false; scene.add(jpins); sim.net.junctions.forEach((_, i) => jpins.setColorAt(i, new THREE.Color()));

  const sound = new Sound({ map, sim, occ, ground, traffic, people, fleet, trees: plants.userData.spots }); try { const v = JSON.parse(localStorage.getItem(SOUND_KEY) ?? 'null'); if (v && Number.isFinite(v.volume)) { sound.on = !!v.on; sound.volume = Math.max(0, Math.min(1, v.volume)); } } catch { /* default loudness */ }
  const loud = (on: boolean, volume: number) => { sound.set(on, volume); ui.setSound(on, volume); try { localStorage.setItem(SOUND_KEY, JSON.stringify({ on, volume })); } catch { /* not remembered, still works */ } };
  const ctl = new Controls(cam, renderer.domElement, occ); ctl.ground = (x, z) => sf.y(x, z); cam.position.set(-40, 210, 390); ctl.map.target.set(20, 0, 60);
  let speed = 2, last = 2, hour = 9.5, hold = false;
  // What you clicked glows a little: the ground shader lights streets, these two light buildings and container sites.
  const wash = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, uniforms: { t: SEL.t }, vertexShader: 'varying vec3 n,v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-p.xyz;gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec3 n,v;uniform float t;void main(){float f=1.-abs(dot(normalize(n),normalize(v)));gl_FragColor=vec4(1.,.82,.42,t*(.13+.3*f*f*f));}' })); wash.visible = false; wash.renderOrder = 3; wash.frustumCulled = false; scene.add(wash);
  const band = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { t: SEL.t }, vertexShader: 'attribute float a;varying float v;void main(){v=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v;uniform float t;void main(){gl_FragColor=vec4(1.,.8,.38,v*v*t);}' })); band.visible = false; band.renderOrder = 4; band.frustumCulled = false; scene.add(band); let edgeKey = '';
  const highlight = (dt: number) => {
    const p = ui.pick; SEL.t.value += (0.75 - SEL.t.value) * Math.min(1, dt * 2.5); SEL.id.value = p && 'street' in p ? p.street + 1 : 0; const spot = p && ('land' in p ? p.land : 'street' in p ? p.at : 'jn' in p ? [sim.net.junctions[p.jn].x, sim.net.junctions[p.jn].z] : 'cross' in p && sim.s.cross[p.cross] ? [sim.s.cross[p.cross].x, sim.s.cross[p.cross].z] : 'stop' in p && sim.transit.stop(p.stop) ? [sim.transit.stop(p.stop)!.x, sim.transit.stop(p.stop)!.z] : null); if (spot) SEL.at.value.set(spot[0], spot[1], 1); else SEL.at.value.z = 0; const b = p && 'b' in p ? p.b : -1, bin = p && 'bin' in p ? p.bin : -1; wash.visible = b >= 0 || bin >= 0; band.visible = b >= 0;
    if (b >= 0) wash.geometry = mains[b].geometry; else if (bin >= 0) wash.geometry = binMesh[bin].geometry;
    if (b >= 0 && edgeKey !== b + keys[b]) { edgeKey = b + keys[b]; const v: number[] = [], a: number[] = [], P = map.buildings[b].p, n = P.length, top = Math.max(0.3, occ.height[b + 1]);
      const out = P.map((q, i) => { const o = P[(i + n - 1) % n], e = P[(i + 1) % n], l1 = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, l2 = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1, nx = (q[1] - o[1]) / l1 + (e[1] - q[1]) / l2, nz = -(q[0] - o[0]) / l1 - (e[0] - q[0]) / l2, l = Math.hypot(nx, nz) || 1; return [nx / l, nz / l]; });
      const quad = (p: number[][], k: number[]) => { for (const i of [0, 1, 2, 0, 2, 3]) { v.push(...p[i]); a.push(k[i]); } };
      P.forEach((q, i) => { const j = (i + 1) % n, e = P[j], [ax, az] = out[i], [bx, bz] = out[j], w = 1.5, s = 0.2; quad([[q[0], 0.06, q[1]], [e[0], 0.06, e[1]], [e[0] + bx * w, 0.06, e[1] + bz * w], [q[0] + ax * w, 0.06, q[1] + az * w]], [0.95, 0.95, 0, 0]); const A = [q[0] + ax * s, q[1] + az * s], B = [e[0] + bx * s, e[1] + bz * s]; quad([[A[0], top + 0.55, A[1]], [B[0], top + 0.55, B[1]], [B[0], top - 0.5, B[1]], [A[0], top - 0.5, A[1]]], [0.95, 0.95, 0.2, 0.2]); });
      band.geometry.dispose(); band.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)).setAttribute('a', new THREE.Float32BufferAttribute(a, 1)); }
  };
  // Map layers: every building tinted by what it pays or by who owns it. The ground shader colours the land.
  let layer: Layer = 'none'; const tint = new THREE.Group(), flat = (c: string) => new THREE.ShaderMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, uniforms: { c: { value: new THREE.Color(c).convertLinearToSRGB() } }, vertexShader: 'varying float l;void main(){l=.72+.28*max(0.,dot(normal,normalize(vec3(.35,.85,.4))));gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float l;uniform vec3 c;void main(){gl_FragColor=vec4(c*l,1.);}' }), taxMats = TAX_STEPS.map(([, c]) => flat(c)), ownMats = WHO.map((w) => flat(OWN[w].color)), busMats = SERVE_STEPS.map(([, c]) => flat(c)), plain = flat('#c9c4b6'); tint.visible = false; scene.add(tint);
  const drawLayer = () => { tint.visible = layer !== 'none'; SEL.owners.value = layer === 'owners' ? 1 : layer === 'traffic' ? 2 : 0; if (!tint.visible) return; mains.forEach((m, i) => { const o = (tint.children[i] ?? (tint.add(new THREE.Mesh()), tint.children[i])) as THREE.Mesh; o.geometry = m.geometry; o.matrixAutoUpdate = false; if (layer === 'traffic') o.material = plain; else if (layer === 'buses') o.material = sim.homes[i] || sim.s.b[i].shops?.length ? busMats[SERVE_STEPS.findIndex(([max]) => sim.transit.serve[i] < max)] ?? plain : plain; else if (layer === 'owners') o.material = ownMats[WHO.indexOf(sim.who(i))]; else { const t = sim.taxOf(i).total; o.material = taxMats[TAX_STEPS.findIndex(([max]) => t < max)]; } }); };
  const select = (p: Pick) => { if (JSON.stringify(p) !== JSON.stringify(ui.pick)) SEL.t.value = 1.6; ui.select(p); };
  const setSpeed = (n: number) => { if (n) last = n; speed = n; ui.update(speed, hour, ctl.walking); };
  const go = (n: Partial<Note>) => {
    if (n.b !== undefined) { ctl.flyTo(...sim.pos[n.b]); select({ b: n.b }); } else if (n.bin !== undefined) { ctl.flyTo(map.bins[n.bin].x, map.bins[n.bin].z, 45); select({ bin: n.bin }); }
    else if (n.stop !== undefined) { const q = sim.transit.stop(n.stop); if (!q) return; ctl.flyTo(q.x, q.z, 40); select({ stop: n.stop }); }
    else if (n.line !== undefined) { const r = [...fleet.runs.values()].filter((r) => r.line === n.line && r.state === 'run' && Math.max(Math.abs(r.v.x), Math.abs(r.v.z)) < 480).sort((a, b) => b.wear - a.wear)[0]; if (r) ctl.flyTo(r.v.x, r.v.z, 40); select({ line: n.line }); }
    else if (n.jn !== undefined) { const J = sim.net.junctions[n.jn]; ctl.flyTo(J.x, J.z, 60); select({ jn: n.jn }); }
    else if (n.street !== undefined) { const p = (map.roads[n.street] ?? map.foot[n.street - map.roads.length]).p, q = p[Math.floor(p.length / 2)], o = p[Math.floor(p.length / 2) - 1] ?? q; ctl.flyTo((q[0] + o[0]) / 2, (q[1] + o[1]) / 2, 55); select({ street: n.street, at: [(q[0] + o[0]) / 2, (q[1] + o[1]) / 2] }); }
  };
  /** Plays out days at once and brings the whole city up to date. */
  const skip = (days: number) => { for (let i = 0; i < days; i++) sim.tickDay(); while (follow(400)); U.uTags.value = sim.tagAvg(); ground.update(sim); litter.update(sim); };
  const ui: UI = new UI($('ui'), sim, owners, {
    speed: setSpeed, hour: (h) => { hold = h !== null; if (h !== null) hour = h % 24; }, walk: () => (ctl.walking ? ctl.leave() : ctl.enter()), close: () => select(null), waiting: (id) => riders.count(id), changed: () => ui.update(speed, hour, ctl.walking),
    layer: (l) => { layer = l; drawLayer(); }, go, show: (k) => go(sim.example(k)),
    reset: () => { wiped = true; localStorage.removeItem(KEY); location.reload(); },
    sound: loud, skip, dev: (on) => { try { localStorage.setItem(DEV_KEY, on ? '1' : ''); } catch { /* not remembered, still works */ } },
  }, (() => { try { return !!localStorage.getItem(DEV_KEY); } catch { return false; } })());
  ui.setSound(sound.on, sound.volume); let wiped = false; const store = () => { if (!wiped) try { localStorage.setItem(KEY, JSON.stringify(sim.s)); } catch { /* storage full or blocked: keep playing */ } };
  addEventListener('pagehide', store); setInterval(store, 15000);
  ctl.onMode = () => { document.body.classList.toggle('walking', ctl.walking); (cables.material as THREE.LineBasicMaterial).opacity = ctl.walking ? 0.75 : 0.3; }; ctl.onMode();
  addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Tab') { e.preventDefault(); ctl.walking ? ctl.leave() : ctl.enter(); } else if (e.code === 'Space' && !e.repeat) setSpeed(speed ? 0 : last); else if (e.code === 'KeyM' && !e.repeat) loud(!sound.on, sound.volume || 0.7); else if (e.code === 'KeyF' && ctl.walking) ui.act(); else if (/^Digit[1-4]$/.test(e.code)) setSpeed(+e.code[5]); else if (e.code === 'Escape' && !ctl.walking) select(null);
  });

  const ray = new THREE.Raycaster(); let down = [0, 0];
  const pickAt = (x: number, y: number) => {
    ray.setFromCamera(new THREE.Vector2(x, y), cam); ray.far = ctl.walking ? 60 : 3000;
    if (jpins.visible) { const p = ray.intersectObject(jpins)[0]; if (p?.instanceId !== undefined) return select({ jn: p.instanceId }); }
    const at = busMap.pick(ray); if (ui.draft) { if (at !== null) ui.touch(at); return; } if (at !== null && at >= 0) return select({ stop: at });
    if (pins.visible) { const p = ray.intersectObject(pins)[0]; if (p?.instanceId !== undefined) return select({ bin: p.instanceId }); }
    const hit = ray.intersectObjects([...mains, ...details.filter((d) => d.visible && map.buildings[d.userData.b].yard), ...binMesh, ground.mesh], false)[0]; if (!hit) return select(null);
    const ride = [...fleet.runs.values()].find((r) => { if (r.state !== 'run' && r.state !== 'home') return false; const c = new THREE.Vector3(r.v.x, 1.4, r.v.z); return ray.ray.distanceToPoint(c) < 2.4 && c.distanceTo(cam.position) < hit.distance + 4; }); if (ride && ride.line >= 0) return select({ line: ride.line });
    const halt = sim.s.bus.stops.find((s) => Math.hypot(s.x - hit.point.x, s.z - hit.point.z) < 2.6); if (halt) return select({ stop: halt.id });
    if (hit.object === ground.mesh) { const n = map.bins.findIndex((b) => Math.hypot(b.x - hit.point.x, b.z - hit.point.z) < 2.5); if (n >= 0) return select({ bin: n }); const X = hit.point.x, Z = hit.point.z, at = sf.streetAt(X, Z); if (at && ground.road(X, Z) >= 0) { const c = sim.s.cross.findIndex((c) => Math.abs((X - c.x) * c.tx + (Z - c.z) * c.tz) < 2.3 && Math.abs((X - c.x) * c.tz - (Z - c.z) * c.tx) < c.w / 2 + 0.5); if (c >= 0) return select({ cross: c }); const j = sim.net.junctions.findIndex((J) => J.in.length > 1 && Math.hypot(J.x - X, J.z - Z) < J.r + 3); if (j >= 0) return select({ jn: j }); }
      if (at && !map.roads[at[0]]?.depot) return select({ street: at[0], at: [X, Z] }); return select(owners.at(hit.point.x, hit.point.z) ? { land: [hit.point.x, hit.point.z] } : null); }
    // Bags and containers are small: a hit close to a site counts as the site.
    const near = map.bins.findIndex((b) => Math.hypot(b.x - hit.point.x, b.z - hit.point.z) < 2.5 && hit.point.y < 3); if (hit.object.userData.bin !== undefined) select({ bin: hit.object.userData.bin }); else if (near >= 0) select({ bin: near }); else select({ b: hit.object.userData.b });
  };
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener('click', (e) => { if (ctl.walking) pickAt(0, 0); else if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) pickAt((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); });

  const resize = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); lens(); };
  /** Depth range and pixel size follow the camera: a far near-plane from above keeps thin things on the ground from flickering. */
  const lens = () => { const near = ctl.walking ? 0.15 : Math.max(0.5, cam.position.y * 0.12); if (Math.abs(near - cam.near) > near * 0.05) { cam.near = near; cam.updateProjectionMatrix(); } PX.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / (innerHeight * renderer.getPixelRatio()); }; addEventListener('resize', resize); resize();

  /** Bring visuals in line with the simulation, nearest buildings first and only a few per frame. */
  const follow = (limit: number) => {
    const todo: [number, number][] = []; sim.s.b.forEach((b, i) => { if (lookKey(b, sim.worksDays(i)) !== keys[i]) todo.push([Math.hypot(sim.pos[i][0] - cam.position.x, sim.pos[i][1] - cam.position.z), i]); });
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, i] of todo.slice(0, limit)) { const before = occ.height[i + 1]; setHeight(i); build(i); if (Math.abs(before - occ.height[i + 1]) > 2) sim.pos.forEach(([x, z], j) => { if (j !== i && Math.hypot(x - sim.pos[i][0], z - sim.pos[i][1]) < 32) keys[j] = ''; }); }
    let n = 0; sim.s.bins.forEach((s, i) => { if (n < limit * 3 && binKey(s) !== binKeys[i]) { buildSite(i); n++; } }); return todo.length;
  };
  const streetName = () => { let best = '', bd = 26; const p = cam.position; for (const r of map.roads) if (r.name) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(ax + dx * u - p.x, az + dz * u - p.z); if (d < bd) { bd = d; best = r.name; } } return best || 'Between the blocks'; };
  const edge = () => HALF - Math.max(Math.abs(cam.position.x), Math.abs(cam.position.z));

  let acc = 0, slow = 0, slowest = 0, time = 0, frame = 0; const focus = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color(), clock = new THREE.Timer(); clock.connect(document);
  ground.update(sim); litter.update(sim); U.uTags.value = sim.tagAvg();
  const step = (dt: number) => {
    time += dt; frame++; U.uTime.value = time; acc += dt * SPEED[speed]; while (acc >= 1) { acc--; sim.tickDay(); }
    if (!hold && speed) { hour += (dt * 24) / DAY_LENGTH; if (hour > 21.5 || hour < 5.5) hour += (dt * 24 * 1.5) / DAY_LENGTH; hour %= 24; } // nights pass quicker
    ctl.update(dt); lens(); follow(2);
    const d = sim.date, doy = (d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5; let r = 130;
    if (ctl.walking) focus.copy(cam.position); else { focus.copy(ctl.map.target); r = Math.min(620, Math.max(130, cam.position.distanceTo(focus) * 1.05)); } r = Math.round(r / 40) * 40;
    sky.update(hour, doy, focus, r, cam.position);
    if (speed) { riders.update(dt, hour, cam.position); fleet.update(dt, hour, cam.position, riders); traffic.update(dt, sim, ctl.walking ? cam.position : null, cam.position, hour); people.update(dt, time, sky.night, cam.position, sim, traffic); } street.update(traffic); fleet.draw(cam.position); sound.update(dt, { hour, night: sky.night, day: doy, walking: ctl.walking, running: speed > 0, cam, target: ctl.map.target });
    slow += dt; if (slow > 0.25) {
      slow = 0; stops.update(); ui.update(speed, hour, ctl.walking); drawLayer(); for (let i = 0; i < N; i++) { const q = Math.hypot(sim.pos[i][0] - cam.position.x, sim.pos[i][1] - cam.position.z, cam.position.y); details[i].visible = q < 480; details[i].castShadow = q < 170; }
      for (const t of ground.root.children as THREE.Mesh[]) if (t.userData.lod) t.visible = t.geometry.boundingSphere!.center.distanceTo(cam.position) < 165 === (t.userData.lod === 'near');
      for (const t of parked.children as THREE.InstancedMesh[]) if (t.userData.lod) { const near = t.boundingSphere!.center.distanceTo(cam.position) < 95; t.visible = near === (t.userData.lod === 'near'); }
      const wk = digKey(); if (wk !== worksKey) { worksKey = wk; works.geometry.dispose(); works.geometry = roadworks(map, sim).geometry(); }
      for (const t of plants.children as THREE.InstancedMesh[]) if (t.userData.small) t.visible = t.boundingSphere!.center.distanceTo(cam.position) < 190;
      if (ctl.walking) ui.setHint(edge() < 14 ? 'Edge of your district' : streetName(), 'WASD walk, Shift run, click to inspect, F to act, M sound, Tab to go up'); else ui.setHint('', 'Drag to move, right-drag to turn, scroll to zoom, click anything to inspect');
      pins.visible = !ctl.walking && layer !== 'traffic' && layer !== 'buses'; jpins.visible = !ctl.walking && layer === 'traffic'; const s = Math.min(3.2, Math.max(0.7, cam.position.distanceTo(ctl.map.target) / 130)); sim.s.bins.forEach((b, i) => { pins.setMatrixAt(i, m4.makeScale(s, s, s).setPosition(map.bins[i].x, 4 + s * 2, map.bins[i].z)); pins.setColorAt(i, col.set(b.works > 0 ? '#5b8fc0' : b.fill > 1 ? '#c0392b' : b.fill > 0.7 ? '#d9992b' : '#4b9a68')); }); pins.instanceMatrix.needsUpdate = true; pins.instanceColor!.needsUpdate = true; pins.computeBoundingSphere();
      busMap.update(!ctl.walking && layer === 'buses', s, ui.draft);
      if (jpins.visible) { sim.net.junctions.forEach((J, i) => { const k = J.in.length > 1 ? s * 1.15 : 0; jpins.setMatrixAt(i, m4.makeScale(k, k, k).setPosition(J.x, 6 + s * 2, J.z)); jpins.setColorAt(i, col.set(sim.s.jn[i].t > 0 ? '#5b8fc0' : WAIT_STEPS.find(([m]) => sim.net.jWait[i] < m)![1])); }); jpins.instanceMatrix.needsUpdate = jpins.instanceColor!.needsUpdate = true; jpins.computeBoundingSphere(); }
    }
    highlight(dt); slowest += dt; if (slowest > 1.2) { slowest = 0; U.uTags.value = sim.tagAvg(); ground.update(sim); litter.update(sim); }
    renderer.shadowMap.autoUpdate = false; if (r <= 160 || frame % 4 === 0 || frame < 4) renderer.shadowMap.needsUpdate = true; // up close a late shadow makes moving cars flicker
    renderer.render(scene, cam);
  };
  await progress(1); step(0.016); $('load').classList.add('gone');
  // If the computer cannot keep up, give up a little sharpness before smoothness.
  const best = Math.min(devicePixelRatio, 1.5); let ratio = best, spent = 0, frames = 0;
  const pace = (dt: number) => { if (dt > 0.2) return; spent += dt; if (++frames < 90) return; const ms = (spent / frames) * 1000; spent = frames = 0; const want = ms > 21 ? Math.max(Math.min(1, best), ratio - 0.17) : ms < 17.2 && ratio < best ? Math.min(best, ratio + 0.06) : ratio; if (want !== ratio) { ratio = want; renderer.setPixelRatio(ratio); } };
  renderer.setAnimationLoop((t) => { clock.update(t); const dt = clock.getDelta(); pace(dt); step(Math.min(0.05, dt)); });

  // Handy from the browser console, and used by the screenshot tool.
  Object.assign(window, { game: { sim, ctl, renderer, scene, traffic, people, fleet, riders, stops, sound, trees: plants.userData.spots, select, step, sf, owners, ground, occ, parked: parked.userData.list, map, setSpeed, setHour: (h: number | null) => { hold = h !== null; if (h !== null) hour = h; }, skip, go } });
}
main().catch((e) => { console.error(e); $('loadmsg').textContent = 'Could not start: ' + (e instanceof Error ? e.message : e); });
