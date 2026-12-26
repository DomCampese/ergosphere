/* Ergosphere shaders. WebGL2, no libraries.
   Units: G = c = M = 1. Spin axis is +y. Kerr metric in ingoing Kerr-Schild form:
     g = eta + f l l ,  f = 2 r^3 / (r^4 + a^2 y^2)
   which stays regular at the horizon, so the camera can cross it. */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp samplerCube;
`;

const FULL_VS = HEAD + `out vec2 uv;
void main(){ vec2 q=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=q; gl_Position=vec4(q*2.-1.,0,1); }`;

/* Hamilton's equations for H = 1/2 g^{uv} p_u p_v, with analytic gradients. */
const GEO = `
uniform float uA;
void geo(vec3 x, vec3 p, float pt, out vec3 dx, out vec3 dp, out float r, out float dt){
  float a=uA, a2=a*a, y2=x.y*x.y, b=dot(x,x)-a2;
  float r2=max(.5*(b+sqrt(b*b+4.*a2*y2)),1e-4); r=sqrt(r2);
  float iS=1./(r2*r2+a2*y2), q=1./(r2+a2), f=2.*r2*r*iS;
  vec3 l=vec3((r*x.x+a*x.z)*q, x.y/r, (r*x.z-a*x.x)*q);
  float L=dot(l,p)-pt;
  vec3 gr=r*iS*(r2*x+vec3(0,a2*x.y,0));
  vec3 gf=iS*(6.*r2*gr - f*(4.*r2*r*gr+vec3(0,2.*a2*x.y,0)));
  vec3 gL=vec3(q*(r*p.x-a*p.z), p.y/r, q*(a*p.x+r*p.z))
        + gr*(q*(x.x*p.x+x.z*p.z) - 2.*r*q*(l.x*p.x+l.z*p.z) - x.y*p.y/r2);
  dx=p-f*L*l;
  dp=.5*L*L*gf+f*L*gL;
  dt=f*L-pt;
}
void metric(vec3 x, out float f, out vec3 l){
  float a=uA,a2=a*a,y2=x.y*x.y,b=dot(x,x)-a2;
  float r2=max(.5*(b+sqrt(b*b+4.*a2*y2)),1e-4), r=sqrt(r2), q=1./(r2+a2);
  f=2.*r2*r/(r2*r2+a2*y2);
  l=vec3((r*x.x+a*x.z)*q, x.y/r, (r*x.z-a*x.x)*q);
}`;

const HASH = `
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }`;

/* One slice of a tileable 3D turbulence volume: R = fbm, G = ridged filaments */
const NOISE_FS = HEAD + HASH + `
in vec2 uv; out vec4 o; uniform float uZ;
float vn(vec3 p, vec3 n, float s){
  vec3 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); float v=0.;
  for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,(k>>2)&1);
    vec3 w=mix(1.-f,f,c); v+=w.x*w.y*w.z*h13(mod(i+c,n)+s); }
  return v; }
void main(){
  vec3 p=vec3(uv,uZ), n=vec3(4,4,2); float a=.5,s=0.,g=0.,w=0.;
  for(int i=0;i<5;i++){ float v=vn(p*n,n,float(i)*17.3); s+=a*v; g+=a*(1.-abs(2.*v-1.)); w+=a; a*=.56; n*=2.; }
  o=vec4(s/w,g/w,0,1); }`;

/* Milky-way style background, baked once to a cube map */
const SKY_FS = HEAD + HASH + `
in vec2 uv; out vec4 o; uniform int uFace;
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float v=0.;
  for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,c); v+=w.x*w.y*w.z*h13(i+c+50.); } return v; }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*vn(p); p=p*2.03+7.1; a*=.52; } return s; }
void main(){
  vec2 q=uv*2.-1.; vec3 d;
  if(uFace==0)d=vec3(1,-q.y,-q.x); else if(uFace==1)d=vec3(-1,-q.y,q.x); else if(uFace==2)d=vec3(q.x,1,q.y);
  else if(uFace==3)d=vec3(q.x,-1,-q.y); else if(uFace==4)d=vec3(q.x,-q.y,1); else d=vec3(-q.x,-q.y,-1);
  d=normalize(d);
  vec3 ax=normalize(vec3(.42,.80,-.43)), cen=normalize(cross(ax,vec3(.3,.1,1.)));
  float lat=dot(d,ax), core=.5+.5*dot(d,cen);
  float w1=fbm(d*3.+2.), w2=fbm(d*5.+w1*2.);
  float band=exp(-pow(abs(lat+(w1-.5)*.16)/(.13+.16*core*core),1.7));
  float lane=smoothstep(.42,.68,fbm(d*6.5+vec3(w2*1.6)))*exp(-pow(abs(lat-.01)/.12,2.));
  float glow=band*(.25+1.5*pow(core,3.))*(.45+1.1*w2);
  vec3 c=mix(vec3(.30,.40,.66),vec3(1.,.74,.50),smoothstep(.35,1.,core))*glow;
  c*=1.-.88*lane;
  float neb=smoothstep(.52,.86,fbm(d*4.+11.))*band; c+=vec3(.55,.10,.22)*neb*.55;
  c+=vec3(.05,.10,.20)*pow(fbm(d*2.2+30.),3.)*.7;
  o=vec4(sqrt(clamp(c*.30,0.,1.)),1); }`;

/* The main event: one curved light ray per pixel */
const TRACE_FS = HEAD + GEO + HASH + `
out vec4 o;
uniform vec2 uRes,uTan,uJit; uniform vec3 uCam; uniform vec4 uE0,uE1,uE2,uE3;
uniform float uRh,uRin,uRout,uTemp,uTime,uK,uFar,uPix,uFrame,uInside,uBeam,uDisk,uStream; uniform int uSteps,uMode;
uniform sampler3D tNoise; uniform samplerCube tSky; uniform sampler2D tStream;
const float PI=3.14159265;

/* Planck's law at three wavelengths, white-balanced to 6500 K, normalised to colour only */
vec3 planck(float T){
  vec3 k=14.388/(vec3(.610,.550,.465)*max(T,.6));
  vec3 k0=14.388/(vec3(.610,.550,.465)*6.5);
  vec3 c=(exp(k0)-1.)/(exp(min(k,60.))-1.);
  return c/max(c.r,max(c.g,c.b)); }

/* E_observed / E_emitted for matter moving with coordinate velocity v */
float shift(vec3 x, vec3 v, vec3 p, float pt){
  float f; vec3 l; metric(x,f,l); float b=1.+dot(l,v);
  float n=1.-dot(v,v)-f*b*b;
  float e=-(pt+dot(v,p))/sqrt(max(n,.004));
  return 1./max(e,.05); }

vec3 heat(float g){ float s=log2(g)*1.35; vec3 c=mix(vec3(.93),s>0.?vec3(.03,.22,1.):vec3(1.,.05,.01),clamp(abs(s)*1.3,0.,1.));
  float b=abs(fract(s*5.)-.5); return c*(.55+.45*smoothstep(.02,.10,b)); }

void medium(vec3 x, vec3 p, float pt, float hd, out vec3 em, out float sig){
  em=vec3(0); sig=0.;
  float R2=dot(x.xz,x.xz), rd=sqrt(max(R2-uA*uA,.01));
  float edge=smoothstep(uRin*.93,uRin*1.22,rd)*(1.-smoothstep(uRout*.5,uRout,rd))*uDisk;
  if(edge>.001){
    float om=1./(pow(rd,1.5)+uA), ph=atan(x.z,x.x)/(2.*PI), T=64.;
    float a0=fract(uTime/T), a1=fract(uTime/T+.5), w=abs(2.*a0-1.);
    float k0=floor(uTime/T), k1=floor(uTime/T+.5), s=om*T/(2.*PI), yy=x.y/hd*.10, lr=rd*.105;
    vec3 q0=vec3((ph-s*(a0-.5))*2., lr+h11(k0)*7., yy+h11(k0+3.)), q1=vec3((ph-s*(a1-.5))*2., lr+h11(k1+9.)*7., yy+h11(k1+5.));
    vec2 n0=textureLod(tNoise,q0,0.).rg, n1=textureLod(tNoise,q1,0.).rg;
    vec2 n=mix(n0,n1,w);
    vec2 d=mix(textureLod(tNoise,q0*vec3(2,4.3,2)+.37,0.).rg,textureLod(tNoise,q1*vec3(2,4.3,2)+.37,0.).rg,w);
    float m=n.x*.55+d.x*.45, fil=n.y*.5+d.y*.5;
    float den=pow(smoothstep(.30,.70,m),1.8)*2.1+.035;
    den*=.25+2.2*pow(fil,2.6);
    float v=x.y/hd; den*=exp(-v*v*1.4)*edge;
    float pr=pow(uRin/rd,.75)*pow(max(1.-sqrt(uRin*.90/max(rd,uRin*.901)),0.),.25)/.488;
    float g=shift(x,om*vec3(-x.z,0,x.x),p,pt);
    if(uMode==1) em=heat(g)*.55;
    else { float gb=mix(1.,g,uBeam);
      em=pow(planck(uTemp*pr*gb),vec3(1.45))*pow(pr,2.3)*pow(gb,3.)*(.12+1.5*den)*2.1; }
    sig=den*5.2/hd*.42; em*=sig;
  }
  if(uStream>.001 && R2<576.){
    vec4 s=textureLod(tStream,x.xz/48.+.5,0.);
    if(s.r>.002){
      vec3 v=vec3(s.g,0,s.b)/s.r; float hs=.42+.012*rd, vy=x.y/hs;
      float den=s.r*exp(-vy*vy)*uStream, g=shift(x,v,p,pt), gb=mix(1.,g,uBeam), hot=7.5+34./(rd+1.);
      vec3 e=uMode==1?heat(g)*.6:planck(hot*gb)*pow(gb,3.)*(3.4+22./rd);
      float ss=min(den*1.7,9.); em+=e*ss; sig+=ss; }
  }
  if(sig>0.) em/=sig;
}

vec3 stars(vec3 d,float N,float dens,float seed){
  vec3 q=d*N, id=floor(q), h=h33(id+seed); if(h.x>dens) return vec3(0);
  vec3 c=id+.5+(h33(id+seed+71.)-.5)*.55;
  vec3 k=c/length(c); float e=length(d-k), s=max(uPix*.85,.00065);
  float edge=abs(length(c)-N); if(edge>.5) return vec3(0);
  float b=pow(h.y,7.)*34.+.9; float I=b*exp(-e*e/(s*s))*min(1.,pow(.00125/s,1.4));
  return planck(mix(3.2,15.,h.z*h.z))*I; }

vec3 sky(vec3 d,float g){
  if(uMode==2){
    float th=acos(clamp(d.y,-1.,1.))/PI*12., ph=atan(d.z,d.x)/PI*12.; float sn=max(sqrt(1.-d.y*d.y),.08);
    float lw=.035, a=abs(fract(th-.5)-.5), b=abs(fract(ph-.5)-.5)*sn; float ln=1.-smoothstep(lw*.5,lw,min(a,b));
    vec3 c=d.y>0.?(d.x*d.z>0.?vec3(.02,.20,.62):vec3(.70,.10,.05)):(d.x*d.z>0.?vec3(.78,.46,.03):vec3(.02,.42,.30));
    float ck=mod(floor(th)+floor(ph),2.); return c*(.35+.3*ck)+ln*vec3(1.1); }
  vec3 n=textureLod(tSky,d,0.).rgb; n*=n;
  float lum=dot(n,vec3(.33));
  vec3 c=n*2.3+stars(d,38.,.13,0.)+stars(d,85.,.05+lum*1.6,13.)*.45;
  if(uMode==1) return c*.25;
  float s=clamp(log2(g),-2.,2.);
  c*=mix(vec3(1),s>0.?vec3(.62,.85,1.35):vec3(1.3,.75,.45),min(abs(s),1.));
  return c*clamp(g*g*g,.0,14.); }

void main(){
  vec2 s=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*uTan;
  vec3 n=normalize(vec3(s,1));
  vec4 P=uE0-n.x*uE1-n.y*uE2-n.z*uE3;
  vec3 x=uCam,p=P.xyz,dx,dp,dx2,dp2; float pt=P.w,r,r1,dt;
  vec3 col=vec3(0); float T=1.; int i=0; bool out_=false;
  float dz=h13(vec3(gl_FragCoord.xy,mod(uFrame,64.)*7.));
  for(;i<uSteps;i++){
    geo(x,p,pt,dx,dp,r,dt);
    float p2=dot(p,p);
    if((uInside<.5 && r<uRh*1.004) || r<.12 || p2>2500.) break;
    float h=uK*r*(1.+.014*r)/length(dx);
    h=min(h,.3*sqrt(p2/max(dot(dp,dp),1e-12)));
    if(i==0) h*=.4+.6*dz;
    geo(x-.5*h*dx,p-.5*h*dp,pt,dx2,dp2,r1,dt);
    vec3 x1=x-h*dx2, p1=p-h*dp2;
    float R=min(length(x.xz),length(x1.xz));
    if(R<24. && uMode!=2){
      float hd=.050*R+.05, Y=max(hd*2.,uStream>.001?.8:0.), dy=x1.y-x.y, t0=0.,t1=1.;
      if(abs(dy)>1e-5){ float ta=(-Y-x.y)/dy,tb=(Y-x.y)/dy; t0=max(0.,min(ta,tb)); t1=min(1.,max(ta,tb)); }
      else if(abs(x.y)>Y) t1=-1.;
      if(t1>t0){
        float ds=(t1-t0)*length(x1-x); int N=int(clamp(ds/(hd*.75)+1.,1.,6.)); float d=ds/float(N);
        for(int j=0;j<N;j++){ float t=mix(t0,t1,(float(j)+dz)/float(N)); vec3 em; float sg;
          medium(mix(x,x1,t),mix(p,p1,t),pt,hd,em,sg);
          float a=1.-exp(-sg*d); col+=T*em*a; T*=1.-a; }
        if(T<.012) break;
      }
    }
    x=x1;p=p1;
    if(dot(x,x)>uFar*uFar && dot(x,dx2)<0.){ out_=true; break; }
  }
  if(out_ && pt<0.) col+=T*sky(normalize(-dx2),1./max(-pt,.02));
  if(any(isnan(col))||any(isinf(col))) col=vec3(0);
  o=vec4(min(col,vec3(60.)),float(i)/256.); }`;

/* Temporal accumulation with neighbourhood clamping */
const TAA_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D tCur,tHist; uniform float uMix,uSoft;
vec3 t(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 it(vec3 c){ return c/max(1.-max(c.r,max(c.g,c.b)),1e-3); }
void main(){ ivec2 q=ivec2(gl_FragCoord.xy), m=textureSize(tCur,0)-1; vec4 c=texelFetch(tCur,q,0); vec3 cc=t(c.rgb),lo=cc,hi=cc;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 s=t(texelFetch(tCur,clamp(q+ivec2(x,y),ivec2(0),m),0).rgb); lo=min(lo,s); hi=max(hi,s); }
  vec3 e=(hi-lo)*uSoft+.01*uSoft; vec3 h=clamp(t(texelFetch(tHist,q,0).rgb),lo-e,hi+e);
  o=vec4(it(mix(h,cc,uMix)),c.a); }`;

const DOWN_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform float uFirst;
void main(){ vec2 e=1./vec2(textureSize(t,0)); vec4 s=vec4(0); float w=0.;
  for(int y=-1;y<=1;y+=2)for(int x=-1;x<=1;x+=2){ vec4 c=textureLod(t,uv+vec2(x,y)*e,0.); float k=uFirst>.5?1./(1.+max(c.r,max(c.g,c.b))*.5):1.; s+=vec4(c.rgb*k,c.a); w+=k; }
  o=vec4(s.rgb/w,s.a*.25); }`;
const UP_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform float uGain;
void main(){ vec2 e=1./vec2(textureSize(t,0)); vec3 s=textureLod(t,uv,0.).rgb*4.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) if(x!=0||y!=0) s+=textureLod(t,uv+vec2(x,y)*e,0.).rgb*((x==0||y==0)?2.:1.);
  o=vec4(s/16.*uGain,0); }`;

const FINAL_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D tC,tB,tE; uniform float uAuto,uBloom,uFade,uTime,uWhite;
vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
void main(){ vec2 d=uv-.5; float q=dot(d,d); vec2 k=d*q*.006, e=1./vec2(textureSize(tC,0));
  vec3 c=vec3(textureLod(tC,uv-k,0.).r,textureLod(tC,uv,0.).g,textureLod(tC,uv+k,0.).b);
  vec3 bl=(textureLod(tC,uv+vec2(e.x,0),0.).rgb+textureLod(tC,uv-vec2(e.x,0),0.).rgb+textureLod(tC,uv+vec2(0,e.y),0.).rgb+textureLod(tC,uv-vec2(0,e.y),0.).rgb)*.25;
  c=max(c+(c-bl)*.35*min(1.,1./(.2+max(c.r,c.g))),0.);
  c+=textureLod(tB,uv,0.).rgb*uBloom;
  float lum=0.; for(int y=0;y<3;y++)for(int x=0;x<3;x++) lum+=dot(textureLod(tE,vec2(x,y)*.4+.1,0.).rgb,vec3(.3,.5,.2))/9.;
  c*=mix(1.,min(1.15,.17/(lum+.04)),uAuto);
  c*=1.-q*.85; c=aces(c*1.05); c=pow(c,vec3(1./2.2));
  c+=(fract(sin(dot(gl_FragCoord.xy+fract(uTime)*91.,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;
  o=vec4(mix(c*uFade,vec3(1),uWhite),1); }`;

/* A star's gas: every particle follows its own massive-particle geodesic (transform feedback) */
const SIM_VS = HEAD + GEO + `
in vec4 aS; out vec4 vS; uniform float uDt,uRh,uDrag;
float energy(vec3 x,vec3 p){ float f; vec3 l; metric(x,f,l); float lp=dot(l,p);
  return (-f*lp+sqrt(max(f*f*lp*lp+(1.+f)*(dot(p,p)+1.-f*lp*lp),0.)))/(1.+f); }
void main(){
  vec3 x=vec3(aS.x,0,aS.y),p=vec3(aS.z,0,aS.w),dx,dp,d2,q2; float r,dt; vS=aS;
  if(abs(x.x)<500.){
    float e=energy(x,p); geo(x,p,-e,dx,dp,r,dt); float h=uDt/max(dt,.05);
    geo(x+.5*h*dx,p+.5*h*dp,-e,d2,q2,r,dt); h=uDt/max(dt,.05); x+=h*d2; p+=h*q2;
    if(r<uRh*1.03) x=vec3(1e3,0,1e3);
    else if(r<17.){ float f; vec3 l; metric(x,f,l); vec3 v=vec3(-x.z,0,x.x)*.985/(pow(r,1.5)+uA); float b=1.+dot(l,v), n=1.-dot(v,v)-f*b*b;
      if(n>.02){ float u=1./sqrt(n); vec3 pc=u*v+f*u*b*l; p=mix(p,pc,uDrag*uDt*smoothstep(17.,7.,r)); } }
    vS=vec4(x.xz,p.xz);
  }
  gl_Position=vec4(0); gl_PointSize=1.; }`;
const NULL_FS = HEAD + `out vec4 o; void main(){ o=vec4(0); }`;
const SPLAT_VS = HEAD + GEO + `in vec4 aS; out vec2 v; uniform float uPt;
void main(){ vec3 x=vec3(aS.x,0,aS.y),p=vec3(aS.z,0,aS.w),dx,dp; float r,dt,f; vec3 l; metric(x,f,l); float lp=dot(l,p);
  float e=(-f*lp+sqrt(max(f*f*lp*lp+(1.+f)*(dot(p,p)+1.-f*lp*lp),0.)))/(1.+f);
  geo(x,p,-e,dx,dp,r,dt); v=dx.xz/max(dt,.05);
  gl_Position=vec4(aS.xy/24.,0,1); if(abs(aS.x)>30.) gl_Position=vec4(9,9,9,1); gl_PointSize=uPt; }`;
const SPLAT_FS = HEAD + `in vec2 v; out vec4 o; uniform float uMass;
void main(){ vec2 q=gl_PointCoord*2.-1.; float m=exp(-dot(q,q)*2.6)*uMass; o=vec4(m,v*m,m); }`;
