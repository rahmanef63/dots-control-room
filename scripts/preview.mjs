// Loopback-only synthetic preview. This module and its sample data are not bundled.
import http from 'node:http';
import {Readable} from 'node:stream';
import worker from '../dist/server/index.js';
import {createDemoFixture} from './demo-fixture.mjs';
const port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
const host='127.0.0.1:'+port,origin='http://'+host,fixture=await createDemoFixture(worker,{origin,projects:process.argv.includes('--projects'),swarm:process.argv.includes('--swarm')});
const s=http.createServer(async (incoming,out)=>{
  try{
    if(incoming.headers.host!==host || (incoming.headers.origin&&incoming.headers.origin!==origin)){
      out.writeHead(403);out.end();return;
    }
    const url=new URL(incoming.url,origin);
    if(url.origin!==origin){out.writeHead(400);out.end();return;}
    const ctrl=new AbortController();out.on('close',()=>ctrl.abort());
    const response=await fixture.request(url.href,{method:incoming.method,headers:incoming.headers,signal:ctrl.signal,
      ...(['GET','HEAD'].includes(incoming.method)?{}:{body:Readable.toWeb(incoming),duplex:'half'})});
    out.writeHead(response.status,Object.fromEntries(response.headers));
    if(!response.body){out.end();return;}
    Readable.fromWeb(response.body).on('error',()=>out.destroy()).pipe(out);
  }catch{if(!out.headersSent)out.writeHead(500);out.end();}
});
s.once('close',fixture.close);
s.listen(port,'127.0.0.1',()=>console.log('Synthetic local preview: '+origin+' (in-memory, no model, no peer, no external delivery)'));
