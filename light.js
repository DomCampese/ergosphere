/* Bend light: a lamp in the hole's equatorial plane fires a fan of photons.
   Kerr light that starts in that plane stays in it, so the whole experiment is two-dimensional: paths are
   integrated here with Hamilton's equations (RK4), drawn into a map of the plane, and the ray tracer then
   looks at that map through curved space. The beams you see are therefore lensed a second time, on the way to you. */
const BEAM_VS = HEAD + `
in vec4 a0,a1; uniform float uHalf,uWide; uniform vec2 uLamp; out vec4 v; out vec2 k;
void main(){ int i=gl_VertexID; float s=(i==1||i==2||i==4)?1.:0., q=(i==2||i==4||i==5)?1.:-1.;
  vec2 d=a1.xy-a0.xy; float L=length(d); d=L>1e-5?d/L:vec2(1,0);
  float kind=floor(a1.w/64.), w=uWide*(kind==2.?1.35:kind==3.?.55:kind==4.?3.4:1.);
  vec2 p=mix(a0.xy,a1.xy,s)+vec2(-d.y,d.x)*q*w+d*(s*2.-1.)*(kind==4.?w:.012);
  v=vec4(q,mix(a0.z,a1.z,s),kind,a1.w-kind*64.); k=vec2(length(p-uLamp),s*2.-1.);
  gl_Position=(a0.w<0.||a1.w<0.)?vec4(9,9,9,1):vec4(p/uHalf,0,1); }`;
const BEAM_FS = HEAD + `
in vec4 v; in vec2 k; out vec4 o; uniform float uT,uCalm,uGain;
void main(){ float q=v.x*v.x, kind=v.z, turns=v.w;
  if(kind==4.){ float r2=q+k.y*k.y; o=vec4(vec3(1.,.93,.8)*(exp(-r2*22.)*5.+exp(-r2*4.5)*.5)*step(r2,1.),0); return; }
  if(kind==3.){ o=vec4(vec3(1.,.62,.25)*exp(-q*5.)*.34*step(.45,fract(v.y)),0); return; }
  float line=exp(-q*60.)+.16*exp(-q*7.)-.0002, on=smoothstep(0.,.8,uT-v.y);
  float ph=fract((v.y-uT)/5.5+.5)-.5, pulse=uCalm>.5?.45:exp(-ph*ph*(ph>0.?1500.:70.))*1.9;   // sharp leading edge, soft tail
  vec3 c=kind==1.?vec3(1.,.17,.045):kind==2.?vec3(1.,.70,.24)*1.7:mix(mix(vec3(.05,.24,1.),vec3(.16,.58,1.),smoothstep(.40,.55,turns)),vec3(1.,.80,.42),smoothstep(.56,1.1,turns));
  o=vec4(c*line*on*(.34+pulse)*uGain*min(1.,k.x/7.+.12),0); }`;

function makeLight(E){
  const {gl,S,$,cv}=E, clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), HALF=24, MAX=60000, rec=new Float32Array(MAX*4);
  let P=null, map=null, buf=null, va=null, n=0, dirty=true, keep=null, drag=0, age=0, touched=false, pinch=0, readT=0;
  const pts=new Map(), stat={out:0,cap:0,turns:0};
  const L={on:false, th:0, R:17, aim:[0,0], want:[0,0], wide:.26, stat, start, stop, step, draw, tex:()=>map&&map.t};

  /* one photon, launched from (x,z) along (dx,dz); returns its fate and, if asked, stores the path */
  const D=[0,0,0,0,0];
  function geo(x,z,p,q,pt,a){ const r2=Math.max(x*x+z*z-a*a,1e-3), r=Math.sqrt(r2), w=1/(r2+a*a), f=2/r, l=(r*x+a*z)*w, m=(r*z-a*x)*w;
    const K=l*p+m*q-pt, gx=x/r, gz=z/r, s=w*(x*p+z*q)-2*r*w*(l*p+m*q), g=-f/r*.5*K*K, h=f*K;
    D[0]=p-h*l; D[1]=q-h*m; D[2]=g*gx+h*(w*(r*p-a*q)+gx*s); D[3]=g*gz+h*(w*(a*p+r*q)+gz*s); D[4]=h-pt; return r; }
  function fly(ang,store,kind){
    const a=E.A(), rh=1+Math.sqrt(1-a*a); let x=L.R*Math.cos(L.th), z=L.R*Math.sin(L.th), t=0, sw=0, fate=0;
    const dx=Math.cos(ang), dz=Math.sin(ang), r0=Math.sqrt(x*x+z*z-a*a), w=1/(r0*r0+a*a), f=2/r0, l=(r0*x+a*z)*w, m=(r0*z-a*x)*w, u=l*dx+m*dz;
    const dt=(f*u+Math.sqrt(f*f*u*u+(1-f)*(1+f*u*u)))/(1-f), c=f*(u+dt); let p=dx+c*l, q=dz+c*m; const pt=c-dt, from=n;
    if (store) put(x,z,0,0);
    for (let i=0;i<1400;i++){
      const r=geo(x,z,p,q,pt,a); if (r<rh*.96){ fate=1; break; } if (Math.max(Math.abs(x),Math.abs(z))>HALF+1) break;
      const h=Math.min(.065*r,.9)/Math.hypot(D[0],D[1]), k1=D.slice();
      geo(x+h/2*k1[0],z+h/2*k1[1],p+h/2*k1[2],q+h/2*k1[3],pt,a); const k2=D.slice();
      geo(x+h/2*k2[0],z+h/2*k2[1],p+h/2*k2[2],q+h/2*k2[3],pt,a); const k3=D.slice();
      geo(x+h*k3[0],z+h*k3[1],p+h*k3[2],q+h*k3[3],pt,a);
      const s=j=>h/6*(k1[j]+2*k2[j]+2*k3[j]+D[j]), X=x+s(0), Z=z+s(1); p+=s(2); q+=s(3); t+=s(4);
      sw+=Math.atan2(x*Z-z*X,x*X+z*Z); x=X; z=Z; if (store) put(x,z,t,0);
    }
    const turns=Math.min(Math.abs(sw)/(2*Math.PI),60);
    if (store){ const c=(kind===undefined?fate:kind)*64+turns; for (let i=from;i<n;i++) rec[i*4+3]=c; cut(); }
    return {fate,turns,b:(x*q-z*p)/-pt}; }
  const put=(x,z,t,w)=>{ if (n>=MAX) return; const i=4*n++; rec[i]=x; rec[i+1]=z; rec[i+2]=t; rec[i+3]=w; }, cut=()=>put(0,0,0,-1);
  const ring=(r,k)=>{ const a=E.A(), R=Math.sqrt(r*r+a*a); for (let i=0;i<=144;i++) put(R*Math.cos(i/72*Math.PI),R*Math.sin(i/72*Math.PI),i/3+.01,k*64); cut(); };

  function solve(){
    n=0; const a=E.A(), x=L.R*Math.cos(L.th), z=L.R*Math.sin(L.th), mid=Math.atan2(L.aim[1]-z,L.aim[0]-x), N=E.coarse?45:61, g=i=>mid+L.wide*(2*i/(N-1)-1);
    // the two circular light orbits: with the spin, and against it
    ring(2*(1+Math.cos(2/3*Math.acos(-a))),3); if (a>.02) ring(2*(1+Math.cos(2/3*Math.acos(a))),3);
    let was=null; stat.out=stat.cap=0; stat.turns=0; stat.edge=[];
    for (let i=0;i<N;i++){ const f=fly(g(i),true); f.fate?stat.cap++:stat.out++; stat.turns=Math.max(stat.turns,f.turns);
      if (was&&was.fate!==f.fate){ // the knife edge between falling in and getting away: home in on it
        let lo=g(i-1), hi=g(i); for (let k=0;k<34;k++){ const m=(lo+hi)/2; if (fly(m,false).fate===was.fate) lo=m; else hi=m; }
        for (const m of [lo,hi]){ const c=fly(m,true,2); stat.turns=Math.max(stat.turns,c.turns); stat.edge.push(c.b); } }
      was=f; }
    put(x-.01,z,0,256); put(x+.01,z,0,256); cut(); dirty=true; }

  function ready(){ if (P) return; P=E.prog(BEAM_VS,BEAM_FS); }
  function make(){ const N=E.coarse?1536:2048; map=E.tex(N,N); buf=gl.createBuffer(); va=gl.createVertexArray(); gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER,buf); gl.bufferData(gl.ARRAY_BUFFER,MAX*16,gl.DYNAMIC_DRAW);
    P.use(); [['a0',0],['a1',16]].forEach(([k,o])=>{ const i=gl.getAttribLocation(P.p,k); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,4,gl.FLOAT,false,16,o); gl.vertexAttribDivisor(i,1); }); gl.bindVertexArray(null); }
  function draw(){ if (!L.on) return; if (!map) make();
    if (dirty){ gl.bindBuffer(gl.ARRAY_BUFFER,buf); gl.bufferSubData(gl.ARRAY_BUFFER,0,rec,0,n*4); gl.bindBuffer(gl.ARRAY_BUFFER,null); dirty=false; }
    E.to(map); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE);
    P.use().set({uHalf:HALF,uWide:E.coarse?.30:.26,uLamp:[L.R*Math.cos(L.th),L.R*Math.sin(L.th)],uT:E.calm?1e3:age*7.5,uCalm:E.calm?1:0,uGain:1.5});
    gl.bindVertexArray(va); gl.drawArraysInstanced(gl.TRIANGLES,0,6,Math.max(0,n-1)); gl.bindVertexArray(null); gl.disable(gl.BLEND); }

  function start(){ if (L.on||!E.ok()) return; ready(); E.clear(); keep={az:S.az,el:S.el,dist:S.dist}; const tall=cv.width<cv.height;
    S.el=tall?.98:.92; S.dist=S.tDist=tall?31:29; S.vAz=S.vEl=S.rise=0; S.intro=99; S.fade=0; L.on=true; age=0; touched=false; drag=0; pts.clear();
    // lamp on the left of a wide screen, at the top of a tall one
    L.R=tall?16.5:18.5; L.th=S.az+(tall?Math.PI-.30:Math.PI/2+.12); L.wide=tall?.24:.25; $('lWide').value=L.wide; $('lSpin').value=E.A(); offset(4); L.aim=L.want.slice(); solve();
    document.body.classList.add('light'); E.say('Drag to aim the light.',3600); }
  function stop(quiet){ if (!L.on) return; L.on=false; document.body.classList.remove('light'); S.az=keep.az; S.el=keep.el; S.dist=S.tDist=keep.dist; if (!quiet) S.fade=0; E.done(); }
  /* aim at a point beside the hole, b to one side */
  function offset(b){ L.want=[-b*Math.sin(L.th),b*Math.cos(L.th)]; }
  let b0=4;
  function step(dt){ if (!L.on) return; if (E.taken()) return stop(true); age+=dt;
    if (!touched&&!E.calm&&age>2.5) offset(b0=4+5*Math.sin((age-2.5)*.42)*(age<6?(age-2.5)/3.5:1)); // sweeps by itself until you take over
    const k=1-Math.exp(-dt*11), a=E.A(), old=L.aim.slice(); L.aim=L.aim.map((c,i)=>c+(L.want[i]-c)*k);
    if (Math.hypot(L.aim[0]-old[0],L.aim[1]-old[1])>1e-4||step.a!==a||step.w!==L.wide||step.t!==L.th){ step.a=a; step.w=L.wide; step.t=L.th; solve(); }
    if (age-readT>.1||age<readT){ readT=age; $('lOut').textContent=stat.out; $('lCap').textContent=stat.cap; $('lTurn').textContent=stat.turns.toFixed(1); $('lSp').textContent=Math.round(a*100)+'%'; } }

  /* pointer: follow the clicked pixel's own light ray back to the plane, so aiming works through the lensing too */
  function pick(e){ const q=E.pick(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2); return q&&Math.hypot(...q)<60?q:null; }
  function follow(e){ const q=pick(e); if (!q) return; touched=true; if (drag===2){ const t=Math.atan2(q[1],q[0]), d=t-L.th, off=Math.cos(L.th)*L.want[1]-Math.sin(L.th)*L.want[0]; L.th=t; offset(off); } else { L.want=q; const d=Math.hypot(q[0]-L.R*Math.cos(L.th),q[1]-L.R*Math.sin(L.th)); if (d<2) L.want=L.aim.slice(); } }
  const mine=e=>L.on&&e.target===cv, eat=e=>{ e.stopPropagation(); };
  addEventListener('pointerdown',e=>{ if (!mine(e)) return; eat(e); E.sheets(); cv.focus({preventScroll:true}); cv.setPointerCapture(e.pointerId); pts.set(e.pointerId,[e.clientX,e.clientY]); pinch=0; if (pts.size>1) return;
    const q=pick(e); drag=q&&Math.hypot(q[0]-L.R*Math.cos(L.th),q[1]-L.R*Math.sin(L.th))<2.6?2:1; follow(e); },true);
  addEventListener('pointermove',e=>{ if (!mine(e)) return; eat(e); const p=pts.get(e.pointerId); if (!p) return; p[0]=e.clientX; p[1]=e.clientY;
    if (pts.size===1) follow(e); else { const [a,b]=[...pts.values()], d=Math.hypot(a[0]-b[0],a[1]-b[1]); if (pinch) widen(L.wide*d/pinch); pinch=d; } },true);
  for (const k of ['pointerup','pointercancel']) addEventListener(k,e=>{ pts.delete(e.pointerId); pinch=0; },true);
  const widen=w=>{ L.wide=clamp(w,.01,.6); $('lWide').value=L.wide; };
  addEventListener('wheel',e=>{ if (!mine(e)) return; eat(e); e.preventDefault(); widen(L.wide*Math.exp(-e.deltaY*.001)); },{capture:true,passive:false});
  addEventListener('keydown',e=>{ if (!L.on) return; if (e.key==='Escape'){ eat(e); return stop(); } if (e.target!==cv) return;
    const k={ArrowLeft:-.4,ArrowRight:.4}[e.key]; if (k){ eat(e); e.preventDefault(); if (!touched){ touched=true; } else b0=Math.cos(L.th)*L.want[1]-Math.sin(L.th)*L.want[0]; offset(b0=clamp(b0-k,-14,14)); }
    if (e.key==='ArrowUp'||e.key==='ArrowDown'){ eat(e); e.preventDefault(); widen(L.wide*(e.key==='ArrowUp'?1.12:.89)); } },true);
  addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('.act,#tour'); if (L.on&&b&&b.id!=='light') stop(true); },true); // any other scene closes this one first
  $('light').onclick=()=>L.on?stop():start(); $('lOff').onclick=()=>stop();
  $('lWide').oninput=e=>{ L.wide=+e.target.value; }; $('lSpin').oninput=e=>E.spin(+e.target.value);
  return L;
}
