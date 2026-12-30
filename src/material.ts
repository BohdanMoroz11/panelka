// One shader for the whole city: concrete joints, bricks, windows, grime, snow and night lights are all drawn here.
import * as THREE from 'three';

export const U = {
  uNight: { value: 0 }, uSnow: { value: 0 }, uTime: { value: 0 }, uSky: { value: new THREE.Color('#9fc0dc') },
  uAtlas: { value: null as THREE.Texture | null }, uLamps: { value: null as THREE.Texture | null }, uTags: { value: 0.7 },
};
export const NOISE = /* glsl */ `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.2;}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
`;

export function cityMaterial(opts: { side?: THREE.Side } = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: opts.side ?? THREE.FrontSide, alphaToCoverage: true }); // railings and nets thin out smoothly with distance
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
uniform float uNight,uSnow,uTime,uTags; uniform vec3 uSky; uniform sampler2D uAtlas,uLamps;
${NOISE}
float line(float x,float w){float d=abs(fract(x+.5)-.5);float a=fwidth(x);return (1.-smoothstep(w,w+a*1.5,d))*clamp(w*3./max(a,1e-5),0.,1.);}`)
      .replace('#include <color_fragment>', `
int m=int(vInfo.x+.5); float dirt=vInfo.y, sd=vInfo.z;
vec3 c=lin(vCol);
#ifdef USE_COLOR
if(min(vCol.r,min(vCol.g,vCol.b))>.99) c*=vColor.rgb;
#endif
vec3 glow=vec3(0.); vec2 u=vU; float cov=1.;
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
else if(m==22){ vec4 t=texture2D(uAtlas,u); cov=t.a*step(sd,uTags)*.94; c=t.rgb; } // paint on things that belong to nobody: fades as the district gets cleaner
else if(m==8){ vec4 t=texture2D(uAtlas,u); if(t.a<.35)discard; c=t.rgb; glow+=t.rgb*uNight*sd*1.1; }
else if(m==9){ vec2 q=abs(fract(u*vec2(2.,2.))-.5); cov=.8+.08*sin(u.x*2.+uTime*1.3+u.y); c*=.75+.3*vn(u*vec2(.8,.3)+uTime*.25); }
else if(m==12){ // shop windows: look past the glass into a furnished room 0.9 m deep
  float type=floor(sd*8.), rs=fract(sd*8.); vec3 tn=normalize(vec3(-vWN.z,0.,vWN.x)); float vn1=max(.18,dot(V,vWN)); vec2 sh=vec2(dot(V,tn),V.y)/vn1; vec2 g0=u; g0.x=dot(vW,tn);
  vec2 bk=g0-sh*.9, md=g0-sh*.45; vec3 g; float lit=.55+.45*uNight;
  if(type<.5){ g=vec3(.075,.07,.065)*(.7+.6*vn(bk*2.)); float paper=step(.42,vn(floor(g0/vec2(.75,1.1))*3.7+rs*9.)); g=mix(g,vec3(.42,.38,.29)*(.8+.3*vn(g0*vec2(3.,9.))),paper*.9); }
  else {
    vec3 wallc=type<1.5?vec3(.5,.47,.4):type<2.5?vec3(.55,.5,.47):type<3.5?vec3(.2,.11,.06):type<4.5?vec3(.66,.7,.7):type<5.5?vec3(.33,.32,.3):vec3(.5,.38,.42);
    g=wallc*(.55+.3*smoothstep(0.,3.,bk.y)); vec2 cl; float hs;
    if(type<1.5||(type>3.5&&type<5.5)){ // shelves of goods
      float sp=type<1.5?.42:type<4.5?.36:.5; cl=vec2(floor(bk.x/.13),floor(bk.y/sp)); vec2 f=vec2(fract(bk.x/.13),fract(bk.y/sp)); hs=h21(cl+rs*50.); float hgt=.45+.42*h21(cl+9.); vec3 item=type>3.5&&type<4.5?mix(vec3(.75,.8,.8),vec3(.15,.45,.3),step(.6,hs)):.12+.62*vec3(h21(cl+1.),h21(cl+2.),h21(cl+3.)); g=mix(g*.45,item,step(f.y,hgt)*step(.08,f.x)*step(f.x,.92)*step(bk.y,2.4)); g=mix(g,vec3(.5,.47,.42),step(.93,f.y)*step(bk.y,2.5));
      float ct=step(md.y,1.02)*step(.25,fract(md.x/3.7+rs)); g=mix(g,mix(vec3(.38,.3,.22),vec3(.6,.62,.6),step(.94,md.y)),ct);
    }else if(type<2.5){ float r2=step(abs(bk.y-1.35),.5)*step(.18,fract(bk.x/.11)); g=mix(g,.1+.6*vec3(h21(vec2(floor(bk.x/.11),1.+rs)),h21(vec2(floor(bk.x/.11),2.)),h21(vec2(floor(bk.x/.11),3.))),r2); // rails of clothes, mannequins in front
      float cx=(fract(md.x/1.25+rs)-.5)*1.25, y=md.y-.5; float bodyw=y<.75?.11+.05*sin(y*5.):y<1.2?.17:y<1.32?.05:0.; float man=step(abs(cx),bodyw)*step(0.,y)+step(length(vec2(cx,y-1.43)),.1); float ci=floor(md.x/1.25+rs); g=mix(g,y>1.25?vec3(.68,.6,.52):y>.68?.12+.6*vec3(h21(vec2(ci,5.)),h21(vec2(ci,6.)),h21(vec2(ci,7.))):vec3(.09,.1,.14),clamp(man,0.,1.));
    }else if(type<3.5){ g=mix(g,vec3(.09,.05,.03),step(md.y,1.05)); cl=vec2(floor(bk.x/.1),floor(bk.y/.35)); g=mix(g,vec3(.12,.3,.14)+.3*h21(cl),step(abs(bk.y-1.75),.32)*step(fract(bk.y/.35),.72)*step(.35,h21(cl+3.))); vec2 lp=vec2((fract(md.x/1.1)-.5)*1.1,md.y-2.15); g+=vec3(1.,.55,.2)*(.02/(dot(lp,lp)+.012))*.5;
    }else{ vec2 mi=vec2((fract(bk.x/1.3)-.5)*1.3,bk.y-1.55); g=mix(g,uSky*.55+.12,step(abs(mi.x),.38)*step(abs(mi.y),.55)); g=mix(g,vec3(.8),step(abs(abs(mi.x)-.4),.025)*step(abs(mi.y),.57)); vec2 ch=vec2((fract(md.x/1.3)-.5)*1.3,md.y); g=mix(g,vec3(.12,.05,.07),step(abs(ch.x),.24)*step(ch.y,1.15)*step(.35,ch.y)); }
    g=mix(g,vec3(1.,.96,.86),step(.93,1.-abs(fract(bk.x/2.6)-.5)*2.*.12)*step(abs(bk.y-2.72),.035)); g*=lit*(.75+.35*smoothstep(.3,2.6,g0.y));
    glow+=g*vec3(1.,.86,.62)*(uNight*.85+.12);
  }
  c=mix(g,uSky*.85,.07+.55*fres); }
else if(m==13){ c*=.7+.4*h21(vec2(floor(u.y*5.),sd*9.)); c*=.85+.25*vn(vec2(u.x*2.,u.y*30.)); c*=1.-.7*line(u.y*5.,.05); }
else if(m==14){ float w=u.x*8., aa=max(fwidth(w),.001), b=abs(fract(w)-.5), v=max(fwidth(u.y),.001); cov=max(mix(smoothstep(.36-aa*.5,.36+aa*.5,b),.3,smoothstep(.5,1.,aa)),smoothstep(.42-v*.5,.42+v*.5,abs(u.y-.5))); }
else if(m==16){ c=mix(vec3(.018,.024,.028),uSky,.14+.7*fres); }
else if(m==17){ float a=fbm(vW.xz*.7), b2=vn(vW.xz*8.); vec3 soil=vec3(.17,.12,.075)*(.8+.4*b2), gr=mix(vec3(.09,.15,.035),vec3(.15,.19,.06),b2)*(.75+.5*a); c=mix(soil,gr,smoothstep(.5-sd*.45,.6-sd*.45,a)); }
else if(m==19){ c=mix(c*.6,uSky,.35+.4*fres); cov=.38+.4*fres; }
else if(m==20){ // car paint: soft sky on the shoulders, a horizon line along the flanks
  vec3 R=reflect(-V,vWN); float hz=smoothstep(-.12,.16,R.y); vec3 env=mix(vec3(.05,.05,.052),mix(uSky*1.25,uSky*.75,smoothstep(.1,.9,R.y)),hz); c=mix(c*(.86+.14*hz),env,0.05+.32*fres); c*=1.-.35*dirt*smoothstep(.75,.2,vW.y); }
else if(m==21){ c=mix(c,uSky,.04+.25*fres); glow+=c*uNight*.5; }
else if(m==18){ vec2 w=vec2(u.x+u.y,u.x-u.y)/.09, d=abs(fract(w)-.5), aa=max(fwidth(w),vec2(.001)); vec2 q=smoothstep(vec2(.43)-aa*.5,vec2(.43)+aa*.5,d); cov=mix(max(q.x,q.y),.24,smoothstep(.4,.9,max(aa.x,aa.y))); }
else if(m==15){ c*=.75+.5*h21(floor(vW.xz*3.)+floor(vW.y*3.)); }
if(vertical&&m!=18&&m!=3&&m!=8&&m!=22&&m!=9&&m!=12&&m!=11&&m!=16&&m!=20&&m!=21){
  float streak=smoothstep(.45,.95,vn(vec2(side.x*1.7,side.y*.09))*.75+vn(vec2(side.x*6.,side.y*.25))*.35);
  c=mix(c,c*vec3(.42,.4,.37),streak*dirt*.75);
  c*=1.-.28*dirt*smoothstep(1.6,0.,vW.y);
}
if(vWN.y>.55&&m!=9) c=mix(c,vec3(.83,.87,.92),smoothstep(.35,.55,uSnow*(.75+.5*fbm(vW.xz*.7)))*step(.01,uSnow));
vec2 lu=vW.xz/1024.+.5; vec3 lamp=texture2D(uLamps,lu).rgb;
glow+=c*lamp*vec3(1.,.66,.32)*uNight*2.6*smoothstep(11.,1.,vW.y);
if(cov<.02)discard; diffuseColor=vec4(c,cov); totalEmissiveRadiance+=glow;`);
  };
  return m;
}
