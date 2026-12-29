// One shader for the whole city: concrete joints, bricks, windows, grime, snow and night lights are all drawn here.
import * as THREE from 'three';

export const U = {
  uNight: { value: 0 }, uSnow: { value: 0 }, uTime: { value: 0 }, uSky: { value: new THREE.Color('#9fc0dc') },
  uAtlas: { value: null as THREE.Texture | null }, uLamps: { value: null as THREE.Texture | null },
};
export const NOISE = /* glsl */ `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.2;}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
`;

export function cityMaterial(opts: { side?: THREE.Side } = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: opts.side ?? THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aCol; attribute vec2 aUv; attribute vec4 aInfo;
varying vec3 vCol; varying vec2 vU; varying vec3 vInfo; varying vec3 vW; varying vec3 vWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCol=aCol.rgb; vU=aUv; vInfo=vec3(aInfo.x,aInfo.y/255.,aInfo.z/255.); vWN=normal;
vec4 wp4=vec4(transformed,1.);
#ifdef USE_INSTANCING
wp4=instanceMatrix*wp4; vWN=mat3(instanceMatrix)*vWN;
#endif
vW=(modelMatrix*wp4).xyz; vWN=normalize(mat3(modelMatrix)*vWN);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCol; varying vec2 vU; varying vec3 vInfo; varying vec3 vW; varying vec3 vWN;
uniform float uNight,uSnow,uTime; uniform vec3 uSky; uniform sampler2D uAtlas,uLamps;
${NOISE}
float line(float x,float w){float d=abs(fract(x+.5)-.5);float a=fwidth(x);return (1.-smoothstep(w,w+a*1.5,d))*clamp(w*3./max(a,1e-5),0.,1.);}`)
      .replace('#include <color_fragment>', `
int m=int(vInfo.x+.5); float dirt=vInfo.y, sd=vInfo.z;
vec3 c=lin(vCol);
#ifdef USE_COLOR
if(min(vCol.r,min(vCol.g,vCol.b))>.99) c*=vColor.rgb;
#endif
vec3 glow=vec3(0.); vec2 u=vU;
vec2 side=vec2(dot(vW.xz,vec2(-vWN.z,vWN.x)),vW.y);
float dist=length(vW-cameraPosition), near=1.-smoothstep(60.,220.,dist);
vec3 V=normalize(cameraPosition-vW); float fres=pow(1.-abs(dot(V,vWN)),3.);
bool vertical=abs(vWN.y)<.5;
if(m==1){ // concrete panels with tarred joints
  float j=max(line(u.x/3.3,.012),line(u.y/2.8,.014));
  c*=.93+.14*vn(floor(vec2(u.x/3.3,u.y/2.8))*7.3);
  c*=mix(1.,.95+.1*vn(side*22.),near);
  c=mix(c,vec3(.06,.055,.05),j*(.35+.55*dirt));
}else if(m==2){
  vec2 b=u/vec2(.26,.085); b.x+=step(1.,mod(b.y,2.))*.5;
  float mo=max(line(b.x,.04),line(b.y,.09));
  c*=.8+.4*mix(.5,h21(floor(b)),near); c=mix(c,vec3(.42,.39,.35),mo*.6*near);
}else if(m==3||m==11){ // windows and glazed balconies
  vec2 f=u; float fr;
  if(m==11){ float n=max(1.,floor(u.x+.5)); f=fract(u*vec2(1.25,.74)); fr=1.-step(.07,min(f.x,1.-f.x))*step(.06,min(f.y,1.-f.y)); }
  else { float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y)*1.1); fr=1.-step(.055,e); fr=max(fr,1.-step(.028,abs(f.x-(sd>.5?.5:.36)))); }
  vec3 room=mix(vec3(.025,.03,.035),vec3(.09,.085,.075),h21(vec2(sd*91.,2.)));
  float cur=step(.35,h21(vec2(sd*57.,4.)))*step(.12+.25*h21(vec2(sd,9.)),abs(f.x-.5));
  room=mix(room,mix(vec3(.5,.48,.42),lin(vec3(.75,.6+.2*sd,.5)),h21(vec2(sd*31.,5.))*.5),cur*.65);
  vec3 g=mix(room,uSky*.75,.16+.6*fres);
  float on=step(h21(vec2(sd*113.,floor(vW.y/2.8)+floor(vW.x*.15)*7.)),.52)*uNight;
  vec3 warm=mix(vec3(1.,.5,.17),vec3(.5,.68,1.),step(.88,h21(vec2(sd*17.,3.))));
  glow+=(1.-fr)*on*warm*(cur>.5?.38:.62)*(.6+.6*sd);
  c=mix(g,c*(1.-dirt*.35),fr);
}else if(m==4){ // old plaster, peeling to brick where neglected
  c*=.92+.16*fbm(side*.6);
  float p=smoothstep(.0,.05,fbm(side*.55+31.)-(1.02-dirt*.62)+.16*smoothstep(2.5,0.,vW.y)*dirt);
  vec2 b=side/vec2(.26,.085); b.x+=step(1.,mod(b.y,2.))*.5;
  c=mix(c,vec3(.33,.14,.09)*(.7+.5*h21(floor(b)))+.12*line(b.y,.1),p);
}else if(m==5){ c*=.78+.3*abs(fract(u.x*5.)-.5)*2.; float r=smoothstep(.62,.75,fbm(side*1.3)+dirt*.22); c=mix(c,vec3(.2,.075,.03),r*.8); }
else if(m==6){ float r=fract(u.y*3.2); c*=.62+.45*r; c*=.85+.3*h21(floor(vec2(u.x*4.5,u.y*3.2))); c=mix(c,vec3(.1,.11,.06),smoothstep(.55,.8,fbm(vW.xz*.8))*dirt); }
else if(m==7){ c*=.8+.35*fbm(vW.xz*.45); c=mix(c,c*.55,line(vW.x*.5+vW.z*.1,.012)); }
else if(m==8){ vec4 t=texture2D(uAtlas,u); if(t.a<.35)discard; c=t.rgb; glow+=t.rgb*uNight*sd*1.1; }
else if(m==9){ vec2 q=abs(fract(u*vec2(2.,2.))-.5); float weave=h21(floor(gl_FragCoord.xy*.5)); if(weave>.72+.1*sin(u.x*2.+uTime*1.3+u.y))discard; c*=.75+.3*vn(u*vec2(.8,.3)+uTime*.25); }
else if(m==12){ // shop windows
  float fr=1.-step(.03,min(u.y,1.-u.y))*step(.02,abs(fract(u.x*3.)-.5)*-1.+.5);
  vec3 g=mix(lin(vec3(.35,.3,.26))*(.4+.9*vn(vec2(u.x*14.+sd*50.,u.y*6.))),uSky*.8,.15+.6*fres);
  glow+=(1.-fr)*uNight*vec3(1.,.7,.38)*(.35+.5*vn(vec2(u.x*14.+sd*50.,u.y*6.)))*step(.2,sd);
  c=mix(g,c,fr); }
else if(m==13){ c*=.7+.4*h21(vec2(floor(u.y*5.),sd*9.)); c*=.85+.25*vn(vec2(u.x*2.,u.y*30.)); c*=1.-.7*line(u.y*5.,.05); }
else if(m==14){ float b=abs(fract(u.x*8.)-.5); float a=clamp(fwidth(u.x*8.),0.,1.); if(b<.36-.0*a&&u.y>.08&&u.y<.92&&a<.7)discard; if(a>=.7&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5)discard; }
else if(m==16){ c=mix(vec3(.018,.024,.028),uSky,.14+.7*fres); }
else if(m==15){ c*=.75+.5*h21(floor(vW.xz*3.)+floor(vW.y*3.)); }
if(vertical&&m!=3&&m!=8&&m!=9&&m!=12&&m!=11&&m!=16){
  float streak=smoothstep(.45,.95,vn(vec2(side.x*1.7,side.y*.09))*.75+vn(vec2(side.x*6.,side.y*.25))*.35);
  c=mix(c,c*vec3(.42,.4,.37),streak*dirt*.75);
  c*=1.-.28*dirt*smoothstep(1.6,0.,vW.y);
}
if(vWN.y>.55&&m!=9) c=mix(c,vec3(.83,.87,.92),smoothstep(.35,.55,uSnow*(.75+.5*fbm(vW.xz*.7)))*step(.01,uSnow));
vec2 lu=vW.xz/1024.+.5; vec3 lamp=texture2D(uLamps,lu).rgb;
glow+=c*lamp*vec3(1.,.66,.32)*uNight*2.6*smoothstep(11.,1.,vW.y);
diffuseColor.rgb=c; totalEmissiveRadiance+=glow;`);
  };
  return m;
}
