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
        if (t===gl.FLOAT) v.length?gl.uniform1fv(l,v):gl.uniform1f(l,v); else if (t===gl.FLOAT_VEC2) gl.uniform2fv(l,v); else if (t===gl.FLOAT_VEC3) gl.uniform3fv(l,v);
        else if (t===gl.FLOAT_VEC4) gl.uniform4fv(l,v); else if (t===gl.FLOAT_MAT3) gl.uniformMatrix3fv(l,false,v); else gl.uniform1i(l,v); } return this; } };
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

/* The two-hole and ocean tracers are extra builds of the same shader, compiled once the page is already running */
const variant=k=>{ let p=null; return ()=>p||(p=prog(FULL_VS,TRACE_FS.replace(HEAD,HEAD+'#define '+k+'\n'))); }, bin=variant('BIN'), seaP=variant('SEA');
const rayP=variant('RAY');
const built=f=>{ try { return f().done(); } catch(e){ return false; } };

/* ---------- baked textures ---------- */
const NX=256, NY=256, NZ=32, SKY=coarse?512:1024;
const tNoise = gl.createTexture(), tSky = gl.createTexture(), bakeF = gl.createFramebuffer();
gl.bindTexture(gl.TEXTURE_3D,tNoise); gl.texStorage3D(gl.TEXTURE_3D,1,gl.RGBA8,NX,NY,NZ);
gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
gl.bindTexture(gl.TEXTURE_CUBE_MAP,tSky); gl.texStorage2D(gl.TEXTURE_CUBE_MAP,1,gl.RGBA8,SKY,SKY);
gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
function bakeNoise(){ gl.bindFramebuffer(gl.FRAMEBUFFER,bakeF); gl.viewport(0,0,NX,NY); P.noise.use();
  for (let z=0;z<NZ;z++){ gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tNoise,0,z); P.noise.set({uZ:(z+.5)/NZ}); tri(); } }
function bakeSky(i,k){ gl.bindFramebuffer(gl.FRAMEBUFFER,bakeF); gl.viewport(0,0,SKY,SKY); const h=SKY/2; gl.enable(gl.SCISSOR_TEST); gl.scissor((k&1)*h,(k>>1)*h,h,h); // quarter faces keep each job short
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,tSky,0); P.sky.use().set({uFace:i,uSky:SKY}); tri(); gl.disable(gl.SCISSOR_TEST); }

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
/* The star itself is followed on the CPU: its centre plus two neighbours, so its stretch is the real tidal one */
let ball=null; const R0=1.95;
function ballStep(T){ const n=Math.max(1,Math.ceil(T/.14)), h=T/n;
  for (const b of ball.pts) for (let i=0;i<n;i++){ let k=deriv(b.x,b.p,-b.e), g=h/Math.max(k.dt,.05); const m=deriv(b.x.map((c,j)=>c+.5*g*k.dx[j]),b.p.map((c,j)=>c+.5*g*k.dp[j]),-b.e); g=h/Math.max(m.dt,.05);
    b.v=m.dx.map(c=>c/Math.max(m.dt,.05)); b.x=b.x.map((c,j)=>c+g*m.dx[j]); b.p=b.p.map((c,j)=>c+g*m.dp[j]); }
  const [o,u,w]=ball.pts.map(b=>b.x), k=1/ball.d, a=(u[0]-o[0])*k, b=(w[0]-o[0])*k, c=(u[2]-o[2])*k, d=(w[2]-o[2])*k, D=a*d-b*c, q=a*a+b*b+c*c+d*d, long=Math.sqrt(.5*(q+Math.sqrt(Math.max(q*q-4*D*D,0))));
  ball.long=long; ball.w=1-ease(clamp((long-2.3)/1.7,0,1)); const z=(Math.abs(D)<.12?.12*Math.sign(D||1):D)*R0; ball.inv=[d/z,-b/z,-c/z,a/z]; if (!isFinite(long)||ball.w<=0||metric(o).r<2.2) ball=null; }
function starUniforms(){ const b=ball&&starAge>=0?ball:null, o=b?b.pts[0]:null; return {uStarC:b?[...o.x,b.w*clamp(starAge/1.2,0,1)]:[0,0,0,0],uStarM:b?b.inv:[1,0,0,1],uStarV:b?[o.v[0],o.v[2]]:[0,0]}; }
const gasIn=()=>ball?ease(clamp((ball.long-1.6)/1.3,0,1)):1;
function feed(){
  const th=S.az-2.25+Math.random()*.2, R=18, c=Math.cos(th), s=Math.sin(th), x=[R*c,0,R*s], {f,l}=metric(x), E=.968; // bound, so the gas comes back round
  const rh=[c,0,s], ph=[-s,0,c], L=4.12-1.05*A, be=L/R; let lo=-1, hi=0;
  for (let i=0;i<50;i++){ const m=(lo+hi)/2, k=m*dot3(l,rh)+be*dot3(l,ph)+E; (m*m+be*be+1-E*E-f*k*k>0)?lo=m:hi=m; }
  const p=rh.map((q,i)=>lo*q+be*ph[i]), d=new Float32Array(NP*4), g=()=>Math.sqrt(-2*Math.log(1-Math.random()*.999))*Math.cos(TAU*Math.random());
  const seed=(a,b)=>{ const y=[x[0]+a,0,x[2]+b], q=metric(y), lp=dot3(q.l,p), f=q.f; return {x:y,p:p.slice(),v:[0,0,0],e:(-f*lp+Math.sqrt(f*f*lp*lp+(1+f)*(dot3(p,p)+1-f*lp*lp)))/(1+f)}; };
  ball={d:.4,w:1,long:1,pts:[seed(0,0),seed(.4,0),seed(0,.4)]}; ballStep(1e-3);
  // lumps inside it: tides draw each one out into its own filament
  const lumps=Array.from({length:300},()=>{ const q=1.8*Math.pow(Math.random(),.55), t=Math.random()*TAU, w=.035+.08*Math.random(); return [q*Math.cos(t),q*Math.sin(t),w,1+.055*g(),.055*g()]; });
  for (let i=0;i<NP;i++){ let a,b,k,j=0; if (i%4<3){ const c=lumps[Math.random()*Math.random()*300|0]; a=c[0]+c[2]*g(); b=c[1]+c[2]*g(); k=c[3]+.002*g(); j=c[4]; }
    else { const q=1.9*Math.sqrt(Math.random()), t=Math.random()*TAU; a=q*Math.cos(t); b=q*Math.sin(t); k=1+.05*g(); j=.04*g(); }
    d.set([x[0]+a,x[2]+b,p[0]*k-p[2]*j,p[2]*k+p[0]*j],i*4); }
  gl.bindBuffer(gl.ARRAY_BUFFER,buf[cur]); gl.bufferSubData(gl.ARRAY_BUFFER,0,d); gl.bindBuffer(gl.ARRAY_BUFFER,null); starAge=0; S.rise=(S.el<0?-1:1)*Math.max(Math.abs(S.el),.5); S.intro=99; S.tDist=Math.max(S.tDist,25);
}
function simulate(dt){
  if (ball) ballStep(dt); // gas drag only starts once the star has come apart
  const n=clamp(Math.ceil(dt/.16),1,8); P.sim.use().set({uA:A,uRh:horizon(A),uDt:dt/n,uDrag:ball?0:.004+.03*ease(clamp((starAge-15)/8,0,1))});
  gl.enable(gl.RASTERIZER_DISCARD); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,xf);
  for (let i=0;i<n;i++){ gl.bindVertexArray(vao[cur]); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,buf[1-cur]);
    gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS,0,NP); gl.endTransformFeedback(); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null); cur=1-cur; }
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null); gl.disable(gl.RASTERIZER_DISCARD);
  to(tStream); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE);
  P.splat.use().set({uA:A,uPt:mix(6,8,clamp((starAge-10)/6,0,1)),uMass:120/NP*8*mix(2.6,4.2,clamp((starAge-10)/8,0,1))}); gl.bindVertexArray(vao[cur]); gl.drawArrays(gl.POINTS,0,NP); gl.disable(gl.BLEND);
}

/* ---------- state ---------- */
const HOME={dist:25,el:.155};
const S={az:.6,el:.62,dist:58,vAz:0,vEl:0,tDist:HOME.dist,time:300,mode:0,temp:4600,rout:17,beam:1,intro:0,touched:-99,yaw:0,pitch:0,fade:1,jets:1,jet:1,ergo:0,ergoOn:false,scope:0,scopeOn:false,cav:0};
let fall=null, merge=null, tour=null, world=null, busy=false, frameN=0, clock=0, W=0, Hh=0, scale=1, px=0, rt=[], bloom=[], lastSteps=0, fps=60, slow=0, quick=0, still=0, prevKey='';

function resize(){
  if (busy) return;
  const dpr=Math.min(devicePixelRatio||1,coarse?3:2), w=Math.max(1,Math.round(innerWidth*dpr)), h=Math.max(1,Math.round(innerHeight*dpr));
  if (cv.width!==w||cv.height!==h){ cv.width=w; cv.height=h; }
  const s=Math.min(1,Math.sqrt(px/(w*h))), nw=Math.max(16,Math.round(w*s)), nh=Math.max(16,Math.round(h*s));
  if (nw===W&&nh===Hh) return; scale=s; allocate(nw,nh);
}
/* maps of where each pixel's light came from: this frame's and last frame's */
const precise=!!gl.getExtension('EXT_color_buffer_float'); let maps=[], mapOK=false, lastJit=[0,0], lastTime=0;
function allocMaps(){ maps.forEach(m=>{ gl.deleteTexture(m.t); gl.deleteFramebuffer(m.f); }); maps=[]; mapOK=false; if (!precise||busy) return;
  for (let i=0;i<2;i++){ const t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t); gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,W,Hh);
    for (const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);
    const f=gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER,f); gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,rt[0].t,0); gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,t,0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]); maps.push({t,f,w:W,h:Hh});
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){ maps.forEach(m=>{ gl.deleteTexture(m.t); gl.deleteFramebuffer(m.f); }); maps=[]; return; } } }
function allocate(nw,nh){
  const old=!busy&&frameN>3&&rt.length===3?rt:null, ow=W, oh=Hh; // carry the picture across a change of resolution, so nothing flashes
  W=nw; Hh=nh; if (!old) rt.forEach(drop); bloom.forEach(drop); rt=[tex(W,Hh,gl.NEAREST),tex(W,Hh),tex(W,Hh)];
  if (old){ const k=1+frameN%2; gl.bindFramebuffer(gl.READ_FRAMEBUFFER,old[k].f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,rt[k].f); gl.blitFramebuffer(0,0,ow,oh,0,0,W,Hh,gl.COLOR_BUFFER_BIT,gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER,null); old.forEach(drop); }
  allocMaps(); bloom=[];
  let a=W,b=Hh; for (let i=0;i<7&&Math.min(a,b)>7;i++){ a=Math.max(2,a>>1); b=Math.max(2,b>>1); bloom.push(tex(a,b)); }
  still=0;
}
px = window.ERGO_PX || (coarse?480e3:850e3); const pxMax=coarse?1.2e6:2.4e6, pxMin=110e3;
addEventListener('resize',resize);

/* ---------- two black holes ----------
   Total mass 1, split 36:29 like GW150914. The orbit shrinks by Peters' formula for energy lost to
   gravitational waves. At contact it hands over to an exponential ringdown at the final hole's own
   frequency (0.527/M) and damping time (12.3 M). Final spin 0.67. */
const M1=36/65, M2=29/65, FINAL=.67, QNM=.527, DAMP=12.3, WN=50;
function setSpin(v){ $('spin').value=v; sync(); }
function startMerge(){
  if (merge||fall||!binReady()) return; endWorld(); closeSheets(); starAge=-1; S.rise=0; S.intro=99; S.fade=0; S.vAz=S.vEl=0; setMode(0); setScope(false); setErgo(false);
  S.dist=S.tDist=36; S.el=.42; setSpin(0);
  merge={d:8.6,ph:0,om:0,t:0,tm:-1,amp:0,hist:[],acc:0,cav:13,wave:[],stage:0,born:clock}; for (let i=0;i<WN*2+4;i++) merge.hist.push([0,0]);
  document.body.classList.add('merging'); say('Two black holes, 36 and 29 times the mass of the Sun, locked in orbit.',6000);
}
/* the camera closes in with them, then backs away; touching the view hands it over */
function mergeCam(dt){ const m=merge; if (S.touched>m.born) return; const since=m.tm<0?0:m.t-m.tm, k=ease(clamp((8.6-m.d)/6.4,0,1)), out=ease(clamp((since-3)/42,0,1));
  S.dist=S.tDist=mix(mix(34,20,k),28,out); S.el=mix(mix(.40,.62,k),.40,out); if (!tour&&!calm) S.az+=dt*.035; }
function stepMerge(dt){
  // the clock slows as they close, so the last orbits and the ringing can be seen
  const m=merge, slow=ease(clamp((m.d-2)/4.6,0,1)), rate=mix(4.6,21,slow)*(m.tm<0?1:mix(1,2.8,ease(clamp((m.t-m.tm-8)/40,0,1))));
  mergeCam(dt);
  let T=dt*rate; S.time+=T*.8; m.rate=rate; const n=Math.max(1,Math.ceil(T/.1)), h=T/n;
  for (let i=0;i<n;i++){
    m.t+=h; m.om=Math.min(Math.pow(m.d,-1.5),QNM/2);
    m.d-=h*Math.min(12.8*M1*M2/(m.d**3), (m.d>1.1?.17:1/DAMP)*m.d); m.ph+=m.om*h;
    if (m.tm<0&&m.d<1.9){ m.tm=m.t; m.peak=1/m.d; buzz(); }
    m.amp=m.tm<0?1/m.d:m.peak*Math.exp(-(m.t-m.tm)/DAMP);
    m.amp*=Math.min(1,m.t/30); m.acc+=h;
    if (m.acc>=.5){ m.acc-=.5; m.hist.push([m.amp*Math.cos(2*m.ph),m.amp*Math.sin(2*m.ph)]); if (m.hist.length>400) m.hist.splice(0,200); }
  }
  A=FINAL*(1-ease(clamp((m.d-.05)/1.7,0,1))); m.cav+=(Math.max(isco(FINAL),1.62*m.d)-m.cav)*(1-Math.exp(-T*(m.tm<0?.05:.022)));
  m.wave.push(m.amp*Math.cos(2*m.ph)); if (m.wave.length>2400) m.wave.shift();
  if (m.stage===0&&m.d<6.6){ m.stage=1; say('Their orbit shakes space itself. The waves carry energy away, so they spiral in.',5600); }
  if (m.stage===1&&m.d<3.6){ m.stage=2; say('Closer. Faster.',2200); }
  if (m.stage===2&&m.tm>0&&m.t-m.tm>9){ m.stage=3; say('One black hole. About three Suns of mass left as pure gravitational waves.',6500); }
  if (m.tm>0&&m.t-m.tm>95) endMerge();
}
function endMerge(){ if (!merge) return; S.cav=merge.cav; merge=null; setSpin(FINAL); S.jet=0; document.body.classList.remove('merging'); still=0; }
const binReady=()=>built(bin);
const waveArr=new Float32Array(WN*2);
function waves(){ const h=merge.hist, n=h.length-1; for (let i=0;i<WN;i++){ const q=h[Math.max(0,n-2*i)]; waveArr[2*i]=q[0]; waveArr[2*i+1]=q[1]; } return waveArr; }
function drawWave(){ const c=$('wave'), g=c.getContext('2d'), w=c.width, h=c.height, d=merge.wave; g.clearRect(0,0,w,h);
  g.strokeStyle='rgba(255,226,196,.2)'; g.lineWidth=1; g.beginPath(); g.moveTo(0,h/2); g.lineTo(w,h/2); g.stroke();
  g.strokeStyle='#ffb566'; g.lineWidth=2.5; g.lineJoin='round'; g.beginPath(); const N=Math.max(700,d.length), y=v=>h/2-v*h*.82; d.forEach((v,i)=>g.lineTo(i/N*w,y(v))); g.stroke();
  if (d.length){ g.fillStyle='#fff'; g.beginPath(); g.arc((d.length-1)/N*w,y(d[d.length-1]),5,0,TAU); g.fill(); } }

/* ---------- standing on an ocean world ---------- */
const TILT=.25;
function startWorld(){
  if (world||fall||busy||!built(seaP)) return; if (merge) endMerge(); closeSheets(); starAge=-1; setMode(0); setScope(false); S.scope=0; setErgo(false); S.ergo=0; S.cav=0; S.rise=0; S.intro=99; S.vAz=S.vEl=0;
  if (S.rout<12||A<.5){ $('disk').value=17; setSpin(.9); }
  world={t:0,eye:4,dist:S.dist,el:S.el}; S.dist=S.tDist=29; S.el=.17; S.yaw=S.pitch=0; S.fade=0; S.jet=S.jets; document.body.classList.add('world');
  if (!tour) say('An ocean, on a world in orbit. Drag to look around.',5200);
}
function endWorld(){ if (!world) return; if (world.worm) $('say').classList.remove('on'); S.dist=S.tDist=HOME.dist; S.el=HOME.el; world=null; S.yaw=S.pitch=0; S.fade=0; S.touched=clock; document.body.classList.remove('world','worm'); still=0; }
/* sheet lightning: one double flicker every few seconds, never more than two flashes in a second; a steady faint glow under reduced motion */
function boltAt(t){ if (calm) return [-1.3,.10,.05,.3]; const P=5.3, i=Math.floor(t/P), r=k=>{ const s=Math.sin(i*127.1+k*311.7)*43758.5453; return s-Math.floor(s); }, u=t-i*P-.4-r(1)*3;
  const e=u<0?0:Math.exp(-u*9)+(u>.55?.8*Math.exp(-(u-.55)*5):0), w=r(2)<.65?-.50-r(3)*.30:-1.1-r(3)*2.5; return [w,.07+.10*r(4),e*(.5+.6*r(5)),r(6)]; }
/* one tall swell every 46 seconds; you float, so it lifts you */
function swellAt(t){ const c=(t+8)%46, z=2300-c*92; return [z, 105*ease(clamp(c/12,0,1))*ease(clamp((46-c)/5,0,1)), 210, 0]; }
const swellY=(z,h,W)=>{ const d=-z/W; return h*Math.exp(-Math.pow(Math.abs(d),1.6)*(d<0?2.6:.9)); };
function stepWorld(dt){ if (world.worm) return stepWorm(dt); const w=world; w.t+=dt; S.az+=dt*.006; const [z,h,W]=swellAt(w.t), y=swellY(z,h,W);
  const x=1.35*Math.sin(w.t*.75)+.9*Math.sin(w.t*.95+1.3), to=y+x*.6+5; w.eye=Math.max(mix(w.eye,to,1-Math.exp(-dt*5)),y+x+2.6); }

/* ---------- the wormhole (wormhole.js) ---------- */
let wormProg=null, farSky=null; const wormP=()=>wormProg||(wormProg={sky:prog(FULL_VS,WORM.SKY),fly:prog(FULL_VS,WORM.FS),done(){ return this.sky.done()&&this.fly.done(); }});
function bakeFar(){ if (farSky) return; farSky=gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP,farSky); gl.texStorage2D(gl.TEXTURE_CUBE_MAP,1,gl.RGBA8,SKY,SKY);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER,bakeF); gl.viewport(0,0,SKY,SKY); for (let i=0;i<6;i++){ gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,farSky,0); wormP().sky.use().set({uFace:i}); tri(); } }
/* It is a kind of world, so dragging, leaving and the other scenes treat it like the ocean */
function startWorm(){
  if (world||fall||busy||!built(wormP)) return; if (merge) endMerge(); closeSheets(); starAge=-1; setMode(0); setScope(false); S.scope=0; setErgo(false); S.ergo=0; S.rise=0; S.intro=99; S.vAz=S.vEl=0;
  bakeFar(); world={worm:true,t:0,n:0}; S.yaw=S.pitch=0; S.fade=0; frameN=0; document.body.classList.add('world','worm'); }
function stepWorm(dt){ const w=world; w.t+=dt; const L=WORM.LINES[w.n]; if (L&&w.t>=L[0]){ say(L[1],L[2]*1000); w.n++; } }
function wormCamera(){ const asp=cv.width/cv.height, v=WORM.view(world.t,S.yaw,S.pitch,asp,clamp((1.15-asp)/.6,0,1)); return {...v,x:[30,0,v.l],r:30,tan:[v.ty*asp,v.ty]}; }
function traceWorm(cam,w,h,j,n){ bind(0,tNoise,gl.TEXTURE_3D); bind(1,tSky,gl.TEXTURE_CUBE_MAP); bind(2,farSky,gl.TEXTURE_CUBE_MAP);
  wormP().fly.use().set({uRes:[w,h],uTan:cam.tan,uJit:[halton(j,2)-.5,halton(j,3)-.5],uView:cam.view,uE:cam.E,uT1:cam.T1,uT2:cam.T2,uL:cam.l,uTime:world.t,uPix:2*cam.ty/h,uFrame:n,tNoise:0,tSky:1,tFar:2}); }

/* ---------- the film ---------- */
/* Each shot: d seconds, a = start position (only after a cut), b = end position, lines = [second, caption, seconds shown].
   dip fades through black first. Shots that wait report the seconds they have left. */
const SHOTS=[
 {d:4.6,a:{az:.42,el:1.24,dist:29}, b:{az:.5,el:1.22,dist:28}, title:true, on(){ S.scope=1; setScope(true); S.fade=1; }},
 {d:8.5,b:{az:.72,el:1.12,dist:25.5}, lines:[[.4,'In 2019 the world saw its first picture of a black hole. It looked something like this.',6.6]]},
 {d:11, b:{az:1.35,el:.17,dist:24}, on(){ setScope(false); }, lines:[[.8,'Now take away the blur.',4]]},
 {d:12, b:{az:2.45,el:.08,dist:14.5}, lines:[[2.2,'No video, no images. Every pixel is a ray of light, bent by gravity.',6.5]]},
 {d:12, b:{az:3.25,el:.56,dist:8.6}, on(){ setErgo(true); }, lines:[[2.4,'This is the ergosphere. Space here is dragged round so fast that nothing can stand still.',7.6]]},
 {d:11, b:{az:3.95,el:.27,dist:46}, on(){ setErgo(false); }, lines:[[2.6,'That spin can power jets, thrown out at close to the speed of light.',6.4]]},
 {d:21, b:{az:4.75,el:.60,dist:24}, on(){ feed(); S.rise=0; }, lines:[[.6,'A star strays too close.',4.2],[8.5,'One side is pulled harder than the other, and it is drawn out into a stream.',6.5]]},
 {d:0,  dip:true, on(){ startMerge(); if (!merge) next(); }, wait(){ if (!merge) return 0; const m=merge; return m.tm<0?99:(95-m.t+m.tm)/(m.rate||8); }},
 {d:0,  dip:true, on(){ startWorld(); if (!world) next(); }, lines:[[.8,'Now imagine an ocean, on a world in orbit around it.',5.4]],
  wait(t){ if (!world) return 0; const z=swellAt(world.t)[0]; // follow the wave itself, whatever its timing
    if (!tour.k&&t>6.6&&z<1300&&z>0){ tour.k=1; say('That is not a mountain.',4200); } if (tour.k===1&&z<0){ tour.k=2; tour.e=t+9; }
    S.yaw=.10*Math.sin(t*.13); S.pitch=.045*Math.sin(t*.25); return (tour.e||44)-t; }, off(){ endWorld(); }},
 {d:0,  dip:true, on(){ startWorm(); if (!world) next(); }, wait(t){ return world?26-t:0; }, off(){ endWorld(); }},
 {d:8,  dip:true, a:{az:5.0,el:.34,dist:31}, b:{az:5.35,el:.24,dist:24}, lines:[[1.2,'There is one place left to go.',4.6]]},
 {d:1e9,on(){ endTour(true); document.body.classList.add('filmed'); startFall(); }}];
const curtain=on=>$('cut').classList.toggle('on',on);
function startTour(){ if (fall||tour||busy) return; if (merge) endMerge(); endWorld(); closeSheets(); starAge=-1; S.intro=99; S.vAz=S.vEl=S.rise=0; S.cav=0; setMode(0); setErgo(false);
  setSpin(.9); $('disk').value=17; $('jets').checked=$('beam').checked=true; $('temp').value=4600; sync(); S.jet=1;
  tour={i:-1,t:0,v:[0,0,0]}; document.body.classList.remove('filmed'); document.body.classList.add('film'); if (!(snd&&snd.on)) toggleSound(); next(); }
const pose=()=>[S.az,S.el,Math.log(S.dist)], target=(b,az)=>[b.az+Math.round((az-b.az)/TAU)*TAU,b.el,Math.log(b.dist)];
function next(){ if (!tour) return; const T=tour, was=SHOTS[T.i]; if (was&&was.off) was.off(); T.i++; T.t=0; T.k=T.e=T.n=0; const s=SHOTS[T.i], after=SHOTS[T.i+1];
  if (s.a){ S.az=s.a.az; S.el=s.a.el; S.dist=S.tDist=s.a.dist; } if (s.a||s.dip) T.v=[0,0,0];
  if (s.on) s.on(); if (tour!==T||SHOTS[T.i]!==s) return; curtain(!!s.title); $('title').classList.toggle('on',!!s.title);
  if (s.b){ // speeds are matched at every join, so the camera never stops between shots
    T.p=pose(); T.q=target(s.b,S.az); const out=T.q.map((q,i)=>(q-T.p[i])/s.d); if (s.a||T.v.every(v=>!v)) T.v=out.map(v=>v*(s.a?1:.3)); T.u=T.v;
    const b=after&&after.b&&!after.dip&&!after.a?target(after.b,s.b.az+T.q[0]-s.b.az):null;
    T.w=b?out.map((v,i)=>{ const o=(b[i]-T.q[i])/after.d; return v*o>0?Math.sign(v)*Math.min(Math.abs(v),Math.abs(o)):0; }):out.map(v=>v*.6); } }
function endTour(quiet){ if (!tour) return; tour=null; document.body.classList.remove('film'); curtain(false); $('title').classList.remove('on'); S.tDist=clamp(S.dist,6,60); S.touched=clock; if (!quiet){ setScope(false); setErgo(false); say('You have the controls.',2600); } }
function stepTour(dt){ const T=tour, s=SHOTS[T.i], after=SHOTS[T.i+1]; T.t+=dt;
  const L=s.lines; if (L&&T.n<L.length&&T.t>=L[T.n][0]){ say(L[T.n][1],L[T.n][2]*1000); T.n++; }
  let left;
  if (s.wait){ if (merge){ S.az+=dt*.035; S.el=mix(S.el,.33,1-Math.exp(-dt*.05)); S.dist=S.tDist=mix(S.dist,26,1-Math.exp(-dt*.07)); } left=s.wait(T.t); }
  else { left=s.d-T.t; if (s.b){ const k=clamp(T.t/s.d,0,1), k2=k*k, k3=k2*k; // cubic Hermite
      const z=T.p.map((p,i)=>(2*k3-3*k2+1)*p+(k3-2*k2+k)*s.d*T.u[i]+(3*k2-2*k3)*T.q[i]+(k3-k2)*s.d*T.w[i]); S.az=z[0]; S.el=clamp(z[1],-1.45,1.45); S.dist=S.tDist=Math.exp(z[2]); } }
  if (after&&after.dip&&left<.75) curtain(true);
  if (left<=0){ if (s.b) T.v=T.w; next(); } }

/* ---------- falling ---------- */
const say = (t,ms=5200) => { const e=$('say'); e.textContent=t; e.classList.add('on'); clearTimeout(say.t); say.t=setTimeout(()=>e.classList.remove('on'),ms); };
function orbitPos(){ const c=Math.cos(S.el); return [S.dist*c*Math.cos(S.az),S.dist*Math.sin(S.el),S.dist*c*Math.sin(S.az)]; }
function startFall(){
  built(plungeP); closeSheets(); if (fall||busy) return; if (merge) endMerge(); endWorld(); setScope(false); S.scope=0; S.intro=99; const el=Math.abs(S.el); if (el<.13) S.el=(S.el<0?-1:1)*.13;
  const x=orbitPos(), {f,l}=metric(x), q=Math.sqrt(f)/(1+Math.sqrt(f));
  fall={x,p:l.map(c=>-q*c),t:0,tau:0,stage:0,r:metric(x).r,yaw:0,look:0,mine:true,beat:0,last:0}; S.yaw=S.pitch=0;
  document.body.classList.add('falling'); document.body.classList.remove('idle'); $('hTl').textContent='Elapsed, your clock';
  say('You let go. No engine, only gravity. Drag to look around.');
}
function stepFall(dt){
  const F=fall; if (F.last>0){ document.body.classList.add('last'); F.last+=dt/3.2; S.fade=1; if (F.last>=1) finish(); return; } // the final collapse
  const a=horizon(A), end=Math.max(1-Math.sqrt(1-A*A)+.04,.42), r0=metric(F.x).r; F.t+=dt;
  let d=.150*ease(clamp(F.t/3.5,0,1))*Math.pow(r0,1.5)/1.414*dt*(1-.64*ease(clamp((a*1.15-r0)/.35,0,1))); const n=Math.ceil(d/(.03*r0))+1; d/=n; F.tau+=d*n;
  for (let i=0;i<n;i++){ const k=deriv(F.x,F.p,-1), m=deriv(F.x.map((c,j)=>c+.5*d*k.dx[j]),F.p.map((c,j)=>c+.5*d*k.dp[j]),-1);
    F.x=F.x.map((c,j)=>c+d*m.dx[j]); F.p=F.p.map((c,j)=>c+d*m.dp[j]); }
  const r=F.r=metric(F.x).r;
  /* past the horizon, turn to face the universe left behind, unless the player is steering */
  if (Math.abs(S.yaw-F.yaw)>1e-6) F.mine=false;
  if (F.mine){ if (r<a*.99) F.look=Math.min(1,F.look+dt/3.4); S.yaw=F.yaw=mix(F.from||0,Math.PI,ease(F.look)); }
  if (r<5){ F.beat-=dt; if (F.beat<0){ F.beat=mix(.32,1.1,clamp(r/5,0,1)); try { navigator.vibrate&&navigator.vibrate(18); } catch(e){} } }
  if (F.stage===0&&r<7){ F.stage=1; say('Gas this close is orbiting at more than a third of the speed of light.'); }
  if (F.stage===1&&r<4.2){ F.stage=2; say('The sky is folding up around you.'); }
  if (F.stage===2&&r<a){ F.stage=3; say('That was the event horizon. You felt nothing. Every path now leads inward.',3400); buzz(); }
  if (F.stage===3&&F.look>.72){ F.stage=4; say('Behind you, everything you have ever known.',3000); }
  S.fade=1;
  if (!isFinite(r)||F.t>60) finish(); else if (r<=end){ F.last=1e-3; $('say').classList.remove('on'); }
}
function finish(){ plT.forEach(drop); plT=[]; const sec=fall.tau*4.925e-6*1e7; fall.over=true; $('say').classList.remove('on');
  $('endT').textContent=`Around a black hole of 10 million Suns, that fall would last ${sec<120?Math.round(sec)+' seconds':(sec/60).toFixed(0)+' minutes'} on your own watch. Someone far away would never see you cross.`;
  $('end').hidden=false; $('back').focus(); }
function reset(){ fall=null; setErgo(false); S.fade=0; S.dist=58; S.el=.5; S.tDist=HOME.dist; S.intro=0; S.touched=-99; $('end').hidden=true; document.body.classList.remove('falling','last'); $('hTl').textContent='Your clock'; still=0; }

/* ---------- flying: see flight.js ---------- */
const flight=makeFlight({$,S,cv,calm,coarse,metric,frame,horizon,isco,say,spin:()=>A,audio:()=>snd&&snd.on?ac:null,leave:endFlight,swallow});
function startFlight(){ if (flight.on||fall||busy) return; if (tour) endTour(true); if (merge) endMerge(); endWorld(); closeSheets(); setScope(false); S.scope=0; S.rise=0; S.intro=99; S.vAz=S.vEl=0; flight.start(orbitPos()); }
function endFlight(){ if (!flight.on) return; flight.stop(); S.tDist=clamp(S.dist,9,46); if (Math.abs(S.el)<.13) S.rise=S.el<0?-.15:.15; S.touched=lastUI=clock; $('fly').focus({preventScroll:true}); }
/* crossing the horizon at the controls: the fall takes over with the same momentum and the same gaze */
function swallow(s){ startFall(); const F0=unit(s.x.map(c=>-c)), R0=unit(cross(F0,[0,1,0])), U0=cross(R0,F0), E=-s.pt; fall.x=s.x; if (E>.05) fall.p=s.p.map(c=>c/E); else { const {f,l}=metric(s.x), q=Math.sqrt(f)/(1+Math.sqrt(f)); fall.p=l.map(c=>-q*c); }
  Object.assign(fall,{t:14,tau:s.tau,stage:2,r:metric(s.x).r}); S.yaw=fall.yaw=fall.from=Math.atan2(dot3(s.F,R0),dot3(s.F,F0)); S.pitch=clamp(Math.asin(clamp(dot3(s.F,U0),-1,1)),-1.4,1.4); $('say').classList.remove('on'); }

/* light trails and the final collapse, drawn between the ray tracer and the grade */
const plungeP=(()=>{ let p; return ()=>p||(p=prog(FULL_VS,PLUNGE_FS)); })(); let plT=[];
function plunge(src){
  const F=fall, a=horizon(A), k=clamp((a*1.25-F.r)/(a*1.25-.5),0,1); if (k<=0||!built(plungeP)) return src;
  if (!plT[0]||plT[0].w!==src.w||plT[0].h!==src.h){ plT.forEach(drop); plT=[tex(src.w,src.h),tex(src.w,src.h),tex(src.w,src.h)]; }
  const len=(calm?.12:.16+.95*k*k+.25*F.last)*ease(clamp(k*4,0,1)), R=F.last>0?.78*(1-Math.pow(clamp(F.last/.86,0,1),1.7))+.006:k>.6?mix(1.25,.78,ease((k-.6)/.4)):2;
  const p=plungeP().use(); p.set({tC:0,uAsp:cv.width/cv.height,uTwist:-.30*A,uSoft:.6+.6*k,uR:R*Math.min(1,cv.width/cv.height*1.15),uLast:F.last});
  let s=src; [[0,len/11],[1,len],[2,0]].forEach(([g,l],i)=>{ to(plT[i]); bind(0,s.t); p.set({uStage:g,uLen:l}); tri(); s=plT[i]; });
  return s;
}

/* ---------- frame ---------- */
function camera(){
  if (flight.on) return flight.camera(cv.width/cv.height,clamp((1.15-cv.width/cv.height)/.6,0,1));
  if (world&&world.worm) return wormCamera();
  const asp=cv.width/cv.height, tall=clamp((1.15-asp)/.6,0,1);
  let x,F,u,roll=mix(.13,.40,tall), ty=asp>1?.43:mix(.43,.355/asp,tall);
  if (!fall){ x=orbitPos(); F=unit(x.map(c=>-c)); u=[0,0,0,1]; }
  else { x=fall.x; F=unit(x.map(c=>-c)); const w=ease(clamp(fall.t/4,0,1)), {f,l}=metric(x), pt=-1, L=dot3(l,fall.p)-pt;
    const up=[...fall.p.map((c,i)=>c-f*L*l[i]),f*L-pt]; const s=f<.98?1/Math.sqrt(1-f):0;
    u=up.map((c,i)=>c*w+(i===3?s*(1-w):0)); if (w>=1) u=up; ty=mix(ty,Math.max(.85,asp<1?.62/asp:.85),ease(clamp(fall.t/14,0,1))); roll*=1-.7*w;
    ty=mix(ty,asp>1?1.2:1.75,ease(clamp((3.4-fall.r)/2.1,0,1)))*(1+.35*ease(fall.last));
    if (!calm){ const q=.006*clamp(1.6/fall.r-.4,0,2.2); roll+=q*(Math.sin(clock*13.1)+Math.sin(clock*21.7)); } }
  if (world){ // the planet's own level frame; the shader turns the view inside it
    const R0=unit(cross(F,[0,1,0])), U0=cross(R0,F), c=Math.cos(TILT), s=Math.sin(TILT), R1=R0.map((q,i)=>q*c+U0[i]*s), U1=U0.map((q,i)=>q*c-R0[i]*s), ce=Math.cos(.27), se=Math.sin(.27);
    const Fh=F.map((q,i)=>q*ce-U1[i]*se), Uh=U1.map((q,i)=>q*ce+F[i]*se), y=S.yaw, p=S.pitch+(asp<1?.20:.17), cy=Math.cos(y),sy=Math.sin(y),cp=Math.cos(p),sp=Math.sin(p); ty=asp>1?.46:mix(.46,.62,tall);
    return {x,e:frame(x,u,R1,Uh,Fh),tan:[ty*asp,ty],ty,r:metric(x).r,view:[cy,0,-sy, -sy*sp,cp,-cy*sp, sy*cp,sp,cy*cp]}; }
  let R=unit(cross(F,[0,1,0])), U=cross(R,F);
  if (fall){ const c=Math.cos(S.yaw),s=Math.sin(S.yaw), F1=F.map((q,i)=>q*c+R[i]*s); R=R.map((q,i)=>q*c-F[i]*s); const d=Math.cos(S.pitch),e=Math.sin(S.pitch); F=F1.map((q,i)=>q*d+U[i]*e); U=U.map((q,i)=>q*d-F1[i]*e); }
  const c=Math.cos(roll),s=Math.sin(roll), R2=R.map((q,i)=>q*c+U[i]*s), U2=U.map((q,i)=>q*c-R[i]*s);
  let sx=1; if (merge){ const h=merge.hist, q=h[Math.max(0,h.length-1-2*Math.round(S.dist))]; sx+=.035*(q[0]*Math.cos(2*S.az)+q[1]*Math.sin(2*S.az)); } // the passing wave stretches the view one way and squeezes it the other
  return {x,e:frame(x,u,R2,U2,F),tan:[ty*asp*sx,ty/sx],ty,r:metric(x).r};
}
const halton=(i,b)=>{ let f=1,r=0; while(i>0){ f/=b; r+=f*(i%b); i=Math.floor(i/b); } return r; };
const planckRGB=T=>{ const c=[.610,.550,.465].map(l=>(Math.exp(14.388/(l*6.5))-1)/(Math.exp(14.388/(l*T))-1)), m=Math.max(...c); return c.map(q=>Math.pow(q/m,1.15)); };
/* five flares at a time, each reborn somewhere new; a pure function of time, so stills and film agree */
const flArr=new Float32Array(20), flZ=new Float32Array(5);
function flareSet(rin,rout){ const h=n=>{ const q=Math.sin(n*127.1+3.7)*43758.5453; return q-Math.floor(q); };
  for (let i=0;i<5;i++){ const L=62+i*9, u=S.time/L+i*.37, k=Math.floor(u), age=(u-k)*L, r=rin*1.25+(Math.min(rout*.62,rin+9)-rin*1.25)*Math.pow(h(k*5+i),1.4), e=clamp(age/7,0,1), z=e*e*(3-2*e)*Math.exp(-age/24)*(1-clamp((age-L+10)/10,0,1));
    flArr.set([h(k*7+i+.5),r,1/(.11*r),age],i*4); flZ[i]=z*(.8+.6*h(k+i*3)); } return flArr; }
/* uniforms for one traced frame of any size */
function trace(cam,w,h,j,n){
  if (world&&world.worm) return traceWorm(cam,w,h,j,n);
  const rh=horizon(A), P0=merge?bin():world?seaP():light.on?rayP():P.trace; if (light.on) bind(3,light.tex());
  bind(0,tNoise,gl.TEXTURE_3D); bind(1,tSky,gl.TEXTURE_CUBE_MAP); bind(2,tStream.t);
  const rin=merge?merge.cav:Math.max(isco(A),S.cav), rout=merge?Math.max(S.rout,23.5):Math.max(S.rout,rin+1,Math.min(23.5,S.cav*1.8)), g=S.scope>.02&&S.mode===0?3:S.mode;
  P0.use().set({uRes:[w,h],uTan:cam.tan,uJit:[halton(j,2)-.5,halton(j,3)-.5],uCam:cam.x,uE0:cam.e[0],uE1:cam.e[1],uE2:cam.e[2],uE3:cam.e[3],
    uA:A,uRh:merge?1:rh,uRin:rin,uRout:rout,uDisk:S.rout>1?1:0,'uFl[0]':flareSet(rin,rout),'uFz[0]':flZ,uTemp:S.temp/1000*(merge?.76:1),uTime:S.time,uK:coarse?.105:.085,uFar:Math.max(42,cam.r*1.15),uPix:2*cam.ty/h,uFrame:n,
    uInside:!merge&&cam.r<rh*1.02?1:0,uBeam:S.beam,uStream:starAge<0?0:clamp((95-starAge)/25,0,1)*gasIn(),uSteps:merge?(coarse?200:270):coarse?170:230,uMode:g,tNoise:0,tSky:1,tStream:2,
    uJet:merge?0:S.jet*(A*A/.81)*clamp(1-3*S.scope,0,1)*(1+(starAge>14?1.6*ease(clamp((starAge-14)/8,0,1))*clamp((80-starAge)/40,0,1):0)),uErgo:S.ergo,uRadio:S.scope,...starUniforms()});
  if (light.on) P0.set({tPlane:3,uDisk:0,uJet:0});
  if (world){ const T=planckRGB(S.temp*.95/1000); P0.set({uView:cam.view,uSwell:swellAt(world.t),uSeaT:world.t,uEye:world.eye,uGlow:T,uBolt:boltAt(world.t)}); }
  if (merge){ const m=merge, c=Math.cos(m.ph)*m.d, z=Math.sin(m.ph)*m.d;
    P0.set({uB0:[c*M2,0,z*M2,M1],uB1:[-c*M1,0,-z*M1,M2],uMini:S.rout>1?Math.max(.01,Math.min(3.1,.60*m.d))*clamp((m.d-1.2)/.8,0,1):0,uOm:m.om,uGW:.16+.24*(m.tm<0?ease(clamp((3.6-m.d)/1.7,0,1)):clamp((75-m.t+m.tm)/25,0,1)),'uW[0]':waves()}); }
}
P.flare=prog(FULL_VS,FLARE_FS); P.adapt=prog(FULL_VS,ADAPT_FS);
let flare=null, seen=null, seenAt=-1;
function blur(src,scope){
  P.down.use(); bloom.forEach((b,i)=>{ to(b); bind(0,src.t); P.down.set({t:0,uFirst:i||scope?0:1}); tri(); src=b; });
  { if (!seen) seen=[tex(1,1,gl.NEAREST),tex(1,1,gl.NEAREST)]; const dt=clamp(clock-seenAt,1/60,9), K=seenAt<0||S.fade<.08?1:1-Math.exp(-dt*(fall?3:1.6)); seenAt=clock; // meter the scene
    seen.reverse(); to(seen[0]); bind(0,bloom[bloom.length-1].t); bind(1,seen[1].t); P.adapt.use().set({t:0,tP:1,uK:K}); tri(); }
  if (scope) return;
  if (S.mode===0){ const b=bloom[Math.min(2,bloom.length-1)]; if (!flare||flare.w!==b.w||flare.h!==b.h){ drop(flare); flare=tex(b.w,b.h); }
    to(flare); bind(0,b.t); P.flare.use().set({t:0,uAsp:b.w/b.h}); tri(); }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE); P.up.use();
  for (let i=bloom.length-1;i>0;i--){ to(bloom[i-1]); bind(0,bloom[i].t); P.up.set({t:0,uGain:.85}); tri(); }
  gl.disable(gl.BLEND);
}
function present(cu,cam){ const sc=S.scope>.001;
  to(null); bind(0,cu.t); bind(1,bloom[sc?Math.min(2,bloom.length-1):0].t); bind(2,bloom[bloom.length-1].t);
  const lens=!sc&&S.mode===0&&flare; bind(3,lens?flare.t:cu.t); bind(4,seen[0].t);
  P.fin.use().set({tF:3,tX:4,uFlare:lens?.30:0,uGrain:Math.max(1,cv.height/1100),
    tC:0,tB:1,tE:2,uAuto:fall?ease(clamp(fall.t/5,0,1)):flight.on?clamp((16-flight.ship.r)/12,0,.9):0,uBloom:sc||S.mode?.02:.047,uFade:S.fade,uTime:clock%10,
    uFall:fall?ease(clamp((9-fall.r)/6,0,1)):0,uTide:fall?clamp(1.1/fall.r-.22,0,1.6)*(1+.7*fall.last):0,uFlash:0,
    uScope:S.scope,uSig:1.3/(cam.r*2*cam.ty),uAsp:cv.width/cv.height}); tri(); }
function render(){
  const cam=camera(), key=cam.x.map(c=>c.toFixed(3)).join()+S.yaw.toFixed(3)+S.pitch.toFixed(3);
  still=key===prevKey?still+1:0; prevKey=key; frameN++;
  const at=[...cam.x,S.yaw*20,S.pitch*20], step=render.at?Math.hypot(...at.map((c,i)=>c-render.at[i]))/cam.r:1; render.at=at; const moving=still<2, drift=moving&&step<.0012&&!merge&&!world&&!fall&&!flight.on; // slow drift can keep more history
  const j=frameN%16+1, jit=[halton(j,2)-.5,halton(j,3)-.5], now=world&&world.worm?null:maps[frameN%2], was=maps[(frameN+1)%2], re=!!now&&mapOK&&frameN>3&&S.mode!==2&&!light.on;
  light.draw(); to(now||rt[0]); trace(cam,W,Hh,j,frameN); gpuBegin(); tri(); gpuEnd();
  const cu=rt[1+frameN%2], hi=rt[1+(frameN+1)%2];
  bind(0,rt[0].t); bind(1,hi.t); if (now){ bind(2,now.t); bind(3,was.t); } to(cu); P.taa.use().set({tCur:0,tHist:1,tSrc:2,tOld:3,uRe:re?1:0,uA:A,uDt:S.time-lastTime,uJd:[lastJit[0]-jit[0],lastJit[1]-jit[1]],uMix:frameN<3?1:merge?.5:world||light.on?.3:drift?.2:moving?.24:.14,uSoft:world?.12:drift?.22:moving||merge?.0:.35}); tri();
  lastJit=jit; lastTime=S.time; mapOK=!!now;
  const fx=fall?plunge(cu):cu; blur(fx,S.scope>.001);
  if (frameN%45===20){ const src=bloom[bloom.length-1], n=src.w*src.h, px4=new Float32Array(n*4); to(src); gl.readPixels(0,0,src.w,src.h,gl.RGBA,gl.FLOAT,px4); let t=0; for(let i=3;i<px4.length;i+=4) t+=px4[i]; lastSteps=t/n*256; }
  present(fx,cam);
  return cam;
}

/* ---------- stills: many jittered samples per pixel, drawn in tiles so the driver never times out ---------- */
async function photo(long=coarse?2560:3840,N=24){
  if (busy||fall) return null; busy=true; const keep=[W,Hh,cv.width,cv.height], b=$('bPic'); b.disabled=true;
  try {
    const cam=camera(), k=long/Math.max(cv.width,cv.height), w=Math.round(cv.width*k), h=Math.round(cv.height*k);
    rt.forEach(drop); bloom.forEach(drop); rt=[]; allocate(w,h);
    const tile=coarse?256:512; let last=performance.now(); gl.enable(gl.SCISSOR_TEST);
    for (let n=0;n<N;n++){
      for (let y=0;y<h;y+=tile) for (let x=0;x<w;x+=tile){ to(rt[0]); gl.scissor(x,y,tile,tile); trace(cam,w,h,n+1,n+1); tri(); gl.flush();
        if (performance.now()-last>30){ $('dev').textContent='Developing '+Math.round(100*(n+(y*w+x*tile)/(w*h))/N)+'%'; await new Promise(r=>setTimeout(r,0)); last=performance.now(); } }
      gl.disable(gl.SCISSOR_TEST); to(rt[1+n%2]); bind(0,rt[0].t); bind(1,rt[1+(n+1)%2].t); P.taa.use().set({tCur:0,tHist:1,uMix:1/(n+1),uSoft:1e3}); tri(); gl.enable(gl.SCISSOR_TEST);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.FLOAT,new Float32Array(4)); // wait for the chip, so work never piles up
    }
    gl.disable(gl.SCISSOR_TEST); const cu=rt[1+(N-1)%2]; blur(cu,S.scope>.001); cv.width=w; cv.height=h; present(cu,cam);
    return await new Promise(r=>cv.toBlob(r,'image/png'));
  } catch(e){ console.error(e); return null; }
  finally { gl.disable(gl.SCISSOR_TEST); cv.width=keep[2]; cv.height=keep[3]; rt.forEach(drop); bloom.forEach(drop); rt=[]; allocate(keep[0],keep[1]); frameN=0; $('dev').textContent=''; b.disabled=false; busy=false; }
}
async function savePhoto(){ closeSheets(); if (tour) endTour(true); document.body.classList.add('developing'); const f=await photo(); document.body.classList.remove('developing');
  if (!f) return say('That picture did not work. This device may be short of graphics memory.'); const a=document.createElement('a'); a.href=URL.createObjectURL(f); a.download='ergosphere.png'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2e4); say('Saved.',1800); }
const fmt=n=>n>=1e9?(n/1e9).toFixed(1)+' billion/s':n>=1e6?Math.round(n/1e6)+' million/s':'–';
let hudT=0;
function hud(cam){ if (flight.on) return flight.draw(clock); if (merge) drawWave(); if (clock-hudT<.12) return; hudT=clock;
  if (merge){ $('hS').textContent=merge.d>.6?(merge.d*96).toFixed(0)+' km':'merged'; $('hF').textContent=Math.round(2*merge.om*497)+' Hz'; } const f=metric(cam.x).f;
  $('hR').textContent=cam.r.toFixed(cam.r<10?2:1)+' M'; $('hN').textContent=lastSteps?fmt(lastSteps*W*Hh*fps):'–';
  $('hT').textContent=fall?fall.tau.toFixed(1)+' M':(100*Math.sqrt(1-f)).toFixed(1)+'% speed'; }
function advance(dt){
  clock+=dt; if (!merge) S.time+=dt*5.5;
  const near=(k,to,q)=>{ S[k]+=(to-S[k])*(1-Math.exp(-dt*q)); if (Math.abs(S[k]-to)<.002) S[k]=to; };
  near('jet',S.jets,.7); near('ergo',S.ergoOn?1:0,2.2); if (S.scopeOn) S.scope=Math.min(1,S.scope+dt*.6); else S.scope=Math.max(0,S.scope-dt*.28);
  if (S.cav){ S.cav*=Math.exp(-dt*.12); if (S.cav<isco(A)) S.cav=0; }
  if (merge){ stepMerge(dt); }
  light.step(dt); $('light').disabled=!built(rayP);
  if (fall){ if (!fall.over) stepFall(dt); }
  else if (flight.on){ if (S.fade<1) S.fade=Math.min(1,S.fade+dt*.7); flight.step(dt); }
  else {
    if (tour) stepTour(dt); if (fall) return; if (world) stepWorld(dt);
    const idle=tour||world||light.on?0:clock-S.touched; if (S.intro<6) S.intro+=dt;
    if (S.fade<1) S.fade=Math.min(1,S.fade+dt*.7);
    S.dist+= (S.tDist-S.dist)*(1-Math.exp(-dt*(idle>50||S.intro<6?.95:7)));
    if (!tour&&idle>50&&S.intro<6) S.el+=(HOME.el-S.el)*(1-Math.exp(-dt*.95));
    if (!calm&&idle>4) S.az+=dt*.022*Math.min(1,(idle-4)/3);
    if (S.rise){ S.el+=(S.rise-S.el)*(1-Math.exp(-dt*1.1)); if (Math.abs(S.rise-S.el)<.01) S.rise=0; }
    S.az+=S.vAz*dt; S.el=clamp(S.el+S.vEl*dt,-1.45,1.45); const k=Math.exp(-dt*3.2); S.vAz*=k; S.vEl*=k; if (Math.abs(S.vAz)+Math.abs(S.vEl)<1e-3) S.vAz=S.vEl=0;
  }
  if (starAge>=0){ starAge+=dt; simulate(dt*6.5); if (starAge>95) starAge=-1; }
  $('world').disabled=!!world||!built(seaP); $('worm').disabled=!!world||!built(wormP); $('feed').disabled=!!merge||(starAge>=0&&starAge<20); $('merge').disabled=!!merge||!binReady();
  document.body.classList.toggle('idle',!flight.on&&!fall&&!tour&&!world&&clock-lastUI>14&&$('tune').hidden&&$('info').hidden);
}
let lastUI=0, last=0;
/* Resolution control. Where the browser can time the chip, jump straight to the size that fits; otherwise feel for it. */
const tq=gl.getExtension('EXT_disjoint_timer_query_webgl2'), gpuQ=[]; let gpuOn=null, gpuMs=0, gpuN=0;
function gpuBegin(){ if (!tq||busy||window.ERGO_PX||gpuQ.length>3) return; gpuOn=gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT,gpuOn); }
function gpuEnd(){ if (!gpuOn) return; gl.endQuery(tq.TIME_ELAPSED_EXT); gpuQ.push([gpuOn,px]); gpuOn=null; }
function gpuRead(){ while (gpuQ.length&&gl.getQueryParameter(gpuQ[0][0],gl.QUERY_RESULT_AVAILABLE)){ const [q,p]=gpuQ.shift(), ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6; gl.deleteQuery(q);
    if (gl.getParameter(tq.GPU_DISJOINT_EXT)||p!==px||!(ms>.05)) continue; gpuMs=gpuN?mix(gpuMs,ms,.15):ms; gpuN++; } }
function setPx(v){ px=clamp(v,pxMin,pxMax); gpuN=0; slow=quick=0; tune.at=clock; resize(); }
function tune(raw){ fps=mix(fps,1/raw,.06); if (window.ERGO_PX||busy) return; if (tq) gpuRead();
  if (clock<.6||clock-(tune.at||0)<.8) return;
  if (raw>.036){ slow++; quick=0; } else if (raw<.0195){ quick++; slow=Math.max(0,slow-1); } else quick=0;
  if (gpuN>=12){ const k=11.5/gpuMs, room=px<pxMax&&!(tune.cap&&px>=tune.cap*.99); // aim for 11.5 ms of tracing in a 16.7 ms frame
    if (k<.82&&px>pxMin) return setPx(px*Math.max(k,.35)); if (k>1.45&&room&&slow<4) return setPx(Math.min(px*Math.min(k*.85,2),tune.cap||1e9)); }
  if (slow>16&&px>pxMin){ tune.cap=px*.95; setPx(px*.72); }
  else if (!gpuN&&quick>110&&px<Math.min(pxMax,tune.cap||1e9)) setPx(Math.min(px*1.25,tune.cap||1e9)); }
function loop(t){ requestAnimationFrame(loop); const raw=(t-last)/1000; last=t; if (raw>0&&raw<.5) tune(raw); const dt=clamp(raw,0,.05); if (busy||document.body.classList.contains('lab-open')||(fall&&fall.over)) return; advance(dt); hud(render()); audio(); }

/* ---------- sound: a small organ, a big room, and the scene in charge ----------
   Every node is made once and reused, so nothing piles up however long it plays. Chords are MIDI notes. */
const SCENES={
 scope:{len:9,  mus:.50,lp:420, rum:.30,ch:[[38,45,50,57,62],[38,46,50,58,62]]},
 home: {len:8.5,mus:.62,lp:1300,rum:.34,ch:[[38,45,53,57,64],[34,46,53,58,62],[41,48,53,57,67],[36,43,52,60,62]]},
 skim: {len:6.5,mus:.72,lp:2100,rum:.60,ch:[[43,50,58,62,69],[41,48,57,64,67],[34,46,53,62,69],[36,48,55,64,67]]},
 ergo: {len:7,  mus:.66,lp:1700,rum:.46,bell:.9,ch:[[38,45,52,56,63],[39,46,53,58,65],[37,44,52,59,64]]},
 star: {len:5,  mus:.70,lp:1900,rum:.52,bell:.62,ch:[[38,45,53,57,62],[39,46,55,58,63],[43,50,55,58,65],[45,49,55,61,64]]},
 merge:{len:9,  mus:.20,lp:360, rum:.16,ch:[[26,38,45,50,57]]},
 after:{len:9,  mus:.66,lp:1500,rum:.26,ch:[[38,45,54,57,64],[43,50,55,59,66]]},
 sea:  {len:7.5,mus:.62,lp:1500,rum:.12,surf:1,bell:1.25,ch:[[45,52,57,60,67],[41,53,57,60,64],[48,55,60,64,67],[43,50,59,62,67]]},
 fall: {len:5,  mus:.60,lp:800, rum:.40,ch:[[38,45,53,57,62],[41,48,57,60,65],[43,50,58,62,67],[45,52,61,64,69]]}};
function score(ac){
  const G=(v,...to)=>{ const g=ac.createGain(); g.gain.value=v; to.forEach(t=>g.connect(t)); return g; };
  const O=(type,f,to)=>{ const o=ac.createOscillator(); if (typeof type==='string') o.type=type; else o.setPeriodicWave(type); o.frequency.value=f; o.connect(to); o.start(); return o; };
  const Fl=(type,f,q,to)=>{ const b=ac.createBiquadFilter(); b.type=type; b.frequency.value=f; b.Q.value=q; b.connect(to); return b; };
  const lim=ac.createDynamicsCompressor(); lim.threshold.value=-10; lim.knee.value=6; lim.ratio.value=12; lim.attack.value=.004; lim.release.value=.25;
  const trim=G(.62,ac.destination), out=G(0,lim); lim.connect(trim);
  // the room: six seconds of noise that fades and grows duller, different in each ear
  const n=Math.floor(ac.sampleRate*6), ir=ac.createBuffer(2,n,ac.sampleRate);
  for (let c=0;c<2;c++){ const d=ir.getChannelData(c); let y=0; for (let i=0;i<n;i++){ const t=i/n; y+=((Math.random()*2-1)-y)*(.55*Math.exp(-3.2*t)+.03); d[i]=y*Math.exp(-6.2*t)*Math.min(1,i/(ac.sampleRate*.03)); } }
  const room=ac.createConvolver(); room.buffer=ir; room.connect(G(.95,out)); const lp=Fl('lowpass',600,.5,G(.5,out)); lp.connect(room); const mus=G(0,lp);
  // drawbar organ, two manuals that take turns so chords overlap
  const bars=[0,1,.62,.30,.34,.05,.13,0,.10], wave=ac.createPeriodicWave(new Float32Array(bars.length),new Float32Array(bars));
  const manuals=[0,1].map(()=>{ const g=G(0,mus); return {g,v:[0,1,2,3,4].map(i=>{ let to=G([.15,.12,.085,.075,.055][i]); if (ac.createStereoPanner){ const p=ac.createStereoPanner(); p.pan.value=[0,-.35,.35,-.6,.6][i]; to.connect(p); p.connect(g); } else to.connect(g);
    return [-4,4].map(c=>{ const o=O(wave,110,to); o.detune.value=c; return o; }); })}; });
  const bells=[0,1,2,3].map(()=>{ const g=G(0,room,out); return {g,o:O('sine',880,g),h:O('sine',2640,G(.12,g))}; });
  // noise: rumble, surf, wind
  const nb=ac.createBuffer(1,ac.sampleRate*7,ac.sampleRate), nd=nb.getChannelData(0); for (let i=0;i<nd.length;i++) nd[i]=Math.random()*2-1;
  const ns=ac.createBufferSource(); ns.buffer=nb; ns.loop=true; ns.start();
  const rum=G(0,out), surf=G(0,out,room), wind=G(0,room), rf=Fl('lowpass',95,1.2,rum), sf=Fl('lowpass',700,.3,surf), wf=Fl('bandpass',620,7,wind); [rf,sf,wf].forEach(f=>ns.connect(f));
  // the chirp, and the thud when they touch
  const cg=G(0,out), c1=O('sine',40,cg), c2=O('triangle',80,G(.35,cg)), sg=G(0,out,room), sub=O('sine',40,sg);
  let name='', step=0, man=0, last=-9, due=0, bell=0, bi=0, notes=[], slow=-9, hit=false, live=null; const hz=m=>440*Math.pow(2,(m-69)/12);
  const go=(p,v,t,k)=>p.setTargetAtTime(v,t,k);
  return {out, get on(){ return live; }, set on(v){ live=v; }, tick(t,s){
    if (s.cut){ if (!this.dead){ this.dead=true; out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0,t,.012); } return; } // the horizon: nothing at all
    if (this.dead){ this.dead=false; slow=-9; last=-9; }
    const c=SCENES[s.name];
    if (s.name!==name){ name=s.name; step=0; due=Math.max(t,last+3); slow=-9; }
    if (t>=due){ const ch=c.ch[step++%c.ch.length], a=manuals[man], b=manuals[man=1-man]; notes=ch; last=t; due=t+c.len*(1-.35*(s.near||0));
      b.v.forEach((v,i)=>v.forEach(o=>o.frequency.setValueAtTime(hz(ch[i]),t))); go(b.g.gain,1,t,.85); go(a.g.gain,0,t,.75); }
    if (c.bell&&t+.12>=bell){ const at=Math.max(bell,t+.01), k=bells[bi%4], pat=[4,2,3,1,4,3]; const f=hz(notes[pat[bi%6]]+24-(bi%6===3?12:0)); bi++; bell=at+c.bell;
      k.g.gain.cancelScheduledValues(at); k.g.gain.setTargetAtTime(0,at,.01); k.o.frequency.setValueAtTime(f,at+.05); k.h.frequency.setValueAtTime(f*3.01,at+.05); k.g.gain.setTargetAtTime(.05,at+.05,.006); k.g.gain.setTargetAtTime(0,at+.09,.45); }
    if (s.hit&&!hit){ sub.frequency.cancelScheduledValues(t); sub.frequency.setValueAtTime(92,t); sub.frequency.exponentialRampToValueAtTime(29,t+1.6); sg.gain.cancelScheduledValues(t); sg.gain.setTargetAtTime(.85,t,.012); sg.gain.setTargetAtTime(0,t+.25,.9); } hit=!!s.hit;
    if (t-slow<.08) return; slow=t; const q=s.near||0;
    go(out.gain,1,t,.5); go(mus.gain,c.mus*(1+.9*q),t,1.1); go(lp.frequency,(c.lp+5200*q*q)*(1+.18*Math.sin(t*.21)),t,.6); go(rum.gain,c.rum*(1+1.6*q),t,.8); go(rf.frequency,85+260*q,t,.4);
    const w=c.surf?1:0, br=.5+.5*Math.sin(t*.62)*Math.sin(t*.23+1), wv=s.swell||0; go(surf.gain,w*(.035+.06*br*br+.20*wv),t,.35); go(sf.frequency,420+500*br+900*wv,t,.4); go(wind.gain,w*(.16+.14*Math.sin(t*.17)+.25*wv),t,.7); go(wf.frequency,480+190*Math.sin(t*.29)+90*Math.sin(t*.71),t,.5);
    go(cg.gain,clamp((s.amp||0)*.8,0,.4),t,.05); if (s.f){ go(c1.frequency,s.f,t,.03); go(c2.frequency,s.f*2,t,.03); } } };
}
let ac=null, snd=null;
function sound(on){ if (on&&!ac){ ac=new (window.AudioContext||window.webkitAudioContext)(); snd=score(ac); }
  if (!ac) return; snd.on=on; clearTimeout(sound.t); if (on){ ac.resume(); snd.out.gain.cancelScheduledValues(ac.currentTime); }
  else { snd.out.gain.cancelScheduledValues(ac.currentTime); snd.out.gain.setTargetAtTime(0,ac.currentTime,.25); sound.t=setTimeout(()=>{ if (!snd.on) ac.suspend(); },1800); } }
document.addEventListener('visibilitychange',()=>{ if (snd&&snd.on) document.hidden?ac.suspend():ac.resume(); });
function mood(){ if (fall){ const r=metric(fall.x).r; return {name:'fall',near:clamp((15-r)/13,0,1),cut:fall.over||r<horizon(A)}; }
  if (merge){ const m=merge, since=m.tm<0?-1:m.t-m.tm; return {name:since>30?'after':'merge',f:2*m.om*497,amp:m.amp,hit:m.tm>=0}; } // the true pitch for 65 Suns; the orbit on screen is slowed down
  if (world&&world.worm) return {name:world.t>15?'scope':'ergo'};
  if (world){ const [z,h,w]=swellAt(world.t); return {name:'sea',swell:clamp(h/100,0,1)*Math.exp(-Math.pow(z/(w*2.2),2))}; }
  return {name:S.scope>.3?'scope':S.ergoOn?'ergo':starAge>=0&&starAge<34?'star':S.dist<17?'skim':'home'}; }
function audio(){ if (snd&&snd.on) snd.tick(ac.currentTime,mood()); }
const buzz=()=>{ try{ navigator.vibrate&&navigator.vibrate(60); }catch(e){} };

/* ---------- input ---------- */
const pts=new Map(); let pinch=0;
const poke=()=>{ if (tour) endTour(); if (world) return; S.rise=0; S.touched=clock; lastUI=clock; if (S.intro<6){ S.intro=99; S.tDist=clamp(S.dist,9,60); } };
addEventListener('pointermove',()=>{ lastUI=clock; }); addEventListener('pointerdown',()=>{ lastUI=clock; }); addEventListener('keydown',()=>{ lastUI=clock; });
cv.addEventListener('pointerdown',e=>{ cv.setPointerCapture(e.pointerId); pts.set(e.pointerId,[e.clientX,e.clientY]); pinch=0; closeSheets(); if (!fall) poke(); S.vAz=S.vEl=0; });
cv.addEventListener('pointermove',e=>{ const p=pts.get(e.pointerId); if (!p) return; const dx=e.clientX-p[0], dy=e.clientY-p[1]; p[0]=e.clientX; p[1]=e.clientY;
  if (pts.size===1){ const k=2.6/Math.min(innerWidth,innerHeight);
    if (fall||world){ if (tour) endTour(); S.yaw-=dx*k*.8; S.pitch=clamp(S.pitch+dy*k*.8,-1.4,1.4); }
    else { poke(); S.az+=dx*k; S.el=clamp(S.el+dy*k*.8,-1.45,1.45); const q=Math.max(.008,(e.timeStamp-(p[2]||e.timeStamp-16))/1000); p[2]=e.timeStamp; S.vAz=mix(S.vAz,clamp(dx*k/q,-2.5,2.5),.3); S.vEl=mix(S.vEl,clamp(dy*k*.8/q,-1.5,1.5),.3); } }
  else if (!fall&&!world){ const [a,b]=[...pts.values()], d=Math.hypot(a[0]-b[0],a[1]-b[1]); if (pinch) S.tDist=clamp(S.tDist*pinch/d,6,60); pinch=d; poke(); } });
for (const n of ['pointerup','pointercancel']) cv.addEventListener(n,e=>{ pts.delete(e.pointerId); pinch=0; });
cv.addEventListener('wheel',e=>{ e.preventDefault(); if (!fall&&!world){ poke(); S.tDist=clamp(S.tDist*Math.exp(e.deltaY*.0011),6,60); } },{passive:false});
cv.addEventListener('keydown',e=>{ const k={ArrowLeft:[-.7,0],ArrowRight:[.7,0],ArrowUp:[0,.5],ArrowDown:[0,-.5]}[e.key]; if (k){ e.preventDefault(); if (fall||world){ S.yaw+=k[0]*.12; S.pitch=clamp(S.pitch+k[1]*.2,-1.4,1.4); } else { poke(); S.vAz=k[0]; S.vEl=k[1]; } }
  if (!fall&&!world&&(e.key==='+'||e.key==='='||e.key==='-')){ poke(); S.tDist=clamp(S.tDist*(e.key==='-'?1.12:.89),6,60); } });
const sheets=[['tune','bTune'],['info','bInfo']];
function closeSheets(){ for (const [s,b] of sheets){ $(s).hidden=true; $(b).setAttribute('aria-expanded','false'); } }
for (const [s,b] of sheets) $(b).onclick=()=>{ const o=$(s).hidden; closeSheets(); $(s).hidden=!o; $(b).setAttribute('aria-expanded',o); };
addEventListener('keydown',e=>{ if (e.key==='Escape') closeSheets(); });
$('fall').onclick=startFall; $('back').onclick=()=>{ document.body.classList.remove('filmed'); reset(); }; $('again').onclick=()=>{ reset(); startTour(); }; $('feed').onclick=()=>{ closeSheets(); if (merge) return; feed(); say('A star, on its way to being shredded.'); };
function toggleSound(){ const b=$('bSnd'), on=b.getAttribute('aria-pressed')!=='true'; b.setAttribute('aria-pressed',on); try { sound(on); } catch(e){ b.setAttribute('aria-pressed',false); } }
function setMode(m){ S.mode=m; for (const b of $('mode').children) b.setAttribute('aria-pressed',+b.dataset.m===m); }
function setErgo(v){ S.ergoOn=v; $('ergo').checked=v; }
function setScope(v){ S.scopeOn=v; $('scope').checked=v; if (v) setMode(0); }
$('bSnd').onclick=toggleSound; $('merge').onclick=startMerge; $('tour').onclick=startTour; $('bPic').onclick=savePhoto; $('stop').onclick=()=>{ if (tour) endTour(); else endWorld(); }; $('world').onclick=startWorld; $('worm').onclick=startWorm;
$('fly').onclick=startFlight;
$('ergo').onchange=e=>setErgo(e.target.checked); $('scope').onchange=e=>setScope(e.target.checked);
$('mode').onclick=e=>{ const m=e.target.dataset.m; if (m===undefined) return; setScope(false); S.scope=0; setMode(+m); };
addEventListener('keydown',e=>{ if (e.metaKey||e.ctrlKey||e.altKey||e.repeat||e.target.tagName==='INPUT'||busy) return; const k={t:'tour',f:'fall',s:'feed',m:'merge',w:'world',l:'light',h:'worm',g:'fly',p:'bPic'}[e.key.toLowerCase()];
  if (k&&!fall&&!tour&&!$(k).disabled) $(k).click(); if (e.key==='Escape'){ if (tour) endTour(); else endWorld(); } });
const sync=()=>{ A=+$('spin').value; S.temp=+$('temp').value; S.rout=+$('disk').value; S.beam=$('beam').checked?1:0; S.jets=$('jets').checked?1:0;
  $('oS').textContent=Math.round(A*100)+'% of maximum'; $('oT').textContent=S.temp.toLocaleString()+' K'; $('oD').textContent=S.rout>1?S.rout+' M':'Off'; };
for (const i of ['spin','temp','disk','beam','jets']) $(i).addEventListener('input',sync); sync();

/* ---------- bend light (light.js) ---------- */
const light=makeLight({gl,S,$,cv,prog,tex,to,coarse,calm,say,A:()=>A,spin:setSpin,sheets:closeSheets,ok:()=>!fall&&!tour&&!busy&&built(rayP),taken:()=>!!(fall||merge||world||tour||flight.on),
  clear(){ if (merge) endMerge(); endWorld(); if (flight.on) endFlight(); closeSheets(); starAge=-1; setMode(0); setScope(false); S.scope=0; setErgo(false); S.ergo=0; S.cav=0; still=0; }, done(){ still=0; S.touched=clock; lastUI=clock; },
  pick(u,v){ const c=camera(), d=unit([u*c.tan[0],v*c.tan[1],1]), q=[0,1,2,3].map(i=>c.e[0][i]-d[0]*c.e[1][i]-d[1]*c.e[2][i]-d[2]*c.e[3][i]); let x=c.x, p=q.slice(0,3);
    for (let i=0;i<160;i++){ const k=deriv(x,p,q[3]), r=metric(x).r; if (r<horizon(A)*1.03) return [0,0]; const h=.07*r/len(k.dx), m=deriv(x.map((s,j)=>s-.5*h*k.dx[j]),p.map((s,j)=>s-.5*h*k.dp[j]),q[3]), y=x.map((s,j)=>s-h*m.dx[j]);
      if (x[1]*y[1]<0){ const t=x[1]/(x[1]-y[1]); return [mix(x[0],y[0],t),mix(x[2],y[2],t)]; } p=p.map((s,j)=>s-h*m.dp[j]); x=y; if (len(x)>70) return null; } return null; }});

/* ---------- boot ---------- */
const jobs=[()=>resize(),bakeNoise,...Array.from({length:24},(_,i)=>()=>bakeSky(i>>2,i&3))]; let ji=0;
(function boot(){
  try {
    if (!Object.values(P).every(p=>p.done())) return setTimeout(boot,40);
    if (ji<jobs.length){ jobs[ji++](); $('lb').style.width=100*ji/jobs.length+'%'; return setTimeout(boot,16); }
    render();
  } catch(e){ console.error(e); return fail('The graphics driver refused the simulation: '+String(e.message).slice(0,140)); }
  $('load').classList.add('off'); setTimeout(()=>{ built(bin); built(seaP); built(wormP); },window.ERGO_TEST?0:1500); window.ERGO={light,rayP,flight,startFlight,endFlight,wormP,startWorm,score,mood,bin,seaP,startWorld,endWorld,get world(){return world},startMerge,startTour,endMerge,photo,setErgo,setScope,setSpin,get merge(){return merge},get tour(){return tour},S,render,advance,feed,startFall,resize,hud,get fall(){return fall},get ball(){return ball},age:()=>starAge,get steps(){return lastSteps}}; if (!window.ERGO_TEST) requestAnimationFrame(t=>{ last=t; loop(t); });
})();
})();
