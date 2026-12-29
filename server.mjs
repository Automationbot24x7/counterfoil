import {createServer} from 'node:http';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {service} from './service.mjs';
const port=Number(process.env.PORT||4387);
const dir=process.env.DATA_DIR||join(import.meta.dirname,'.desk');
mkdirSync(dir,{recursive:true,mode:0o700});
const api=service(join(dir,'counter.sqlite'));
const assets=new Map([['/','index.html'],['/style.css','style.css'],['/ui.js','ui.js'],['/privacy','privacy.html'],['/mark.svg','mark.svg'],['/cup.svg','cup.svg'],['/report.js','report.js']].map(([url,file])=>[url,[file,readFileSync(join(import.meta.dirname,'public',file))]]));
assets.set('/incoming.js',['incoming.js',readFileSync(join(import.meta.dirname,'public/incoming.js'))]);
assets.set('/counter.js',['counter.js',readFileSync(join(import.meta.dirname,'public/counter.js'))]);
for(const file of ['print.css','shop.svg','bun.svg','filter.svg','type/manrope-latin-wght-normal.woff2','type/fraunces-latin-wght-normal.woff2','type/ibm-plex-mono-latin-500-normal.woff2']){
  assets.set('/'+file,[file,readFileSync(join(import.meta.dirname,'public',file))]);
}
const types={css:'text/css',js:'text/javascript',html:'text/html',svg:'image/svg+xml',woff2:'font/woff2'};
const host=process.env.IN_CONTAINER==='1'?'0.0.0.0':'127.0.0.1';
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'self'; form-action 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  const h=req.headers.host??'';
  if(!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h)|| (req.headers.origin&&req.headers.origin!=='http://'+h)){
    res.writeHead(403).end();return;
  }
  if(req.url==='/health'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/plain'}).end('ready');return;}
  const item=assets.get(req.url);
  if(item&&req.method==='GET'){
    const ext=item[0].split('.').pop();
    res.setHeader('Content-Type',types[ext]+(ext==='woff2'?'':'; charset=utf-8'));res.end(item[1]);return;
  }
  if(req.method!=='POST'||req.url!=='/desk'||req.headers['content-type']!=='application/json'||req.headers['x-local-till']!=='1'){
    res.writeHead(404).end();return;
  }
  res.setHeader('Content-Type','application/json');
  try{
    let body='';req.setEncoding('utf8');
    for await(const chunk of req){body+=chunk;if(body.length>1800)throw Error('Request is too large.')}
    const state=await api.act(JSON.parse(body));res.end(JSON.stringify(state));
  }catch(error){res.statusCode=400;res.end(JSON.stringify({error:error.constructor===Error?error.message:'Request failed. Refresh your till.'}))}
}).listen(port,host,()=>console.log('Counterfoil running at http://127.0.0.1:'+port));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(()=>api.close()));
