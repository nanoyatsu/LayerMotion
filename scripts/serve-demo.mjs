import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const arg=(key,fallback)=>process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:fallback;
const host=arg('--host','127.0.0.1'),port=Number(arg('--port',process.env.PORT||3000));
const html=await readFile(path.join(root,'LayerMotion.html'));
http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(!['/','/index.html','/LayerMotion.html'].includes(u.pathname)){res.writeHead(404);res.end('Not found');return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(html);}).listen(port,host,()=>console.log(`Demo available at http://${host}:${port}/`));
