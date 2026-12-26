/* Equatorial Schwarzschild null geodesics, G = c = M = 1.
   u = 1/r, u'' + u = 3u². At infinity u(0)=0, u'(0)=1/b.
   Fixed-step RK4; plotted Cartesian coordinates are a coordinate diagram,
   not an embedding or the apparent image seen by an observer. */
(function(root){
  const critical=3*Math.sqrt(3);
  function trace(b, step=.0015){
    if (!Number.isFinite(b)||b<.1||b>100) throw new RangeError('Impact parameter must be between 0.1 and 100 M');
    let u=0,v=1/b,phi=0,minR=Infinity;
    const points=[];
    const f=x=>3*x*x-x;
    for(let i=0;i<Math.ceil(8*Math.PI/step);i++){
      const a=v, A=f(u), c=v+step*A/2, C=f(u+step*a/2);
      const d=v+step*C/2, D=f(u+step*c/2), e=v+step*D, E=f(u+step*d);
      u+=step*(a+2*c+2*d+e)/6; v+=step*(A+2*C+2*D+E)/6; phi+=step;
      if(u<=0) return {points,outcome:'Escaped',minR,turn:phi-Math.PI};
      const r=1/u; minR=Math.min(minR,r);
      if(r<=30) points.push([-r*Math.cos(phi),r*Math.sin(phi)]);
      if(r<=2) return {points,outcome:'Captured',minR:2,turn:null};
    }
    return {points,outcome:'Orbiting',minR,turn:null};
  }
  root.PhotonPhysics={critical,trace};
  if(typeof module!=='undefined') module.exports=root.PhotonPhysics;
})(globalThis);
