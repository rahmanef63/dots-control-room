// Loopback-only synthetic preview. This module is not included in dist/server.
import http from 'node:http';
import {Readable} from 'node:stream';
import worker from '../dist/server/index.js';
import {fixtureDB,fixtureSnapshot} from '../tests/sqlite-fixture.mjs';
const db=fixtureDB(),owner='local-fixture-owner',port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
const origin='http://127.0.0.1:'+port;
const env={DB:db,OWNER_SITE_USER_ID:owner},hdr={'oai-authenticated-user-id':owner,'content-type':'application/json','x-control-room-update':'checkpoint'};
const seed=await worker.fetch(new Request(origin+'/api/status',{method:'POST',headers:hdr,body:JSON.stringify(fixtureSnapshot(new Date().toISOString()))}),env);if(!seed.ok)throw Error('Fixture failed');
const s=http.createServer(async (incoming,out)=>{
 try{
  if(incoming.headers.host!=='127.0.0.1:'+port || (incoming.headers.origin&&incoming.headers.origin!==origin)){
     out.writeHead(403);out.end();return;
  }
  const u=new URL(incoming.url,origin);if(u.origin!==origin){out.writeHead(400);out.end();return;}
  const h=new Headers(incoming.headers);h.delete('cookie');h.delete('authorization');h.set('oai-authenticated-user-id',owner);
  const ctrl=new AbortController();out.on('close',()=>ctrl.abort());
  const req=new Request(u,{method:incoming.method,headers:h,signal:ctrl.signal,...(['GET','HEAD'].includes(incoming.method)?{}:{body:Readable.toWeb(incoming),duplex:'half'})});
  const response=await worker.fetch(req,env);out.writeHead(response.status,Object.fromEntries(response.headers));
  if(!response.body){out.end();return;}
  if(u.pathname==='/'){out.end((await response.text()).replace('>PRIVAT<','>DEMO LOKAL<').replace('<h1>Dots Control Room</h1>','<h1 title=\"Contoh sintetis\">Demo Lokal</h1>'));return;}
  Readable.fromWeb(response.body).on('error',()=>out.destroy()).pipe(out);
 }catch{if(!out.headersSent)out.writeHead(500);out.end();}
});
s.listen(port,'127.0.0.1',()=>console.log('Synthetic local preview: '+origin+' (no hosted activity or deployment)'));
