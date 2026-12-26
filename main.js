/* Ergosphere: engine. Sets up WebGL2, builds the observer's local frame, runs the show. */
(() => {
const $ = id => document.getElementById(id), cv = $('c'), TAU = Math.PI*2;
const clamp = (x,a,b) => Math.min(b,Math.max(a,x)), mix = (a,b,t) => a+(b-a)*t, ease = t => t*t*(3-2*t);
const fail = m => { $('lt').textContent = m; $('lb').parentNode.style.display = 'none'; };
const gl = cv.getContext('webgl2',{antialias:false,alpha:false,depth:false,powerPreference:'high-performance'});
if (!gl) return fail('This needs WebGL2, which this browser has turned off or does not support.');
if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
  return fail('This graphics chip cannot draw in high dynamic range, which the simulation needs.');
cv.addEventListener('webglcontextlost', () => { $('load').classList.remove('off'); fail('The graphics chip reset. Reload to continue.'); });
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const coarse = matchMedia('(pointer:coarse)').matches;

/* ---------- GL plumbing ---------- */
const par = gl.getExtension('KHR_parallel_shader_compile');
function sh(type, src){ const s = gl.createShader(type); gl.shaderSource(s,src); gl.compileShader(s); return s; }
function prog(vs, fs, tf){
  const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER,vs), b = sh(gl.FRAGMENT_SHADER,fs);
  gl.attachShader(p,a); gl.attachShader(p,b); gl.bindAttribLocation(p,0,'aS');
  if (tf) gl.transformFeedbackVaryings(p,[tf],gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(p);
  return {p, a, b, u:null, done(){ return !par || gl.getProgramParameter(p,par.COMPLETION_STATUS_KHR); },
    use(){ if (!this.u){ if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(a)||gl.getShaderInfoLog(b)||gl.getProgramInfoLog(p)||'link failed');
        this.u = {}; const n = gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
        for (let i=0;i<n;i++){ const q = gl.getActiveUniform(p,i); this.u[q.name] = [gl.getUniformLocation(p,q.name),q.type]; } }
      gl.useProgram(p); return this; },
    set(o){ for (const k in o){ const q = this.u[k]; if (!q) continue; const v = o[k], [l,t] = q;
        if (t===gl.FLOAT) gl.uniform1f(l,v); else if (t===gl.FLOAT_VEC2) gl.uniform2fv(l,v); else if (t===gl.FLOAT_VEC3) gl.uniform3fv(l,v);
        else if (t===gl.FLOAT_VEC4) gl.uniform4fv(l,v); else gl.uniform1i(l,v); } return this; } };
}
function tex(w,h,filter=gl.LINEAR){
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,null);
  for (const [k,v] of [[gl.TEXTURE_MIN_FILTER,filter],[gl.TEXTURE_MAG_FILTER,filter],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,k,v);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER,f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
  gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
  return {t,f,w,h};
}
const drop = x => { if (x){ gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } };
const to = x => { gl.bindFramebuffer(gl.FRAMEBUFFER,x?x.f:null); gl.viewport(0,0,x?x.w:cv.width,x?x.h:cv.height); };
const bind = (i,t,k=gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(k,t); };
const empty = gl.createVertexArray();
const tri = () => { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES,0,3); };

const P = { trace:prog(FULL_VS,TRACE_FS), noise:prog(FULL_VS,NOISE_FS), sky:prog(FULL_VS,SKY_FS), taa:prog(FULL_VS,TAA_FS), down:prog(FULL_VS,DOWN_FS),
  up:prog(FULL_VS,UP_FS), fin:prog(FULL_VS,FINAL_FS), sim:prog(SIM_VS,NULL_FS,'vS'), splat:prog(SPLAT_VS,SPLAT_FS) };

/* ---------- baked textures ---------- */
const NX=128, NY=128, NZ=32, SKY=coarse?512:1024;
const tNoise = gl.createTexture(), tSky = gl.createTexture(), bakeF = gl.createFramebuffer();
gl.bindTexture(gl.TEXTURE_3D,tNoise); gl.texStorage3D(gl.TEXTURE_3D,1,gl.RGBA8,NX,NY,NZ);
gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
gl.bindTexture(gl.TEXTURE_CUBE_MAP,tSky); gl.texStorage2D(gl.TEXTURE_CUBE_MAP,1,gl.RGBA8,SKY,SKY);
gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
function bakeNoise(){ gl.bindFramebuffer(gl.FRAMEBUFFER,bakeF); gl.viewport(0,0,NX,NY); P.noise.use();
  for (let z=0;z<NZ;z++){ gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tNoise,0,z); P.noise.set({uZ:(z+.5)/NZ}); tri(); } }
function bakeSky(i){ gl.bindFramebuffer(gl.FRAMEBUFFER,bakeF); gl.viewport(0,0,SKY,SKY);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,tSky,0); P.sky.use().set({uFace:i}); tri(); }

/* ---------- Kerr geometry on the CPU (mirrors the shader) ---------- */
let A = .9;
const dot3 = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], len = v => Math.hypot(...v);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = v => { const l=len(v); return v.map(c=>c/l); };
function metric(x){ const a2=A*A, b=dot3(x,x)-a2, r2=Math.max(.5*(b+Math.sqrt(b*b+4*a2*x[1]*x[1])),1e-4), r=Math.sqrt(r2), q=1/(r2+a2);
  return {r, f:2*r2*r/(r2*r2+a2*x[1]*x[1]), l:[(r*x[0]+A*x[2])*q,x[1]/r,(r*x[2]-A*x[0])*q]}; }
const H = (x,p,pt) => { const {f,l}=metric(x), L=dot3(l,p)-pt; return .5*(dot3(p,p)-pt*pt-f*L*L); };
function deriv(x,p,pt){ const {f,l}=metric(x), L=dot3(l,p)-pt, e=1e-4*(1+len(x)), dp=[0,0,0];
  for (let i=0;i<3;i++){ const u=x.slice(), v=x.slice(); u[i]+=e; v[i]-=e; dp[i]=-(H(u,p,pt)-H(v,p,pt))/(2*e); }
  return {dx:p.map((c,i)=>c-f*L*l[i]), dp, dt:f*L-pt}; }
// 4-vectors are [x,y,z,t]
function frame(x, u, R, U, F){
  const {f,l}=metric(x), low = v => { const k=v[3]+dot3(l,v); return [v[0]+f*k*l[0],v[1]+f*k*l[1],v[2]+f*k*l[2],-v[3]+f*k]; };
  const g = (v,w) => { const k=low(v); return k[0]*w[0]+k[1]*w[1]+k[2]*w[2]+k[3]*w[3]; }, ax=(v,s,w)=>v.map((c,i)=>c+s*w[i]);
  const n=Math.sqrt(-g(u,u)), e0=u.map(c=>c/n), out=[];
  for (const s of [F,U,R]){ let v=[...s,0]; v=ax(v,g(v,e0),e0); for (const e of out) v=ax(v,-g(v,e),e); const m=Math.sqrt(Math.max(g(v,v),1e-9)); out.push(v.map(c=>c/m)); }
  return [e0,out[2],out[1],out[0]].map(low);
}
const horizon = a => 1+Math.sqrt(1-a*a);
function isco(a){ const c=Math.cbrt, z1=1+c(1-a*a)*(c(1+a)+c(1-a)), z2=Math.sqrt(3*a*a+z1*z1); return 3+z2-Math.sqrt((3-z1)*(3+z1+2*z2)); }

/* ---------- star made of particles ---------- */
const NP = coarse?30000:50000, SR=1024, tStream = tex(SR,SR);
let buf=[0,1].map(()=>{ const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,NP*16,gl.DYNAMIC_COPY); return b; });
const vao = buf.map(b=>{ const v=gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,4,gl.FLOAT,false,16,0); return v; });
gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER,null);
const xf = gl.createTransformFeedback(); let cur=0, starAge=-1;
function feed(){
  const th=S.az+2.2+Math.random()*.5, R=15.5, c=Math.cos(th), s=Math.sin(th), x=[R*c,0,R*s], {f,l}=metric(x);
  const rh=[c,0,s], ph=[-s,0,c], L=4.45-.95*A, be=L/R; let lo=-1, hi=0;
  for (let i=0;i<50;i++){ const m=(lo+hi)/2, k=m*dot3(l,rh)+be*dot3(l,ph)+1; (m*m+be*be-f*k*k>0)?lo=m:hi=m; }
  const p=rh.map((q,i)=>lo*q+be*ph[i]), d=new Float32Array(NP*4);
  for (let i=0;i<NP;i++){ const q=Math.sqrt(-Math.log(1-Math.random()*.97))*.6, t=Math.random()*TAU;
    d.set([x[0]+q*Math.cos(t),x[2]+q*Math.sin(t),p[0],p[2]],i*4); }
  gl.bindBuffer(gl.ARRAY_BUFFER,buf[cur]); gl.bufferSubData(gl.ARRAY_BUFFER,0,d); gl.bindBuffer(gl.ARRAY_BUFFER,null); starAge=0; S.rise=(S.el<0?-1:1)*Math.max(Math.abs(S.el),.5); S.intro=99; S.tDist=Math.max(S.tDist,25);
}
function simulate(dt){
  const n=clamp(Math.ceil(dt/.16),1,8); P.sim.use().set({uA:A,uRh:horizon(A),uDt:dt/n,uDrag:.011});
  gl.enable(gl.RASTERIZER_DISCARD); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,xf);
  for (let i=0;i<n;i++){ gl.bindVertexArray(vao[cur]); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,buf[1-cur]);
    gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS,0,NP); gl.endTransformFeedback(); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null); cur=1-cur; }
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null); gl.disable(gl.RASTERIZER_DISCARD);
  to(tStream); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE);
  P.splat.use().set({uA:A,uPt:8,uMass:120/NP*8}); gl.bindVertexArray(vao[cur]); gl.drawArrays(gl.POINTS,0,NP); gl.disable(gl.BLEND);
}

/* ---------- state ---------- */
const HOME={dist:25,el:.155};
const S={az:.6,el:.62,dist:58,vAz:0,vEl:0,tDist:HOME.dist,time:300,mode:0,temp:5600,rout:17,beam:1,intro:0,touched:-99,yaw:0,pitch:0,fade:1,white:0};
let fall=null, frameN=0, clock=0, W=0, Hh=0, scale=1, px=0, rt=[], bloom=[], lastSteps=0, fps=60, slow=0, quick=0, still=0, prevKey='';

function resize(){
  const dpr=Math.min(devicePixelRatio||1,coarse?3:2), w=Math.max(1,Math.round(innerWidth*dpr)), h=Math.max(1,Math.round(innerHeight*dpr));
  if (cv.width!==w||cv.height!==h){ cv.width=w; cv.height=h; }
  const s=Math.min(1,Math.sqrt(px/(w*h))), nw=Math.max(16,Math.round(w*s)), nh=Math.max(16,Math.round(h*s));
  if (nw===W&&nh===Hh) return; W=nw; Hh=nh; scale=s;
  rt.forEach(drop); bloom.forEach(drop); rt=[tex(W,Hh,gl.NEAREST),tex(W,Hh),tex(W,Hh)]; bloom=[];
  let a=W,b=Hh; for (let i=0;i<7&&Math.min(a,b)>7;i++){ a=Math.max(2,a>>1); b=Math.max(2,b>>1); bloom.push(tex(a,b)); }
  still=0;
}
px = window.ERGO_PX || (coarse?480e3:850e3); const pxMax=coarse?1.2e6:2.4e6, pxMin=110e3;
addEventListener('resize',resize);

/* ---------- falling ---------- */
const say = (t,ms=5200) => { const e=$('say'); e.textContent=t; e.classList.add('on'); clearTimeout(say.t); say.t=setTimeout(()=>e.classList.remove('on'),ms); };
function orbitPos(){ const c=Math.cos(S.el); return [S.dist*c*Math.cos(S.az),S.dist*Math.sin(S.el),S.dist*c*Math.sin(S.az)]; }
function startFall(){
  closeSheets(); if (fall) return; S.intro=99; const el=Math.abs(S.el); if (el<.13) S.el=(S.el<0?-1:1)*.13;
  const x=orbitPos(), {f,l}=metric(x), q=Math.sqrt(f)/(1+Math.sqrt(f));
  fall={x,p:l.map(c=>-q*c),t:0,tau:0,stage:0}; S.yaw=S.pitch=0;
  document.body.classList.add('falling'); document.body.classList.remove('idle'); $('hTl').textContent='Elapsed, your clock';
  say('You let go. No engine, only gravity. Drag to look around.');
}
function stepFall(dt){
  const F=fall, a=horizon(A), end=Math.max(1-Math.sqrt(1-A*A)+.04,.42), r0=metric(F.x).r; F.t+=dt;
  let d=.150*ease(clamp(F.t/3.5,0,1))*Math.pow(r0,1.5)/1.414*dt; const n=Math.ceil(d/(.03*r0))+1; d/=n; F.tau+=d*n;
  for (let i=0;i<n;i++){ const k=deriv(F.x,F.p,-1), m=deriv(F.x.map((c,j)=>c+.5*d*k.dx[j]),F.p.map((c,j)=>c+.5*d*k.dp[j]),-1);
    F.x=F.x.map((c,j)=>c+d*m.dx[j]); F.p=F.p.map((c,j)=>c+d*m.dp[j]); }
  const r=metric(F.x).r;
  if (F.stage===0&&r<7){ F.stage=1; say('Gas this close is orbiting at more than a third of the speed of light.'); }
  if (F.stage===1&&r<4.2){ F.stage=2; say('The sky is folding up around you.'); }
  if (F.stage===2&&r<a){ F.stage=3; say('That was the event horizon. You felt nothing. Every path now leads inward.',6000); buzz(); }
  S.fade=clamp((r-end)/.22,0,1);
  if (r<=end||!isFinite(r)||F.t>60) finish();
}
function finish(){ const sec=fall.tau*4.925e-6*1e7; fall.over=true; $('say').classList.remove('on');
  $('endT').textContent=`Around a black hole of 10 million Suns, that fall would last ${sec<120?Math.round(sec)+' seconds':(sec/60).toFixed(0)+' minutes'} on your own watch. Someone far away would never see you cross.`;
  $('end').hidden=false; $('back').focus(); }
function reset(){ fall=null; S.fade=0; S.dist=58; S.el=.5; S.tDist=HOME.dist; S.intro=0; S.touched=-99; $('end').hidden=true; document.body.classList.remove('falling'); $('hTl').textContent='Your clock'; still=0; }

/* ---------- frame ---------- */
function camera(){
  const asp=cv.width/cv.height, tall=clamp((1.15-asp)/.6,0,1);
  let x,F,u,roll=mix(.13,.40,tall), ty=asp>1?.43:mix(.43,.355/asp,tall);
  if (!fall){ x=orbitPos(); F=unit(x.map(c=>-c)); u=[0,0,0,1]; }
  else { x=fall.x; F=unit(x.map(c=>-c)); const w=ease(clamp(fall.t/4,0,1)), {f,l}=metric(x), pt=-1, L=dot3(l,fall.p)-pt;
    const up=[...fall.p.map((c,i)=>c-f*L*l[i]),f*L-pt]; const s=f<.98?1/Math.sqrt(1-f):0;
    u=up.map((c,i)=>c*w+(i===3?s*(1-w):0)); if (w>=1) u=up; ty=mix(ty,Math.max(.85,asp<1?.62/asp:.85),ease(clamp(fall.t/14,0,1))); roll*=1-.7*w; }
  let R=unit(cross(F,[0,1,0])), U=cross(R,F);
  if (fall){ const c=Math.cos(S.yaw),s=Math.sin(S.yaw), F1=F.map((q,i)=>q*c+R[i]*s); R=R.map((q,i)=>q*c-F[i]*s); const d=Math.cos(S.pitch),e=Math.sin(S.pitch); F=F1.map((q,i)=>q*d+U[i]*e); U=U.map((q,i)=>q*d-F1[i]*e); }
  const c=Math.cos(roll),s=Math.sin(roll), R2=R.map((q,i)=>q*c+U[i]*s), U2=U.map((q,i)=>q*c-R[i]*s);
  return {x,e:frame(x,u,R2,U2,F),tan:[ty*asp,ty],r:metric(x).r};
}
const halton=(i,b)=>{ let f=1,r=0; while(i>0){ f/=b; r+=f*(i%b); i=Math.floor(i/b); } return r; };
function render(){
  const cam=camera(), rh=horizon(A), key=cam.x.map(c=>c.toFixed(3)).join()+S.yaw.toFixed(3)+S.pitch.toFixed(3);
  still=key===prevKey?still+1:0; prevKey=key; frameN++;
  const j=frameN%16+1, moving=still<2;
  bind(0,tNoise,gl.TEXTURE_3D); bind(1,tSky,gl.TEXTURE_CUBE_MAP); bind(2,tStream.t);
  to(rt[0]); const far=Math.max(42,cam.r*1.15);
  P.trace.use().set({uRes:[W,Hh],uTan:cam.tan,uJit:[halton(j,2)-.5,halton(j,3)-.5],uCam:cam.x,uE0:cam.e[0],uE1:cam.e[1],uE2:cam.e[2],uE3:cam.e[3],
    uA:A,uRh:rh,uRin:isco(A),uRout:Math.max(S.rout,isco(A)+1),uDisk:S.rout>1?1:0,uTemp:S.temp/1000,uTime:S.time,uK:coarse?.105:.085,uFar:far,uPix:2*cam.tan[1]/Hh,uFrame:frameN,
    uInside:cam.r<rh*1.02?1:0,uBeam:S.beam,uStream:starAge<0?0:clamp((95-starAge)/25,0,1),uSteps:coarse?170:230,uMode:S.mode,tNoise:0,tSky:1,tStream:2}); tri();
  const cu=rt[1+frameN%2], hi=rt[1+(frameN+1)%2];
  bind(0,rt[0].t); bind(1,hi.t); to(cu); P.taa.use().set({tCur:0,tHist:1,uMix:frameN<3?1:moving?.34:.14,uSoft:moving?.0:.35}); tri();
  P.down.use(); let src=cu; bind(0,src.t);
  bloom.forEach((b,i)=>{ to(b); bind(0,src.t); P.down.set({t:0,uFirst:i?0:1}); tri(); src=b; });
  if (frameN%45===20){ const px4=new Float32Array(src.w*src.h*4); to(src); gl.readPixels(0,0,src.w,src.h,gl.RGBA,gl.FLOAT,px4); let s=0; for(let i=3;i<px4.length;i+=4) s+=px4[i]; lastSteps=s/(px4.length/4)*256; }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE); P.up.use();
  for (let i=bloom.length-1;i>0;i--){ to(bloom[i-1]); bind(0,bloom[i].t); P.up.set({t:0,uGain:.85}); tri(); }
  gl.disable(gl.BLEND);
  to(null); bind(0,cu.t); bind(1,bloom[0].t); bind(2,bloom[bloom.length-1].t); P.fin.use().set({tC:0,tB:1,tE:2,uAuto:fall?ease(clamp(fall.t/5,0,1)):0,uBloom:S.mode?.02:.055,uFade:S.fade,uTime:clock%10,uWhite:S.white}); tri();
  return cam;
}
const fmt=n=>n>=1e9?(n/1e9).toFixed(1)+' billion/s':n>=1e6?Math.round(n/1e6)+' million/s':'–';
let hudT=0;
function hud(cam){ if (clock-hudT<.12) return; hudT=clock; const f=metric(cam.x).f;
  $('hR').textContent=cam.r.toFixed(cam.r<10?2:1)+' M'; $('hN').textContent=lastSteps?fmt(lastSteps*W*Hh*fps):'–';
  $('hT').textContent=fall?fall.tau.toFixed(1)+' M':(100*Math.sqrt(1-f)).toFixed(1)+'% speed'; }
function advance(dt){
  clock+=dt; S.time+=dt*5.5;
  if (fall){ if (!fall.over) stepFall(dt); }
  else {
    const idle=clock-S.touched; if (S.intro<6) S.intro+=dt;
    if (S.fade<1) S.fade=Math.min(1,S.fade+dt*.7);
    S.dist+= (S.tDist-S.dist)*(1-Math.exp(-dt*(idle>50||S.intro<6?.95:7)));
    if (idle>50&&S.intro<6) S.el+=(HOME.el-S.el)*(1-Math.exp(-dt*.95));
    if (!calm&&idle>4) S.az+=dt*.022*Math.min(1,(idle-4)/3);
    if (S.rise){ S.el+=(S.rise-S.el)*(1-Math.exp(-dt*1.1)); if (Math.abs(S.rise-S.el)<.01) S.rise=0; }
    S.az+=S.vAz*dt; S.el=clamp(S.el+S.vEl*dt,-1.45,1.45); const k=Math.exp(-dt*3.2); S.vAz*=k; S.vEl*=k; if (Math.abs(S.vAz)+Math.abs(S.vEl)<1e-3) S.vAz=S.vEl=0;
  }
  if (starAge>=0){ starAge+=dt; simulate(dt*5.5); if (starAge>95) starAge=-1; }
  $('feed').disabled=starAge>=0&&starAge<20;
  document.body.classList.toggle('idle',!fall&&clock-lastUI>14&&$('tune').hidden&&$('info').hidden);
}
let lastUI=0, last=0;
function tune(raw){ fps=mix(fps,1/raw,.06); if (window.ERGO_PX||clock<2.5) return;
  if (raw>.036){ slow++; quick=0; } else if (raw<.0195){ quick++; slow=Math.max(0,slow-1); } else quick=0;
  if (slow>16&&px>pxMin){ px=Math.max(pxMin,px*.72); tune.cap=px*1.15; slow=0; resize(); }
  else if (quick>110&&px<Math.min(pxMax,tune.cap||1e9)){ px=Math.min(pxMax,px*1.25); quick=0; resize(); } }
function loop(t){ requestAnimationFrame(loop); const raw=(t-last)/1000; last=t; if (raw>0&&raw<.5) tune(raw); const dt=clamp(raw,0,.05); if (fall&&fall.over) return; advance(dt); hud(render()); audio(); }

/* ---------- sound: synthesised rumble ---------- */
let ac=null, snd=null;
function sound(on){ if (on&&!ac){ ac=new (window.AudioContext||window.webkitAudioContext)(); const out=ac.createGain(), lp=ac.createBiquadFilter(); out.gain.value=0; lp.type='lowpass'; lp.frequency.value=220; lp.Q.value=3; lp.connect(out); out.connect(ac.destination);
    const os=[36.7,55,55.35,82.5,110.4,164.8].map((f,i)=>{ const o=ac.createOscillator(), g=ac.createGain(); o.type=i<3?'sawtooth':'triangle'; o.frequency.value=f; g.gain.value=.16/(1+i*.4); o.connect(g).connect(lp); o.start(); return [o,f]; });
    const nb=ac.createBuffer(1,ac.sampleRate*4,ac.sampleRate), d=nb.getChannelData(0); let b=0; for (let i=0;i<d.length;i++){ b=.985*b+(Math.random()*2-1)*.05; d[i]=b; }
    const n=ac.createBufferSource(), ng=ac.createGain(); n.buffer=nb; n.loop=true; ng.gain.value=.9; n.connect(ng).connect(lp); n.start(); snd={out,lp,os}; }
  if (ac){ ac.resume(); snd.on=on; snd.out.gain.setTargetAtTime(on?.5:0,ac.currentTime,.5); } }
function audio(){ if (!snd||!snd.on) return; const r=fall?metric(fall.x).r:S.dist, t=ac.currentTime; snd.lp.frequency.setTargetAtTime(clamp(4200/(r+3),110,1500)+40*Math.sin(clock*.6),t,.2);
  const k=fall?clamp(1.18-.5/(r+.4),.55,1.2):1; snd.os.forEach(([o,f])=>o.frequency.setTargetAtTime(f*k,t,.3)); }
const buzz=()=>{ try{ navigator.vibrate&&navigator.vibrate(60); }catch(e){} };

/* ---------- input ---------- */
const pts=new Map(); let pinch=0;
const poke=()=>{ S.rise=0; S.touched=clock; lastUI=clock; if (S.intro<6){ S.intro=99; S.tDist=clamp(S.dist,9,60); } };
addEventListener('pointermove',()=>{ lastUI=clock; }); addEventListener('pointerdown',()=>{ lastUI=clock; }); addEventListener('keydown',()=>{ lastUI=clock; });
cv.addEventListener('pointerdown',e=>{ cv.setPointerCapture(e.pointerId); pts.set(e.pointerId,[e.clientX,e.clientY]); pinch=0; closeSheets(); if (!fall) poke(); S.vAz=S.vEl=0; });
cv.addEventListener('pointermove',e=>{ const p=pts.get(e.pointerId); if (!p) return; const dx=e.clientX-p[0], dy=e.clientY-p[1]; p[0]=e.clientX; p[1]=e.clientY;
  if (pts.size===1){ const k=2.6/Math.min(innerWidth,innerHeight);
    if (fall){ S.yaw-=dx*k*.8; S.pitch=clamp(S.pitch+dy*k*.8,-1.4,1.4); }
    else { poke(); S.az+=dx*k; S.el=clamp(S.el+dy*k*.8,-1.45,1.45); const q=Math.max(.008,(e.timeStamp-(p[2]||e.timeStamp-16))/1000); p[2]=e.timeStamp; S.vAz=mix(S.vAz,clamp(dx*k/q,-2.5,2.5),.3); S.vEl=mix(S.vEl,clamp(dy*k*.8/q,-1.5,1.5),.3); } }
  else if (!fall){ const [a,b]=[...pts.values()], d=Math.hypot(a[0]-b[0],a[1]-b[1]); if (pinch) S.tDist=clamp(S.tDist*pinch/d,6,60); pinch=d; poke(); } });
for (const n of ['pointerup','pointercancel']) cv.addEventListener(n,e=>{ pts.delete(e.pointerId); pinch=0; });
cv.addEventListener('wheel',e=>{ e.preventDefault(); if (!fall){ poke(); S.tDist=clamp(S.tDist*Math.exp(e.deltaY*.0011),6,60); } },{passive:false});
cv.addEventListener('keydown',e=>{ const k={ArrowLeft:[-.7,0],ArrowRight:[.7,0],ArrowUp:[0,.5],ArrowDown:[0,-.5]}[e.key]; if (k){ e.preventDefault(); if (fall){ S.yaw+=k[0]*.12; S.pitch=clamp(S.pitch+k[1]*.2,-1.4,1.4); } else { poke(); S.vAz=k[0]; S.vEl=k[1]; } }
  if (!fall&&(e.key==='+'||e.key==='='||e.key==='-')){ poke(); S.tDist=clamp(S.tDist*(e.key==='-'?1.12:.89),6,60); } });
const sheets=[['tune','bTune'],['info','bInfo']];
function closeSheets(){ for (const [s,b] of sheets){ $(s).hidden=true; $(b).setAttribute('aria-expanded','false'); } }
for (const [s,b] of sheets) $(b).onclick=()=>{ const o=$(s).hidden; closeSheets(); $(s).hidden=!o; $(b).setAttribute('aria-expanded',o); };
addEventListener('keydown',e=>{ if (e.key==='Escape') closeSheets(); });
$('fall').onclick=startFall; $('back').onclick=reset; $('feed').onclick=()=>{ closeSheets(); feed(); say('A star, on its way to being shredded.'); };
$('bSnd').onclick=e=>{ const b=e.currentTarget, on=b.getAttribute('aria-pressed')!=='true'; b.setAttribute('aria-pressed',on); sound(on); };
$('mode').onclick=e=>{ const m=e.target.dataset.m; if (m===undefined) return; S.mode=+m; for (const b of $('mode').children) b.setAttribute('aria-pressed',b===e.target); };
const sync=()=>{ A=+$('spin').value; S.temp=+$('temp').value; S.rout=+$('disk').value; S.beam=$('beam').checked?1:0;
  $('oS').textContent=Math.round(A*100)+'% of maximum'; $('oT').textContent=S.temp.toLocaleString()+' K'; $('oD').textContent=S.rout>1?S.rout+' M':'Off'; };
for (const i of ['spin','temp','disk','beam']) $(i).addEventListener('input',sync); sync();

/* ---------- boot ---------- */
const jobs=[()=>resize(),bakeNoise,...[0,1,2,3,4,5].map(i=>()=>bakeSky(i))]; let ji=0;
(function boot(){
  try {
    if (!Object.values(P).every(p=>p.done())) return setTimeout(boot,40);
    if (ji<jobs.length){ jobs[ji++](); $('lb').style.width=100*ji/jobs.length+'%'; return setTimeout(boot,16); }
    render();
  } catch(e){ console.error(e); return fail('The graphics driver refused the simulation: '+String(e.message).slice(0,140)); }
  $('load').classList.add('off'); window.ERGO={S,render,advance,feed,startFall,resize,hud,get fall(){return fall},get steps(){return lastSteps}}; if (!window.ERGO_TEST) requestAnimationFrame(t=>{ last=t; loop(t); });
})();
})();
