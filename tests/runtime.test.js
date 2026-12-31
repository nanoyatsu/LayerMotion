import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Animator,validateModel,affine,multiply,transform,inverse,sampleTrack,makeGrid,warpPoint,triangleMatrix,DEFAULT_LIMITS,resolveLimits,LayerMotion,CanvasLayerMotion} from '../src/engine.js';
const model=()=>JSON.parse(fs.readFileSync(new URL('../demo/model.json',import.meta.url),'utf8'));
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
test('demo model validates, unique ids and independent image layers',()=>{const c=validateModel(model());assert.equal(c.version,1);assert.ok(c.nodes.filter(n=>n.image).length>=15);});
test('reject duplicate node and malformed image grid',()=>{let c=model();c.nodes.push({...c.nodes[0]});assert.throws(()=>validateModel(c),/duplicate/);c=model();c.nodes.find(n=>n.image).grid=[32,0];assert.throws(()=>validateModel(c),/grid/);});
test('reject missing parents and cycles',()=>{let c=model();c.nodes[0].parent='missing';assert.throws(()=>validateModel(c),/parent/);c=model();c.nodes[0].parent='headGroup';assert.throws(()=>validateModel(c),/cycle/);});
test('reject unsafe ids, nonfinite values and invalid references',()=>{let c=model();c.nodes[0].id='constructor';assert.throws(()=>validateModel(c),/id/);c=model();c.width=Infinity;assert.throws(()=>validateModel(c),/dimensions/);c=model();c.nodes[0].bindings=[{param:'missing',target:'x',amount:1}];assert.throws(()=>validateModel(c),/binding/);});
test('hierarchical affine composition and inverse',()=>{const a=affine(5,-4,42,2,3),b=affine(30,12,-7,.5,1.1);const ab=multiply(a,b),q=transform(b,7,9),r=transform(a,...q),p=transform(ab,7,9);near(p[0],r[0]);near(p[1],r[1]);const orig=transform(inverse(ab),...p);near(orig[0],7);near(orig[1],9);assert.equal(inverse(affine(0,0,0,0,1)),null);});
test('grid count, UV and winding',()=>{const g=makeGrid(5,6);assert.equal(g.uv.length,6*7*2);assert.equal(g.indices.length,5*6*6);assert.deepEqual([...g.uv.slice(0,2)],[0,0]);assert.deepEqual([...g.uv.slice(-2)],[1,1]);assert.ok(Math.max(...g.indices)<42);});
test('warp bend keeps root fixed and smoothly moves tip',()=>{const r={x:0,y:0,w:20,h:100},warps=[{param:'x',dx:30,axis:'v'}];assert.deepEqual(warpPoint(r,warps,{x:1},.5,0),[10,0]);assert.deepEqual(warpPoint(r,warps,{x:1},.5,1),[40,100]);near(warpPoint(r,warps,{x:1},.5,.5)[0],25);});
test('track interpolation continuous and bounded',()=>{const k=[[0,0],[1,1],[2,0]];near(sampleTrack(k,.5),.5);near(sampleTrack(k,1),1);near(sampleTrack(k,1+1e-8),1);near(sampleTrack(k,-1),0);});
test('driver updates hierarchy and clamp',()=>{const a=new Animator(model());a.setParameter('lookX',100);for(let i=0;i<120;i++)a.update(1/60);near(a.getParameter('lookX'),1);assert.ok(a.matrices.get('headGroup')[4]>380);assert.throws(()=>a.setParameter('constructor',1),/unknown/);});
test('blinks and greeting tracks play, stop and return',()=>{const a=new Animator(model());a.play('greet',{fade:0});for(let i=0;i<40;i++)a.update(1/60);assert.ok(a.getParameter('smile')>.7);for(let i=0;i<160;i++)a.update(1/60);assert.ok(a.getParameter('smile')<.1);a.play('idle');a.stop('idle',0);assert.equal(a.clips.size,0);});
test('fixed substep spring stable during large dt and interruption',()=>{const a=new Animator(model());a.setParameter('lookX',1,{immediate:true});let max=0;for(let i=0;i<120;i++){a.update(i%8===0?5:1/60);const v=a.getParameter('earSwing');assert.ok(Number.isFinite(v)&&v>=-1&&v<=1);max=Math.max(max,Math.abs(v));}assert.ok(max>.6);a.setParameter('lookX',0);for(let i=0;i<200;i++)a.update(1/60);assert.ok(Math.abs(a.getParameter('earSwing'))<.001);});
test('ellipse hit test uses actual parent transforms and draw order',()=>{const a=new Animator(model());let p=transform(a.matrices.get('head'),0,0);assert.equal(a.hitTest(...p),'head');assert.equal(a.hitTest(-100,-100),null);a.setParameter('tilt',1,{immediate:true});a.computeMatrices();p=transform(a.matrices.get('head'),50,20);assert.equal(a.hitTest(...p),'head');});
test('reset recovers base state and clamps spring',()=>{const a=new Animator(model());a.setParameter('tug',1);a.play('greet');a.update(.05);a.reset();assert.deepEqual(a.state().motions,[]);assert.equal(a.getParameter('tug'),0);});

test('Canvas2D triangles share renderer coordinate mapping',()=>{const s=[5,8,15,8,5,18],d=[40,25,60,30,42,65],m=triangleMatrix(s,d);for(let i=0;i<6;i+=2){const p=transform(m,s[i],s[i+1]);near(p[0],d[i]);near(p[1],d[i+1]);}});

const many=(n,makeNode=i=>({id:`node${i}`}))=>({version:1,width:128,height:128,nodes:Array.from({length:n},(_,i)=>makeNode(i)),parameters:{},springs:[],motions:{}});
test('default accepts more than 256 nodes; host override controls cap, model cannot override it',()=>{
  assert.equal(validateModel(many(600)).nodes.length,600);
  assert.throws(()=>validateModel(many(DEFAULT_LIMITS.maxNodes+1)),/maxNodes/);
  assert.equal(validateModel(many(1200),{maxNodes:1200}).nodes.length,1200);
  assert.throws(()=>validateModel({...many(11),limits:{maxNodes:999}},{maxNodes:10}),/maxNodes/);
  for(const limits of [{maxNodes:0},{maxNodes:Infinity},{maxNodes:3.5},{unknown:1}])assert.throws(()=>resolveLimits(limits),/resource limit/i);
});
test('deep unordered parent graphs resolve without recursive stack growth',()=>{
  const c=many(12000,i=>({id:`node${i}`,x:1,...(i===11999?{}:{parent:`node${i+1}`})}));
  const a=new Animator(c,{maxNodes:12000});
  assert.equal(a.matrices.get('node0')[4],12000);
  c.nodes.at(-1).parent='node0';assert.throws(()=>validateModel(c,{maxNodes:12000}),/cycle/);
});
const layers=(n,grid=[1,1])=>many(n,i=>({id:`node${i}`,image:'demo.png',rect:{x:0,y:0,w:8,h:8},grid,opacity:i%2}));
test('total (not just visible) drawable, mesh and encoded image budgets are checked',()=>{
  const c=layers(300,[2,3]);assert.equal(validateModel(c).nodes.length,300);
  const a=new Animator(c);const u=a.getBudgetUsage();
  assert.equal(u.drawables,300);assert.equal(u.visibleDrawables,150);
  assert.equal(u.meshVertices,3600);assert.equal(u.meshTriangles,3600);
  assert.equal(u.visibleMeshTriangles,1800);assert.equal(u.estimatedDrawCalls,150);
  assert.throws(()=>validateModel(c,{maxDrawables:299}),/maxDrawables/);
  assert.throws(()=>validateModel(c,{maxMeshVertices:3599}),/maxMeshVertices/);
  assert.throws(()=>validateModel(c,{maxMeshTriangles:3599}),/maxMeshTriangles/);
  assert.throws(()=>validateModel(c,{maxEncodedAssetChars:100}),/maxEncodedAssetChars/);
  assert.throws(()=>validateModel(layers(1,[33,1])),/grid/);
});
test('texture accounting uses decoded RGBA per allocation; rejects before increasing total',()=>{
  const a=new Animator(layers(2),{maxTextureBytes:512});
  a.reserveTexture(8,8,'a');a.reserveTexture(8,8,'b');
  assert.equal(a.getBudgetUsage().textureBytes,512);
  assert.throws(()=>a.reserveTexture(1,1,'c'),/maxTextureBytes/);
  assert.equal(a.getBudgetUsage().textureBytes,512);
  assert.throws(()=>a.reserveTexture(9,1,'d',8),/Texture too large/);
});
test('Canvas2D load enforces texture budget and disposes partial runtime on rejection',async()=>{
  const original=globalThis.Image;
  globalThis.Image=class {width=8;height=8;set src(_){queueMicrotask(()=>this.onload());}};
  try{
    const canvas={getContext:()=>({})};
    const a=await LayerMotion.create(canvas,layers(2),{backend:'canvas2d',limits:{maxTextureBytes:512}});
    assert.equal(a.getBudgetUsage().textureBytes,512);
    a.dispose();assert.equal(a.getBudgetUsage().textureBytes,0);
    await assert.rejects(LayerMotion.create(canvas,layers(3),{backend:'canvas2d',limits:{maxTextureBytes:512}}),/maxTextureBytes/);
  }finally{globalThis.Image=original;}
});
