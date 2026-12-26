/* Ergosphere shaders. WebGL2, no libraries.
   Units: G = c = M = 1. Spin axis is +y. Kerr metric in ingoing Kerr-Schild form:
     g = eta + f l l ,  f = 2 r^3 / (r^4 + a^2 y^2)
   which stays regular at the horizon, so the camera can cross it. */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp samplerCube;
`;

const FULL_VS = HEAD + `out vec2 uv;
void main(){ vec2 q=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=q; gl_Position=vec4(q*2.-1.,0,1); }`;

/* Hamilton's equations for H = 1/2 g^{uv} p_u p_v, with analytic gradients.
   With BIN defined there are two holes, and their Kerr-Schild terms are added together. That is an
   approximation while they are apart, and becomes the exact Kerr metric again once they coincide. */
const GEO = `
uniform float uA;
#ifdef BIN
uniform vec4 uB0,uB1;
#endif
void hole(vec3 x, float m, vec3 p, float pt, inout vec3 dx, inout vec3 dp, inout float dt, out float r){
  float a=uA, a2=a*a, y2=x.y*x.y, b=dot(x,x)-a2;
  float r2=max(.5*(b+sqrt(b*b+4.*a2*y2)),1e-4); r=sqrt(r2);
  float iS=1./(r2*r2+a2*y2), q=1./(r2+a2), f=2.*r2*r*iS;
  vec3 l=vec3((r*x.x+a*x.z)*q, x.y/r, (r*x.z-a*x.x)*q);
  float L=dot(l,p)-pt;
  vec3 gr=r*iS*(r2*x+vec3(0,a2*x.y,0));
  vec3 gf=iS*(6.*r2*gr - f*(4.*r2*r*gr+vec3(0,2.*a2*x.y,0)));
  vec3 gL=vec3(q*(r*p.x-a*p.z), p.y/r, q*(a*p.x+r*p.z))
        + gr*(q*(x.x*p.x+x.z*p.z) - 2.*r*q*(l.x*p.x+l.z*p.z) - x.y*p.y/r2);
  dx-=m*f*L*l; dp+=m*(.5*L*L*gf+f*L*gL); dt+=m*f*L;
}
void geo(vec3 x, vec3 p, float pt, out vec3 dx, out vec3 dp, out float r, out float dt){
  dx=p; dp=vec3(0); dt=-pt;
#ifdef BIN
  float r0,r1; hole(x-uB0.xyz,uB0.w,p,pt,dx,dp,dt,r0); hole(x-uB1.xyz,uB1.w,p,pt,dx,dp,dt,r1);
  r=min(r0/(2.*uB0.w),r1/(2.*uB1.w));
#else
  hole(x,1.,p,pt,dx,dp,dt,r);
#endif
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
  for(int i=0;i<6;i++){ float v=vn(p*n,n,float(i)*17.3); s+=a*v; g+=a*(1.-abs(2.*v-1.)); w+=a; a*=.56; n*=2.; }
  float W=w,s2=0.,g2=0.; a=.5; w=0.; n=vec3(16,16,4);
  for(int i=0;i<4;i++){ float v=vn(p*n,n,float(i)*23.7+90.); s2+=a*v; g2+=a*(1.-abs(2.*v-1.)); w+=a; a*=.6; n*=2.; }
  o=vec4(vec2(s,g)/W,vec2(s2,g2)/w); }`;

/* Milky-way style background, baked once to a cube map */
const SKY_FS = HEAD + HASH + `
in vec2 uv; out vec4 o; uniform int uFace; uniform float uSky;
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float v=0.;
  for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,c); v+=w.x*w.y*w.z*h13(i+c+50.); } return v; }
float fbm(vec3 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ s+=a*vn(p); p=p.yzx*2.03+7.1; a*=.52; } return s; }
float ridge(vec3 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ float v=1.-abs(2.*vn(p)-1.); s+=a*v*v*v; p=p.zxy*2.07+3.7; a*=.55; } return s; }
/* unresolved star dust: one soft grain per cell */
float dust(vec3 d,float N,float dens,float px){ vec3 q=d*N, id=floor(q); vec3 h=h33(id+17.); if(h.x>dens) return 0.;
  vec3 c=id+.5+(h33(id+91.)-.5)*.5; if(abs(length(c)-N)>.5) return 0.; vec3 e=normalize(c)-d; return exp(-dot(e,e)/(px*px))*(.15+1.6*pow(h.y,5.)); }
/* a glowing gas cloud: hot blue-green heart, red hydrogen shell, bright filaments */
vec3 nebula(vec3 d,vec3 c,float R,float seed,vec3 shell,vec3 heart){ float r=length(d-c)/R; if(r>1.9) return vec3(0);
  vec3 p=(d-c)/R*1.5+seed; vec3 w=vec3(fbm(p*1.3,3),fbm(p*1.3+5.,3),fbm(p*1.3+9.,3))-.5; float rr=r+(w.x+w.y)*.95;
  float body=smoothstep(1.15,.1,rr)*smoothstep(1.9,1.2,r), gas=fbm(p*2.2+w*2.6,5), fil=ridge(p*1.7+w*1.7,5), dark=smoothstep(.50,.66,fbm(p*2.6-w*2.+3.,5));
  float I=body*(.18+1.5*gas*gas+1.7*fil*fil)*(1.-.88*dark);
  return mix(shell,heart,smoothstep(.75,.05,rr+gas*.35))*I + vec3(1.,.72,.55)*pow(fil,4.)*body*1.1; }
/* a far-off spiral, seen at a slant */
vec3 galaxy(vec3 d,vec3 c,vec3 up,float R,float squash,float turn,vec3 tint){ vec3 e=d-c; if(dot(e,e)>R*R*4.) return vec3(0);
  vec3 a=normalize(cross(up,c)), b=cross(c,a); vec2 q=vec2(dot(e,a),dot(e,b)/squash)/R; float r=length(q), th=atan(q.y,q.x);
  float arm=.5+.5*cos(2.*th-turn*log(r+.06)), kn=fbm(vec3(q*7.,3.),4);
  vec3 g=tint*exp(-r*3.2)*(.25+1.9*arm*arm*kn*1.5)+vec3(1.,.55,.65)*exp(-r*3.4)*pow(arm,5.)*smoothstep(.5,.7,kn)*.6;
  return (g+vec3(1.,.80,.55)*(1.5*exp(-r*r*70.)+.55*exp(-r*7.)))*smoothstep(2.,1.,r); }
void main(){
  vec2 q=uv*2.-1.; vec3 d;
  if(uFace==0)d=vec3(1,-q.y,-q.x); else if(uFace==1)d=vec3(-1,-q.y,q.x); else if(uFace==2)d=vec3(q.x,1,q.y);
  else if(uFace==3)d=vec3(q.x,-1,-q.y); else if(uFace==4)d=vec3(q.x,-q.y,1); else d=vec3(-q.x,-q.y,-1);
  d=normalize(d);
  vec3 ax=normalize(vec3(.42,.80,-.43)), cen=normalize(cross(ax,vec3(.3,.1,1.)));
  float lat=dot(d,ax), core=.5+.5*dot(d,cen);
  float px=2.4/uSky, w1=fbm(d*3.+2.,4), w2=fbm(d*5.+w1*2.,5);
  float l=lat+(w1-.5)*.13, c3=pow(core,4.), wid=.075+.10*core*core;
  float disk=exp(-pow(abs(l)/wid,1.35)), halo=exp(-abs(l)/(.17+.16*c3));
  vec3 e=d-cen; float lo=dot(e,cross(ax,cen)); float bulge=exp(-sqrt(lo*lo*4.5+l*l*22.)*2.1)*step(0.,dot(d,cen));
  float cloud=fbm(d*9.+w2*2.2,5), grain=fbm(d*34.+w1*4.,4);
  float glow=disk*(.05+.42*c3)*(.12+2.6*pow(cloud,2.2)+1.2*pow(grain,3.))+halo*(.010+.035*c3)+bulge*(.10+.5*cloud)+bulge*bulge*(1.1+1.2*cloud*cloud+.9*grain);
  vec3 c=mix(vec3(.34,.46,.80),vec3(1.,.64,.33),smoothstep(.50,.97,core))*glow;
  c+=vec3(.55,.68,1.)*disk*smoothstep(.50,.72,cloud)*(.04+.10*core);
  /* dust: a forked central rift with feathered branches, reddening before it blacks out */
  float b1=fbm(d*vec3(8.)+vec3(w2*2.4,w1*2.,w2)+4.,6), b2=ridge(d*7.+w2*1.6+2.,5);
  float near=exp(-pow(abs(l-.012+(w2-.5)*.10)/(.030+.045*core),2.)), wide=exp(-pow(abs(l)/(wid*1.25),2.));
  float tau=near*(.5+4.6*smoothstep(.36,.62,b1))+wide*(3.6*smoothstep(.46,.64,b1)+1.7*smoothstep(.34,.62,b2)*smoothstep(.38,.55,b1));
  float feather=fbm(d*30.+vec3(b1,b2,w2)*5.,4); tau*=(.35+1.35*feather)*(1.-.45*bulge); tau=2.7*(1.-exp(-tau*.62));
  c*=exp(-tau*vec3(.55,.95,1.55));
  /* star clouds */
  float pop=(disk*(.25+1.3*cloud)*(.35+core)+halo*.10+bulge*.8)*exp(-tau*.7);
  c+=vec3(.95,.93,1.)*(dust(d,uSky*.16,.34,px*.42)*.50+dust(d+.37,uSky*.075,.20,px*.50)*.9)*(pop+.012);
  c+=mix(vec3(1.,.72,.45),vec3(.6,.76,1.),h13(floor(d*60.)))*dust(d+.71,uSky*.034,.16,px*.55)*(pop*1.2+.03);
  /* nebulae and galaxies, placed by hand */
  vec3 s1=normalize(cross(ax,cen));
  c+=nebula(d,normalize(cen*.80+s1*.55+ax*.055),.17,3.,vec3(1.,.13,.22),vec3(.45,.55,1.))*.62;
  c+=nebula(d,normalize(cen*.55-s1*.82-ax*.08),.24,11.,vec3(.95,.10,.17),vec3(.12,.72,.78))*.50;
  c+=nebula(d,normalize(-cen*.25+s1*.95+ax*.10),.21,23.,vec3(.90,.16,.30),vec3(.20,.50,1.))*.42;
  c+=nebula(d,normalize(-cen*.90-s1*.40-ax*.05),.27,37.,vec3(1.,.20,.16),vec3(.16,.62,.70))*.38;
  c+=nebula(d,normalize(cen*.98-s1*.10+ax*.12),.07,51.,vec3(1.,.18,.30),vec3(.75,.45,1.))*.75;
  c+=galaxy(d,normalize(vec3(.15,.32,1.)),normalize(vec3(.4,1,.2)),.085,.42,5.,vec3(.55,.70,1.))*.62;
  c+=galaxy(d,normalize(vec3(-.95,.12,.38)),normalize(vec3(1.,.5,.2)),.050,.75,6.,vec3(.62,.74,1.))*.55;
  c+=galaxy(d,normalize(vec3(.92,-.30,.30)),normalize(vec3(-.3,1.,.7)),.060,.24,4.,vec3(.75,.75,1.))*.60;
  c+=galaxy(d,normalize(vec3(-.35,.28,-1.)),normalize(vec3(.8,.4,.1)),.040,.55,5.,vec3(.60,.72,1.))*.55;
  c+=vec3(.006,.010,.022)*(.4+fbm(d*2.2+30.,3));
  o=vec4(sqrt(clamp(c*.42,0.,1.))+(h13(vec3(gl_FragCoord.xy,uFace))-.5)/255.,1); }`;

/* The main event: one curved light ray per pixel */
const TRACE_FS = HEAD + GEO + HASH + `
layout(location=0) out vec4 o; layout(location=1) out vec4 oSrc; // oSrc: where in the world this light came from
uniform vec2 uRes,uTan,uJit; uniform vec3 uCam; uniform vec4 uE0,uE1,uE2,uE3;
uniform float uRh,uRin,uRout,uTemp,uTime,uK,uFar,uPix,uFrame,uInside,uBeam,uDisk,uStream,uJet,uErgo,uMini,uOm,uGW,uRadio; uniform int uSteps,uMode;
#ifdef RAY
uniform sampler2D tPlane;
#endif
#ifdef BIN
uniform vec2 uW[50];
#endif
uniform vec4 uStarC,uStarM; uniform vec2 uStarV; /* the star while it is still a star: centre and opacity, inverse tidal stretch, velocity */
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
  float f; vec3 l;
#ifdef BIN
  metric(x-uB0.xyz,f,l); float b=1.+dot(l,v), n=1.-dot(v,v)-uB0.w*f*b*b;
  metric(x-uB1.xyz,f,l); b=1.+dot(l,v); n-=uB1.w*f*b*b;
#else
  metric(x,f,l); float b=1.+dot(l,v), n=1.-dot(v,v)-f*b*b;
#endif
  float e=-(pt+dot(v,p))/sqrt(max(n,.004));
  return n<.004||e<.12?0.05:min(1./e,6.); }

#ifdef SEA
/* An ocean world. Camera frame: x right, y up, z towards the horizon, in metres. */
uniform mat3 uView; uniform vec4 uSwell; uniform float uSeaT,uEye; uniform vec3 uGlow;
/* the tall swell: x along the crest, z towards you. Peaked top, steeper front. Matches swellY in main.js at x=0 */
float crestX(float x){ return 1.+.20*sin(x*.0031)+.09*sin(x*.0107); }
float ridge(vec2 p){ return p.y+34.*sin(p.x*.0027)+9.*sin(p.x*.013)+p.x*.10-uSwell.x; }
float swell(vec2 p){ float d=ridge(p)/uSwell.z; return uSwell.y*crestX(p.x)*exp(-pow(abs(d),1.6)*(d<0.?2.6:.9)); }
float sea(vec2 p){ float t=uSeaT, h=swell(p);
  h+=1.35*sin(p.y*.045+p.x*.013+t*.75)+.9*sin(p.y*.071-p.x*.041+t*.95+1.3)+.5*sin(p.x*.13+p.y*.09+t*1.3);
  return h+.26*sin(p.y*.27-p.x*.17+t*1.8)+.13*sin(p.x*.41+p.y*.33+t*2.3+.7); }
/* haze colour depends on compass direction only, so sea and sky melt into the same tone */
vec3 haze(vec3 d){ float a=max(d.z,0.)/max(length(d.xz),1e-3); return uGlow*(.012+.085*pow(a,7.)); }
/* its slope, exactly; ripples shorter than e fade out */
vec2 seaSlope(vec2 p,float sw,float e){ float t=uSeaT, d=ridge(p)/uSwell.z, k=d<0.?2.6:.9, a=max(abs(d),1e-4);
  float g=-sw*k*1.6*pow(a,.6)*sign(d)/uSwell.z; vec2 G=vec2(.0918*cos(p.x*.0027)+.117*cos(p.x*.013)+.10,1.)*g;
  vec3 c=vec3(cos(p.y*.045+p.x*.013+t*.75),cos(p.y*.071-p.x*.041+t*.95+1.3),cos(p.x*.13+p.y*.09+t*1.3)); float f=exp(-e*e*.05);
  G+=c.x*vec2(.0176,.0608)+c.y*vec2(-.0369,.0639)+c.z*vec2(.065,.045)*f;
  return G+f*f*(cos(p.y*.27-p.x*.17+t*1.8)*vec2(-.0442,.0702)+cos(p.x*.41+p.y*.33+t*2.3+.7)*vec2(.0533,.0429)); }
/* same surface without the smallest ripples, for searching far away */
float seaFar(vec2 p){ float t=uSeaT; return swell(p)+1.35*sin(p.y*.045+p.x*.013+t*.75)+.9*sin(p.y*.071-p.x*.041+t*.95+1.3); }
/* a thunderstorm standing on part of the horizon. uBolt: bearing, height, brightness, shape seed */
uniform vec4 uBolt;
float cloudR(vec3 q){ vec2 a=textureLod(tNoise,q,0.).rg, b=textureLod(tNoise,q*vec3(2.7,2.7,1.)+.31,0.).rg; return a.r*.62+b.r*.26+(1.-b.g)*.16; }
vec4 storm(vec3 d,int N){
  float az=atan(d.x,d.z), el=max(d.y,0.), w=az>0.?az-2.*PI:az; // 0 ahead, running left and round behind to the right
  float bank=smoothstep(-.26,-.62,w)*smoothstep(-4.75,-3.9,w); if(bank<=0.||el>.62) return vec4(0);
  float H=bank*(.10+.62*pow(textureLod(tNoise,vec3(w*.23+.07,.37,.5),0.).r,1.6)*smoothstep(-.25,-.75,w)+.06+.20*exp(-pow((w+.78)/.30,2.)));
  if(el>H*1.05) return vec4(0);
  float T=1., face=.5-.5*d.z/max(length(d.xz),1e-3); vec3 c=vec3(0), warm=uGlow*(.07+.34*face), cold=vec3(.50,.64,1.)*uBolt.z*2.2;
  float bd=length(vec2((w-uBolt.x)*.8,el-uBolt.y)); vec2 toL=vec2(-.018*clamp(d.x*2.5,-1.,1.),.030);
  for(int k=0;k<N;k++){ float z=(float(k)+.5)/float(N); vec3 q=vec3(w*(1.05+z*.35)+uSeaT*.0016+z*.37,el*(1.9+z*.5)-uSeaT*.0022+z*.21,z*.22+uSeaT*.003); float up=el/H, R=cloudR(q);
    float D=smoothstep(0.,.13,R-.30-.42*up*up); if(D<.01) continue;
    float s=1.-exp(-D*11./float(N)), lit=clamp(.30+(R-cloudR(q+vec3(toL,0)))*5.5,0.,1.);
    c+=T*s*(warm*(.03+1.9*lit*lit)*(.25+.75*up)+cold*exp(-bd*bd*30.)*(.10+1.5*lit*lit)*(1.-.5*z)); T*=1.-s; if(T<.03) break; }
  /* the channel itself, below the cloud */
  float wig=(textureLod(tNoise,vec3(el*2.1+uBolt.w,uBolt.w,.1),0.).r-.5)*.16+(textureLod(tNoise,vec3(el*9.+uBolt.w,.3,.6),0.).r-.5)*.03;
  float ln=abs(w-uBolt.x-wig)/max(uPix,.0012); if(el<uBolt.y) c+=vec3(.75,.85,1.)*uBolt.z*uBolt.z*(3.2*exp(-ln*ln*.8)+.22*exp(-ln*.10))*smoothstep(uBolt.y,uBolt.y*.6,el);
  return vec4(c,1.-T); }
#endif
vec3 heat(float g){ float s=log2(g)*1.35; vec3 c=mix(vec3(.93),s>0.?vec3(.03,.22,1.):vec3(1.,.05,.01),clamp(abs(s)*1.3,0.,1.));
  float b=abs(fract(s*5.)-.5); return c*(.55+.45*smoothstep(.02,.10,b)); }

/* Magnetic flares: x = starting angle in turns, y = radius, z = 1/width, w = age, uFz = strength. Each is sheared into an arc by the orbit. */
uniform vec4 uFl[5]; uniform float uFz[5];
float flares(float th,float rd,float om){ float s=0.;
  for(int i=0;i<5;i++){ vec4 F=uFl[i]; float u=(rd-F.y)*F.z; if(abs(u)>1.9) continue;
    float a=(th-om*F.w)/(2.*PI)-F.x; a=(a-floor(a+.5))*2.*PI/(.10+F.w*.004); float q=u*u*1.3+a*a; if(q<5.) s+=exp(-q)*uFz[i]; }
  return s; }
void medium(vec3 x, vec3 p, float pt, float hd, out vec3 em, out float sig){
  em=vec3(0); sig=0.;
  float R2=dot(x.xz,x.xz), rd=sqrt(max(R2-uA*uA,.01));
  float edge=smoothstep(uRin*.93,uRin*1.22,rd)*(1.-smoothstep(uRout*.5,uRout,rd))*uDisk;
  float v=x.y/hd;
#ifdef BIN
  /* passing waves squeeze and lift the gas ring in an outgoing spiral (strength exaggerated) */
  float R0=sqrt(R2), gwv=0.; if(R0<48.){ int k=int(R0); vec2 W=mix(uW[k],uW[k+1],fract(R0)), e=x.xz/max(R0,.2); gwv=dot(W,vec2(e.x*e.x-e.y*e.y,2.*e.x*e.y))*smoothstep(3.,8.,R0); v-=clamp(gwv*1.6,-.6,.6); }
#endif
  if(edge>.004 && abs(v)<1.65){
    /* two copies of the pattern, each sheared by the orbit and faded out before it winds up too far */
    float om=1./(pow(rd,1.5)+uA), ph=atan(x.z,x.x)/(2.*PI), T=64.;
    float a0=fract(uTime/T), a1=fract(uTime/T+.5), w=smoothstep(.38,.62,abs(2.*a0-1.));
    float s=om*T/(2.*PI), yy=x.y/hd*.10+uTime*.0075, lr=rd*.105; vec4 n=vec4(0), d=vec4(0);
    if(w<.999){ float k=floor(uTime/T); vec3 q=vec3((ph-s*(a0-.5))*2., lr+h11(k)*7., yy+h11(k+3.));
      n=textureLod(tNoise,q,0.)*(1.-w); d=textureLod(tNoise,q*vec3(2,4.3,2)+.37,0.)*(1.-w); }
    if(w>.001){ float k=floor(uTime/T+.5); vec3 q=vec3((ph-s*(a1-.5))*2., lr+h11(k+9.)*7., yy+h11(k+5.));
      n+=textureLod(tNoise,q,0.)*w; d+=textureLod(tNoise,q*vec3(2,4.3,2)+.37,0.)*w; }
    float m=n.x*.50+d.x*.34+d.z*.16, fil=n.y*.30+d.y*.36+d.w*.34;
    float den=pow(smoothstep(.35,.64,m),1.6)*2.3+.02;
    den*=.07+3.9*pow(smoothstep(.22,.92,fil)*1.05,2.5);
    /* living disk: spiral shocks, dark lanes and flares */
    float th=ph*2.*PI, lg=log(rd), sp=.5+.5*cos(2.*th+7.5*lg-uTime*.045+(n.x-.5)*2.5); sp*=sp; sp*=sp;
    float lane=.5+.5*sin(rd*2.1+2.*sin(rd*.57+uTime*.006)+(n.x-.5)*3.); lane*=lane; float fl=flares(th,rd,om);
    den*=(.55+1.35*sp)*(1.-.7*lane*lane*lane); den+=fl*(.30+1.3*fil);
    den*=exp(-v*v*1.4)*edge;
#ifdef BIN
    den*=max(.12,1.+3.4*gwv);
#endif
    if(den>.006){
    float pr=pow(uRin/rd,.75)*pow(max(1.-sqrt(uRin*.90/max(rd,uRin*.901)),0.),.25)/.488;
    float g=shift(x,om*vec3(-x.z,0,x.x),p,pt);
    if(uMode==1) em=heat(g)*.55;
    else { float gb=mix(1.,g,uBeam);
      em=pow(planck(uTemp*pr*gb*(.92+.10*sp+.95*min(fl,1.3))),vec3(1.8))*pow(pr,2.3)*pow(gb,2.7)*(.03+1.25*pow(den,1.25)+3.4*fl)*1.55;
      /* radio glow hugs the hole, unlike the visible disk */
      em=mix(em,vec3(.9)*pow(gb,2.)*pow(uRin/rd,2.6)*(.7+.3*den),uRadio); }
    sig=den*5.2/hd*.42; em*=sig; }
  }
#ifndef BIN
  /* gas past the last stable orbit, dropping in along tightening streamers */
  if(uDisk>0. && rd<uRin*1.06 && rd>max(uRh*1.06,uRin*.4) && abs(v)<1.25){
    float k=smoothstep(uRh*1.03,uRh*1.3,rd)*(1.-smoothstep(uRin*.98,uRin*1.12,rd)), om=1./(pow(rd,1.5)+uA), th=atan(x.z,x.x)/(2.*PI);
    float q=textureLod(tNoise,vec3((th-uTime*.030+1.1*log(rd))*2.,rd*.10+uTime*.004,.6),0.).g;
    float inw=.42*(1.-rd/(uRin*1.15)), s=k*(.10+5.5*pow(q,4.))*exp(-v*v*2.)*.9/hd*.42;
    if(s>.01){ float g=shift(x,om*.93*vec3(-x.z,0,x.x)-inw*vec3(x.x,0,x.z)/rd,p,pt), gb=mix(1.,g,uBeam); em+=s*(uMode==1?heat(g)*.55:mix(pow(planck(uTemp*1.15*gb),vec3(1.7))*pow(gb,2.7)*1.5,vec3(.5)*gb*gb,uRadio)); sig+=s; } }
#endif
  if(uStream>.001 && R2<576.){
    vec4 s=textureLod(tStream,x.xz/48.+.5,0.);
    if(s.r>.002){
      /* s = mass, momentum, energy. Whatever motion is left after the average flow is gas colliding with gas: a shock. */
      vec3 v=vec3(s.g,0,s.b)/s.r; float th=min(s.r,4.), core=smoothstep(.05,2.2,s.r), hs=.22+.009*rd, vy=x.y/hs;
      float sh=smoothstep(.004,.045,max(s.a/s.r-dot(v,v),0.));
      float den=s.r*(.35+.65*core)*exp(-vy*vy)*uStream, g=shift(x,v,p,pt), gb=mix(1.,g,uBeam);
      float lump=s.r/(s.r+.9), hot=14.+30./(rd+1.)+sh*14.; vec3 tint=mix(vec3(.10,.30,1.),vec3(1.,.94,.90),clamp(lump*lump*1.5+sh*.6-.12,0.,1.));
      vec3 e=uMode==1?heat(g)*.6:planck(hot*gb)*tint*pow(gb,3.)*((1.5+17./(rd+1.))*(.45+2.8*lump*lump*lump)+sh*(5.+60./(rd+1.)));
      float ss=min(den*3.2,12.); em+=e*ss; sig+=ss; }
  }
#ifdef BIN
  /* gas captured by each hole */
  for(int k=0;k<2;k++){ vec4 B=k==0?uB0:uB1; vec3 q=x-B.xyz; float R=length(q.xz), u=R/(2.*B.w);
    if(R<uMini && u>.9){
      float h2=.05*R+.035, z=q.y/h2, om=sqrt(B.w/(R*R*R))*.85, ph=atan(q.z,q.x)/(2.*PI);
      vec4 n=textureLod(tNoise,vec3((ph-uTime*.05+log(R)*.35)*2.,R*.33+B.w*9.,.3),0.), n2=textureLod(tNoise,vec3((ph-uTime*.05+log(R)*.8)*4.,R*.9+B.w*5.,.7),0.);
      n.g=n.g*.45+n2.g*.55;
      float den=exp(-z*z*1.4)*smoothstep(.9,1.35,u)*(1.-smoothstep(uMini*.55,uMini,R))*(.12+8.*pow(n.g,4.));
      vec3 v=om*vec3(-q.z,0,q.x)+uOm*vec3(-B.z,0,B.x);
      float g=shift(x,v,p,pt), gb=mix(1.,g,uBeam), ss=den*7.;
      em+=ss*(uMode==1?heat(g)*.6:pow(planck((10.5/sqrt(u))*gb),vec3(1.3))*pow(gb,3.)*(1.+7.*uOm)*(.45+2.2*n.g)*3.6/u); sig+=ss; } }
  /* streams: gas peeled off the ring, trailing behind each hole and spiralling in (shape modelled) */
  if(uMini>.02 && abs(v)<1.8 && R0<uRin*1.25) for(int k=0;k<2;k++){ vec4 B=k==0?uB0:uB1; float Rk=length(B.xz), s=(R0-Rk)/max(uRin*1.1-Rk,.5); if(s<.02) continue;
    vec2 h=B.xz/Rk; float lag=1.9*pow(s,.75), c=cos(lag), sn=sin(lag); vec2 q=vec2(dot(x.xz,h),dot(x.xz,vec2(-h.y,h.x))); q=vec2(q.x*c-q.y*sn,q.x*sn+q.y*c);
    float a=atan(q.y,q.x)*R0, w=.30+1.5*s*s; if(abs(a)>2.6*w) continue;
    vec2 n=textureLod(tNoise,vec3(a*.30/w+B.w*3.,s*.30+uTime*.018,.4),0.).rg, n3=textureLod(tNoise,vec3(a*.75/w+B.w*7.,s*.7+uTime*.03,.8),0.).rg; n.g=n.g*.5+n3.g*.5;
    float den=exp(-a*a/(w*w))*exp(-v*v*1.4)*smoothstep(.02,.12,s)*(1.-smoothstep(.95,1.15,s))*(.04+11.*pow(n.g,5.))*smoothstep(.02,.8,uMini);
    vec3 vel=mix(uOm,1./pow(max(R0,1.5),1.5),s)*.9*vec3(-x.z,0,x.x)-.22*vec3(x.x,0,x.z)/max(R0,.5);
    float g=shift(x,vel,p,pt), gb=mix(1.,g,uBeam), ss=den*3.4/hd*.16;
    em+=ss*(uMode==1?heat(g)*.6:pow(planck(mix(7.5,uTemp,smoothstep(0.,.8,s))*gb),vec3(1.6))*pow(gb,3.)*mix(2.2,.6,s)*(.35+1.6*n.g*n.g)); sig+=ss; }
#endif
  if(sig>0.) em/=sig;
}

/* The star before it breaks up: a sphere carried and stretched by the tides, with granules, spots, limb darkening and a corona */
#ifndef BIN
#ifndef SEA
void starBall(vec3 x, vec3 x1, vec3 p, float pt, inout vec3 col, float T, out vec4 surf, out float tS){
  surf=vec4(0); tS=1.; vec3 a=x-uStarC.xyz, s=x1-x; float L=dot(s,s); if(dot(a,a)>L*2.+90.) return;
  vec3 q=vec3(uStarM.x*a.x+uStarM.y*a.z,a.y/1.95,uStarM.z*a.x+uStarM.w*a.z), d=vec3(uStarM.x*s.x+uStarM.y*s.z,s.y/1.95,uStarM.z*s.x+uStarM.w*s.z);
  float A=dot(d,d), B=dot(q,d), k=clamp(-B/A,0.,1.), D=length(q+d*k), h=B*B-A*(dot(q,q)-1.), g=min(shift(x+s*k,vec3(uStarV.x,0,uStarV.y),p,pt),2.);
  vec3 tint=uMode==1?heat(g):vec3(.30,.56,1.); float gb=uMode==1?1.:pow(mix(1.,g,uBeam),2.);
  float t=h>0.?(-B-sqrt(h))/A:-1.; bool hit=t>=0.&&t<=1.;
  /* corona, with streamers */
  vec3 e=normalize(q+d*k); float ray=textureLod(tNoise,vec3(e.xz*.55,e.y*.4+uTime*.0015),0.).g;
  float far=max((hit?1.:D)-1.,0.); col+=T*uStarC.w*tint*gb*sqrt(L)*exp(-far*(5.2-3.6*ray))*(.10+.75*ray*ray);
  if(!hit) return;
  vec3 n=q+d*t; float mu=clamp(-dot(n,d)/sqrt(A),0.,1.);
  float g1=textureLod(tNoise,n*vec3(.62,.62,.9)+vec3(0,uTime*.002,uTime*.004),0.).g, g2=textureLod(tNoise,n.zxy*vec3(1.9,1.9,2.6)-uTime*.003,0.).g, sp=textureLod(tNoise,n.yzx*.31+.4,0.).r;
  float cell=g1*.5+g2*.5, heatc=smoothstep(.38,.80,cell), spot=smoothstep(.60,.70,sp);
  vec3 c=uMode==1?heat(g)*(.4+.6*mu):mix(vec3(.015,.07,.42),vec3(.62,.84,1.),heatc*(1.-.75*spot))*(.20+1.25*heatc)*(.22+.78*pow(mu,.62))*1.75;
  c+=tint*pow(1.-mu,4.)*.55;
  surf=vec4(c*gb,uStarC.w); tS=t; }
#endif
#endif

/* Jets. Brightness follows the square of the spin, as in Blandford-Znajek; the shape is modelled.
   A nearly parabolic funnel rooted on the horizon: three wound strands on its wall, shock diamonds
   travelling up the core, and a faint cocoon. */
float jetW(float Y){ return .50+.36*pow(Y,.66); }
vec3 jet(vec3 x, vec3 p, float pt){
  float Y=abs(x.y), R=length(x.xz), w=jetW(Y), u=R/w, r=length(x); if(u>1.||r<uRh) return vec3(0);
  float ph=atan(x.z,x.x), wind=2.6*log(1.+Y*.55)+.10*Y;
  vec2 n=textureLod(tNoise,vec3((ph+wind)/PI,(Y-uTime*.80)*.028,u*.35+sign(x.y)*.2),0.).rg;
  /* strands: thin at the wall, frayed by turbulence */
  float a=.5+.5*cos(3.*(ph+wind-uTime*.13)+(n.r-.5)*5.), b=.5+.5*cos(5.*(ph+wind*.72-uTime*.10)+2.+(n.g-.5)*6.);
  float a4=a*a*a*a, b4=b*b*b*b, wall=exp(-pow((u-.68)/.19,2.));
  float strand=wall*(a4*a4*2.3+b4*b4*.8+.10)*(.35+1.5*n.g);
  /* knots and diamonds: spacing grows as the funnel widens */
  float q=2.1*log(1.+Y*.8)-uTime*.17, id=floor(q), k=abs(fract(q)-.5)*2., hot=.35+1.1*h11(id+7.*sign(x.y));
  float dia=1.-(k*.90+u*2.1), core=max(dia,0.)*max(dia,0.)*9.*hot+exp(-u*u*30.)*(.8+1.3*n.r);
  float haze=(1.-u)*(1.-u)*.16;
  float root=1.-exp(-pow(max(r-uRh,0.)/3.4,1.35));
  float I=(strand*(.55+.75*(1.-k)*hot)+core+haze)*(1.-smoothstep(.82,1.,u))*root*exp(-Y/21.)*(1.-smoothstep(26.,42.,Y))*4.3/(w*w*.8+.75);
  vec3 v=normalize(vec3(x.x*.3*w/(Y+1.),x.y,x.z*.3*w/(Y+1.))+.22*vec3(-x.z,0,x.x)/(R+.3)*Y);
  float f=2./r; v*=.88*max(1.-f,0.)/(1.+f); // no faster than light can climb out
  float g=shift(x,v,p,pt); if(uMode==1) return heat(g)*I*.6;
  float gb=mix(1.,g,uBeam), white=clamp(core*.45+strand*.16,0.,1.);
  vec3 c=mix(mix(vec3(.12,.34,1.),vec3(.40,.15,1.),smoothstep(.55,1.,u)),vec3(.62,.82,1.),white);
  return c*I*pow(gb,2.)*1.15; }

/* The ergosphere: the surface inside which nothing can stay still. Mesh turns with the horizon. */
float ergoF(vec3 x, float r){ float c=x.y/r; return r-1.-sqrt(max(1.-uA*uA*c*c,0.)); }
vec3 ergo(vec3 x, vec3 v, out float al){
  float r=length(x), om=uA/(2.*uRh), th=acos(clamp(x.y/r,-1.,1.))/PI*14., ph=(atan(x.z,x.x)-om*uTime*.35)/PI*14.;
  float sn=max(length(x.xz)/r,.12), a=abs(fract(th)-.5), b=abs(fract(ph)-.5)*sn;
  float ln=smoothstep(.055,.0,min(.5-a,.5*sn-b)), fr=pow(1.-abs(dot(normalize(v),x/r)),2.5);
  float pulse=.55+.45*sin(ph*PI/7.-th*.4);
  al=(.10+.35*fr)*uErgo; return (vec3(.10,.55,1.)*(ln*(.5+.7*pulse)+fr*.28)+vec3(.004,.022,.05))*uErgo; }

/* Stars are points, so gravity changes their brightness and position, never their shape.
   J maps screen pixels to sky directions, and its area gives the magnification. */
vec3 Jx,Jy; float jA,jB,jC,jD,jMag;
vec3 stars(vec3 d,float N,float dens,float seed){
  vec3 q=d*N, id=floor(q), h=h33(id+seed); if(h.x>dens) return vec3(0);
  vec3 c=id+.5+(h33(id+seed+71.)-.5)*.55;
  if(abs(length(c)-N)>.5) return vec3(0);
  vec3 e=normalize(c)-d; float u=dot(e,Jx),v=dot(e,Jy);
  vec2 k=vec2(jC*u-jB*v,jA*v-jB*u)/jD; float d2=dot(k,k);
  float b=min(.13/pow(1.-h.y*.997,1.05),34.), s=.85+.45*smoothstep(5.,30.,b);
  float I=b*(.62*exp(-d2/(s*s))+.0022*b/(1.+d2*.35)*exp(-d2*.012));
  return pow(planck(mix(3.1,14.,h.z*h.z)),vec3(1.25))*I*jMag; }

vec3 sky(vec3 d,float g){
  if(uMode==2){
    float th=acos(clamp(d.y,-1.,1.))/PI*12., ph=atan(d.z,d.x)/PI*12.; float sn=max(sqrt(1.-d.y*d.y),.08);
    float lw=.035, a=abs(fract(th-.5)-.5), b=abs(fract(ph-.5)-.5)*sn; float ln=1.-smoothstep(lw*.5,lw,min(a,b));
    vec3 c=d.y>0.?(d.x*d.z>0.?vec3(.02,.20,.62):vec3(.70,.10,.05)):(d.x*d.z>0.?vec3(.78,.46,.03):vec3(.02,.42,.30));
    float ck=mod(floor(th)+floor(ph),2.); return c*(.35+.3*ck)+ln*vec3(1.1); }
  vec3 n=textureLod(tSky,d,0.).rgb; n*=n;
  float lum=dot(n,vec3(.33));
  vec3 c=n*1.9;
  if(uMode==3) return c*.05;
  float N=uPix<.00098?150.:uPix<.0014?104.:uPix<.0021?70.:48.; // a star needs a cell wider than its disc, or it is clipped square
  c+=stars(d,30.,.045,0.)+stars(d,N,(.11+lum*1.9)*min(150./N,2.2),29.)*.34;
  if(uMode==1) return c*.25;
  float s=clamp(log2(g),-2.,2.);
  c*=mix(vec3(1),s>0.?vec3(.62,.85,1.35):vec3(1.3,.75,.45),min(abs(s),1.));
  return c*clamp(g*g*g,.0,14.); }

void main(){
  vec2 s=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*uTan;
  vec3 n=normalize(vec3(s,1));
#ifdef SEA
  n=normalize(uView*n); vec3 n0=n; float wt=-1., wy=0., foam=0., fres=1.; vec3 body=vec3(0);
  vec3 eye=vec3(0,uEye,0); float tc=-1., spray=0., lod=1.;
  { float top=uSwell.y*1.3+3.6, t=.5, last=.5, pre=uSwell.x-520.;
    bool march=!(n.y>0.&&uEye>top);
    /* nothing but the tall swell stands above 3.6 m, so skip the empty air in front of it */
    float sk=n.y<0.?max(uEye-3.6,0.)/-n.y:(uEye>3.6?1e5:.5);
    if(uSwell.y>2.) sk=min(sk,n.z>.02&&pre>0.?pre/(n.z+.1*abs(n.x)):n.z<-.02&&uSwell.x<-760.?(-uSwell.x-740.)/(.1*abs(n.x)-n.z):.5);
    if(sk>8900.) march=n.y<0.; last=t=clamp(sk,.5,8800.);
    if(march) for(int i=0;i<80;i++){ vec3 q=eye+n*t; float g=q.y-(t>260.?seaFar(q.xz):sea(q.xz));
      if(g<.0008*t){ float a=last,b=t; for(int k=0;k<6;k++){ float m=.5*(a+b); vec3 w=eye+n*m; if(w.y<sea(w.xz)) b=m; else a=m; } wt=b; break; }
      last=t; t+=max(g*.6,min(.035*t,38.)+.08); if(t>9000.||(n.y>0.&&q.y>top)) break; }
    if(wt<0. && n.y<0.) wt=9000.;
    if(uSwell.y>25. && n.z>.05){ /* wind-torn spray above the crest */
      tc=uSwell.x/n.z; for(int k=0;k<3;k++) tc-=ridge(n.xz*tc)/(n.z+.1*n.x);
      if(tc>4. && (wt<0.||wt>tc*.985)){ vec2 c=n.xz*tc; float cl=uEye+n.y*tc-uSwell.y*crestX(c.x), k=smoothstep(25.,90.,uSwell.y);
        vec2 w=textureLod(tNoise,vec3(c.x*.0043,cl*.011-uSeaT*.02,uSeaT*.03),0.).rg, v=textureLod(tNoise,vec3(c.x*.034+cl*.012,cl*.05-uSeaT*.09,uSeaT*.05+.5),0.).rg;
        float hgt=3.+30.*smoothstep(.40,.68,w.r); spray=k*exp(-max(cl,0.)/hgt)*smoothstep(-5.,0.,cl)*(.10+4.6*pow(v.g*.6+w.g*.4,3.2)); spray=min(spray,.85); } }
    if(wt>0.){ vec3 q=eye+n*wt; wy=q.y; float e=.2+wt*.003;
      lod=1./(1.+wt*.004); float sw=swell(q.xz), rel=sw/max(uSwell.y*crestX(q.x),1.), tall=smoothstep(20.,80.,uSwell.y);
      vec2 gr=seaSlope(q.xz,sw,e);
      vec2 r1=textureLod(tNoise,vec3(q.x*.018+uSeaT*.006,q.z*.031+uSeaT*.013,uSeaT*.021),0.).rg, r2=textureLod(tNoise,vec3(q.z*.12+uSeaT*.021,q.x*.075-uSeaT*.011,uSeaT*.04+.4),0.).rg;
      vec2 r3=textureLod(tNoise,vec3(q.x*.31-uSeaT*.03,q.z*.42+uSeaT*.05,uSeaT*.07),0.).rg;
      gr+=((r1-vec2(.5,.62))*.42+(r2-vec2(.5,.62)).yx*.30+(r3-vec2(.5,.62))*.16*lod)*(.35+.65*lod);
      vec2 hs=vec2(h13(vec3(gl_FragCoord.xy,mod(uFrame,64.)*3.)),h13(vec3(gl_FragCoord.yx,mod(uFrame,64.)*5.+9.)))-.5; gr+=hs*vec2(.05,.20)*(1.-lod);
      vec3 N=normalize(vec3(-gr.x,1,-gr.y)); float c=max(-dot(n,N),.03);
      fres=.025+.975*pow(1.-c,5.);
      /* foam: torn lace on the crest, sliding down the face in streaks */
      vec2 fs=textureLod(tNoise,vec3(q.x*.016,ridge(q.xz)*.0035+uSeaT*.012,.3),0.).rg, ff=textureLod(tNoise,vec3(q.x*.085,ridge(q.xz)*.016+uSeaT*.03,.7),0.).rg;
      float lace=pow(fs.g*.45+ff.g*.55,3.), cap=smoothstep(.93,1.,rel);
      float gap=smoothstep(.40,.62,textureLod(tNoise,vec3(q.x*.0021+.13,uSeaT*.012,.55),0.).r); // the crest breaks in some places, not others
      foam=tall*(cap*(.10+.9*gap)*smoothstep(.12,.34,lace+.12*cap)+smoothstep(.45,1.,rel)*gap*smoothstep(.20,.42,lace)*.75)+smoothstep(.36,.6,pow(r1.g*.4+r2.g*.3+r3.g*.3,3.))*.25*lod;
      /* torn foam the crest leaves behind it, drawn out along its path */
      float back=ridge(q.xz)/uSwell.z; if(back>0.&&back<4.){ vec2 tr=textureLod(tNoise,vec3(q.x*.052+r1.r*.10,q.z*.0065,.45),0.).rg;
        foam+=tall*smoothstep(0.,.12,back)*exp(-back*.75)*smoothstep(.17,.42,pow(tr.g*.55+r2.g*.25+r3.g*.20,2.6)+.05*lod)*.75; }
      foam=min(foam,1.);
      float thin=pow(smoothstep(.45,1.,rel),2.2)*tall*smoothstep(.02,.35,gr.y);
      float toward=.25+.75*pow(max(n0.z/length(n0.xz),0.),5.);
      body=uGlow*vec3(.0012,.0034,.0042)+vec3(.030,.155,.112)*thin*thin*toward*(.15+2.6*fs.g*ff.g);
      n=reflect(n,N); n.y=abs(n.y)+.003; n=normalize(n); } }
  /* light is only traced where it will be seen: not behind solid cloud, nor for faint or hazed-out reflections */
  vec4 st=storm(n,wt>0.?3:7); float see=1.-st.a;
  if(wt>0.) see*=smoothstep(.030,.075,fres*(1.-foam*.8)*(1.-.93*(1.-exp(-wt/2600.))));
  /* faint reflections are traced every other frame, in turn, and count double */
  if(wt>0.&&see>.03){ float w=fres*(1.-foam*.8); if(w<.055){ ivec2 g=ivec2(gl_FragCoord.xy)/2; see*=float((g.x+g.y+int(uFrame))&1)*2.; } }
  bool quit=see<.03;
#endif
  vec4 P=uE0-n.x*uE1-n.y*uE2-n.z*uE3;
  vec3 x=uCam,p=P.xyz,dx,dp,dx2,dp2; float pt=P.w,r,r1,dt;
  vec3 col=vec3(0); float T=1.; int i=0; bool out_=false; vec4 src=vec4(0); float jl=0.;
  vec4 sSurf=vec4(0); float sT=1.; // the star's surface, met part way along a step
  float eP=1.; vec3 xP=uCam; vec3 dir=vec3(0,1,0);
  float dz=h13(vec3(gl_FragCoord.xy,mod(uFrame,64.)*7.));
#ifdef SEA
  T=see;
#endif
  for(;i<uSteps;i++){
    geo(x,p,pt,dx,dp,r,dt);
#ifndef BIN
    if(uErgo>.001){ float e=ergoF(x,r); if(r<uRh*1.02||dot(p,p)>2500.) e=min(e,-1e-4); if(i>0 && e*eP<0.){ float k=eP/(eP-e); float al; vec3 c=ergo(mix(xP,x,k),dx,al); col+=T*c; T*=1.-al; } eP=e; xP=x; }
#endif
    float p2=dot(p,p);
    if((uInside<.5 && r<uRh*1.004) || r<.12 || p2>2500.) break;
    float h=uK*r*(1.+.045*r)/length(dx);
    h=min(h,.3*sqrt(p2/max(dot(dp,dp),1e-12)));
#ifdef SEA
    if(quit) break;
    if(wt>0.) h*=2.4; // ripples hide the difference in a reflection
#endif
    if(i==0) h*=.4+.6*dz;
    geo(x-.5*h*dx,p-.5*h*dp,pt,dx2,dp2,r1,dt);
    vec3 x1=x-h*dx2, p1=p-h*dp2;
#ifdef RAY
    if(x.y*x1.y<0.){ vec2 q=mix(x.xz,x1.xz,x.y/(x.y-x1.y)); if(max(abs(q.x),abs(q.y))<24.) col+=T*textureLod(tPlane,q/48.+.5,0.).rgb; }
#endif
#ifdef BIN
    /* gravitational waves: a retarded, rotating quadrupole nudges each ray (strength exaggerated) */
    float R1=length(x1); if(R1<48. && R1>1.5){ int k=int(R1); float fr=fract(R1); vec2 W=mix(uW[k],uW[k+1],fr), dW=uW[k+1]-uW[k];
      vec2 e=x1.xz/max(length(x1.xz),.2), c2=vec2(e.x*e.x-e.y*e.y,2.*e.x*e.y); float st=dot(x1.xz,x1.xz)/(R1*R1);
      p1+=uGW*h*(.4+.6*st)*8./(R1+8.)*(x1/R1*dot(dW,c2)+vec3(-e.y,0,e.x)*2./R1*dot(W,vec2(-c2.y,c2.x))); }
#else
#ifndef SEA
    if(uStarC.w>.004 && uMode!=2) starBall(x,x1,p,pt,col,T,sSurf,sT);
#endif
    if(uJet>.001 && uMode!=2){ vec3 s=x1-x; float k=clamp(-dot(x.xz,s.xz)/max(dot(s.xz,s.xz),1e-6),0.,1.); vec3 c=x+s*k;
      if(length(c.xz)<jetW(max(abs(x.y),abs(x1.y))) && max(dot(x,x),dot(x1,x1))>uRh*uRh){ float L=length(s)/3.;
        for(int j=0;j<3;j++){ float t=(float(j)+dz)/3.; vec3 je=T*uJet*L*jet(x+s*t,mix(p,p1,t),pt); col+=je; jl+=je.r+je.g+je.b; } } }
#endif
    float R=min(length(x.xz),length(x1.xz));
    if(R<24. && uMode!=2){
      float hd=.036*R+.045, Y=max(hd*1.75,uStream>.001?.7:0.), dy=x1.y-x.y, t0=0.,t1=1.;
      if(abs(dy)>1e-5){ float ta=(-Y-x.y)/dy,tb=(Y-x.y)/dy; t0=max(0.,min(ta,tb)); t1=min(1.,max(ta,tb)); }
      else if(abs(x.y)>Y) t1=-1.;
      t1=min(t1,sT);
      if(t1>t0){
        float ds=(t1-t0)*length(x1-x); int N=int(clamp(ds/(hd*.95)+.6,1.,uStream>.001?6.:5.));
#ifdef SEA
        if(wt>0.) N=min(N,2);
#endif
        float d=ds/float(N);
        for(int j=0;j<N;j++){ float t=mix(t0,t1,(float(j)+dz)/float(N)); vec3 em; float sg;
          medium(mix(x,x1,t),mix(p,p1,t),pt,hd,em,sg);
          float a=1.-exp(-sg*d); col+=T*em*a; T*=1.-a; }
        if(src.w<1. && T<.5 && abs(dy)>1e-4){ vec3 c=x-(x1-x)*x.y/dy; float cr=length(c.xz); if(cr>uRin*.9 && cr<uRout*1.05) src=vec4(c.x,0,c.z,2); }
        if(T<.012) break;
      }
    }
    if(sSurf.w>0.){ col+=T*sSurf.w*sSurf.rgb; T*=1.-sSurf.w; sSurf=vec4(0); sT=1.; if(T<.012) break; }
    x=x1;p=p1;
    if(dot(x,x)>uFar*uFar && dot(x,dx2)<0.){ out_=true; dir=normalize(-dx2); break; }
  }
  Jx=dFdx(dir); Jy=dFdy(dir); jA=dot(Jx,Jx); jB=dot(Jx,Jy); jC=dot(Jy,Jy); jD=max(jA*jC-jB*jB,1e-18);
  jMag=clamp(uPix*uPix/sqrt(jD),0.,7.);
#ifdef SEA
  if(wt>0.) jMag*=.12;
#endif
  if(out_ && pt<0.) col+=T*sky(dir,1./max(-pt,.02));
#ifdef SEA
  { float up=max(n.y,0.), az=max(n.z,0.)/max(length(n.xz),1e-3);
    /* a small dead moon, lit from the side by the disk */
    vec3 md=normalize(vec3(-.60,.50,1.)); float mr=.040; vec3 mo=n-md*dot(n,md); float mq=dot(mo,mo)/(mr*mr);
    if(mq<1. && n.z>0.){ vec3 mN=normalize(mo/mr-md*sqrt(1.-mq)); float cr=textureLod(tNoise,mN*vec3(.35,.35,.3)+.2,0.).r;
      float li=max(dot(mN,normalize(vec3(.80,-.38,.34))),0.); col=mix(col,uGlow*(li*.8*(.35+1.1*cr)+.003),smoothstep(1.,.93,mq)*(1.-st.a)); }
    /* wisps of cloud */
    vec2 cu=n.xz/(up+.09)*vec2(.035,.085); vec2 k0=textureLod(tNoise,vec3(cu+uSeaT*.0008,.2),0.).rg, k1=textureLod(tNoise,vec3(cu*vec2(2.3,3.1)+k0*.12-uSeaT*.0014,.6),0.).rg;
    float cl=smoothstep(.44,.74,k0.r*.62+k1.r*.38)*smoothstep(.02,.10,up)*(1.-smoothstep(.22,.62,up)*.85), tow=pow(max(dot(n,normalize(vec3(.12,.24,1))),0.),6.);
    col=col*(1.-cl*.60)+uGlow*cl*(.006+.13*tow)*(.25+1.5*k1.g*k1.g)*(1.-st.a)+st.rgb;
    col=mix(col,haze(n),exp(-up*15.)*.90);
    if(wt>0.){ col=body+col*fres*(1.-foam*.8)+(uGlow*(.085+.05*max(-n0.z,0.))+.003+vec3(.05,.065,.10)*uBolt.z)*foam*(.3+.7*max(az,-n0.z))+vec3(.0012,.0018,.0030)*uBolt.z;
      float f=1.-exp(-wt/2600.); col=mix(col,haze(n0),f*.93); }
    if(spray>0.) col=mix(col,uGlow*(.03+.85*pow(max(dot(n0,normalize(vec3(.12,.16,1))),0.),14.)),spray*exp(-tc/2600.)); }
#endif
  if(src.w<1. && out_ && T>.5) src=vec4(dir,1);
#ifdef SEA
  src=vec4(0);
#endif
  if(jl>(col.r+col.g+col.b)*.5) src=vec4(0);
  oSrc=src;
  if(any(isnan(col))||any(isinf(col))) col=vec3(0);
  o=vec4(min(col,vec3(60.)),float(i)/256.); }`;

/* Temporal accumulation with neighbourhood clamping */
/* History is found by asking where, last frame, the same piece of sky or disk was seen. Each pixel knows
   the world position its light came from, so one or two Newton steps through last frame's map give the
   motion, lensing included. Shadow, jets and ocean have no source and stay put. */
const TAA_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D tCur,tHist,tSrc,tOld; uniform float uMix,uSoft,uRe,uA,uDt; uniform vec2 uJd;
vec3 t(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 it(vec3 c){ return c/max(1.-max(c.r,max(c.g,c.b)),1e-3); }
vec3 H(vec2 p){ return t(max(textureLod(tHist,p,0.).rgb,0.)); }
vec3 sharp(vec2 p,vec2 e){ vec2 s=p/e, c=floor(s-.5)+.5, f=s-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w=w1+w2;
  vec2 a=(c-1.)*e, b=(c+w2/w)*e, g=(c+2.)*e; vec4 r=vec4(H(vec2(b.x,a.y)),1)*(w.x*w0.y)+vec4(H(vec2(a.x,b.y)),1)*(w0.x*w.y)+vec4(H(b),1)*(w.x*w.y)+vec4(H(vec2(g.x,b.y)),1)*(w3.x*w.y)+vec4(H(vec2(b.x,g.y)),1)*(w.x*w3.y);
  return max(r.rgb/r.a,0.); }
void main(){ ivec2 q=ivec2(gl_FragCoord.xy), m=textureSize(tCur,0)-1; vec4 c=texelFetch(tCur,q,0); vec3 cc=t(c.rgb),lo=cc,hi=cc,m1=vec3(0),m2=vec3(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 s=t(texelFetch(tCur,clamp(q+ivec2(x,y),ivec2(0),m),0).rgb); lo=min(lo,s); hi=max(hi,s); m1+=s; m2+=s*s; }
  vec2 mv=vec2(0); float ok=0.;
  if(uRe>.5){
    vec4 g=texelFetch(tSrc,q,0);
    if(g.w>.5){
      if(g.w>1.5){ float R=max(length(g.xz),1.), a=-uDt/(pow(R,1.5)+uA), cs=cos(a), sn=sin(a); g.xz=vec2(cs*g.x-sn*g.z,sn*g.x+cs*g.z); }
      vec2 d=vec2(0); ok=1.;
      for(int k=0;k<2;k++){ ivec2 n=q+ivec2(round(d)); if(any(lessThan(n,ivec2(1)))||any(greaterThan(n,m-1))){ ok=0.; break; }
        vec4 a=texelFetch(tOld,n,0),xp=texelFetch(tOld,n+ivec2(1,0),0),xm=texelFetch(tOld,n-ivec2(1,0),0),yp=texelFetch(tOld,n+ivec2(0,1),0),ym=texelFetch(tOld,n-ivec2(0,1),0);
        if(abs(a.w-g.w)+abs(xp.w-g.w)+abs(xm.w-g.w)+abs(yp.w-g.w)+abs(ym.w-g.w)>.1){ ok=0.; break; }
        vec3 X=(xp.xyz-xm.xyz)*.5, Y=(yp.xyz-ym.xyz)*.5, r=g.xyz-a.xyz; float A=dot(X,X),B=dot(X,Y),C=dot(Y,Y),D=A*C-B*B; if(D<1e-5*A*C||(g.w>1.5&&max(A,C)>.36)){ ok=0.; break; }
        vec2 u=vec2(dot(r,X),dot(r,Y)), s=vec2(C*u.x-B*u.y,A*u.y-B*u.x)/D; if(dot(s,s)>1600.){ ok=0.; break; }
        d=vec2(n-q)+s; if(k==1) ok=1.-smoothstep(1.,4.,length(s)); }
      if(ok>0.) mv=d+uJd; } }
  vec2 e2=1./vec2(m+1), p=uv+mv*e2; if(any(lessThan(p,vec2(0)))||any(greaterThan(p,vec2(1)))){ o=c; return; }
  vec3 e=(hi-lo)*uSoft+.01*uSoft, sd=sqrt(max(m2/9.-m1*m1/81.,0.)), h=sharp(p,e2);
  bool disk=texelFetch(tSrc,q,0).w>1.5; float sg=disk?1.05:1.6;
  vec3 l1=max(lo-e,m1/9.-sd*sg), h1=min(hi+e,m1/9.+sd*sg);
  vec3 hs=clamp(h,lo-e,hi+e), hr=clamp(h,min(l1,cc),max(h1,cc));
  o=vec4(it(mix(mix(hs,cc,uMix),mix(hr,cc,min(uMix,disk?.19:.10)),ok)),c.a); }`;

const DOWN_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform float uFirst;
void main(){ vec2 e=1./vec2(textureSize(t,0)); vec4 s=vec4(0); float w=0.;
  /* 13 taps as five overlapping boxes, so wide glows stay round instead of turning square */
  for(int y=-1;y<=1;y+=2)for(int x=-1;x<=1;x+=2){ vec4 c=textureLod(t,uv+vec2(x,y)*e,0.); float k=uFirst>.5?1./(1.+max(c.r,max(c.g,c.b))*.5):1.; s+=vec4(c.rgb*k*.125,c.a); w+=k*.125; }
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 c=textureLod(t,uv+vec2(x,y)*e*2.,0.).rgb; float g=(x==0&&y==0)?.125:(x==0||y==0)?.0625:.03125, k=(uFirst>.5?1./(1.+max(c.r,max(c.g,c.b))*.5):1.)*g; s.rgb+=c*k; w+=k; }
  o=vec4(s.rgb/w,s.a*.25); }`;

/* Lens: horizontal anamorphic streak and two faint internal reflections, from the brightest light only */
const FLARE_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform float uAsp;
vec3 hot(vec2 p){ vec3 c=max(textureLod(t,p,0.).rgb,0.); float m=max(c.r,max(c.g,c.b)); vec2 b=smoothstep(vec2(0),vec2(.05),p)*smoothstep(vec2(0),vec2(.05),1.-p);
  return c/(1.+m*.12)*smoothstep(.55,1.7,m)*b.x*b.y; }
void main(){ vec3 s=vec3(0); float w=0., px=1./float(textureSize(t,0).x);
  for(int i=-15;i<=15;i++){ float x=float(i), a=abs(x), g=exp(-a*.17); s+=g*hot(uv+vec2(sign(x)*(a+.05*a*a)*px*1.6,0)); w+=g; }
  s=s/w*vec3(.55,.75,1.25);
  vec2 d=uv-.5; vec3 h=vec3(0);
  for(int i=0;i<8;i++){ float a=float(i)*.7854; vec2 k=vec2(cos(a)/uAsp,sin(a))*.022;
    h+=hot(.5-d*1.9+k)*vec3(.9,.45,.22)+hot(.5-d*.62+k*1.6)*vec3(.16,.34,.62); }
  float q=dot(d*vec2(min(uAsp,1.8)/1.8,1.),d); o=vec4(s*1.15+h/8.*.06*smoothstep(.42,.05,q),1); }`;
/* Exposure follows the scene as an eye or a camera operator would: gradually */
const ADAPT_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t,tP; uniform float uK;
void main(){ float l=0.; for(int y=0;y<3;y++)for(int x=0;x<3;x++) l+=dot(max(textureLod(t,vec2(x,y)*.4+.1,0.).rgb,0.),vec3(.3,.5,.2))/9.;
  float p=texelFetch(tP,ivec2(0),0).r; o=vec4(exp(mix(log(p+1e-3),log(l+1e-3),uK))-1e-3); }`;
const UP_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform float uGain;
void main(){ vec2 e=1./vec2(textureSize(t,0)); vec3 s=textureLod(t,uv,0.).rgb*4.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) if(x!=0||y!=0) s+=textureLod(t,uv+vec2(x,y)*e,0.).rgb*((x==0||y==0)?2.:1.);
  o=vec4(s/16.*uGain,0); }`;

const FINAL_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D tC,tB,tE; uniform float uFall,uTide,uFlash;
uniform float uAuto,uBloom,uFade,uTime,uScope,uSig,uAsp; uniform sampler2D tF,tX; uniform float uFlare,uGrain;
vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
vec3 T(vec2 p){ return max(textureLod(tC,p,0.).rgb,0.); }
vec3 crisp(vec2 p,vec2 e){ vec2 s=p/e, c=floor(s-.5)+.5, f=s-c; vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w=w1+w2;
  vec2 a=(c-1.)*e, b=(c+w2/w)*e, g=(c+2.)*e; vec4 r=vec4(T(vec2(b.x,a.y)),1)*(w.x*w0.y)+vec4(T(vec2(a.x,b.y)),1)*(w0.x*w.y)+vec4(T(b),1)*(w.x*w.y)+vec4(T(vec2(g.x,b.y)),1)*(w3.x*w.y)+vec4(T(vec2(b.x,g.y)),1)*(w.x*w3.y);
  return max(r.rgb/r.a,0.); }
float film(float x){ return clamp((x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081),0.,1.); }
/* tone curve that keeps hue in the highlights, then lets the very brightest light burn towards white */
vec3 grade(vec3 c){ c=max(c-.006,0.); float m=max(c.r,max(c.g,c.b))+1e-5; float t=film(m*1.08/(1.+max(m-.6,0.)*.22)); t*=mix(.62,1.,smoothstep(0.,.42,t)); vec3 h=c/m, a=h*t;
  a=mix(a,vec3(t),smoothstep(.70,1.,t)*(.10+.55*smoothstep(1.2,7.,m)));
  a=mix(a,aces(c),.38); float y=dot(a,vec3(.25,.65,.10)); a=max(mix(vec3(y),a,1.14),0.);
  return max(a*mix(vec3(1.,.955,1.06),vec3(1.02,1.,.965),smoothstep(0.,.35,y)),0.); }
float rnd(vec2 p){ p=fract(p*vec2(.1031,.1030)+fract(uTime*7.31)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.); }
float grain(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rnd(i),rnd(i+vec2(1,0)),f.x),mix(rnd(i+vec2(0,1)),rnd(i+1.),f.x),f.y)+rnd(i+57.)-1.; }
void main(){ vec2 d=uv-.5; float q=dot(d,d); vec2 k=d*q*.004, e=1./vec2(textureSize(tC,0));
  vec3 c0=T(uv), n1=T(uv+vec2(e.x,0)), n2=T(uv-vec2(e.x,0)), n3=T(uv+vec2(0,e.y)), n4=T(uv-vec2(0,e.y));
  vec3 lo=min(c0,min(min(n1,n2),min(n3,n4))), hi=max(c0,max(max(n1,n2),max(n3,n4))), c=crisp(uv,e);
  c+=vec3(T(uv-k).r-c0.r,0,T(uv+k).b-c0.b);
  c=clamp(c+(c-(n1+n2+n3+n4)*.25)*.75,lo*.86,hi*1.10);
  c+=textureLod(tB,uv,0.).rgb*uBloom; if(uFlare>.001) c+=textureLod(tF,uv,0.).rgb*uFlare;
  /* the fall: colour survives the exposure change (trails and the last collapse are in PLUNGE_FS) */
  float lum=0.; for(int y=0;y<3;y++)for(int x=0;x<3;x++) lum+=dot(textureLod(tE,vec2(x,y)*.4+.1,0.).rgb,vec3(.3,.5,.2))/9.;
  float seen=texelFetch(tX,ivec2(0),0).r; c*=mix(clamp(pow(.13/(seen+.02),.20),.80,1.15),min(1.15,.17/(seen+.04)),uAuto);
  if(uFall>.001){ float y=dot(c,vec3(.25,.6,.15)); c=max(mix(vec3(y),c,1.+.8*uFall),0.)*vec3(1.08,.97,1.)*(1.+.5*uFall+1.5*uTide); }
  { float v=1./(1.+q*.95); c*=v*v; } c=pow(grade(c),vec3(1./2.2));
  if(uScope>.001){ /* the same light, through a telescope as wide as the Earth */
    float g=0.,w=0.; for(int i=0;i<64;i++){ float r=sqrt((float(i)+.5)/64.)*2.3,a=float(i)*2.39996; vec2 k=r*uSig*uScope*vec2(cos(a)/uAsp,sin(a));
      float e=exp(-.5*r*r); vec3 s=textureLod(tB,uv+k,0.).rgb; g+=e*dot(s,vec3(.5,.35,.15)); w+=e; }
    g=clamp(g/w/(lum*7.5+.01),0.,1.4); g=g/(1.+.25*g);
    c=mix(c,clamp(vec3(2.*g,2.*g-.5,2.*g-1.),0.,1.),smoothstep(0.,.45,uScope)); }
  { float y=dot(c,vec3(.3,.6,.1)); c+=grain(gl_FragCoord.xy/uGrain)*(.010+.050*sqrt(max(y,0.))*(1.-y)) + (rnd(gl_FragCoord.xy+9.)-.5)/255.; }
  o=vec4(mix(c*uFade,vec3(.93,.97,1.),uFlash),1); }`;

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
void main(){ vec2 q=gl_PointCoord*2.-1.; float m=exp(-dot(q,q)*2.6)*uMass; o=vec4(m,v*m,dot(v,v)*m); }`;

/* Inside the horizon. Two nested zoom blurs of 12 taps make 144 samples per trail, so trails are
   continuous. The last pass folds the whole view into a ring that closes to a point. */
const PLUNGE_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D tC; uniform float uLen,uTwist,uAsp,uSoft,uR,uLast; uniform int uStage;
vec3 S(vec2 p){ return min(max(textureLod(tC,p,0.).rgb,0.),vec3(30.)); }
vec3 soft(vec2 p){ vec2 e=uSoft/vec2(textureSize(tC,0)); return S(p)*.25+(S(p+vec2(e.x,0))+S(p-vec2(e.x,0))+S(p+vec2(0,e.y))+S(p-vec2(0,e.y)))*.125+(S(p+e)+S(p-e)+S(p+vec2(e.x,-e.y))+S(p-vec2(e.x,-e.y)))*.0625; }
void main(){
  vec2 a=vec2(uAsp,1), d=(uv-.5)*a; float r=length(d);
  if(uStage<2){ vec3 z=vec3(0); float w=0.;
    for(int i=0;i<12;i++){ float t=(float(i)+.5)/12., k=exp(-uLen*t), g=uStage==1?pow(1.-t,1.4)+.04:1., h=uTwist*uLen*t, c=cos(h), s=sin(h);
      vec2 q=.5+mat2(c,s,-s,c)*d*k/a, b=step(abs(q-.5),vec2(.5)); g*=b.x*b.y+1e-4; vec3 v=soft(q); z+=g*v*v; w+=g; }
    o=vec4(sqrt(z/w),1); return; }
  /* fold: everything outside, squeezed inside radius uR */
  vec2 dir=d/max(r,1e-4); float x=r/uR, m=min(.5*uAsp/max(abs(dir.x),1e-4),.5/max(abs(dir.y),1e-4))*.985, f=mix(r,m*min(x,1.),smoothstep(1.25,.80,uR));
  vec3 c=S(.5+dir*min(f,m*1.02)/a)*(1.-smoothstep(.93,1.02,x));
  if(uR<1.2){ /* the rim takes its colour from the view in the same direction */
    vec3 e=vec3(0); for(int i=0;i<10;i++){ float t=(float(i)+.5)/10.; e+=S(.5+dir*m*mix(.35,1.,t)/a); } e/=10.;
    e=mix(e,vec3(.62,.78,1.)*dot(e,vec3(.34)),.15); e=e*e*7.+e*1.5+vec3(.035,.045,.07);
    float tk=mix(.0050,.0026,uLast), y=(r-uR)/tk, on=smoothstep(1.2,.62,uR), gain=min(1.6+.5/max(uR,.03),13.);
    c+=e*gain*on*(exp(-y*y)*4.+.22*exp(-abs(y)*.30)+.05*exp(-abs(uR-r)*9.)); }
  float die=1.-smoothstep(.90,.985,uLast);
  o=vec4(c*die,1); }`;
