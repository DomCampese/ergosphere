/* Ergosphere: the wormhole. Ellis metric, G = c = 1, throat radius 1:
     ds^2 = -dt^2 + dl^2 + r(l)^2 dOmega^2 ,  r^2 = 1 + l^2
   l > 0 is our side, l < 0 is the other. Each ray stays in one plane and keeps b = r sin(angle),
   so its path is l'' = b^2 l / r^4 , phi' = b / r^2 . Built the first time the page is idle. */
const WORM = (() => {
/* The far sky: a neighbouring spiral galaxy inside a vivid nebula. Baked once to a cube map. */
const SKY = HEAD + HASH + `
in vec2 uv; out vec4 o; uniform int uFace;
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float v=0.;
  for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,c); v+=w.x*w.y*w.z*h13(i+c+90.); } return v; }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*vn(p); p=p*2.03+5.3; a*=.52; } return s; }
void main(){
  vec2 q=uv*2.-1.; vec3 d;
  if(uFace==0)d=vec3(1,-q.y,-q.x); else if(uFace==1)d=vec3(-1,-q.y,q.x); else if(uFace==2)d=vec3(q.x,1,q.y);
  else if(uFace==3)d=vec3(q.x,-1,-q.y); else if(uFace==4)d=vec3(q.x,-q.y,1); else d=vec3(-q.x,-q.y,-1);
  d=normalize(d);
  vec3 w=vec3(fbm(d*2.+3.),fbm(d*2.+17.),fbm(d*2.+31.))-.5;
  float a=fbm(d*2.6+w*2.4), b=fbm(d*3.4-w*3.+9.), r=1.-abs(2.*fbm(d*5.+w*4.)-1.), fine=fbm(d*17.+w*6.);
  float near=smoothstep(-.35,.95,dot(d,normalize(vec3(-.25,.05,1.))+.25*w)), veil=smoothstep(.36,.82,a)*(.22+.78*near), hot=smoothstep(.50,.84,b)*(.12+.88*near), dust=smoothstep(.46,.66,fbm(d*6.+w*5.+21.));
  vec3 c=mix(vec3(.015,.05,.20),vec3(.04,.50,.52),veil)*veil*(.10+2.6*fine*fine)*(.35+.9*r);
  c+=mix(vec3(.80,.08,.34),vec3(1.,.46,.18),hot)*hot*(.05+3.*fine*fine)*(.35+.8*r)*.8;
  c+=vec3(1.,.66,.30)*veil*hot*pow(r,6.)*2.2;
  c*=1.-.82*dust; c+=vec3(.006,.012,.030);
  /* the galaxy */
  vec3 g=normalize(vec3(-.03,.26,.96)), u=normalize(cross(g,vec3(.35,1.,0.))), v=cross(g,u);
  if(dot(d,g)>0.){ vec2 p=vec2(dot(d,u),dot(d,v)/.42)/.25; float R=length(p), th=atan(p.y,p.x);
    float arm=.5+.5*cos(2.*th-5.2*log(R+.06)), n=fbm(vec3(p*7.,1.)), disk=exp(-R*2.6)*(1.-smoothstep(.95,1.5,R));
    vec3 s=mix(vec3(1.,.74,.42),vec3(.42,.62,1.),smoothstep(.08,.55,R))*disk*(.25+2.6*pow(arm,2.2)*(.35+1.3*n));
    s+=vec3(1.,.28,.42)*pow(arm,5.)*smoothstep(.56,.74,n)*disk*3.; s*=1.-.7*smoothstep(.45,.62,fbm(vec3(p*5.,7.)))*smoothstep(.05,.25,R)*(1.-arm);
    s+=vec3(1.,.84,.60)*exp(-R*R*70.)*2.4;
    c=c*(1.-.65*exp(-R*R*1.4))+s*1.9; }
  o=vec4(sqrt(clamp(c*.42,0.,1.)),1); }`;

const FS = HEAD + HASH + `
out vec4 o;
uniform vec2 uRes,uTan,uJit; uniform mat3 uView; uniform vec3 uE,uT1,uT2; uniform float uL,uTime,uPix,uFrame;
uniform samplerCube tSky,tFar; uniform sampler3D tNoise;
const vec3 SUN=normalize(vec3(.80,.30,.30)), PC=vec3(-11.5,1.5,20.), PN=normalize(vec3(.34,.90,.26)); const float PR=5.2;
vec3 Jx,Jy; float jA,jB,jC,jD,jMag;
vec3 tint(float t){ return t<.5?mix(vec3(1.,.52,.24),vec3(1.,.93,.84),t*2.):mix(vec3(1.,.93,.84),vec3(.55,.72,1.),t*2.-1.); }
vec3 stars(vec3 d,float N,float dens,float seed){
  vec3 q=d*N, id=floor(q), h=h33(id+seed); if(h.x>dens) return vec3(0);
  vec3 c=id+.5+(h33(id+seed+71.)-.5)*.55; if(abs(length(c)-N)>.5) return vec3(0);
  vec3 e=normalize(c)-d; float u=dot(e,Jx),v=dot(e,Jy); vec2 k=vec2(jC*u-jB*v,jA*v-jB*u)/jD; float d2=dot(k,k);
  float b=pow(h.y,11.)*34.+.45; return tint(h.z)*b*(exp(-d2/.34)+.0025*b/(1.+d2*.35)*exp(-d2*.012))*jMag; }
vec3 home(vec3 d){ vec3 n=textureLod(tSky,d,0.).rgb; n*=n; vec3 c=n*2.3+stars(d,30.,.055,0.)+stars(d,75.,.06,13.)*.35+stars(d,170.,.09,29.)*.14;
  /* the black hole you left, far behind (drawn, not traced) */
  if(d.z>0.){ vec2 p=vec2(d.x-.26,d.y-.10)/.085; p=mat2(.96,.28,-.28,.96)*p; float R=length(p), e=length(vec2(p.x,p.y*4.5));
    float ring=exp(-pow((R-.52)/.09,2.)), disk=exp(-pow((e-1.)/.55,2.))*step(.42,max(R,step(p.y,0.)));
    c=c*smoothstep(.42,.62,R)+vec3(1.,.55,.20)*(ring*1.6+disk*1.3)*(1.+.7*clamp(p.x,-1.,1.)); }
  return c; }
vec3 away(vec3 d){ vec3 n=textureLod(tFar,d,0.).rgb; n*=n; vec3 c=n*2.5+stars(d,34.,.045,3.)+stars(d,80.,.05,41.)*.32+stars(d,175.,.10,57.)*.12;
  float s=max(dot(d,SUN),0.); return c+vec3(.75,.88,1.)*(smoothstep(.99965,.9998,s)*55.+pow(s,900.)*3.+pow(s,60.)*.16); }
/* a ringed giant on the far side, lit by that sun */
vec4 giant(vec3 a,vec3 b){ vec4 R=vec4(0); vec3 v=b-a, m=a-PC; float A=dot(v,v), B=dot(m,v), C=dot(m,m)-PR*PR, D=B*B-A*C, tp=2., tr=2.;
  if(D>0.){ float t=(-B-sqrt(D))/A; if(t>=0.&&t<1.) tp=t; }
  float da=dot(m,PN), dn=dot(v,PN); if(da*(da+dn)<0.) tr=-da/dn;
  vec4 ring=vec4(0);
  if(tr<=1.){ vec3 q=m+v*tr; float r=length(q)/PR; if(r>1.28&&r<2.45){
    float n=textureLod(tNoise,vec3(r*1.9,.31,.4),0.).r, f=textureLod(tNoise,vec3(r*7.7,.77,.1),0.).g;
    float al=smoothstep(1.28,1.36,r)*(1.-smoothstep(2.32,2.45,r))*smoothstep(.30,.62,n*.6+f*.4)*(1.-.92*exp(-pow((r-1.98)/.035,2.)));
    float s=dot(q,SUN), sh=smoothstep(PR*.97,PR*1.03,sqrt(max(dot(q,q)-s*s,0.))); if(s>0.) sh=1.;
    float fw=pow(max(dot(normalize(v),SUN),0.),6.); ring=vec4(mix(vec3(.95,.78,.60),vec3(.70,.82,.95),n)*(.05+.95*sh)*(.62+1.5*fw),al*.9); } }
  vec4 pl=vec4(0);
  if(tp<1.){ vec3 q=(m+v*tp)/PR; float la=dot(q,PN); vec3 e1=normalize(cross(PN,vec3(0,0,1))), e2=cross(PN,e1); float lo=atan(dot(q,e2),dot(q,e1))/6.28318+uTime*.0012;
    vec2 w=textureLod(tNoise,vec3(lo*3.,la*1.1,.2),0.).rg-.5, z=textureLod(tNoise,vec3(lo*7.+w.x*.25,la*3.4+w.y*.14,.6),0.).rg;
    vec2 y=textureLod(tNoise,vec3(lo*15.+w.y*.3,la*8.+z.x*.10,.35),0.).rg; float band=.5+.5*sin(la*21.+w.x*3.2+(z.x-.5)*3.2+(y.x-.5)*2.), st=smoothstep(.35,.75,z.y);
    vec3 c=mix(vec3(.48,.17,.13),vec3(.98,.72,.46),band); c=mix(c,vec3(.93,.90,.84),st*.45*band)*(.62+.8*y.y); c=mix(c,vec3(.32,.42,.52),smoothstep(.62,.98,abs(la)));
    float L=dot(q,SUN), lit=smoothstep(-.10,.35,L)*max(L+.10,0.)*1.05;
    float k=-la/max(abs(dot(SUN,PN)),.05)*sign(dot(SUN,PN)); if(k>0.){ float r=length(q+SUN*k); lit*=1.-.62*smoothstep(1.28,1.36,r)*(1.-smoothstep(2.32,2.45,r)); }
    float rim=pow(1.-max(-dot(q,normalize(v)),0.),3.); pl=vec4(c*(lit*1.5+.006)+vec3(.35,.62,1.)*rim*smoothstep(-.25,.5,L)*.9,1.); }
  if(tr<tp) return vec4(ring.rgb*ring.a+pl.rgb*pl.a*(1.-ring.a),1.-(1.-ring.a)*(1.-pl.a));
  return vec4(pl.rgb*pl.a+ring.rgb*ring.a*(1.-pl.a),1.-(1.-ring.a)*(1.-pl.a)); }
void main(){
  vec2 s=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*uTan; vec3 n=normalize(uView*vec3(s,1));
  /* camera frame: z points down the throat, that is towards smaller l */
  float l=uL, r=sqrt(1.+l*l), p=-n.z, st=length(n.xy), b=r*st, ph=0.; vec3 t=st>1e-5?(n.x*uT1+n.y*uT2)/st:uT1;
  vec3 col=vec3(0), X=uE*r; float T=1.; int i=0;
  for(;i<150;i++){
    float r2=1.+l*l, h=.11*sqrt(r2)*(1.+.035*abs(l)), lm=l+.5*h*p, pm=p+.5*h*b*b*l/(r2*r2), rm=1.+lm*lm;
    float s0=l; l+=h*pm; p+=h*b*b*lm/(rm*rm); ph+=h*b/rm;
    vec3 Y=sqrt(1.+l*l)*(cos(ph)*uE+sin(ph)*t);
    if(l<0.&&s0<0.){ vec4 g=giant(X,Y); col+=T*g.rgb; T*=1.-g.a; if(T<.02) break; }
    X=Y; if(abs(l)>48.&&l*p>0.) break; }
  vec3 er=cos(ph)*uE+sin(ph)*t, et=-sin(ph)*uE+cos(ph)*t, d=normalize((l>0.?p:-p)*er+b/sqrt(1.+l*l)*et);
  Jx=dFdx(d); Jy=dFdy(d); jA=dot(Jx,Jx); jB=dot(Jx,Jy); jC=dot(Jy,Jy); jD=max(jA*jC-jB*jB,1e-18); jMag=clamp(uPix*uPix/sqrt(jD),0.,7.);
  if(T>.02) col+=T*(l>0.?home(d):away(d));
  if(any(isnan(col))||any(isinf(col))) col=vec3(0);
  o=vec4(min(col,vec3(60.)),float(i)/256.); }`;

const mix=(a,b,t)=>a+(b-a)*t, ease=t=>{ t=Math.min(1,Math.max(0,t)); return t*t*t*(t*(6*t-15)+10); };
/* The flight: 25 seconds, one shot. Slow through the throat, then a long glide on the other side. */
const KEYS=[[0,10],[6,5.2],[12,1.5],[15,0],[18,-1.7],[25,-7.5],[60,-9.5]];
function depth(t){ // smooth curve through the keys
  let i=0; while (i<KEYS.length-2&&t>KEYS[i+1][0]) i++; const [t0,a]=KEYS[i],[t1,b]=KEYS[i+1], v=k=>k<1||k>KEYS.length-2?0:(KEYS[k+1][1]-KEYS[k-1][1])/(KEYS[k+1][0]-KEYS[k-1][0]);
  const h=t1-t0, u=Math.min(1,(t-t0)/h), u2=u*u, u3=u2*u; return (2*u3-3*u2+1)*a+(u3-2*u2+u)*h*(i?v(i):-.75)+(-2*u3+3*u2)*b+(u3-u2)*h*v(i+1); }
const LINES=[[.8,'A wormhole: two distant places, joined by a short tunnel through space.',5.4],[7.6,'That is not a reflection. It is another galaxy’s sky, seen through the opening.',5.4],[13.7,'Now you are inside.',3],[20,'The other side. Look around, or look back.',5]];
/* where the camera is and which way it faces; yaw and pitch come from the player */
function view(t,yaw,pitch,asp,tall){ const a=.16*Math.sin(t*.09)+.05, c=Math.cos(a), s=Math.sin(a), auto=ease((t-17)/8), y=yaw-(asp>1?.50:.62)*auto, p=pitch+.05*auto;
  const cy=Math.cos(y),sy=Math.sin(y),cp=Math.cos(p),sp=Math.sin(p), k=Math.cos(.10*Math.sin(t*.13)), q=Math.sin(.10*Math.sin(t*.13));
  const R=[cy,0,-sy], U=[-sy*sp,cp,-cy*sp], ty=asp>1?.50:mix(.5,.72,tall);
  return {l:depth(t), E:[s,0,c], T1:[c,0,-s], T2:[0,1,0], ty, view:[...R.map((v,i)=>v*k+U[i]*q),...U.map((v,i)=>v*k-R[i]*q),sy*cp,sp,cy*cp]}; }
return {SKY,FS,LINES,view,depth};
})();
