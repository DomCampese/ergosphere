const {test}=require('node:test');
const assert=require('node:assert/strict');
const {trace,critical}=require('../photon-physics.js');
test('capture boundary is 3 sqrt(3) M',()=>{
  for(const b of [2.8,4.6,critical-.0001]) assert.equal(trace(b).outcome,'Captured');
  for(const b of [critical+.0001,5.205,7.5,10]) assert.equal(trace(b).outcome,'Escaped');
});
test('near-critical ray loops and approaches photon sphere',()=>{
  const r=trace(critical+.00001);
  assert.ok(r.turn>2*Math.PI);assert.ok(Math.abs(r.minR-3)<.01);
});
test('escape closest approach obeys b² = r³/(r-2)',()=>{
  for(const b of [5.205,6,8,10]) {const {minR:r}=trace(b);assert.ok(Math.abs(r*r*r/(r-2)-b*b)<.001);}
});
test('step refinement converges for the knife-edge preset',()=>{
  const a=trace(5.205),b=trace(5.205,.00075);
  assert.ok(Math.abs(a.minR-b.minR)<.0001);assert.ok(Math.abs(a.turn-b.turn)<.002);
});
test('invalid input is rejected and trajectories stay finite',()=>{
  for(const b of [NaN,Infinity,-1,0])assert.throws(()=>trace(b),RangeError);
  for(const b of [2.8,critical,5.205,10])assert.ok(trace(b).points.flat().every(Number.isFinite));
});
