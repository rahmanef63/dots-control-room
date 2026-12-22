import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {fixtureDB,fixtureSnapshot} from './sqlite-fixture.mjs';
const origin='https://example.invalid',owner='synthetic-owner';
function tctx(t){
 const DB=fixtureDB(),env={DB,OWNER_SITE_USER_ID:owner};t.after(()=>DB.close());
 function call(path,method='GET',body,headers={},opts={}){
  const h=new Headers(opts.anonymous?{}:{'oai-authenticated-user-id':owner});
  if(body!==undefined)h.set('content-type','application/json');
  for(const [k,v] of Object.entries(headers))h.set(k,v);
  return worker.fetch(new Request(origin+path,{method,headers:h,body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)}),opts.env||env);
 }
 return {call,env,DB};
}
const wh={'x-control-room-work':'1'},sh={'x-control-room-update':'checkpoint'},rh={'x-control-room-log':'1'};
test('deny missing identity, unconfigured owner, other signed user; no fallback to query/auth header',async t=>{
 const {call,env}=tctx(t);
 for(const p of ['/','/api/status','/api/history','/api/agent-runs','/api/work','/api/schema','/api/live']){
  assert.equal((await call(p,'GET',undefined,{}, {anonymous:true})).status,401);
  assert.equal((await call(p,'GET',undefined,{'oai-authenticated-user-id':'other'})).status,403);
  assert.equal((await call(p,'GET',undefined,{}, {env:{DB:env.DB}})).status,503);
 }
 assert.equal((await call('/?owner=owner','GET',undefined,{'authorization':'ignored'},{anonymous:true})).status,401);
 assert.equal((await call('/api/whoami','GET',undefined,{}, {anonymous:true})).status,401);
 assert.deepEqual(await (await call('/api/whoami','GET',undefined,{}, {env:{DB:env.DB}})).json(),{site_user_id:owner,owner_configured:false});
});
test('empty/private records are empty, not inferred as running; UI uses no-store and CSP nonces',async t=>{
 const {call}=tctx(t);
 assert.equal(await (await call('/api/status')).json(),null);
 assert.deepEqual(await (await call('/api/history')).json(),{items:[],cursor:null});
 assert.deepEqual(await (await call('/api/agent-runs')).json(),{runs:[]});
 const r=await call('/');assert.match(r.headers.get('cache-control'),/no-store/);
 const p=/nonce-([a-f0-9]{32})/.exec(r.headers.get('content-security-policy'))[1],html=await r.text();
 assert.ok(html.includes('<script nonce="'+p+'">'));assert.ok(!html.includes('synthetic-owner'));
});
test('status insertion, deduplication, conflict, monotone update, normalized projections',async t=>{
 const {call,DB}=tctx(t),s=fixtureSnapshot('2026-01-01T00:00:00.000Z');
 assert.equal((await call('/api/status','POST',s,sh)).status,200);
 assert.equal((await (await call('/api/status','POST',s,sh)).json()).deduplicated,true);
 assert.equal((await call('/api/status','POST',{...s,coordinator:'done'},sh)).status,409);
 assert.equal((await call('/api/status','POST',fixtureSnapshot('2025-01-01T00:00:00Z'),sh)).status,409);
 assert.deepEqual(await (await call('/api/status')).json(),s);
 assert.deepEqual(await (await call('/api/history')).json(),{items:[s],cursor:null});
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM snapshot_agents').first()).n,6);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM snapshot_work').first()).n,1);
});
test('snapshot invalid/future slot order, oversize body, wrong media type and cross-origin fail',async t=>{
 const {call}=tctx(t),s=fixtureSnapshot('2026-01-01T00:00:00Z');
 assert.equal((await call('/api/status','POST',{...s,observed_at:'2999-01-01T00:00:00Z'},sh)).status,422);
 assert.equal((await call('/api/status','POST',{...s,agents:[...s.agents].reverse()},sh)).status,422);
 assert.equal((await call('/api/status','POST','x'.repeat(25000),sh)).status,413);
 assert.equal((await call('/api/status','POST',s,{...sh,'content-type':'text/plain'})).status,415);
 assert.equal((await call('/api/status','POST',s,{...sh,origin:'https://other.invalid'})).status,403);
});
test('history cursor pages without duplicates and rejects malformed cursor',async t=>{
 const {call}=tctx(t); for(let i=1;i<=23;i++)assert.equal((await call('/api/status','POST',fixtureSnapshot(new Date(Date.UTC(2025,11,i)).toISOString()),sh)).status,200);
 const a=await (await call('/api/history')).json();assert.equal(a.items.length,20);assert.ok(a.cursor);
 const b=await (await call('/api/history?cursor='+encodeURIComponent(a.cursor))).json();
 assert.equal(b.items.length,3);assert.equal(b.cursor,null);assert.equal(new Set([...a.items,...b.items].map(x=>x.observed_at)).size,23);
 assert.equal((await call('/api/history?cursor=NO')).status,400);
});
test('server-sent stream distinguishes pulse and snapshot and can be cancelled',async t=>{
 const {call}=tctx(t);const r=await call('/api/live');assert.match(r.headers.get('content-type'),/event-stream/);
 const reader=r.body.getReader();const decode=new TextDecoder();let buf='';
 for(let i=0;i<4&&!buf.includes('event: snapshot');i++)buf+=decode.decode((await reader.read()).value);
 assert.match(buf,/event: pulse/);assert.match(buf,/event: snapshot\ndata: null/);await reader.cancel();
});
test('work idempotency, mutation header and CAS/soft archive/restore under private owner',async t=>{
 const {call}=tctx(t),id=crypto.randomUUID(),d={title:'Synthetic note',state:'queued'},h={...wh,'idempotency-key':id};
 assert.equal((await call('/api/work','POST',d)).status,403);
 const created=await call('/api/work','POST',d,h);assert.equal(created.status,201);let tag=created.headers.get('etag');
 assert.equal((await call('/api/work','POST',d,h)).status,200);
 assert.equal((await call('/api/work','POST',{...d,title:'different'},h)).status,409);
 const p='/api/work/'+id;
 assert.equal((await call(p,'PATCH',{state:'done'},wh)).status,428);
 const upd=await call(p,'PATCH',{state:'done'},{...wh,'if-match':tag});assert.equal(upd.status,200);
 assert.equal((await call(p,'DELETE',undefined,{...wh,'if-match':tag})).status,412);
 tag=upd.headers.get('etag');const deleted=await call(p,'DELETE',undefined,{...wh,'if-match':tag});assert.equal(deleted.status,200);
 assert.equal((await (await call('/api/work')).json()).items.length,0);assert.equal((await (await call('/api/work?archived=1')).json()).items.length,1);
 const restored=await call(p,'PATCH',{archived:false},{...wh,'if-match':deleted.headers.get('etag')});assert.equal(restored.status,200);
 assert.equal((await (await call('/api/work')).json()).items.length,1);
});
test('racing updates with an identical item ETag cannot both win',async t=>{
 const {call}=tctx(t);const created=await call('/api/work','POST',{title:'test'},wh);const item=await created.json();
 const p='/api/work/'+item.id,h={...wh,'if-match':created.headers.get('etag')};
 const two=await Promise.all([call(p,'PATCH',{state:'running'},h),call(p,'PATCH',{state:'blocked'},h)]);
 assert.deepEqual(two.map(r=>r.status).sort(),[200,412]);
});
test('run creation scopes returned tickets; reads never contain raw ticket or digest',async t=>{
 const {call,DB}=tctx(t);
 const r=await call('/api/agent-runs','POST',{title:'Synthetic cycle',tasks:['Verify layout','Verify data']},rh);
 assert.equal(r.status,201);const x=await r.json();assert.equal(x.run.slots.length,2);assert.notEqual(x.tickets[0].ticket,x.tickets[1].ticket);
 for(const path of ['/api/agent-runs','/api/agent-runs/'+x.run.id,'/api/agent-runs/tasks/1']){
  const raw=await (await call(path)).text();assert.ok(!raw.includes(x.tickets[0].ticket));assert.ok(!raw.includes('digest'));
 }
 const stored=await DB.prepare('SELECT ticket_digest FROM assignments WHERE run_id=? AND slot=1').bind(x.run.id).first();
 assert.notEqual(stored.ticket_digest,x.tickets[0].ticket);
});
test('reports append slot/sequence + normalized steps; retry idempotent; latest retrieval correct',async t=>{
 const {call,DB}=tctx(t);const {run,tickets}=await (await call('/api/agent-runs','POST',{title:'Synthetic',tasks:['One','Two']},rh)).json(),p='/api/agent-runs/'+run.id+'/reports';
 const h={...rh,'x-control-room-agent-ticket':tickets[0].ticket},b={slot:1,seq:1,state:'done',report:{summary:'Example',steps:[{label:'Review',state:'done',result:'Checked'}]}};
 assert.equal((await call(p,'POST',b,rh)).status,403);assert.equal((await call(p,'POST',{...b,slot:2},h)).status,422);
 assert.equal((await call(p,'POST',b,h)).status,201);assert.equal((await (await call(p,'POST',b,h)).json()).deduplicated,true);
 assert.equal((await call(p,'POST',{...b,state:'blocked'},h)).status,409);
 assert.equal((await call(p,'POST',{...b,seq:2,state:'running'},h)).status,201);
 const events=(await (await call('/api/agent-runs/'+run.id)).json()).events;assert.equal(events.length,2);assert.deepEqual(events[0].report.steps,b.report.steps);
 const task=(await (await call('/api/agent-runs/tasks/1')).json()).tasks[0];assert.equal(task.event.seq,2);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM report_steps').first()).n,2);
});
test('report delegation off by default; explicit gate limited to one ticket and rejects other browser user',async t=>{
 const {call,env,DB}=tctx(t);const {run,tickets}=await (await call('/api/agent-runs','POST',{title:'Fixture',tasks:['One']},rh)).json(),p='/api/agent-runs/'+run.id+'/reports';
 const h={...rh,'x-control-room-agent-ticket':tickets[0].ticket},b={slot:1,seq:1,state:'done',report:{summary:'Test'}};
 assert.equal((await call(p,'POST',b,h,{anonymous:true})).status,401);
 const delegated={...env,ENABLE_SCOPED_REPORTS:'true'};
 assert.equal((await call(p,'POST',b,h,{anonymous:true,env:delegated})).status,201);
 assert.equal((await call('/api/agent-runs','GET',undefined,h,{anonymous:true,env:delegated})).status,401);
 assert.equal((await call(p,'POST',b,{...h,'oai-authenticated-user-id':'unrelated'},{env:delegated})).status,403);
 await DB.prepare('UPDATE runs SET expires_at=? WHERE id=?').bind('2000-01-01T00:00:00Z',run.id).run();
 assert.equal((await call(p,'POST',b,h,{anonymous:true,env:delegated})).status,410);
});
test('distinct runs cannot reuse tickets; malformed nested routes rejected',async t=>{
 const {call}=tctx(t),make=async()=>(await call('/api/agent-runs','POST',{title:'test',tasks:['one']},rh)).json();
 const a=await make(),b=await make(),d={slot:1,seq:1,state:'done',report:{summary:'ok'}};
 assert.equal((await call('/api/agent-runs/'+b.run.id+'/reports','POST',d,{...rh,'x-control-room-agent-ticket':a.tickets[0].ticket})).status,403);
 assert.equal((await call('/api/agent-runs/'+a.run.id+'/reports/other')).status,404);
});
test('schema foreign keys enforce atomic rollback and no DDL in requests',async t=>{
 const {DB}=tctx(t);await assert.rejects(DB.batch([
  DB.prepare('INSERT INTO runs(id,title,created_at,expires_at) VALUES(?,?,?,?)').bind('fixture','x','now','later'),
  DB.prepare('INSERT INTO assignments(run_id,slot,task,ticket_digest) VALUES(?,?,?,?)').bind('missing',1,'x','unused'),
 ]));assert.equal((await DB.prepare('SELECT COUNT(*) n FROM runs').first()).n,0);
});

test('D1 metadata round-trip distinguishes available services from observed use and omits unreported fields', async t=>{
 const {call}=tctx(t);
 const snapshot=fixtureSnapshot('2026-01-01T00:00:00.000Z');
 const available={label:'MCP tersedia',state:'done',result:'GitHub, Sites'};
 snapshot.agents[0].report={model:'gpt-4o',reasoning_effort:'medium',steps:[available],unrecognized:'excluded fixture'};
 assert.equal((await call('/api/status','POST',snapshot,sh)).status,200);
 for(const route of ['/api/status','/api/history']){
  const payload=await (await call(route)).json();
  const item=(route==='/api/status'?payload:payload.items[0]).agents[0];
  assert.deepEqual(item.report,{model:'gpt-4o',reasoning_effort:'medium',steps:[available]});
 }
 const {run,tickets}=await (await call('/api/agent-runs','POST',{title:'Synthetic reporting',tasks:['Read synthetic records']},rh)).json();
 const direct={slot:1,seq:1,state:'running',report:{steps:[available],model:'gpt-4o',reasoning_effort:'medium'}};
 assert.equal((await call('/api/agent-runs/'+run.id+'/reports','POST',direct,{...rh,'x-control-room-agent-ticket':tickets[0].ticket})).status,201);
 const {events}=await (await call('/api/agent-runs/'+run.id)).json();
 assert.deepEqual(events[0].report,{steps:[available]});
});
