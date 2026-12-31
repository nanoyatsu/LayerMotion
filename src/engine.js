/** LayerMotion - a compact data-driven browser 2D animation runtime. */
const LIMIT = 4096;
const finite = (v, fallback=0) => Number.isFinite(v) ? v : fallback;
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
const mix = (a,b,t) => a+(b-a)*t;
const smooth = t => t*t*(3-2*t);
const radians = d => d*Math.PI/180;
const safeId = s => typeof s==='string' && /^[a-zA-Z][\w-]{0,63}$/.test(s) && !['constructor','prototype','__proto__'].includes(s);
const assert = (ok,msg) => {if(!ok) throw Error(msg);};
const clone = obj => JSON.parse(JSON.stringify(obj));
const num = (v,a,b) => Number.isFinite(v)&&v>=a&&v<=b;
const fields = new Set(['x','y','rotation','scaleX','scaleY','opacity']);
// Resource policy belongs to the host, never to imported model JSON.
export const DEFAULT_LIMITS=Object.freeze({
  maxNodes:1024,maxDrawables:512,maxParameters:128,maxSprings:64,
  maxMeshVertices:200000,maxMeshTriangles:300000,
  maxTextureBytes:256*1024*1024,maxEncodedAssetChars:96*1024*1024
});
export function resolveLimits(overrides={}){
  assert(overrides&&typeof overrides==='object'&&!Array.isArray(overrides),'Invalid resource limits');
  const limits={...DEFAULT_LIMITS};
  for(const [key,value] of Object.entries(overrides)){
    assert(Object.hasOwn(limits,key)&&Number.isSafeInteger(value)&&value>0,`Invalid resource limit ${key}`);
    limits[key]=value;
  }
  return Object.freeze(limits);
}
function budget(key,used,limits){assert(used<=limits[key],`Resource budget exceeded: ${key} (${used} > ${limits[key]})`);}
function modelUsage(nodes){
  const u={nodes:nodes.length,drawables:0,meshVertices:0,meshTriangles:0,encodedAssetChars:0};
  for(const n of nodes)if(n.image!==undefined){
    const [x,y]=n.grid??[1,1];
    u.drawables++;u.meshVertices+=(x+1)*(y+1);u.meshTriangles+=2*x*y;u.encodedAssetChars+=n.image.length;
  }
  return u;
}
// Iterative parent-first ordering, O(nodes), also rejects missing parents/cycles.
function orderedNodes(nodes){
  const byId=new Map(nodes.map(n=>[n.id,n])),done=new Set(),order=[];
  for(const n of nodes){
    let curr=n;const chain=[],seen=new Set();
    while(curr&&!done.has(curr.id)){
      assert(!seen.has(curr.id),`parent cycle at ${n.id}`);seen.add(curr.id);chain.push(curr);
      if(curr.parent===undefined)break;
      assert(byId.has(curr.parent),`missing parent at ${curr.id}`);curr=byId.get(curr.parent);
    }
    while(chain.length){const item=chain.pop();done.add(item.id);order.push(item);}
  }
  return order;
}
export function validateModel(raw,overrides={}) {
  const limits=resolveLimits(overrides);
  assert(raw && typeof raw==='object'&&!Array.isArray(raw)&&raw.version===1,'version must equal 1');
  assert(num(raw.width,1,LIMIT)&&num(raw.height,1,LIMIT),'invalid canvas dimensions');
  assert(Array.isArray(raw.nodes),'nodes must be an array');
  budget('maxNodes',raw.nodes.length,limits);
  // Check referenced text before copying a potentially large embedded model.
  let encoded=0;
  for(const n of raw.nodes)if(typeof n?.image==='string'){encoded+=n.image.length;budget('maxEncodedAssetChars',encoded,limits);}
  const c=clone(raw), params=c.parameters??{}; c.parameters=params;
  assert(params&&typeof params==='object'&&!Array.isArray(params),'invalid parameters');budget('maxParameters',Object.keys(params).length,limits);
  for(const [id,p] of Object.entries(params)){
    assert(safeId(id)&&p&&num(p.min,-LIMIT,LIMIT)&&num(p.max,-LIMIT,LIMIT)&&p.max>p.min&&num(p.default,p.min,p.max),`invalid parameter ${id}`);
    assert(p.response===undefined||num(p.response,0,60),`invalid response ${id}`);
  }

  const ids=new Set();
  for(const n of c.nodes){
    assert(n&&safeId(n.id)&&!ids.has(n.id),'invalid or duplicate node id');ids.add(n.id);
    for(const k of ['x','y','rotation','scaleX','scaleY','opacity','order']) assert(n[k]===undefined||num(n[k],-LIMIT,LIMIT),`invalid ${n.id}.${k}`);
    if(n.image!==undefined){
      assert(typeof n.image==='string'&&n.image.length>0&&n.image.length<=4_000_000,`invalid image ${n.id}`);
      assert(n.rect&&num(n.rect.x,-LIMIT,LIMIT)&&num(n.rect.y,-LIMIT,LIMIT)&&num(n.rect.w,1,LIMIT)&&num(n.rect.h,1,LIMIT),`invalid rect ${n.id}`);
      n.grid=n.grid??[1,1];assert(Array.isArray(n.grid)&&n.grid.length===2&&n.grid.every(v=>Number.isInteger(v)&&v>=1&&v<=32),`invalid grid ${n.id}`);
    }
    for(const b of n.bindings??[]){
      assert(b&&Object.hasOwn(params,b.param)&&fields.has(b.target)&&num(b.amount,-LIMIT,LIMIT),`invalid binding ${n.id}`);
    }
    for(const w of n.warps??[]){
      assert(n.image&&w&&Object.hasOwn(params,w.param)&&num(w.dx??0,-LIMIT,LIMIT)&&num(w.dy??0,-LIMIT,LIMIT),`invalid warp ${n.id}`);
      assert(['u','v','center'].includes(w.axis??'v')&&num(w.start??0,0,1)&&num(w.end??1,0,1)&&(w.start??0)!==(w.end??1)&&num(w.power??1,.25,4),`invalid warp falloff ${n.id}`);
    }
    if(n.hit){assert(n.hit.type==='ellipse'&&num(n.hit.x,-LIMIT,LIMIT)&&num(n.hit.y,-LIMIT,LIMIT)&&num(n.hit.rx,1,LIMIT)&&num(n.hit.ry,1,LIMIT),`invalid hit ${n.id}`);}
  }
  orderedNodes(c.nodes);
  const usage=modelUsage(c.nodes);
  budget('maxDrawables',usage.drawables,limits);
  budget('maxMeshVertices',usage.meshVertices,limits);
  budget('maxMeshTriangles',usage.meshTriangles,limits);
  budget('maxEncodedAssetChars',usage.encodedAssetChars,limits);
  c.springs=c.springs??[];const springTargets=new Set();
  assert(Array.isArray(c.springs),'invalid springs');budget('maxSprings',c.springs.length,limits);
  for(const s of c.springs){assert(s&&Object.hasOwn(params,s.source)&&Object.hasOwn(params,s.target)&&s.source!==s.target&&!springTargets.has(s.target),`invalid spring ${s?.target}`);springTargets.add(s.target);assert(num(s.stiffness,1,300)&&num(s.damping,1,50)&&num(s.amount,-4,4),`invalid spring constants ${s.target}`);}
  for(const s of c.springs) assert(!springTargets.has(s.source),'spring-to-spring chains not supported');
  c.motions=c.motions??{};assert(typeof c.motions==='object'&&!Array.isArray(c.motions),'invalid motions');
  for(const [id,m] of Object.entries(c.motions)){
    assert(safeId(id)&&m&&num(m.duration,.01,300)&&m.tracks&&typeof m.tracks==='object',`invalid motion ${id}`);
    for(const [p,keys] of Object.entries(m.tracks)){
      assert(Object.hasOwn(params,p)&&Array.isArray(keys)&&keys.length>=1&&keys.length<=4096,`invalid track ${id}.${p}`);
      let last=-1;for(const k of keys){assert(Array.isArray(k)&&k.length===2&&num(k[0],0,m.duration)&&k[0]>last&&num(k[1],params[p].min,params[p].max),`invalid key ${id}.${p}`);last=k[0];}
    }
  }
  return c;
}
// Affine 2x3 matrices: [a,b,c,d,tx,ty], column-vector convention.
export function affine(x,y,rot=0,sx=1,sy=1){const c=Math.cos(radians(rot)),s=Math.sin(radians(rot));return [c*sx,s*sx,-s*sy,c*sy,x,y];}
export function multiply(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
export function transform(m,x,y){return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];}
export function inverse(m){const d=m[0]*m[3]-m[1]*m[2];if(Math.abs(d)<1e-9)return null;const a=m[3]/d,b=-m[1]/d,c=-m[2]/d,e=m[0]/d;return [a,b,c,e,-a*m[4]-c*m[5],-b*m[4]-e*m[5]];}
export function sampleTrack(keys,t){if(t<=keys[0][0])return keys[0][1];for(let i=1;i<keys.length;i++)if(t<=keys[i][0])return mix(keys[i-1][1],keys[i][1],smooth((t-keys[i-1][0])/(keys[i][0]-keys[i-1][0])));return keys.at(-1)[1];}
export function makeGrid(nx,ny){const uv=new Float32Array((nx+1)*(ny+1)*2),indices=new Uint16Array(nx*ny*6);let k=0;for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){uv[k++]=i/nx;uv[k++]=j/ny;}k=0;for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;indices.set([a,b,c,b,d,c],k);k+=6;}return {uv,indices};}
export function warpPoint(rect, warps, params,u,v){let x=rect.x+rect.w*u,y=rect.y+rect.h*v;for(const w of warps??[]){const q=w.axis==='u'?u:w.axis==='center'?1-Math.abs(2*u-1):v;const t=clamp((q-(w.start??0))/((w.end??1)-(w.start??0)),0,1);const f=Math.pow(smooth(t),w.power??1)*params[w.param];x+=finite(w.dx)*f;y+=finite(w.dy)*f;}return [x,y];}
export class Animator {
  constructor(config,limits={}){this.limits=resolveLimits(limits);this.model=validateModel(config,this.limits);this.parentOrder=orderedNodes(this.model.nodes);this.modelUsage=modelUsage(this.model.nodes);this.textureBytes=0;this.values=Object.create(null);this.targets=Object.create(null);for(const [id,p] of Object.entries(this.model.parameters))this.values[id]=this.targets[id]=p.default;this.springState=this.model.springs.map(s=>({config:s,position:this.values[s.target],velocity:0}));this.clips=new Map();this.acc=0;this.matrices=new Map();this.opacity=new Map();this.nodeMap=new Map(this.model.nodes.map(n=>[n.id,n]));this.sorted=this.model.nodes.slice().sort((a,b)=>(a.order??0)-(b.order??0));this.computeMatrices();}
  setParameter(id,value,{immediate=false}={}){const p=this.model.parameters[id];if(!Object.hasOwn(this.model.parameters,id)||!Number.isFinite(value))throw Error(`unknown/invalid parameter ${id}`);this.targets[id]=clamp(value,p.min,p.max);if(immediate)this.values[id]=this.targets[id];}
  getParameter(id){if(!Object.hasOwn(this.model.parameters,id))throw Error(`unknown parameter ${id}`);return this.values[id];}
  play(id,{loop,fade=.2}={}){const m=this.model.motions[id];if(!Object.hasOwn(this.model.motions,id))throw Error(`unknown motion ${id}`);this.clips.set(id,{id,m,time:0,age:0,loop:loop??!!m.loop,fade:Math.max(0,fade),stopAge:null,stopFade:0});}
  stop(id,fade=.2){const c=this.clips.get(id);if(c){if(fade<=0)this.clips.delete(id);else {c.stopAge=0;c.stopFade=fade;}}}
  reset(){this.clips.clear();for(const [id,p] of Object.entries(this.model.parameters))this.targets[id]=this.values[id]=p.default;for(const s of this.springState){s.position=this.values[s.config.target];s.velocity=0;}this.acc=0;this.computeMatrices();}
  update(seconds){const dt=clamp(finite(seconds),0,.05);const proposed=Object.assign(Object.create(null),this.targets);
    for(const [id,c] of this.clips){c.age+=dt;c.time+=dt;if(c.stopAge!==null)c.stopAge+=dt;const t=c.loop?c.time%c.m.duration:Math.min(c.time,c.m.duration);let gain=c.fade===0?1:clamp(c.age/c.fade,0,1);if(c.stopAge!==null)gain*=clamp(1-c.stopAge/c.stopFade,0,1);else if(!c.loop&&c.fade>0)gain*=clamp((c.m.duration-c.time)/c.fade,0,1);for(const [p,k] of Object.entries(c.m.tracks))proposed[p]=mix(proposed[p],sampleTrack(k,t),gain);if((!c.loop&&c.time>=c.m.duration)||(c.stopAge!==null&&c.stopAge>=c.stopFade))this.clips.delete(id);}
    for(const [id,p] of Object.entries(this.model.parameters)){const target=clamp(proposed[id],p.min,p.max);this.values[id]=p.response?mix(this.values[id],target,1-Math.exp(-p.response*dt)):target;}
    this.acc+=dt;const step=1/120;while(this.acc>=step){for(const s of this.springState){const c=s.config,p=this.model.parameters[c.target],source=this.model.parameters[c.source];const target=clamp(p.default+(this.values[c.source]-source.default)*c.amount,p.min,p.max);s.velocity+=(c.stiffness*(target-s.position)-c.damping*s.velocity)*step;s.position+=s.velocity*step;const constrained=clamp(s.position,p.min,p.max);if(constrained!==s.position){s.position=constrained;s.velocity=0;}}this.acc-=step;}
    for(const s of this.springState)this.values[s.config.target]=s.position;this.computeMatrices();}
  computeMatrices(){this.matrices.clear();this.opacity.clear();for(const n of this.parentOrder){const v={x:n.x??0,y:n.y??0,rotation:n.rotation??0,scaleX:n.scaleX??1,scaleY:n.scaleY??1,opacity:n.opacity??1};for(const b of n.bindings??[])v[b.target]+=this.values[b.param]*b.amount;let m=affine(v.x,v.y,v.rotation,v.scaleX,v.scaleY),a=clamp(v.opacity,0,1);if(n.parent){m=multiply(this.matrices.get(n.parent),m);a*=this.opacity.get(n.parent);}this.matrices.set(n.id,m);this.opacity.set(n.id,a);}}
  reserveTexture(width,height,id,maxSize=Infinity){
    assert(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width*height<=16_777_216&&width<=maxSize&&height<=maxSize,`Texture too large: ${id}`);
    const bytes=width*height*4,next=this.textureBytes+bytes;
    budget('maxTextureBytes',next,this.limits);this.textureBytes=next;
  }
  getBudgetUsage(){
    let visibleDrawables=0,visibleMeshVertices=0,visibleMeshTriangles=0,estimatedDrawCalls=0;
    for(const n of this.model.nodes)if(n.image!==undefined&&this.opacity.get(n.id)>0){
      const [x,y]=n.grid,triangles=2*x*y;
      visibleDrawables++;visibleMeshVertices+=(x+1)*(y+1);visibleMeshTriangles+=triangles;
      const warped=(n.warps??[]).some(w=>Math.abs(this.values[w.param])>0.0001);
      estimatedDrawCalls+=this.backend==='canvas2d'&&warped?triangles:1;
    }
    return {...this.modelUsage,textureBytes:this.textureBytes,visibleDrawables,visibleMeshVertices,visibleMeshTriangles,estimatedDrawCalls,limits:{...this.limits}};
  }
  hitTest(x,y){for(let i=this.sorted.length-1;i>=0;i--){const n=this.sorted[i];if(!n.hit||this.opacity.get(n.id)<.05)continue;const inv=inverse(this.matrices.get(n.id));if(!inv)continue;const [px,py]=transform(inv,x,y),h=n.hit;if(((px-h.x)/h.rx)**2+((py-h.y)/h.ry)**2<=1)return n.id;}return null;}
  state(){return {parameters:{...this.values},targets:{...this.targets},motions:[...this.clips.keys()]};}
}
function shader(gl,type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const msg=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(msg);}return s;}
function program(gl){const a=shader(gl,gl.VERTEX_SHADER,`attribute vec2 a_position; attribute vec2 a_uv; varying vec2 v_uv; uniform vec2 u_scene; void main(){vec2 p=a_position/u_scene*2.0-1.0;gl_Position=vec4(p.x,-p.y,0.,1.);v_uv=a_uv;}`),b=shader(gl,gl.FRAGMENT_SHADER,`precision mediump float; varying vec2 v_uv; uniform sampler2D u_image; uniform float u_opacity; void main(){vec4 c=texture2D(u_image,v_uv);gl_FragColor=vec4(c.rgb,c.a*u_opacity);}`),p=gl.createProgram();gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);gl.deleteShader(a);gl.deleteShader(b);if(!gl.getProgramParameter(p,gl.LINK_STATUS)){const msg=gl.getProgramInfoLog(p);gl.deleteProgram(p);throw Error(msg);}return p;}
function loadImage(url){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('Image load failed'));im.src=url;});}
export class LayerMotion extends Animator {
  static async create(canvas,config,{resolveAsset=path=>path,backend="auto",limits={}}={}){let runtime;if(backend==="canvas2d")runtime=new CanvasLayerMotion(canvas,config,limits);else{try{runtime=new LayerMotion(canvas,config,limits);}catch(err){if(backend!=="auto"||err.message!=="WebGL unavailable")throw err;runtime=new CanvasLayerMotion(canvas,config,limits);}}try{await runtime.load(resolveAsset);return runtime;}catch(err){runtime.dispose();throw err;}}
  constructor(canvas,config,limits={}){super(config,limits);this.canvas=canvas;this.backend="webgl";this.gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true});if(!this.gl)throw Error('WebGL unavailable');this.program=program(this.gl);this.drawables=[];this.disposed=false;const gl=this.gl,p=this.program;this.locations={position:gl.getAttribLocation(p,'a_position'),uv:gl.getAttribLocation(p,'a_uv'),scene:gl.getUniformLocation(p,'u_scene'),image:gl.getUniformLocation(p,'u_image'),opacity:gl.getUniformLocation(p,'u_opacity')};}
  async load(resolveAsset){const gl=this.gl;for(const n of this.sorted){if(!n.image)continue;const url=await resolveAsset(n.image);const im=await loadImage(url);if(this.disposed)throw Error('Runtime disposed');this.reserveTexture(im.width,im.height,n.id,gl.getParameter(gl.MAX_TEXTURE_SIZE));const grid=makeGrid(...n.grid),d={n,grid,positions:new Float32Array(grid.uv.length),texture:gl.createTexture(),pos:gl.createBuffer(),uv:gl.createBuffer(),index:gl.createBuffer()};this.drawables.push(d);gl.bindTexture(gl.TEXTURE_2D,d.texture);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);gl.bindBuffer(gl.ARRAY_BUFFER,d.uv);gl.bufferData(gl.ARRAY_BUFFER,grid.uv,gl.STATIC_DRAW);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,d.index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,grid.indices,gl.STATIC_DRAW);if(gl.getError()!==gl.NO_ERROR)throw Error(`WebGL allocation failed: ${n.id}`);}}
  viewport(){const {width:w,height:h}=this.model,bw=this.canvas.width,bh=this.canvas.height,s=Math.min(bw/w,bh/h),vw=Math.round(w*s),vh=Math.round(h*s);return {x:Math.round((bw-vw)/2),y:Math.round((bh-vh)/2),width:vw,height:vh};}
  screenToModel(clientX,clientY){const b=this.canvas.getBoundingClientRect(),v=this.viewport();return [( (clientX-b.left)*this.canvas.width/b.width-v.x)*this.model.width/v.width,((clientY-b.top)*this.canvas.height/b.height-v.y)*this.model.height/v.height];}
  render(){if(this.disposed||this.gl.isContextLost())return;const gl=this.gl,L=this.locations,v=this.viewport();gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.viewport(v.x,v.y,v.width,v.height);gl.useProgram(this.program);gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.uniform2f(L.scene,this.model.width,this.model.height);gl.uniform1i(L.image,0);gl.activeTexture(gl.TEXTURE0);
    for(const d of this.drawables){const n=d.n,a=this.opacity.get(n.id);if(a<=0)continue;const m=this.matrices.get(n.id);for(let j=0;j<d.grid.uv.length;j+=2){const [x,y]=warpPoint(n.rect,n.warps,this.values,d.grid.uv[j],d.grid.uv[j+1]),p=transform(m,x,y);d.positions[j]=p[0];d.positions[j+1]=p[1];}gl.bindBuffer(gl.ARRAY_BUFFER,d.pos);gl.bufferData(gl.ARRAY_BUFFER,d.positions,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(L.position);gl.vertexAttribPointer(L.position,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,d.uv);gl.enableVertexAttribArray(L.uv);gl.vertexAttribPointer(L.uv,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,d.index);gl.bindTexture(gl.TEXTURE_2D,d.texture);gl.uniform1f(L.opacity,a);gl.drawElements(gl.TRIANGLES,d.grid.indices.length,gl.UNSIGNED_SHORT,0);}}
  dispose(){if(this.disposed)return;this.disposed=true;const gl=this.gl;for(const d of this.drawables){gl.deleteTexture(d.texture);gl.deleteBuffer(d.pos);gl.deleteBuffer(d.uv);gl.deleteBuffer(d.index);}gl.deleteProgram(this.program);this.drawables=[];this.textureBytes=0;}
}
/** Draw one textured affine triangle using Canvas2D clipping. */
export function triangleMatrix(source,dest){const s=[source[2]-source[0],source[3]-source[1],source[4]-source[0],source[5]-source[1],source[0],source[1]],d=[dest[2]-dest[0],dest[3]-dest[1],dest[4]-dest[0],dest[5]-dest[1],dest[0],dest[1]],inv=inverse(s);return inv?multiply(d,inv):null;}
/** Same data, animation and hit logic on browsers where WebGL is unavailable. */
export class CanvasLayerMotion extends Animator {
  constructor(canvas,config,limits={}){super(config,limits);this.canvas=canvas;this.backend='canvas2d';this.ctx=canvas.getContext('2d',{alpha:true});if(!this.ctx)throw Error('Neither WebGL nor Canvas2D available');this.drawables=[];this.disposed=false;}
  async load(resolveAsset){for(const n of this.sorted){if(!n.image)continue;const image=await loadImage(await resolveAsset(n.image));if(this.disposed)throw Error('Runtime disposed');this.reserveTexture(image.width,image.height,n.id);const grid=makeGrid(...n.grid);this.drawables.push({n,image,grid,positions:new Float32Array(grid.uv.length)});}}
  viewport(){const {width:w,height:h}=this.model,bw=this.canvas.width,bh=this.canvas.height,s=Math.min(bw/w,bh/h),vw=Math.round(w*s),vh=Math.round(h*s);return {x:Math.round((bw-vw)/2),y:Math.round((bh-vh)/2),width:vw,height:vh};}
  screenToModel(clientX,clientY){const b=this.canvas.getBoundingClientRect(),v=this.viewport();return [((clientX-b.left)*this.canvas.width/b.width-v.x)*this.model.width/v.width,((clientY-b.top)*this.canvas.height/b.height-v.y)*this.model.height/v.height];}
  render(){if(this.disposed)return;const c=this.ctx,v=this.viewport();c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.canvas.width,this.canvas.height);c.setTransform(v.width/this.model.width,0,0,v.height/this.model.height,v.x,v.y);c.save();c.beginPath();c.rect(0,0,this.model.width,this.model.height);c.clip();c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    for(const d of this.drawables){const n=d.n,a=this.opacity.get(n.id),m=this.matrices.get(n.id),r=n.rect;if(a<=0)continue;c.globalAlpha=a;const warped=(n.warps??[]).some(w=>Math.abs(this.values[w.param])>0.0001);if(!warped){c.save();c.transform(...m);c.drawImage(d.image,r.x,r.y,r.w,r.h);c.restore();continue;}
      const uv=d.grid.uv,idx=d.grid.indices,p=d.positions;for(let j=0;j<uv.length;j+=2){const [x,y]=warpPoint(r,n.warps,this.values,uv[j],uv[j+1]),q=transform(m,x,y);p[j]=q[0];p[j+1]=q[1];}
      for(let i=0;i<idx.length;i+=3){const ia=idx[i]*2,ib=idx[i+1]*2,ic=idx[i+2]*2;const src=[uv[ia]*d.image.width,uv[ia+1]*d.image.height,uv[ib]*d.image.width,uv[ib+1]*d.image.height,uv[ic]*d.image.width,uv[ic+1]*d.image.height],dst=[p[ia],p[ia+1],p[ib],p[ib+1],p[ic],p[ic+1]],t=triangleMatrix(src,dst);if(!t)continue;// Expand only the clip, not the affine mapping. This suppresses anti-aliased cracks between adjacent triangles.
      const cx=(dst[0]+dst[2]+dst[4])/3,cy=(dst[1]+dst[3]+dst[5])/3;
      let minD=Infinity;for(let k=0;k<6;k+=2){const j=(k+2)%6,ex=dst[j]-dst[k],ey=dst[j+1]-dst[k+1],len=Math.hypot(ex,ey);if(len>1e-6)minD=Math.min(minD,Math.abs(ex*(cy-dst[k+1])-ey*(cx-dst[k]))/len);}
      const expand=1+Math.min(1,0.85/Math.max(.001,minD));
      c.save();c.beginPath();c.moveTo(cx+(dst[0]-cx)*expand,cy+(dst[1]-cy)*expand);c.lineTo(cx+(dst[2]-cx)*expand,cy+(dst[3]-cy)*expand);c.lineTo(cx+(dst[4]-cx)*expand,cy+(dst[5]-cy)*expand);c.closePath();c.clip();c.transform(...t);c.drawImage(d.image,0,0);c.restore();}
    }c.restore();c.globalAlpha=1;}
  dispose(){this.disposed=true;this.drawables=[];this.textureBytes=0;}
}
