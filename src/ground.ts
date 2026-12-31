// The ground: one plane, with every surface drawn from the street it belongs to and the state that street is in.
import * as THREE from 'three';
import { area, HALF, type CityMap, type P } from './map.ts';
import { NOISE, U } from './material.ts';
import { G, type Sim } from './sim.ts';
import { KERB, SN, type Surface } from './surface.ts';
import { OWN, Owners, WHO } from './owners.ts';
import { terrain } from './levels.ts';
import { h } from './rng.ts';

export interface Kind { road: boolean; walk: boolean; grass: boolean; hard: boolean }
/** A painted line from (x0,z0) to (x1,z1): width, whose paint it is, and how far along its street it lies (0 to 1). */
export type Strip = [x0: number, z0: number, x1: number, z1: number, w: number, id: number, at: number];
/** Places in the state texture that hold the paint of a street and of a crossing. */
export const PAINT = (road: number) => 4096 + road, ZEBRA = (i: number) => 5120 + i;
export interface Ground { /** Invisible plane for clicks. */ mesh: THREE.Mesh; root: THREE.Group; marks: THREE.Group; /** Repaints crossings and stop lines. */ paint(s: Strip[]): void; /** Index of the street whose carriageway is here, or -1. */ road(x: number, z: number): number; /** Height underfoot. */ y(x: number, z: number): number; update(sim: Sim): void; kind(x: number, z: number): Kind }
const ROADMAT = { asphalt: 0, sett: 1, concrete: 2, dirt: 3, tiles: 4 };

export function makeGround(map: CityMap, lamps: P[], sf: Surface, owners: Owners, shops: P[] = []): Ground {
  const layer = (size: number) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.scale(size / (HALF * 2), size / (HALF * 2)); g.translate(HALF, HALF); return g; };
  const A = layer(2048), fill = (p: P[], c: string) => { A.fillStyle = c; A.beginPath(); p.forEach(([x, z], i) => (i ? A.lineTo(x, z) : A.moveTo(x, z))); A.closePath(); A.fill(); };
  for (const k of ['concrete', 'grass', 'play'] as const) for (const a of map.areas) if (a.a === k) fill(a.p, { concrete: '#f00', grass: '#0f0', play: '#00f' }[k]);
  // Industrial land is only paved where it is used: around the halls, along its lanes and inside the lots. The rest went back to weeds.
  for (const a of map.areas) if (a.a === 'concrete' && Math.abs(area(a.p)) > 2000) {
    A.save(); A.beginPath(); a.p.forEach(([x, z], i) => (i ? A.lineTo(x, z) : A.moveTo(x, z))); A.closePath(); A.clip(); A.fillStyle = '#300'; A.fill(); A.lineJoin = 'round'; A.strokeStyle = A.fillStyle = '#f00';
    for (const b of map.buildings) if (b.k !== 'house') { A.lineWidth = b.k === 'industrial' ? 15 : 7; A.beginPath(); b.p.forEach(([x, z], i) => (i ? A.lineTo(x, z) : A.moveTo(x, z))); A.closePath(); A.stroke(); }
    for (const f of map.fences) fill(f.p, '#f00'); // fenced depots are really paved
    A.restore();
  }
  for (const l of map.lots) { const c = Math.cos(l.a), s = Math.sin(l.a), P = (u: number, v: number): P => [l.x + c * u + s * v, l.z + s * u - c * v]; fill([P(-l.w / 2, -l.d / 2), P(l.w / 2, -l.d / 2), P(l.w / 2, l.d / 2), P(-l.w / 2, l.d / 2)], h(Math.round(l.x), Math.round(l.z), 6) < 0.6 ? '#f00' : '#500'); }
  const canvasTex = (g: CanvasRenderingContext2D) => { const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; return t; };
  const L = layer(1024); L.globalCompositeOperation = 'lighter';
  for (const [x, z] of lamps) { const g = L.createRadialGradient(x, z, 0.5, x, z, 13); g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); L.fillStyle = g; L.fillRect(x - 13, z - 13, 26, 26); }
  for (const [x, z] of shops) { const g = L.createRadialGradient(x, z, 0.5, x, z, 7.5); g.addColorStop(0, 'rgba(255,255,255,.17)'); g.addColorStop(1, 'rgba(255,255,255,0)'); L.fillStyle = g; L.fillRect(x - 8, z - 8, 16, 16); } // light spilling from shop windows
  U.uLamps.value = canvasTex(L);

  const n = SN * SN, sdf = new Uint8Array(n * 4), ids = new Uint8Array(n * 4), enc = (d: number) => Math.max(0, Math.min(255, Math.round((d / 6 + 0.5) * 255)));
  for (let i = 0; i < n; i++) { sdf[i * 4] = enc(sf.road[i]); sdf[i * 4 + 1] = enc(sf.walk[i]); sdf[i * 4 + 2] = enc(sf.tram[i]); sdf[i * 4 + 3] = enc(sf.lot[i]); ids[i * 4] = sf.roadId[i] & 255; ids[i * 4 + 1] = sf.roadId[i] >> 8; ids[i * 4 + 2] = sf.walkId[i] & 255; ids[i * 4 + 3] = sf.walkId[i] >> 8; }
  const data = (a: Uint8Array<ArrayBuffer>, w: number, hh: number, linear: boolean) => { const t = new THREE.DataTexture(a, w, hh); if (linear) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; } t.needsUpdate = true; return t; };
  // Row 0-31: live condition per street. Row 32-63: fixed facts (direction, seed).
  const st = new Uint8Array(64 * 128 * 4), tSt = data(st, 64, 128, false);
  sf.angle.forEach((a, i) => { const q = (i + 1 + 2048) * 4; let t = a % Math.PI; if (t < 0) t += Math.PI; st[q] = (t / Math.PI) * 255; st[q + 1] = h(i, 91) * 255; });
  const cell = new Uint8Array(G * G * 4), tCell = data(cell, G, G, false); tCell.magFilter = tCell.minFilter = THREE.LinearFilter;
  const own = new Uint8Array(Owners.N ** 2 * 4); owners.who.forEach((w, i) => { own[i * 4 + w - 1] = 255; }); // one channel per owner, so borders stay smooth
  const uni = { tO: { value: data(own, Owners.N, Owners.N, true) }, uOwn: SEL.owners, uAt: SEL.at, uOc: { value: WHO.map((w) => new THREE.Color(OWN[w].color)) }, tA: { value: canvasTex(A) }, tD: { value: data(sdf, SN, SN, true) }, tI: { value: data(ids, SN, SN, false) }, tS: { value: tSt }, tC: { value: tCell }, uSel: SEL.id, uSelT: SEL.t };

  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    exactShadows(s);
    Object.assign(s.uniforms, U, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLv; varying float vLv,vDn; varying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position.xz; vLv=aLv; vDn=-position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vP; varying float vLv,vDn; uniform sampler2D tA,tD,tI,tS,tC,uLamps; uniform float uNight,uSel,uSelT,uOwn; uniform sampler2D tO; uniform vec3 uOc[3],uAt;
${NOISE}
vec4 row(float id,float r){return texelFetch(tS,ivec2(int(mod(id,64.)),int(floor(id/64.))+int(r)),0);}
vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(p.x*c+p.y*s,-p.x*s+p.y*c);}
float inside(float d){float w=max(fwidth(d),.015);return smoothstep(w,-w,d);}
// Straight joints between slabs of size s; far away they melt into the average.
float joint(vec2 p,vec2 s,float w,float far){vec2 q=abs(fract(p/s)-.5)*s;float d=min(s.x*.5-q.x,s.y*.5-q.y);float a=max(fwidth(d),.004);return (1.-smoothstep(w,w+a,d))*far;}
// Cracks run across and along the street in broken, wandering lines; where the base has failed they close into a crazed net.
float hair(float d,float w){float px=max(fwidth(d),.001);return clamp(w/px,0.,1.)*(1.-smoothstep(w,w+px,abs(d)));}
float chip(vec2 p,float rad,vec2 id){ float a=(atan(p.y,p.x)/6.28318+.5)*8., i=floor(a), f=a-i; return length(p)-rad*mix(.65+.6*h21(id+mod(i,8.)*3.1),.65+.6*h21(id+mod(i+1.,8.)*3.1),f); }
// Which street owns this spot: a soft vote among neighbouring cells, so borders between materials run smooth instead of in steps.
vec4 own(vec2 q){ vec2 t=clamp(q,0.,.9999)*float(${SN}), b=floor(t), f=t-b; vec2 w0=.5*(1.-f)*(1.-f), w2=.5*f*f, w1=1.-w0-w2; vec4 A=floor(texelFetch(tI,ivec2(b),0)*255.+.5), B=A; vec2 sa=vec2(0.), sb=vec2(0.); float ra=A.r+A.g*256., wa=A.b+A.a*256.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x<0?w0.x:x>0?w2.x:w1.x)*(y<0?w0.y:y>0?w2.y:w1.y); vec4 v=floor(texelFetch(tI,clamp(ivec2(b)+ivec2(x,y),ivec2(0),ivec2(${SN - 1})),0)*255.+.5); float rv=v.r+v.g*256., wv=v.b+v.a*256.; if(rv==ra)sa.x+=w; else if(rv>0.){sb.x+=w;B.rg=v.rg;} if(wv==wa)sa.y+=w; else if(wv>0.){sb.y+=w;B.ba=v.ba;} }
  return vec4(sb.x>sa.x?B.rg:A.rg,sb.y>sa.y?B.ba:A.ba); }
float cracks(vec2 p,float k,float far){ float r=0.; vec2 wob=vec2(vn(p*.9)*.7+vn(p*4.)*.13,vn(p*.7+31.)*.8+vn(p*4.3+7.)*.12);
  float cx=floor((p.x+wob.y)/4.7), ty=(p.x+wob.y)-(cx+.5)*4.7; if(h21(vec2(cx,3.))<k*.95)r=hair(ty,.011)*step(.3,vn(vec2(p.y*.35,cx*7.)));
  float cy=floor((p.y+wob.x)/2.9), tx=(p.y+wob.x)-(cy+.5)*2.9; r=max(r,hair(tx,.009)*step(1.-k*.75,vn(vec2(p.x*.13,cy*5.+2.))));
  float net=smoothstep(.86-k*.34,.9-k*.34,vn(p*.33+50.)); float px=max(fwidth(p.x),fwidth(p.y)), nf=1.-smoothstep(.02,.09,px); if(net>0.&&nf>0.){ vec2 g=p/.34,ip=floor(g),fp=fract(g); float d1=9.,d2=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(float(x),float(y));float d=length(o+vec2(h21(ip+o),h21(ip+o+37.))-fp);if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d;} r=max(r,(1.-smoothstep(.03,.09,d2-d1))*net*.85*nf); r=max(r,net*.16*(1.-nf)); }
  return r*far; }`)
      .replace('#include <color_fragment>', `
vec2 q=vP/${(HALF * 2).toFixed(1)}+.5; vec2 oq=abs(vP)-${HALF.toFixed(1)}; float out1=max(oq.x,oq.y); float in1=step(out1,0.), hit=0.;
vec3 a=texture2D(tA,q).rgb*in1; vec4 D=(texture2D(tD,q)-.5)*6.+(1.-in1)*9.; if(vLv<-.5) D.rba-=max(0.,min(D.r,min(D.b,D.a))+.07); vec4 I=min(D.r,D.g)<1.?own(q):vec4(0.);
float rid=I.r+I.g*256., wid=I.b+I.a*256.; vec4 rs=row(rid,0.), ws=row(wid,0.), rf=row(rid,32.), wf=row(wid,32.);
vec3 cel=texture2D(tC,q).rgb; float litter=cel.r, green=cel.g;
float dist=length(vP-cameraPosition.xz)+cameraPosition.y, far=1.-smoothstep(35.,150.,dist), mid=1.-smoothstep(120.,420.,dist);
float n1=fbm(vP*.12), n2=fbm(vP*.9), n3=vn(vP*9.);
// bare ground and grass
vec3 dirtC=mix(vec3(.17,.135,.095),vec3(.235,.195,.14),n2)*(.9+.2*n3*far);
vec3 grass=mix(mix(vec3(.17,.17,.055),vec3(.07,.145,.03),green),vec3(.125,.185,.05),n3*.5)*(.75+.5*n2);
float lush=smoothstep(.62-green*.42,.72-green*.42,n1*.6+n2*.4);
vec3 c=mix(dirtC,grass,lush);
c=mix(c,mix(grass,dirtC,smoothstep(.6,.72,n2)*(1.-green)),smoothstep(.45,.55,a.g));
float gravel=smoothstep(.12,.2,a.r)*(1.-smoothstep(.45,.55,a.r))*step(a.g,.3); c=mix(c,mix(dirtC,vec3(.25,.235,.205)*(.7+.5*n3*far+.15*(1.-far)),.65),gravel*smoothstep(.6,.44,n1*.7+n2*.3)*.8);
vec3 conc=vec3(.225,.22,.205)*(.72+.3*n2+.22*h21(floor(vP/3.))*mid)*(1.-.5*joint(vP,vec2(3.,3.),.02,mid)); conc=mix(conc,vec3(.1,.098,.095),smoothstep(.62,.68,fbm(vP*.16+40.))*.6); conc=mix(conc,mix(dirtC,grass,step(.5,n2)),smoothstep(.55,.63,fbm(vP*.3+9.))*.8); conc=mix(conc,mix(dirtC,grass,.45)*.9,joint(vP,vec2(3.,3.),.05,mid)*smoothstep(.45,.65,n1)*.7);
c=mix(c,conc,smoothstep(.36,.62,a.r+(n2-.5)*.3)*.94);
vec3 rubber=mix(vec3(.26,.09,.06),vec3(.07,.13,.1),step(.5,vn(floor(vP/9.)*3.1)))*(.85+.2*n3); c=mix(c,mix(rubber,dirtC,.35*step(.55,n2)),smoothstep(.45,.55,a.b)*.9);
// car parks: old plain asphalt
c=mix(c,vec3(.115,.115,.113)*(.85+.25*n1+.12*n3*far),inside(D.a));
// --- pavements ---
if(D.g<1.&&D.r>-.4){ float k=ws.g, bad=1.-k; float mt=floor(ws.b*8.+.5); vec2 p=rot(vP,wf.r*3.14159); vec2 cl; float hs; vec3 w; float ds=D.g;
  float broken=smoothstep(.62-bad*.35,.7-bad*.35,vn(p*.55+wf.g*40.)); // areas that gave up
  if(mt<.5){ cl=floor(p/.5); hs=h21(cl+wf.g*99.); w=vec3(.31,.30,.285)*(.88+.2*mix(.5,hs,far)); w=mix(w,vec3(.21,.2,.19),step(.9,hs)*bad); w*=1.-.45*joint(p,vec2(.5),.008+bad*.012,far); w*=1.-.35*far*bad*(1.-smoothstep(.0,.03,abs(vn(p*3.1+hs*7.)-.5)))*step(.6,hs); }
  else if(mt<1.5){ vec2 g=vec2(p.x/.2,p.y/.1); g.x+=mod(floor(g.y),2.)*.5; cl=floor(g); hs=h21(cl+wf.g*77.); vec3 tone=wf.g<.5?mix(vec3(.3,.13,.09),vec3(.34,.27,.14),step(.5,fract(p.y/1.6))):mix(vec3(.27,.265,.255),vec3(.33,.2,.14),step(.72,fract(p.y/2.4))); w=tone*(.85+.28*mix(.5,hs,far)); vec2 f=abs(fract(g)-.5); w*=1.-.4*far*smoothstep(.42,.48,max(f.x,f.y*.98)); }
  else if(mt<2.5){ hs=h21(floor(p/vec2(4.,2.))+wf.g*31.); w=vec3(.135,.133,.13)*(.88+.2*n1+.14*n3*far); w=mix(w,vec3(.075),step(hs,bad*.35)*step(.2,bad)*.6); w=mix(w,vec3(.04),cracks(p,bad,mid)*.75); }
  else if(mt<3.5){ hs=0.; w=dirtC*mix(1.15,.8,smoothstep(.4,.7,n2)); w=mix(w,vec3(.2,.19,.17),step(.8,vn(vP*13.))*far*.6); w=mix(w,grass,smoothstep(-.45,.1,ds+n2*.5-.25)); }
  else { cl=floor(p/vec2(1.,.75)); hs=h21(cl+wf.g*55.); w=vec3(.27,.26,.235)*(.8+.3*mix(.5,hs,mid)); w*=1.-.6*joint(p,vec2(1.,.75),.014+bad*.02,mid); w=mix(w,vec3(.05),cracks(p,bad,mid)*.6); }
  if(mt<1.5||mt>3.5){ float gone=step(1.-bad*.55*broken-bad*.03,hs); w=mix(w,dirtC*.95,gone*mid*step(.12,bad)); w=mix(w,vec3(.12,.12,.118),step(.93,vn(floor(p/vec2(2.6,1.8))+wf.g*9.)*1.12)*step(.25,bad)*step(bad,.8)); // someone filled it with asphalt
    float j=mt<.5?joint(p,vec2(.5),.03,far):mt>3.5?joint(p,vec2(1.,.75),.05,far):0.; w=mix(w,vec3(.1,.15,.05),j*smoothstep(.45,.62,n2)*smoothstep(.35,.8,bad)); }
  else if(mt<2.5) w=mix(w,dirtC,broken*smoothstep(.62,.95,bad)*.9);
  float ed=mt>2.5&&mt<3.5?ds+(n2-.5)*.7:ds+(n2-.5)*.35*smoothstep(.55,.95,bad); c=mix(c,w,inside(ed)); }
// --- carriageway ---
float road=inside(D.r); float fl=floor(rs.a*255.+.5), dep=step(15.5,fl); fl-=16.*dep;
if(road>0.){ float k=rs.r, bad=1.-k, flags=fl, wk=step(7.5,flags), mt=flags-8.*wk; vec2 p=rot(vP,rf.r*3.14159); vec3 r;
  if(mt>.5&&mt<1.5){ vec2 b=vec2(p.y/.2,p.x/.13); b.x+=mod(floor(b.y),2.)*.5; float hs=h21(floor(b)); vec2 f=abs(fract(b)-.5); r=vec3(.185,.18,.175)*(.68+.6*mix(.5,hs,far))*(1.-.55*far*smoothstep(.34,.48,max(f.x,f.y))); r*=1.-.25*bad*smoothstep(.5,.7,fbm(p*.35)); r=mix(r,vec3(.1)*(.9+.2*n3),smoothstep(.7-bad*.16,.72-bad*.16,fbm(vP*.17+77.))*step(.3,bad)); }
  else if(mt>1.5&&mt<2.5){ r=vec3(.235,.23,.215)*(.8+.3*h21(floor(p/vec2(3.,2.))))*(1.-.6*joint(p,vec2(3.,2.),.02,mid)); r=mix(r,vec3(.07),cracks(p,bad,mid)*.7); }
  else if(mt>2.5&&mt<3.5){ r=dirtC*1.05; r=mix(r,vec3(.22,.21,.195),step(.6,vn(vP*11.))*far*.8); r=mix(r,grass,smoothstep(.55,.7,n2)*smoothstep(.35,.0,abs(D.r+1.3))*.8); }
  else if(mt>3.5){ float hs=h21(floor(p/vec2(.2,.2))); r=vec3(.26,.25,.235)*(.85+.25*mix(.5,hs,far))*(1.-.4*joint(p,vec2(.2),.006,far)); }
  else {
    float fresh=smoothstep(.86,.97,k);
    r=mix(vec3(.108,.107,.104),vec3(.04,.041,.043),fresh)*(.88+.2*n1+.16*n3*far);
    r*=1.-.16*(1.-fresh)*smoothstep(.55,.0,abs(abs(fract(p.y/3.3)-.5)-.27)*6.)*mid; // polished wheel tracks
    // patches from old repairs: different sizes and ages, some along a trench, each with a thin tar seam
    vec2 ps0=vec2(8.7,3.4), pc=floor(p/ps0); float ph=h21(pc+rf.g*61.); vec2 ps=h21(pc+5.)<.25?vec2(3.6,.32):vec2(.5+1.9*h21(pc+3.)*h21(pc+4.),.4+1.*h21(pc+8.)); vec2 pf=(fract(p/ps0)-.5)*ps0-(vec2(h21(pc+11.),h21(pc+12.))-.5)*(ps0-ps*2.); float pd=max(abs(pf.x)-ps.x,abs(pf.y)-ps.y)+(vn(p*2.3)-.5)*.07; float has=step(ph,smoothstep(.15,.7,bad)*.5), age=h21(pc+1.);
    r=mix(r,vec3(.045),cracks(p,smoothstep(.2,.9,bad),mid)*.7);
    r=mix(r,r*mix(.66,1.16,age)*(.95+.1*n3),has*inside(pd)*.9); r=mix(r,vec3(.045),has*hair(pd,.018)*mid*.7);
    // potholes: a broken, angular edge with the pale gravel base showing, and a shadow only along the side facing the sun. Dry, never glossy.
    vec2 hc=floor(vP/3.1); float hh=h21(hc+17.), hole=step(hh,smoothstep(.6,1.,bad)*.6);
    if(hole>.5&&mid>.01){ vec2 hp=(vP-(hc+.5+(vec2(h21(hc+4.),h21(hc+6.))-.5)*.5)*3.1)*vec2(1.,.75+.5*h21(hc)); float rad=.2+.32*h21(hc+2.);
      float hd=chip(hp,rad,hc), shd=chip(hp-vec2(.05,.035),rad,hc); vec3 gravel=mix(vec3(.2,.185,.16),vec3(.125,.12,.11),step(.5,vn(vP*26.)))*(.8+.35*n3);
      r=mix(r,r*1.25,inside(hd-.05)*(1.-inside(hd))*mid*.8); r=mix(r,gravel,inside(hd)*mid); r=mix(r,vec3(.045),inside(hd)*(1.-inside(shd))*mid*.85); }
    vec2 mc=floor(p/vec2(27.,9.)); float md=length(p-(mc+.3+.4*vec2(h21(mc),h21(mc+5.)))*vec2(27.,9.)); if(D.r<-1.)r=mix(r,mix(vec3(.05),vec3(.09,.075,.06),step(.5,fract(p.x*9.))*far*.6+.2),inside(md-.33)*(1.-.0)); // manhole covers
  }
  if(wk>.5){ r=mix(vec3(.15,.135,.115),vec3(.09,.085,.08),step(.5,fract(p.y*4.))*far)*(.75+.5*n2); r=mix(r,vec3(.035),smoothstep(.5,.52,vn(p*.09+rf.g*9.))); }
  c=mix(c,r,road); }
// granite kerb: a pale line between road and pavement
float lo=min(D.r,min(D.b,D.a)), own1=step(D.r,lo+.001), earth=own1*step(2.5,mod(fl,8.))*step(mod(fl,8.),3.5), wall=1.-step(.5,abs(vLv));
float stone=floor(rot(vP,rf.r*3.14159).x), sh=h21(vec2(stone,rid)); vec3 kc=vec3(.36,.355,.34)*(.78+.32*sh)*(1.-.35*(1.-rs.r)*n2); kc*=1.-.35*far*(1.-smoothstep(.0,.025,.5-abs(fract(rot(vP,rf.r*3.14159).x)-.5)));
kc=mix(kc,dirtC*.95,own1*step(h21(vec2(stone,rid+7.)),(1.-rs.r)*.16)*mid); // stones that went missing
float kerb=step(.5,vLv)*inside(abs(lo-.06)-.1)*(1.-earth)*(1.-dep*own1);
c=mix(c,kc,kerb*mix(.7,1.,far)); if(wall>.5) c=mix(kc*.78,dirtC*.85,earth)*(1.-.4*smoothstep(.02,.13,vDn));
c*=1.-.42*step(vLv,-.5)*far*smoothstep(-.22,.0,lo); // dirt and shade in the gutter
vec3 bed=vec3(.185,.17,.155)*(.6+.75*h21(floor(vP*11.))*far+.35*(1.-far)); bed=mix(bed,grass,smoothstep(.55,.65,n1)*.5); c=mix(c,mix(bed,vec3(.19,.188,.18)*(.85+.25*n2)*(1.-.5*joint(vP,vec2(1.5),.02,far)),max(road,inside(D.g))),inside(D.b));
// filth where garbage is not collected
c=mix(c,c*vec3(.55,.49,.41),smoothstep(.35,1.,litter)*smoothstep(.35,.75,fbm(vP*.28+13.)+litter*.25)*max(inside(D.g),road)*.75);
// the street you clicked: a faint warm wash with a brighter rim
if(uSel>.5){ float onR=step(abs(rid-uSel),.1)*road, onW=step(abs(wid-uSel),.1)*inside(D.g)*(1.-road), rim=max(onR*smoothstep(-.35,-.1,D.r),onW*smoothstep(-.3,-.08,D.g)); hit=max(onR,onW); c=mix(c,c*1.25+vec3(.10,.075,.02),hit*uSelT*.8); c=mix(c,vec3(.75,.6,.25),rim*uSelT*.6); }
// a piece of land you clicked: a ring around the spot
if(uAt.z>.5){ float ar=abs(length(vP-uAt.xy)-2.2); c=mix(c,vec3(.75,.55,.18),(1.-smoothstep(.16,.16+max(fwidth(ar),.05),ar))*uSelT*in1); }
// who owns the land: flat colours, streets a little paler, a thin line where one owner's land meets another's
if(uOwn>1.5){ float l=dot(c,vec3(.3,.59,.11)); vec3 pale=vec3(.36,.35,.32)*(.5+l*1.5); float k=rf.b*1.3; vec3 heat=mix(mix(vec3(.06,.33,.16),vec3(.78,.46,.05),smoothstep(.3,.75,k)),vec3(.6,.04,.03),smoothstep(.75,1.1,k)); c=mix(pale,mix(vec3(.5,.5,.47),heat,smoothstep(.03,.22,rf.a)),road); }
else if(uOwn>.5){ vec3 o=texture2D(tO,q).rgb; float top=max(o.r,max(o.g,o.b)); vec3 oc=o.r>=top?uOc[0]:o.g>=top?uOc[1]:uOc[2]; float l=dot(c,vec3(.3,.59,.11)); oc=mix(oc,vec3(.8),road*.45+inside(D.g)*(1.-road)*.22); oc=mix(vec3(dot(oc,vec3(.3,.59,.11))),oc,.72); c=mix(oc*(.4+l*1.2),vec3(.02),(1.-smoothstep(.52,.62,top))*.55*mid); }
// beyond the district the city becomes a pale paper model
float o=smoothstep(-2.,3.,out1); vec3 paper=vec3(.55,.535,.49)*(.98+.04*n1); c=mix(c,paper,o); c=mix(c,vec3(.055,.17,.12),1.-smoothstep(.35,.35+max(fwidth(out1),.05),abs(out1)));
vec3 lamp=texture2D(uLamps,q).rgb*in1; totalEmissiveRadiance+=c*lamp*vec3(1.,.66,.32)*uNight*3.4;
diffuseColor.rgb=c;`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2)); mesh.visible = false;

  const { root: marks, paint } = makeMarks(map, sf, tSt), areas = A.getImageData(0, 0, 2048, 2048).data;
  return {
    mesh, root: terrain(map, sf, mat), marks, paint, road: (x, z) => { const a = sf.streetAt(x, z); return a?.[1] ? a[0] : -1; }, y: (x, z) => sf.y(x, z),
    update(sim) {
      const { litter, green, streets } = sim.s;
      for (let i = 0; i < G * G; i++) { cell[i * 4] = litter[i] * 255; cell[i * 4 + 1] = green[i] * 255; cell[i * 4 + 3] = 255; } tCell.needsUpdate = true;
      const put = (id: number, c: number, w: number, m: number, f: number) => { st[id * 4] = c * 255; st[id * 4 + 1] = w * 255; st[id * 4 + 2] = m * 32; st[id * 4 + 3] = f; };
      const net = sim.net; for (let i = 0; i < map.roads.length; i++) { const q = (i + 1 + 2048) * 4; st[q + 2] = Math.min(1, net.roadLoad[i] / 1.3) * 255; st[q + 3] = Math.min(1, net.roadQ[i] / 700) * 255; }
      streets.forEach((s, i) => put(i + 1, s.c, s.w, s.m, ROADMAT[map.roads[i]?.s ?? 'asphalt'] + (s.t > 0 ? 8 : 0) + (map.roads[i]?.depot ? 16 : 0)));
      const paint = (id: number, k: number, done: number, r: number) => { st[id * 4] = k * 255; st[id * 4 + 1] = done * 255; st[id * 4 + 2] = streets[r].t > 0 ? 255 : 0; st[id * 4 + 3] = streets[r].c * 255; };
      map.roads.forEach((_, i) => paint(PAINT(i), streets[i].k, sim.painted(i), i)); sim.s.cross.forEach((c, i) => paint(ZEBRA(i), sim.painted(c.r) > sim.crossAt(c) ? 1 : c.k, 0, c.r));
      for (let k = 0; k < 400; k++) { const id = sf.aprons + 1 + k, b = sim.s.b[k]; if (b && id < 2048) put(id, 0, b.works === 'done' ? 0.95 : b.cond * 0.8 + 0.1, [0, 4, 2, 0, 1][Math.floor(h(k, 92) * 5)], 0); }
      for (let k = 0; k < 72; k++) put(sf.aprons + 401 + k, 0, 0.35 + (Math.floor(k / 8) % 3) * 0.2, [3, 4, 0][Math.floor(k / 24)], 0);
      tSt.needsUpdate = true;
    },
    kind(x, z) { const i = Math.floor((x + HALF) * 2), j = Math.floor((z + HALF) * 2); if (i < 0 || j < 0 || i > 2047 || j > 2047) return { road: false, walk: false, grass: false, hard: false }; const k = (j * 2048 + i) * 4; return { road: sf.near(sf.road, x, z) < 0.15, walk: sf.near(sf.walk, x, z) < 0, grass: areas[k + 1] > 90, hard: areas[k] > 90 || areas[k + 2] > 90 || sf.near(sf.tram, x, z) < 0.3 || sf.near(sf.lot, x, z) < 0.2 }; },
  };
}

/** The ground casts no shadow itself, so it needs none of the safety offsets that would tear shadows away from tyres and feet. */
function exactShadows(s: { vertexShader: string; fragmentShader: string }) {
  s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(/directionalLightShadows\[ i \]\.shadowNormalBias/g, '0.'));
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/directionalLightShadow\.shadowBias/g, '0.'));
}
/** Painted lines and rails. Each strip keeps at least a pixel of width and fades instead, so nothing flickers from afar. */
function makeMarks(map: CityMap, sf: Surface, tSt: THREE.Texture): { root: THREE.Group; paint: (s: Strip[]) => void } {
  let pos: number[] = [], off: number[] = [], col: number[] = [], inf: number[] = [], idx: number[] = [];
  const strip = (x0: number, z0: number, x1: number, z1: number, w: number, y: number, rail: number, id: number, at = 0) => {
    if (Math.max(Math.abs(x0), Math.abs(z0), Math.abs(x1), Math.abs(z1)) > HALF) return;
    const l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (-(z1 - z0) / l) * w / 2, nz = ((x1 - x0) / l) * w / 2, b = pos.length / 3;
    for (const [x, z, s] of [[x0, z0, 1], [x1, z1, 1], [x1, z1, -1], [x0, z0, -1]]) { pos.push(x, y - KERB, z); off.push(nx * s, nz * s); col.push(rail); inf.push(id, w, at); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  map.roads.forEach((r, ri) => {
    if (r.c < 3 || (r.s && r.s !== 'asphalt')) return;
    const lanes = r.c === 4 ? Math.max(2, Math.round(r.w / 3.3)) : 2, dash = r.c === 4 ? 6 : 4.5, whole = r.p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - r.p[i - 1][0], q[1] - r.p[i - 1][1]) : 0), 0) || 1; let run = 0;
    for (let i = 0; i + 1 < r.p.length; i++) {
      const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], l = Math.hypot(bx - ax, bz - az), from = run; run += l; if (l < 1) continue;
      const tx = (bx - ax) / l, tz = (bz - az) / l;
      for (let k = 1; k < lanes; k++) {
        const o = (k / lanes - 0.5) * r.w;
        for (let d = 1; d + 2 < l; d += dash) {
          const x = ax + tx * d - tz * o, z = az + tz * d + tx * o, cx = x + tx, cz = z + tz;
          // No lane lines through junctions or under zebra crossings.
          if (map.crossings.some((q) => Math.hypot(q[0] - cx, q[1] - cz) < 4) || map.roads.some((q, qi) => qi !== ri && q.c > 1 && q.p.some((_, j) => { if (!j) return false; const [ex, ez] = q.p[j - 1], [fx, fz] = q.p[j], m = Math.hypot(fx - ex, fz - ez) || 1, ux = (fx - ex) / m, uz = (fz - ez) / m, u = Math.max(0, Math.min(m, (cx - ex) * ux + (cz - ez) * uz)); return Math.abs(ux * tz - uz * tx) > 0.4 && Math.hypot(ex + ux * u - cx, ez + uz * u - cz) < q.w / 2 + 1.5; }))) continue;
          strip(x, z, x + tx * 2, z + tz * 2, 0.13, 0.012, 0, PAINT(ri), (from + d) / whole);
        }
      }
    }
  });
  for (const b of sf.bays) for (const s of [-1.25, 1.25]) strip(b.x - b.tz * s - b.tx * 2.4, b.z + b.tx * s - b.tz * 2.4, b.x - b.tz * s + b.tx * 2.4, b.z + b.tx * s + b.tz * 2.4, 0.1, 0.012, 0, 0);
  for (const [set, g] of [[map.tram, 1.01], [map.rail, 1.435]] as const) for (const t of set) for (let i = 0; i + 1 < t.p.length; i++) { const [ax, az] = t.p[i], [bx, bz] = t.p[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / l) * g / 2, nz = ((bx - ax) / l) * g / 2; for (const s of [1, -1]) strip(ax + nx * s, az + nz * s, bx + nx * s, bz + nz * s, 0.075, 0.025, 1, 0); }
  const cut = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aOff', new THREE.Float32BufferAttribute(off, 2)); g.setAttribute('aRail', new THREE.Float32BufferAttribute(col, 1)); g.setAttribute('aInf', new THREE.Float32BufferAttribute(inf, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); pos = []; off = []; col = []; inf = []; idx = []; return g; };
  const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  m.onBeforeCompile = (s) => {
    exactShadows(s); Object.assign(s.uniforms, U, { tS: { value: tSt }, uPx: PX });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aOff; attribute vec3 aInf; attribute float aRail; uniform sampler2D tS; uniform float uPx; varying float vA,vRail,vK,vWk; varying vec2 vP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float px=length(transformed-cameraPosition)*uPx*1.3, wide=max(aInf.y,px); transformed.xz+=aOff*(wide/aInf.y); vA=aInf.y/wide; vRail=aRail; vP=transformed.xz;
vec4 k=texelFetch(tS,ivec2(int(mod(aInf.x,64.)),int(floor(aInf.x/64.))),0); vK=aInf.x<.5?.6:aInf.z<k.g?1.:min(k.r,.35+k.a*1.1); /* paint cannot hold on broken asphalt */ vWk=aInf.x<.5?0.:step(.5,k.b);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vA,vRail,vK,vWk; varying vec2 vP; uniform float uNight; uniform sampler2D uLamps;\n${NOISE}`)
      .replace('#include <color_fragment>', `if(vWk>.5||(vRail<.5&&vK<.03))discard; float wear=mix(smoothstep(vK*1.25+.12,vK*1.25-.12,vn(vP*5.)*.6+vn(vP*17.)*.4),1.,vRail); vec3 c=mix(vec3(.62,.61,.57)*(.55+.55*vK),vec3(.42,.41,.4),vRail);
diffuseColor=vec4(c,vA*wear*mix(.92,1.,vRail)); totalEmissiveRadiance+=c*texture2D(uLamps,vP/1024.+.5).rgb*vec3(1.,.66,.32)*uNight*2.6;`);
  };
  const root = new THREE.Group(), add = () => { const q = new THREE.Mesh(cut(), m); q.receiveShadow = true; q.renderOrder = 1; q.frustumCulled = false; root.add(q); return q; }; add(); const live = add();
  return { root, paint: (s) => { for (const [x0, z0, x1, z1, w, id, at] of s) strip(x0, z0, x1, z1, w, 0.014, 0, id, at); live.geometry.dispose(); live.geometry = cut(); } };
}
/** World size of one pixel at one metre distance; set by the camera. */
export const PX = { value: 0.001 };
/** Street picked by the player: its id in the ground shader, and how strongly it is lit. */
export const SEL = { id: { value: 0 }, t: { value: 0 }, /** Clicked piece of land: x, z, on. */ at: { value: new THREE.Vector3() }, owners: { value: 0 } };
