// Sun, sky, seasons, and Vitosha on the southern horizon.
import * as THREE from 'three';
import { U, NOISE } from './material.ts';
import { seasonUniforms } from './plants.ts';
import { clamp, h } from './rng.ts';
import { Builder, rgb } from './builder.ts';
import { HALF } from './map.ts';

const c = (s: string) => new THREE.Color(s), ramp = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, clamp(t));
export class Sky {
  sun = new THREE.DirectionalLight('#fff', 3); hemi = new THREE.HemisphereLight('#bcd4ea', '#7a6a55', 1.1); mesh: THREE.Mesh; fog = new THREE.FogExp2('#c5d0d6', 0.0011); dir = new THREE.Vector3(); night = 0;
  private u = { uTop: { value: c('#5f93c8') }, uHor: { value: c('#cfd9dd') }, uSun: { value: this.dir }, uSunC: { value: c('#fff') }, uCl: { value: 0.5 } };
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...this.u, uNight: U.uNight, uTime: U.uTime, uSnow: U.uSnow },
      vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 uTop,uHor,uSun,uSunC; uniform float uNight,uTime,uCl,uSnow; ${NOISE}
void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 col=mix(uHor,uTop,pow(clamp(y*1.7,0.,1.),.55));
float s=max(dot(v,uSun),0.); col+=uSunC*(pow(s,900.)*6.+pow(s,24.)*.28+pow(s,4.)*.1);
if(v.y>.01){ vec2 q=v.xz/(v.y+.18)*1.5+uTime*.004; float f=fbm(q)*.7+fbm(q*2.7+5.)*.3; float cl=smoothstep(.5,.78,f+uCl*.16)*smoothstep(.01,.2,v.y); col=mix(col,mix(uHor*1.12,uSunC*.9+uHor*.35,.35)*(1.-uNight*.75),cl*.75);
 col+=step(.9985,h21(floor(v.xz/(v.y+.4)*260.)))*uNight*(1.-cl)*.8; }
float az=atan(v.x,v.z); // 0 = south
float vit=exp(-pow((az+.28)/.42,2.))*.115+exp(-pow((az+.75)/.3,2.))*.05+exp(-pow((az-.35)/.3,2.))*.045; vit*=.9+.16*vn(vec2(az*14.,1.))+.05*vn(vec2(az*50.,3.));
float no=(.045+.02*vn(vec2(az*7.,8.))+.007*vn(vec2(az*33.,4.)))*smoothstep(1.7,2.5,abs(az));
float mt=max(vit,no); float e=smoothstep(mt+.0015,mt-.0015,v.y); float snow=smoothstep(.075-.05*uSnow,.1-.05*uSnow,v.y+.02*vn(vec2(az*60.,v.y*90.)));
vec3 rock=mix(mix(vec3(.13,.2,.27),vec3(.75,.8,.87),snow*.75),uHor,.5-.2*smoothstep(0.,.1,v.y)); rock*=mix(1.,.35,uNight); col=mix(col,rock,e*step(-.02,v.y));
gl_FragColor=vec4(col,1.); 
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
    this.mesh.renderOrder = -10; this.mesh.frustumCulled = false; scene.add(this.mesh, this.sun, this.sun.target, this.hemi); scene.fog = this.fog;
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(4096, 4096);
  }
  /** hour 0-24, dayOfYear 0-365 */
  update(hour: number, doy: number, focus: THREE.Vector3, radius: number, cam: THREE.Vector3) {
    const season = Math.cos(((doy - 172) / 365) * Math.PI * 2), noon = 47 + season * 23.4, len = 12 + season * 3.1; // Sofia: 42.7° N
    const a = ((hour - 12.8) / len) * Math.PI, el = Math.cos(a) * noon * (Math.PI / 180), az = a * 0.95;
    this.dir.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    const alt = Math.abs(a) > Math.PI ? -0.5 : this.dir.y; this.night = clamp((0.1 - alt) / 0.2); const gold = clamp(1 - alt / 0.38) * (1 - this.night), n = this.night;
    const winter = clamp(-Math.cos(((doy - 200) / 365) * Math.PI * 2) * 1.5 - 0.25); // the cold lags the sun by a month
    U.uNight.value = clamp((n - 0.25) * 1.6); U.uSnow.value = 0; // Snow stays off until the city has a way to clear it.
    seasonUniforms.uLeaf.value = clamp(Math.min((doy - 82) / 42, (330 - doy) / 28)); seasonUniforms.uAutumn.value = clamp((doy - 268) / 32);
    const top = ramp(ramp(ramp(c('#4f86c0'), c('#8fa3b5'), winter * 0.8), c('#5a78a8'), gold), c('#060a18'), n), hor = ramp(ramp(ramp(c('#c4d6e2'), c('#ccd2d6'), winter), c('#eab98a'), gold * 0.8), c('#141a2c'), n);
    this.u.uTop.value.copy(top); this.u.uHor.value.copy(hor); this.u.uCl.value = 0.35 + winter * 0.7; this.u.uSunC.value.copy(ramp(c('#fff3dc'), c('#ff9a50'), gold)).multiplyScalar(1 - n);
    this.fog.color.copy(hor); this.fog.density = 0.00085 + winter * 0.0009; U.uSky.value.copy(ramp(hor, top, 0.35));
    const moon = n > 0.95; if (moon) this.dir.set(0.4, 0.75, 0.5).normalize();
    this.sun.color.copy(moon ? c('#8fa8d8') : ramp(c('#fff1d8'), c('#ffa765'), gold)); this.sun.intensity = moon ? 0.5 : 2.9 * clamp(alt / 0.12) * (1 - winter * 0.3);
    this.hemi.color.copy(ramp(ramp(c('#c6daee'), c('#e8c8a8'), gold * 0.5), c('#3a4c80'), n)); this.hemi.groundColor.copy(ramp(c('#9a8f7c'), c('#2b2830'), n)); this.hemi.intensity = 2.9 - n * 1.3;
    // Snap the shadow camera to whole texels so shadows do not shimmer while moving.
    const sc = this.sun.shadow.camera, texel = (radius * 2) / 4096, k = (v: number) => Math.round(v / (texel * 16)) * texel * 16;
    this.sun.target.position.set(k(focus.x), 0, k(focus.z)); this.sun.position.copy(this.sun.target.position).addScaledVector(this.dir, 700);
    this.sun.shadow.bias = (-0.9 * texel) / 1450; this.sun.shadow.normalBias = texel * 0.9; // only as much as the shadow map is coarse
    if (sc.right !== radius) { sc.left = sc.bottom = -radius; sc.right = sc.top = radius; sc.near = 50; sc.far = 1500; sc.updateProjectionMatrix(); }
    this.mesh.position.copy(cam);
  }
}
/** Outside the district: an unpainted architect's model of the city, so it is obvious where your responsibility ends. */
export function horizon(): THREE.Mesh {
  const b = new Builder();
  for (let i = 0; i < 1500; i++) {
    const a = h(i, 1) * 6.283, d = 590 + h(i, 2) ** 1.4 * 1500, x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.max(Math.abs(x), Math.abs(z)) < 585) continue;
    const slab = h(i, 3) < 0.45, lv = slab ? 8 + Math.floor(h(i, 4) * 3) : h(i, 3) > 0.94 ? 15 + Math.floor(h(i, 4) * 6) : 2 + Math.floor(h(i, 4) * 5); b.box(x, 0, z, slab ? 36 + h(i, 5) * 40 : 14 + h(i, 5) * 12, lv * 2.8 + 1, 12, rgb('#ffffff'), 0, Math.floor(h(i, 6) * 4) * 1.571 + 0.46);
  }
  const m = new THREE.MeshLambertMaterial({ color: '#cfc9ba' });
  m.onBeforeCompile = (s) => { s.uniforms.uNight = U.uNight; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position; vN2=normal;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW,vN2; uniform float uNight;\n${NOISE}`).replace('#include <color_fragment>', `vec2 w=vec2(dot(vW.xz,vec2(-vN2.z,vN2.x))/3.4,(vW.y-1.)/2.8); vec2 f=abs(fract(w)-.5); totalEmissiveRadiance+=step(abs(vN2.y),.5)*step(max(f.x*1.3,f.y),.24)*step(.68,h21(floor(w)))*uNight*vec3(.5,.3,.12);`); };
  const mesh = new THREE.Mesh(b.geometry(), m); mesh.receiveShadow = false; return mesh;
}
/** A faint curtain along the district line, only noticeable when you come close. */
export function boundary(): THREE.Mesh {
  const H = HALF, y = 3.2, p = [-H, 0, -H, H, 0, -H, H, 0, H, -H, 0, H], v: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < 4; i++) { const a = i * 3, c = ((i + 1) % 4) * 3, k = v.length / 3; v.push(p[a], 0, p[a + 2], p[c], 0, p[c + 2], p[c], y, p[c + 2], p[a], y, p[a + 2]); uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'varying float h; varying vec3 w; void main(){ h=uv.y; w=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float h; varying vec3 w; void main(){ float s=step(.5,fract((w.x+w.z)*.12)); gl_FragColor=vec4(.18,.46,.35,pow(1.-h,1.6)*(.22+.16*s)); }' }));
  m.renderOrder = 3; m.frustumCulled = false; return m;
}
