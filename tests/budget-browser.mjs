// Offline browser integration tests using Chromium DevTools Protocol, no npm dependencies.
// Node 22+ with WebSocket. Set CHROMIUM_PATH to Chrome/Chromium executable.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const exe=process.env.CHROMIUM_PATH;
if(!exe)throw Error('Set CHROMIUM_PATH to a Chromium executable');
const root=resolve(tmpdir()),profile=await mkdtemp(join(root,'layermotion-budget-'));
const proc=spawn(exe,['--headless=new','--disable-gpu-sandbox','--no-first-run','--no-default-browser-check','--use-angle=swiftshader','--enable-unsafe-swiftshader','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore',windowsHide:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=30000){
  const end=Date.now()+timeout;
  while(Date.now()<end){try{const x=await fn();if(x)return x;}catch{}await sleep(100);}
  throw Error('Timed out waiting for browser or model');
}
let ws;const pending=new Map();let seq=0;
async function call(method,params={}){
  const id=++seq;return new Promise((res,rej)=>{const timer=setTimeout(()=>{pending.delete(id);rej(Error(method+' timeout'));},30000);pending.set(id,{res,rej,timer});ws.send(JSON.stringify({id,method,params}));});
}
async function evalJS(expression){
  const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
  return r.result.value;
}
const closed=new Promise(r=>proc.once('close',r));
try{
  const [port]=await until(async()=>String(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/));
  const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
  const pageErrors=[];
  ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.method==='Runtime.exceptionThrown')pageErrors.push(m.params.exceptionDetails.text);if(!m.id)return;const q=pending.get(m.id);if(!q)return;pending.delete(m.id);clearTimeout(q.timer);m.error?q.rej(Error(m.error.message)):q.res(m.result);});
  await call('Page.enable');await call('Runtime.enable');
  const url=pathToFileURL(resolve('standalone/LayerMotion.html')).href;
  for(const expected of ['webgl','canvas2d']){
    if(expected==='canvas2d')await call('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const base=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl'?null:base.call(this,type,...args);};})()`});
    await call('Page.navigate',{url});
    await until(()=>evalJS(`window.demo?.runtime?.backend===${JSON.stringify(expected)}&&demo.runtime.drawables.length===19`));
    const initial=await evalJS('demo.budgetUsage');assert.equal(initial.nodes,24);assert.equal(initial.drawables,19);assert.ok(initial.textureBytes>0);
    const result=await evalJS(`(async()=>{
      const img=document.createElement('canvas');img.width=img.height=4;const c=img.getContext('2d');c.fillStyle='#48a';c.fillRect(0,0,4,4);
      const data=img.toDataURL(); const model={version:1,name:'Budget test',width:128,height:128,parameters:{},springs:[],motions:{},nodes:[]};
      for(let i=0;i<20;i++)model.nodes.push({id:'group'+i});
      for(let i=0;i<300;i++)model.nodes.push({id:'layer'+i,parent:'group'+(i%20),image:data,rect:{x:(i%20)*6,y:Math.floor(i/20)*6,w:6,h:6}});
      const recipe=document.querySelector('#recipe'),settings=document.querySelector('#budgets'),apply=document.querySelector('#apply'),status=document.querySelector('#status');
      async function submit(recipeValue,limits,wantError){
        recipe.value=JSON.stringify(recipeValue);settings.value=JSON.stringify(limits);
        apply.click();
        for(let i=0;i<200;i++){await new Promise(r=>setTimeout(r,25));if(status.classList.contains('error')===wantError&&status.textContent!=='Loading layers…')return status.textContent;}
        throw Error('recipe load timed out: '+status.textContent);
      }
      const old=demo.runtime;
      const rejected=await submit(model,{maxNodes:256},true);if(demo.runtime!==old)throw Error('rejected model replaced current runtime');
      await submit(model,{maxNodes:400},false);
      const usage=demo.budgetUsage,active=demo.runtime;
      active.render();let pixels,glError=0;if(active.gl){const g=active.gl;pixels=new Uint8Array(active.canvas.width*active.canvas.height*4);g.readPixels(0,0,active.canvas.width,active.canvas.height,g.RGBA,g.UNSIGNED_BYTE,pixels);glError=g.getError();}else pixels=active.ctx.getImageData(0,0,active.canvas.width,active.canvas.height).data;
      const alpha=pixels.some((x,i)=>i%4===3&&x>0);
      const memRejected=await submit(model,{maxNodes:400,maxTextureBytes:1000},true);if(demo.runtime!==active)throw Error('texture rejection replaced current runtime');
      const big={...model,name:'Large node model',nodes:[...model.nodes,...Array.from({length:800},(_,i)=>({id:'extra'+i}))]};
      const defRejected=await submit(big,{},true);await submit(big,{maxNodes:1500},false);
      return {usage,alpha,glError,rejected,memRejected,defRejected,big:demo.budgetUsage};
    })()`);
    assert.equal(result.usage.nodes,320);assert.equal(result.usage.visibleDrawables,300);assert.equal(result.usage.textureBytes,19200);assert.equal(result.usage.meshTriangles,600);
    assert.match(result.rejected,/maxNodes/);assert.match(result.memRejected,/maxTextureBytes/);assert.match(result.defRejected,/maxNodes/);assert.equal(result.big.nodes,1120);assert.ok(result.alpha);assert.equal(result.glError,0);
    console.log(expected,'19-layer existing demo; 320 nodes / 300 visible layers rendered; 1120 nodes with override; low node/texture budget rollback PASS');
  }
  assert.deepEqual(pageErrors,[]);
  console.log('Browser budget checks PASS');
  await call('Browser.close').catch(()=>{});
}finally{
  if(ws?.readyState===WebSocket.OPEN)ws.close();
  await Promise.race([closed,sleep(5000)]);
  if(proc.exitCode===null){proc.kill();await Promise.race([closed,sleep(2000)]);}
  // Clean up only the directory returned by mkdtemp in this run.
  if(dirname(profile)===root&&profile.startsWith(join(root,'layermotion-budget-')))await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:250}).catch(()=>{});
}
