// The ground is one plane. What it is made of comes from painted masks; how neglected it is comes from the simulation.
import * as THREE from 'three';
import { HALF, type CityMap, type P } from './map.ts';
import { NOISE, U } from './material.ts';
import { G, type Sim } from './sim.ts';
import { Builder, rgb } from './builder.ts';

const S = 4096;

export interface Ground { mesh: THREE.Mesh; marks: Builder; update(sim: Sim): void; kind(x: number, z: number): { road: boolean; walk: boolean; grass: boolean; hard: boolean } }

export function makeGround(map: CityMap, lamps: P[]): Ground {
  const layer = (size = S) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.scale(size / (HALF * 2), size / (HALF * 2)); g.translate(HALF, HALF); g.globalCompositeOperation = 'lighter'; g.lineJoin = g.lineCap = 'round'; return g; };
  const A = layer(), B = layer();
  const line = (g: CanvasRenderingContext2D, p: P[], w: number, c: string, cap: CanvasLineCap = 'round') => { g.lineCap = cap; g.strokeStyle = c; g.lineWidth = w; g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.stroke(); };
  const fill = (g: CanvasRenderingContext2D, p: P[], c: string) => { g.fillStyle = c; g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); g.closePath(); g.fill(); };
  for (const a of map.areas) { if (a.a === 'grass') fill(A, a.p, '#00f'); else fill(B, a.p, a.a === 'play' ? '#800' : '#f00'); }
  // Paved apron around buildings that stand on a street, then sidewalks, paths and roads.
  for (const b of map.buildings) if (b.k !== 'site') { fill(A, b.p, '#0f0'); line(A, [...b.p, b.p[0]], 2.4, '#0f0'); }
  for (const r of map.roads) if (r.c > 1) line(A, r.p, r.w + (r.c > 2 ? 6 : 4.4), '#0f0');
  for (const f of map.foot) line(A, f.p, f.w, '#0f0');
  for (const t of map.tram) line(B, t.p, 2.9, '#0f0', 'butt');
  for (const t of map.rail) line(B, t.p, 4.4, '#0f0', 'butt');
  for (const r of map.roads) { line(A, r.p, r.w, '#f00'); if (r.sett) line(B, r.p, r.w, '#00f'); }

  const tex = (g: CanvasRenderingContext2D) => { const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; return t; };
  const L = layer(1024);
  for (const [x, z] of lamps) { const g = L.createRadialGradient(x, z, 0.5, x, z, 13); g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); L.fillStyle = g; L.fillRect(x - 13, z - 13, 26, 26); }
  U.uLamps.value = tex(L);

  // Small readable copy for placing things.
  const small = document.createElement('canvas'); small.width = small.height = 1024;
  const sg = small.getContext('2d', { willReadFrequently: true })!; sg.drawImage(A.canvas, 0, 0, 1024, 1024);
  const da = sg.getImageData(0, 0, 1024, 1024).data; sg.drawImage(B.canvas, 0, 0, 1024, 1024); const db = sg.getImageData(0, 0, 1024, 1024).data;

  const data = new Uint8Array(G * G * 4), state = new THREE.DataTexture(data, G, G); state.magFilter = state.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { tA: { value: tex(A) }, tB: { value: tex(B) }, tS: { value: state } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vP; uniform sampler2D tA,tB,tS,uLamps; uniform float uNight,uSnow;
${NOISE}
float edge(float v){float w=max(fwidth(v),.04);return smoothstep(.5-w,.5+w,v);}`)
      .replace('#include <color_fragment>', `
vec2 q=vP/${(HALF * 2).toFixed(1)}+.5; float in1=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);
vec4 a=texture2D(tA,q)*in1, b=texture2D(tB,q)*in1; vec3 st=texture2D(tS,q).rgb; if(in1<.5)st=vec3(.35);
float litter=st.r, bad=1.-st.g, green=st.b;
float n1=fbm(vP*.12), n2=fbm(vP*.9), n3=vn(vP*7.), far=1.-smoothstep(40.,180.,length(vP-cameraPosition.xz)+cameraPosition.y);
vec3 dirtC=mix(vec3(.165,.125,.085),vec3(.23,.185,.13),n2);
vec3 grass=mix(mix(vec3(.17,.17,.05),vec3(.075,.15,.03),green),vec3(.13,.19,.05),n3*.5)*(.75+.5*n2);
float lush=smoothstep(.62-green*.42,.72-green*.42,n1*.6+n2*.4);
vec3 c=mix(dirtC,grass,lush);
float park=edge(a.b); c=mix(c,mix(grass,dirtC,smoothstep(.6,.72,n2)*(1.-green)),park);
vec3 conc=vec3(.26,.25,.23)*(.75+.45*n2); conc*=1.-.5*bad*smoothstep(.62,.7,fbm(vP*.5+9.));
c=mix(c,conc,edge(b.r+.12)*(1.-park)*.9);
// pavement slabs, some of them missing
vec2 sl=vP/.5; vec2 cell=floor(sl); float hs=h21(cell); vec2 fs=abs(fract(sl)-.5);
vec3 pave=vec3(.33,.315,.29)*(.86+.2*mix(.5,hs,far)); pave*=1.-.35*smoothstep(.44,.48,max(fs.x,fs.y))*far;
pave=mix(pave,dirtC,step(1.-bad*.16,hs)*step(.45,n2)*far+smoothstep(.62,.7,fbm(vP*.35+3.))*bad*.7);
pave=mix(pave,vec3(.1,.16,.05),smoothstep(.46,.5,max(fs.x,fs.y))*bad*far*step(.55,n2)*.7);
float walk=edge(a.g); c=mix(c,pave,walk);
c=mix(c,vec3(.37,.36,.335),smoothstep(.12,.3,a.r)*step(a.r,.5)*walk*.8); // kerb
// asphalt: patches, cracks, potholes
vec3 asp=vec3(.085,.087,.092)*(.85+.3*n1+.12*n3*far);
float patchy=step(.62,vn(floor(vP/vec2(3.7,2.3))*1.7)); asp=mix(asp,vec3(.045),patchy*bad*.55);
float cr=abs(fbm(vP*.55+vec2(n2*.6))-.5); asp=mix(asp,vec3(.02),(1.-smoothstep(.0,.012,cr))*bad*far*.9);
float ph=fbm(vP*.33+50.); float hole=smoothstep(.78-bad*.09,.795-bad*.09,ph)*step(.25,bad); asp=mix(asp,mix(vec3(.13,.105,.08),vec3(.03),smoothstep(.8-bad*.09,.84-bad*.09,ph)),hole);
vec2 cb=vP/vec2(.22,.16); cb.x+=step(1.,mod(cb.y,2.))*.5; vec2 cf=abs(fract(cb)-.5); vec3 sett=vec3(.2,.19,.18)*(.6+.6*mix(.5,h21(floor(cb)),far))*(1.-.5*smoothstep(.36,.48,max(cf.x,cf.y))*far);
asp=mix(asp,mix(sett,asp,smoothstep(.5,.56,fbm(vP*.2+77.))*bad),edge(b.b));
float road=edge(a.r); c=mix(c,asp,road);
vec3 bed=mix(vec3(.2,.18,.165)*(.6+.7*h21(floor(vP*9.))*far+.3*(1.-far)),grass,smoothstep(.55,.65,n1)*.5); c=mix(c,mix(bed,vec3(.2,.2,.2)*(.8+.3*n2),road),edge(b.g));
// filth where garbage is not collected
c=mix(c,c*vec3(.5,.43,.34),smoothstep(.35,1.,litter)*smoothstep(.35,.75,fbm(vP*.28+13.)+litter*.25)*max(walk,road)*.85);
c=mix(c,vec3(.8,.84,.9)*mix(1.,.62,road*smoothstep(.3,.7,n2+.25)),smoothstep(.3,.6,uSnow*(.7+.6*n2))*step(.01,uSnow)*mix(1.,.75,road));
vec3 lamp=texture2D(uLamps,q).rgb*in1; totalEmissiveRadiance+=c*lamp*vec3(1.,.66,.32)*uNight*3.4;
diffuseColor.rgb=c;`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2), mat); mesh.receiveShadow = true;

  // Painted lines, zebra crossings and rails: thin real geometry so they stay crisp up close.
  const m = new Builder(); m.dirt = 0.2;
  const strip = (x0: number, z0: number, x1: number, z1: number, w: number, y: number, col: string) => {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (-(z1 - z0) / l) * w / 2, nz = ((x1 - x0) / l) * w / 2;
    m.quad([x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], rgb(col));
  };
  for (const r of map.roads) {
    const lanes = r.c === 4 ? Math.round(r.w / 3.3) : r.c === 3 ? 2 : 1;
    for (let i = 0; i + 1 < r.p.length; i++) {
      const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], l = Math.hypot(bx - ax, bz - az); if (l < 1) continue;
      const tx = (bx - ax) / l, tz = (bz - az) / l;
      for (let k = 1; k < lanes; k++) { const o = (k / lanes - 0.5) * r.w; for (let d = 1; d + 2 < l; d += r.c === 4 ? 6 : 4.5) strip(ax + tx * d - tz * o, az + tz * d + tx * o, ax + tx * (d + 2) - tz * o, az + tz * (d + 2) + tx * o, 0.13, 0.015, '#c9c6bb'); }
    }
  }
  for (const [x, z] of map.crossings) {
    let best: { tx: number; tz: number; w: number; x: number; z: number } | null = null, bd = 4;
    for (const r of map.roads) for (let i = 0; i + 1 < r.p.length; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l / l)), d = Math.hypot(ax + dx * u - x, az + dz * u - z); if (d < bd) { bd = d; best = { tx: dx / l, tz: dz / l, w: r.w, x: ax + dx * u, z: az + dz * u }; } }
    if (best) for (let o = -best.w / 2 + 0.4; o < best.w / 2 - 0.2; o += 1) { const cx = best.x - best.tz * o, cz = best.z + best.tx * o; strip(cx - best.tx * 1.6, cz - best.tz * 1.6, cx + best.tx * 1.6, cz + best.tz * 1.6, 0.5, 0.02, '#d8d5ca'); }
  }
  for (const [set, g] of [[map.tram, 1.01], [map.rail, 1.435]] as const) for (const t of set) for (let i = 0; i + 1 < t.p.length; i++) {
    const [ax, az] = t.p[i], [bx, bz] = t.p[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / l) * g / 2, nz = ((bx - ax) / l) * g / 2;
    strip(ax + nx, az + nz, bx + nx, bz + nz, 0.09, 0.03, '#b9b6b0'); strip(ax - nx, az - nz, bx - nx, bz - nz, 0.09, 0.03, '#b9b6b0');
  }

  const at = (x: number, z: number) => { const i = Math.floor(x + HALF), j = Math.floor(z + HALF); return i < 0 || j < 0 || i > 1023 || j > 1023 ? -1 : (j * 1024 + i) * 4; };
  return {
    mesh, marks: m,
    update(sim) { const { litter, road, green } = sim.s; for (let i = 0; i < G * G; i++) { data[i * 4] = litter[i] * 255; data[i * 4 + 1] = road[i] * 255; data[i * 4 + 2] = green[i] * 255; data[i * 4 + 3] = 255; } state.needsUpdate = true; },
    kind(x, z) { const i = at(x, z); return i < 0 ? { road: false, walk: false, grass: false, hard: false } : { road: da[i] > 40, walk: da[i + 1] > 90, grass: da[i + 2] > 90, hard: db[i] > 60 || db[i + 1] > 60 }; },
  };
}
