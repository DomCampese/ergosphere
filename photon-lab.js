/* An independent, accessible light-scattering experiment. No WebGL required. */
(() => {
  const $=id=>document.getElementById(id), dialog=$('photonLab'), canvas=$('photonCanvas'), ctx=canvas.getContext('2d');
  const {trace}=PhotonPhysics, reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let backdrop=null, ray, rays=[], started=0, raf=0, width=0,height=0, b=5.205;
  const presets=[4.6,5.205,7.5];
  function update(){
    b=+$('impact').value; ray=trace(b); started=performance.now();
    $('impactValue').textContent=b.toFixed(3)+' M'; $('rayOutcome').textContent=ray.outcome;
    $('rayClosest').textContent=ray.outcome==='Captured'?'≤ 2.000 M':ray.minR.toFixed(3)+' M';
    $('rayBend').textContent=ray.turn===null?'—':(ray.turn*180/Math.PI).toFixed(1)+'°';
    $('labStatus').textContent='';
    document.querySelectorAll('[data-impact]').forEach((el,i)=>el.setAttribute('aria-pressed',Math.abs(b-presets[i])<.0005));
    restart();
  }
  function size(){backdrop=null;const rect=canvas.getBoundingClientRect(); width=rect.width;height=rect.height;const dpr=Math.min(devicePixelRatio,2);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);draw(performance.now());}
  function draw(now){
    if(!ray||!width)return;
    const scale=Math.min(width/32,height/26), cx=width/2, cy=height/2;
    if(backdrop)ctx.drawImage(backdrop,0,0,width,height);else{ctx.fillStyle='#070d10';ctx.fillRect(0,0,width,height);}ctx.save();ctx.translate(cx,cy);ctx.scale(scale,-scale);
    ctx.lineWidth=1/scale;
    if(!backdrop){ctx.strokeStyle='#9abdc00c';for(let n=-30;n<=30;n+=2){ctx.beginPath();ctx.moveTo(n,-30);ctx.lineTo(n,30);ctx.moveTo(-30,n);ctx.lineTo(30,n);ctx.stroke();}}
    function circle(r,color,dash=[]){ctx.strokeStyle=color;ctx.setLineDash(dash.map(x=>x/scale));ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
    if(!backdrop){circle(6,'#9abdc020');circle(10,'#9abdc016');circle(3,'#ffb566bb',[3,5]);}
    function path(points,color,line=1){ctx.strokeStyle=color;ctx.lineWidth=line/scale;ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();}
    if(!backdrop){ctx.strokeStyle='#8ad8d127';ctx.lineWidth=.8/scale;rays.forEach(r=>ctx.stroke(r.path));backdrop=document.createElement('canvas');backdrop.width=canvas.width;backdrop.height=canvas.height;backdrop.getContext('2d').drawImage(canvas,0,0);}
    path(ray.points,'#a4e5dd55',1.5);
    const progress=reduced?1:Math.min(1,(now-started)/6500), count=Math.max(2,Math.floor(progress*ray.points.length));
    path(ray.points.slice(0,count),'#c0fff0',2);
    const pt=ray.points[Math.min(count-1,ray.points.length-1)];
    if(pt){ctx.shadowColor='#b4fff0';ctx.shadowBlur=18;ctx.fillStyle='#effff7';ctx.beginPath();ctx.arc(...pt,3.5/scale,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;}
    const glow=ctx.createRadialGradient(0,0,1.9,0,0,2.8);glow.addColorStop(0,'#ffb56666');glow.addColorStop(1,'#ffb56600');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(0,0,2.8,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#020406';ctx.beginPath();ctx.arc(0,0,2,0,Math.PI*2);ctx.fill();circle(2,'#ffbb7766');ctx.restore();
    ctx.font='10px monospace';ctx.textAlign='center';ctx.fillStyle='#82979f';ctx.fillText('EVENT',cx,cy-3);ctx.fillText('HORIZON',cx,cy+11);
    ctx.textAlign='left';ctx.fillText('2 M',width-70,height-55);ctx.strokeStyle='#82979f';ctx.beginPath();ctx.moveTo(width-70,height-45);ctx.lineTo(width-70+2*scale,height-45);ctx.stroke();
  }
  function animate(t){if(!dialog.open)return;draw(t);if(!reduced&&t-started<6500)raf=requestAnimationFrame(animate);}
  function restart(){cancelAnimationFrame(raf);draw(performance.now());if(dialog.open&&!reduced)raf=requestAnimationFrame(animate);}
  function open(){if(dialog.open)return;dialog.showModal();document.body.classList.add('lab-open');rays=Array.from({length:25},(_,i)=>{const r=trace(2.8+i*.3),path=new Path2D();r.points.forEach(([x,y],n)=>n?path.lineTo(x,y):path.moveTo(x,y));return {path};});update();size();}
  $('openLab').onclick=open;$('closeLab').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{cancelAnimationFrame(raf);document.body.classList.remove('lab-open');$('openLab').focus();});
  // Keep the simulator's global shortcuts from firing through the modal.
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  $('impact').oninput=update;
  document.querySelectorAll('[data-impact]').forEach((el,i)=>el.onclick=()=>{$('impact').value=presets[i];update();});
  $('launchRay').onclick=()=>{started=performance.now();restart();$('labStatus').textContent=reduced?'Complete trajectory shown (reduced motion).':'Photon launched.';};
  $('saveRay').onclick=()=>{draw(started+7000);const plate=document.createElement('canvas');plate.width=canvas.width;plate.height=canvas.height+140;const ink=plate.getContext('2d');ink.fillStyle='#070d10';ink.fillRect(0,0,plate.width,plate.height);ink.drawImage(canvas,0,70);ink.fillStyle='#a4e5dd';ink.font='16px monospace';ink.fillText('ERGOSPHERE / PHOTON LAB',24,30);ink.font='12px monospace';ink.fillText('Schwarzschild null geodesic · b = '+b.toFixed(3)+' M · '+ray.outcome,24,52);ink.fillText('Coordinate diagram · G = c = M = 1',24,plate.height-38);ink.fillText('domcampese.github.io/ergosphere',24,plate.height-18);plate.toBlob(blob=>{if(!blob)return;const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='ergosphere-photon-'+b.toFixed(3)+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);$('labStatus').textContent='Trajectory saved.';});};
  $('shareRay').onclick=async()=>{const url=new URL(location.href);url.hash='photon='+b.toFixed(3);try{await navigator.clipboard.writeText(url.href);$('labStatus').textContent='Experiment link copied.';}catch{history.replaceState(null,'',url);$('labStatus').textContent='Share this page’s address to send the experiment.';}};
  new ResizeObserver(size).observe(canvas);
  function fromLink(){const match=location.hash.match(/^#photon=(\d+(?:\.\d+)?)$/);if(match){const value=Number(match[1]);if(value>=2.8&&value<=10){$('impact').value=value;open();update();}}}
  addEventListener('hashchange',fromLink);fromLink();
})();
