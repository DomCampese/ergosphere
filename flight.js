/* Ergosphere: flight. You are a test particle with an engine. The ship follows a timelike geodesic of the
   Kerr metric; thrust adds a true four-acceleration in the ship's own frame, and nothing else touches it.
   main.js hands over what it needs and calls step(), camera() and draw(). */
function makeFlight(api){
const {$, S, cv, calm, coarse, metric, frame, horizon, isco, say, spin} = api;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], len=v=>Math.sqrt(dot(v,v)), unit=v=>{ const l=len(v)||1; return [v[0]/l,v[1]/l,v[2]/l]; };
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], add=(a,b,s)=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]], ease=t=>t*t*(3-2*t);
const turn=(v,k,t)=>{ const c=Math.cos(t), s=Math.sin(t), d=dot(k,v)*(1-c), w=cross(k,v); return [v[0]*c+w[0]*s+k[0]*d,v[1]*c+w[1]*s+k[1]*d,v[2]*c+w[2]*s+k[2]*d]; };
const RATE=5.5, PUSH=.026, BOOST=.085, SEC=49.25, G=6.2e5; // time in M per second, thrust in 1/M; seconds per M and g per (1/M) for 10 million Suns
let F=null, look=[0,0], keys=new Set(), stick=[0,0], pts=new Map(), hold=false, tilt=false, tiltRate=null, path=null, pathT=0, seenT=0, noise=null, wide=0;

/* ---------- physics ---------- */
/* Hamilton's equations, the same algebra as the shader: q = [x,y,z,px,py,pz], returns d/dtau */
function rhs(q,pt,o){
  const a=spin(), a2=a*a, x=q[0],y=q[1],z=q[2],px=q[3],py=q[4],pz=q[5], y2=y*y, b=x*x+y2+z*z-a2, r2=Math.max(.5*(b+Math.sqrt(b*b+4*a2*y2)),1e-4), r=Math.sqrt(r2);
  const iS=1/(r2*r2+a2*y2), k=1/(r2+a2), f=2*r2*r*iS, lx=(r*x+a*z)*k, ly=y/r, lz=(r*z-a*x)*k, L=lx*px+ly*py+lz*pz-pt;
  const gx=r*iS*r2*x, gy=r*iS*(r2*y+a2*y), gz=r*iS*r2*z, s=k*(x*px+z*pz)-2*r*k*(lx*px+lz*pz)-y*py/r2, u=f*4*r2*r, A=.5*L*L*iS, B=f*L, C=6*r2-u;
  o[0]=px-B*lx; o[1]=py-B*ly; o[2]=pz-B*lz;
  o[3]=A*C*gx+B*(k*(r*px-a*pz)+gx*s); o[4]=A*(C*gy-f*2*a2*y)+B*(py/r+gy*s); o[5]=A*C*gz+B*(k*(a*px+r*pz)+gz*s);
  o[6]=B-pt; return o; }
const K=[0,1,2,3].map(()=>new Float64Array(7)), tmp=new Float64Array(6);
function rk4(q,pt,h){ rhs(q,pt,K[0]); for (let s=1;s<4;s++){ const w=s<3?.5*h:h; for (let i=0;i<6;i++) tmp[i]=q[i]+w*K[s-1][i]; rhs(tmp,pt,K[s]); }
  for (let i=0;i<6;i++) q[i]+=h/6*(K[0][i]+2*K[1][i]+2*K[2][i]+K[3][i]); return h/6*(K[0][6]+2*K[1][6]+2*K[2][6]+K[3][6]); }
/* energy from the mass shell g^{uv} p_u p_v = -1 */
function shell(x,p){ const {f,l}=metric(x), k=dot(l,p); return (f*k-Math.sqrt(Math.max(f*f*k*k+(1+f)*(dot(p,p)+1-f*k*k),0)))/(1+f); }
const raise=(x,p,pt)=>{ const {f,l}=metric(x), L=dot(l,p)-pt; return [p[0]-f*L*l[0],p[1]-f*L*l[1],p[2]-f*L*l[2],f*L-pt]; };
/* covariant momentum of something moving with coordinate velocity v; null if that would beat light */
function launch(x,v){ const {f,l}=metric(x), b=1+dot(l,v), n=1-dot(v,v)-f*b*b; if (n<.01) return null; const g=1/Math.sqrt(n); return v.map((c,i)=>g*(c+f*b*l[i])); }
/* a local observer who does not orbit or fall (zero angular momentum): speed and clocks are read against it */
function local(x){ const a=spin(), {r}=metric(x), r2=r*r, D=r2-2*r+a*a, k=-2*r/D*r/(r2*r2+a*a*x[1]*x[1]), c=[k*r2*x[0],k*(r2+a*a)*x[1],k*r2*x[2]], u=raise(x,c,1), n=dot(u,c)+u[3]; return {c,N:1/Math.sqrt(Math.max(-n,1e-9))}; }
/* velocity of a circular orbit through x, in the direction the ship already goes round */
function circular(x,vt){ const {r}=metric(x), rad=unit(x), t=unit(add(vt,rad,-dot(vt,rad))), incl=-cross(x,t)[1]/len(x); return t.map(c=>c*len(x)/(Math.pow(r,1.5)+spin()*incl)); }

/* ---------- start, stop ---------- */
function start(x){
  const d=clamp(len(x),17,26), h=unit(x); if (Math.abs(h[1])<.12) h[1]=h[1]<0?-.12:.12; x=unit(h).map(c=>c*d);
  const side=unit([-x[2],0,x[0]]), v=circular(x,side), p=launch(x,v), hole=unit(x.map(c=>-c));
  const f=unit(add(hole,side,.42)), r=unit(cross(f,[0,1,0]));
  F={q:Float64Array.from([...x,...p]),pt:0,R:r,U:cross(r,f),F:f,tau:0,far:0,acc:0,r:d,stage:0,speed:0,rate:1,dir:[0,0,1]}; F.pt=shell(x,p);
  look=[0,0]; keys.clear(); stick=[0,0]; pts.clear(); setHold(false); path=null; pathT=0; seenT=0; wide=0; $('flyUI').hidden=false; document.body.classList.add('flying'); cv.focus({preventScroll:true});
  say(coarse?'You have a ship. Drag to steer, left thumb for thrust.':'You have a ship. W A S D to thrust, drag to steer.',6000);
}
function stop(){ F=null; keys.clear(); setTilt(false); setHold(false); $('flyUI').hidden=true; document.body.classList.remove('flying'); hum(0); }
const pos=()=>[F.q[0],F.q[1],F.q[2]];
function setHold(v){ hold=v&&F?{r:F.r}:false; $('flyOrb').setAttribute('aria-pressed',!!hold); }

/* ---------- one frame ---------- */
function step(dt){
  const f=F, K1=k=>keys.has(k)?1:0; if (!f) return;
  /* steering */
  const ky=(K1('arrowleft')-K1('arrowright'))*1.1*dt, kp=(K1('arrowup')-K1('arrowdown'))*.9*dt, kr=(K1('e')-K1('q'))*1.3*dt, ez=1-Math.exp(-dt*14);
  let yaw=look[0]*ez+ky, pit=look[1]*ez+kp, rol=kr; look[0]*=1-ez; look[1]*=1-ez;
  if (tiltRate){ pit+=tiltRate[0]*dt; yaw+=tiltRate[1]*dt; rol-=tiltRate[2]*dt; }
  const spinBy=(k,t)=>{ if (t){ f.F=turn(f.F,k,t); f.U=turn(f.U,k,t); } }; spinBy(f.U,yaw); spinBy(f.R=unit(cross(f.F,f.U)),pit);
  if (!kr&&!tilt){ const flat=Math.hypot(f.F[0],f.F[2]); rol=Math.asin(clamp(f.R[1]/Math.max(flat,.05),-1,1))*(1-Math.exp(-dt*1.1*flat*flat)); } // level out with the disk
  spinBy(f.F,rol); f.F=unit(f.F); f.R=unit(cross(f.F,f.U)); f.U=cross(f.R,f.F);
  /* engine */
  const boost=K1('shift')||Math.hypot(...stick)>.93, max=boost?BOOST:PUSH, th=[K1('d')-K1('a')+stick[0],K1('r')-K1('c'),K1('w')-K1('s')+stick[1]], m=len(th); let want=m>1e-3?th.map(c=>c/Math.max(m,1)*max):[0,0,0];
  if (m>1e-3&&hold) setHold(false);
  let T=RATE*dt; const n=Math.max(1,Math.ceil(T/(.035*Math.max(f.r,1.2)))), x0=pos(); let used=0;
  for (let i=0;i<n;i++){
    const x=pos(), u=raise(x,[f.q[3],f.q[4],f.q[5]],f.pt), h=T/n/Math.max(u[3],.2), e=frame(x,u,f.R,f.U,f.F); let a=want;
    if (hold){ const v=circular(x,u.map(c=>c/u[3])), rr=unit(x), g=clamp((hold.r-f.r)*.045,-.08,.08), p=launch(x,add(v,rr,g));
      if (!p||f.r<horizon(spin())*1.25){ setHold(false); say('Too close. No orbit can hold here.',2600); }
      else { const w=raise(x,p,shell(x,p)); a=[1,2,3].map(j=>(w[0]*e[j][0]+w[1]*e[j][1]+w[2]*e[j][2]+w[3]*e[j][3])*.22); const l=len(a); if (l>BOOST) a=a.map(c=>c*BOOST/l); } }
    used=Math.max(used,len(a));
    if (len(a)>0) for (let j=0;j<3;j++) f.q[3+j]+=h*(a[0]*e[1][j]+a[1]*e[2][j]+a[2]*e[3][j]);
    f.pt=shell(x,[f.q[3],f.q[4],f.q[5]]); const L=local(x); f.rate=L.c[0]*u[0]+L.c[1]*u[1]+L.c[2]*u[2]+u[3];
    rk4(f.q,f.pt,h); f.tau+=h; f.far+=h*Math.min(f.rate,60); f.r=metric(pos()).r; if (f.r<horizon(spin())*1.012) break; }
  f.acc=used; const x=pos();
  /* the view goes round with you, so the hole keeps its place in the window */
  { const a=unit(x0), b=unit(x), k=cross(a,b), s=len(k); if (s>1e-9){ const t=Math.asin(Math.min(s,1)), w=k.map(c=>c/s); f.F=turn(f.F,w,t); f.U=turn(f.U,w,t); f.R=unit(cross(f.F,f.U)); } }
  if (!calm) wide+=((used>PUSH*1.05?1:0)-wide)*(1-Math.exp(-dt*3));
  S.dist=S.tDist=f.r; S.az=Math.atan2(x[2],x[0]); S.el=clamp(Math.asin(clamp(x[1]/len(x),-1,1)),-1.45,1.45); S.vAz=S.vEl=0;
  hum(used/BOOST);
  if (!f.q.every(isFinite)){ api.leave(); return; }
  if (f.r<horizon(spin())*1.014){ const s={x,p:[f.q[3],f.q[4],f.q[5]],pt:f.pt,F:f.F,tau:f.tau}; stop(); api.swallow(s); return; }
  if (f.stage===0&&f.r<6){ f.stage=1; say('Skimming. Your clock is running slow.',3600); }
  if (f.r>95){ api.leave(); say('You got away. Few things do.',4500); return; }
  pathT-=dt; if (pathT<=0){ pathT=.16; predict(); }
}
/* where you go if you cut the engine now */
function predict(){
  const q=Float64Array.from(F.q), rh=horizon(spin()), x=pos(), v=raise(x,[q[3],q[4],q[5]],F.pt), e1=unit(x), nrm=unit(cross(e1,v)), e2=cross(nrm,e1), out=[]; let end='', lo=F.r, hi=F.r, ang=0, last=0, sgn=dot(e2,F.R)<0?-1:1;
  for (let i=0;i<420;i++){ const X=[q[0],q[1],q[2]], r=metric(X).r; out.push([sgn*dot(X,e2),-dot(X,e1)]); lo=Math.min(lo,r); hi=Math.max(hi,r); if (r<rh*1.02){ end='in'; break; } if (r>110){ end='out'; break; }
    const t=Math.atan2(dot(X,e2),dot(X,e1)); let d=t-last; if (d>Math.PI) d-=2*Math.PI; if (d<-Math.PI) d+=2*Math.PI; ang+=d; last=t; if (ang>2*Math.PI*1.02) break; rk4(q,F.pt,.045*Math.pow(r,1.5)); }
  path={pts:out,end:end||(F.pt<-1&&hi>70?'out':''),lo,hi};
}

/* ---------- view ---------- */
function camera(asp,tall){
  const x=pos(), u=raise(x,[F.q[3],F.q[4],F.q[5]],F.pt), e=frame(x,u,F.R,F.U,F.F); let ty=asp>1?.5:.5+.22*tall;
  ty+=((asp>1?1.2:1.75)-ty)*ease(clamp((3.4-F.r)/2.1,0,1)); ty*=1+.10*wide;
  const L=local(x), c=e.slice(1).map(v=>{ const w=raise(x,v,v[3]); return -L.N*(L.c[0]*w[0]+L.c[1]*w[1]+L.c[2]*w[2]+w[3]); }), g=Math.max(1,L.N*(L.c[0]*u[0]+L.c[1]*u[1]+L.c[2]*u[2]+u[3]));
  F.dir=c.map(v=>-v); F.speed=Math.sqrt(1-1/(g*g)); F.tan=[ty*asp,ty];
  return {x,e,tan:[ty*asp,ty],ty,r:F.r};
}
const span=s=>s<90?Math.round(s)+' s':s<5400?(s/60).toFixed(1)+' min':(s/3600).toFixed(1)+' h';
function draw(now){
  if (!F||!F.tan) return; const c=$('flyHud'), dpr=Math.min(devicePixelRatio||1,2), w=innerWidth, h=innerHeight; if (c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){ c.width=Math.round(w*dpr); c.height=Math.round(h*dpr); }
  const g=c.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,w,h); g.lineCap='round'; g.shadowColor='#000'; g.shadowBlur=4;
  const mark=(d,back)=>{ if (d[2]<.05) return; const X=w/2*(1+d[0]/d[2]/F.tan[0]), Y=h/2*(1-d[1]/d[2]/F.tan[1]); if (X<12||X>w-12||Y<12||Y>h-12) return; g.beginPath(); g.arc(X,Y,9,0,7); g.stroke(); g.beginPath();
    if (back) for (const s of [-1,1]){ g.moveTo(X-6*s,Y-6); g.lineTo(X+6*s,Y+6); } else { g.moveTo(X-18,Y); g.lineTo(X-9,Y); g.moveTo(X+9,Y); g.lineTo(X+18,Y); g.moveTo(X,Y-9); g.lineTo(X,Y-16); } g.stroke(); };
  g.lineWidth=1.8; g.strokeStyle='#ffb566'; mark(F.dir); g.strokeStyle='rgba(255,226,196,.55)'; mark(F.dir.map(v=>-v),true);
  g.strokeStyle='rgba(246,239,230,.7)'; g.beginPath(); g.moveTo(w/2-7,h/2); g.lineTo(w/2+7,h/2); g.moveTo(w/2,h/2-7); g.lineTo(w/2,h/2+7); g.stroke();
  /* the map: your orbital plane, hole at the centre, ship at the bottom */
  if (path){ const R=w<760?58:84, mx=w<760?w-R-20:w-R-36, my=w<760?R+84:R+96, top=clamp(Math.max(path.hi,F.r*1.15,12),12,60), k=(R-4)/top, rh=horizon(spin());
    g.save(); g.beginPath(); g.arc(mx,my,R,0,7); g.fillStyle='rgba(6,5,5,.55)'; g.shadowBlur=0; g.fill(); g.strokeStyle='rgba(255,226,196,.22)'; g.lineWidth=1; g.stroke(); g.clip();
    if (S.rout>1){ g.beginPath(); g.arc(mx,my,S.rout*k,0,2*Math.PI); g.moveTo(mx+isco(spin())*k,my); g.arc(mx,my,isco(spin())*k,0,2*Math.PI,true); g.fillStyle='rgba(255,140,50,.16)'; g.fill(); }
    g.beginPath(); g.arc(mx,my,Math.max(rh*k,2.5),0,7); g.fillStyle='#000'; g.fill(); g.strokeStyle='rgba(255,226,196,.8)'; g.stroke();
    g.strokeStyle=path.end==='in'?'#ff6a55':'#ffb566'; g.lineWidth=1.8; g.beginPath(); path.pts.forEach((p,i)=>i?g.lineTo(mx+p[0]*k,my-p[1]*k):g.moveTo(mx+p[0]*k,my-p[1]*k)); g.stroke();
    g.beginPath(); g.arc(mx,my+F.r*k,3.4,0,7); g.fillStyle='#fff'; g.fill(); g.restore(); }
  if (now-seenT<.12&&now>=seenT) return; seenT=now; const put=(i,t)=>{ if ($(i).textContent!==t) $(i).textContent=t; };
  put('fSp',(F.speed*100).toFixed(F.speed>.995?2:0)+'% of light'); put('fD',F.r.toFixed(F.r<10?2:1)+' M'); put('fY',span(F.tau*SEC)); put('fF',span(F.far*SEC)); put('fR','×'+Math.min(F.rate,99).toFixed(2));
  const gs=F.acc*G; put('fG',gs<50?'Weightless':gs>=1e3?Math.round(gs/1e3)+',000 g':Math.round(gs)+' g');
  if (path) put('fP',path.end==='in'?'This path ends in the hole':path.end==='out'?'This path escapes':'Closest '+path.lo.toFixed(1)+' M, farthest '+path.hi.toFixed(1)+' M'); $('fP').classList.toggle('bad',!!path&&path.end==='in');
}

/* ---------- controls ---------- */
/* While flying, these run before the main page's own handlers and keep the events to themselves. */
const own=e=>{ e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
const on=(n,f)=>addEventListener(n,e=>{ if (F) f(e); },{capture:true,passive:false});
on('keydown',e=>{ if (e.metaKey||e.ctrlKey||e.altKey) return; const k=e.key.toLowerCase(), b=e.target.tagName==='BUTTON';
  if (k==='escape'){ own(e); return api.leave(); } if (k==='tab'||(b&&(k===' '||k==='enter'))) return; own(e); if (k===' '){ if (!e.repeat) setHold(!hold); return; } keys.add(k); });
addEventListener('keyup',e=>{ keys.delete(e.key.toLowerCase()); },true); addEventListener('blur',()=>keys.clear());
on('pointerdown',e=>{ if (e.target!==cv) return; own(e); cv.focus({preventScroll:true}); cv.setPointerCapture(e.pointerId); pts.set(e.pointerId,[e.clientX,e.clientY]); });
on('pointermove',e=>{ const p=pts.get(e.pointerId); if (!p) return; own(e); const k=2.3/Math.min(innerWidth,innerHeight); look[0]-=(e.clientX-p[0])*k; look[1]-=(e.clientY-p[1])*k; p[0]=e.clientX; p[1]=e.clientY; });
for (const n of ['pointerup','pointercancel']) addEventListener(n,e=>pts.delete(e.pointerId),true);
on('wheel',e=>{ if (e.target===cv) own(e); });
const st=$('flyStick'), nub=st.firstElementChild; let sid=null;
const push=e=>{ const b=st.getBoundingClientRect(), r=b.width/2; let x=(e.clientX-b.left-r)/(r*.72), y=-(e.clientY-b.top-r)/(r*.72); const l=Math.hypot(x,y); if (l>1){ x/=l; y/=l; } stick=l<.12?[0,0]:[x,y]; nub.style.transform=`translate(${x*r*.62}px,${-y*r*.62}px)`; st.classList.toggle('hot',l>.93); };
const idle=()=>{ sid=null; stick=[0,0]; nub.style.transform=''; st.classList.remove('hot'); };
st.addEventListener('pointerdown',e=>{ e.preventDefault(); sid=e.pointerId; st.setPointerCapture(sid); push(e); }); st.addEventListener('pointermove',e=>{ if (e.pointerId===sid) push(e); });
for (const n of ['pointerup','pointercancel','lostpointercapture']) st.addEventListener(n,idle);
/* tilt: the phone's own turning, one to one. Permission is asked only when the button is tapped. */
function motion(e){ const r=e.rotationRate; if (!r||!F) return; const k=Math.PI/180, a=((screen.orientation&&screen.orientation.angle)||0)*k, c=Math.cos(a), s=Math.sin(a), x=(r.beta||0)*k, y=(r.gamma||0)*k; tiltRate=[x*c+y*s,y*c-x*s,(r.alpha||0)*k]; }
function setTilt(v){ if (v===tilt) return; tilt=v; tiltRate=null; $('flyTilt').setAttribute('aria-pressed',v); (v?addEventListener:removeEventListener)('devicemotion',motion); }
$('flyTilt').onclick=async()=>{ if (tilt) return setTilt(false); try { const D=window.DeviceMotionEvent; if (!D) throw 0; if (D.requestPermission&&await D.requestPermission()!=='granted') throw 0; if (!F) return; setTilt(true); setTimeout(()=>{ if (tilt&&!tiltRate){ setTilt(false); say('This device has no motion sensor to steer with.',3000); } },1200); } catch(e){ say('Tilt steering is not available. Drag to steer instead.',3000); } };
if (!coarse||!window.DeviceMotionEvent) $('flyTilt').hidden=true;
$('flyOrb').onclick=()=>setHold(!hold); $('flyOut').onclick=()=>api.leave();
/* engine note, only when sound is on */
function hum(v){ const ac=api.audio(); if (!ac){ if (noise) noise.g.gain.value=0; return; } if (!noise){ if (!v) return; const b=ac.createBuffer(1,ac.sampleRate*2,ac.sampleRate), d=b.getChannelData(0); for (let i=0;i<d.length;i++) d[i]=Math.random()*2-1; const s=ac.createBufferSource(), l=ac.createBiquadFilter(), g=ac.createGain(); s.buffer=b; s.loop=true; l.type='lowpass'; l.frequency.value=110; g.gain.value=0; s.connect(l).connect(g).connect(ac.destination); s.start(); noise={g,l}; }
  const q=Math.sqrt(clamp(v,0,1)); noise.g.gain.setTargetAtTime(.20*q,ac.currentTime,.12); noise.l.frequency.setTargetAtTime(110+230*q,ac.currentTime,.2); }
return {start,stop,step,camera,draw,get on(){ return !!F; },get ship(){ return F; },get path(){ return path; },keys,setHold,rhs,shell,launch,circular,rk4,get hold(){ return hold; }};
}
