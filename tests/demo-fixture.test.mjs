import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {createDemoFixture,sessionIds} from '../scripts/demo-fixture.mjs';

const origin='http://127.0.0.1:4173';
const metadata=x=>JSON.stringify(x);
function owned(f,path,body,id=crypto.randomUUID()){
 return f.request(path,{method:'POST',headers:{origin,'content-type':'application/json','x-control-room-chat':'1','idempotency-key':id},body:JSON.stringify(body)});
}

test('fresh local preview: two isolated example transcripts, five reported steps, a separate six-slot workspace',async t=>{
 const f=await createDemoFixture(worker);t.after(f.close);
 const res=await f.request('/api/chat');assert.equal(res.status,200);
 const chat=await res.json(), review=chat.sessions.find(s=>s.id===sessionIds.keyboard),notes=chat.sessions.find(s=>s.id===sessionIds.notes);
 assert.equal(chat.mode,'demo');assert.equal(chat.capabilities.external_delivery,false);
 assert.equal(chat.capabilities.attachments,false);
 assert.equal(chat.participants.find(p=>p.id==='peer').ready,false);
 assert.equal(review.run_id,f.runId);assert.equal(notes.run_id,null);
 assert.equal(review.messages.length,4);assert.equal(notes.messages.length,2);
 assert.deepEqual(review.messages.map(x=>x.role),['owner','coordinator','owner','coordinator']);
 assert.ok(review.messages.every(x=>x.source==='fixture'));assert.ok(!metadata(notes.messages).includes(review.messages[0].text));
 const run=await (await f.request('/api/agent-runs/'+f.runId)).json();
 assert.equal(run.run.slots.length,2);assert.equal(run.events.length,5);
 assert.equal((await (await f.request('/api/status')).json()).agents.length,6);
 assert.equal((await (await f.request('/api/history')).json()).items.length,2);
 assert.ok(!/\b(?:ticket_digest|creation_fingerprint|external_token)\b/.test(metadata({chat,run})));
});

test('multi-turn direct sends stay in their own local session; no peer or external delivery',async t=>{
 const f=await createDemoFixture(worker);t.after(f.close);
 const sessionKey=crypto.randomUUID();
 const make=await owned(f,'/api/chat/sessions',{title:'Fresh local test'},sessionKey);
 assert.equal(make.status,201);
 const {session}=await make.json(),url='/api/chat/sessions/'+session.id+'/messages';
 const phrase1='Start this local example.',phrase2='What is the next example step?';
 const before=await (await f.request('/api/chat')).json();
 for(const phrase of [phrase1,phrase2]){
   const res=await owned(f,url,{text:phrase,target:'coordinator'});
   assert.ok(res.ok);
   const result=await res.json();
   assert.deepEqual(result.messages.map(x=>x.role),['owner','coordinator']);
   assert.equal(result.messages[0].text,phrase);assert.equal(result.messages[1].source,'demo_local');
 }
 const peer=await owned(f,url,{text:'A sample request with no peer configured.',target:'peer'});assert.equal(peer.status,409);assert.equal((await peer.json()).error,'peer_unpaired');
 const read=await (await f.request('/api/chat')).json(),found=read.sessions.find(x=>x.id===session.id);
 assert.equal(found.messages.length,4);assert.ok(found.messages[0].text===phrase1&&found.messages[2].text===phrase2);
 const oldViews=c=>c.sessions.filter(x=>x.id!==session.id).map(x=>[x.id,x.messages]);
 assert.deepEqual(oldViews(read),oldViews(before));
});

test('local seed helper accepts only an exact loopback HTTP origin',async()=>{
 await assert.rejects(()=>createDemoFixture(worker,{origin:'https://example.invalid'}));
});

test('optional rehearsal queues on the first saved turn only, then reports six to zero in the same run',async t=>{
 const steps=[];
 const pause=(ms,_,{signal})=>ms===980?Promise.resolve():new Promise((resolve,reject)=>{
   steps.push(resolve);signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 });
 const f=await createDemoFixture(worker,{swarm:true,pause});t.after(f.close);
 const session=(await (await f.request('/api/chat')).json()).sessions.find(x=>x.title==='Release review');
 const url='/api/chat/sessions/'+session.id+'/messages',read=async()=> (await f.request('/api/agent-runs/'+session.run_id)).json();
 const key=crypto.randomUUID(),body={text:'Check the release',target:'coordinator'};
 assert.equal((await read()).simulation,'ready');
 assert.equal((await owned(f,url,{...body,target:'peer'})).status,409);
 assert.equal((await owned(f,'/api/chat/sessions/'+sessionIds.notes+'/messages',body)).status,201);
 assert.equal((await read()).simulation,'ready');
 assert.equal((await owned(f,url,body,key)).status,201);
 assert.equal((await owned(f,url,body,key)).status,200);
 assert.equal((await owned(f,url,{text:'Different',target:'coordinator'},key)).status,409);
 assert.equal((await read()).simulation,'queued');
 assert.equal((await read()).events.length,0);
 for(const n of [6,5,4,3,2,1,0]){
   assert.equal(steps.length,1);steps.shift()();
   let run;
   for(let attempt=0;attempt<200;attempt++){
     await new Promise(resolve=>setImmediate(resolve));run=await read();
     if(run.events.length===12-n&&run.simulation===(n?'playing':'finished'))break;
   }
   const seen=new Map();
   for(const e of run.events)if((seen.get(e.slot)?.seq||0)<e.seq)seen.set(e.slot,e);
   assert.equal(run.simulation,n?'playing':'finished');
   assert.equal([...seen.values()].filter(e=>e.state==='running').length,n);
   assert.equal(run.events.length,12-n);
   assert.equal(seen.get(1).report.steps.length,3);
   if(n<=4)assert.equal(seen.get(3).state,'blocked');
   assert.doesNotMatch(JSON.stringify(run),/ticket|fingerprint|write_id/i);
 }
 assert.equal((await owned(f,url,body)).status,201);
 assert.equal(steps.length,0);
 assert.equal((await (await f.request('/api/agent-runs/'+f.runId)).json()).events.length,5);
});

test('project edition links three pairs of existing chat UUIDs, plus independent unassigned and archived records',async t=>{
 const a=await createDemoFixture(worker,{projects:true}),b=await createDemoFixture(worker,{projects:true});
 t.after(a.close);t.after(b.close);
 const chat=async f=>(await f.request('/api/chat')).json();
 const first=await chat(a),second=await chat(b);
 assert.equal(first.catalog.source,'synthetic_fixture');
 assert.equal(first.catalog.projects.length,3);assert.equal(first.sessions.length,8);
 const structure=v=>v.sessions.map(s=>[s.id,s.project_id,s.archived]);
 assert.deepEqual(structure(first),structure(second));
 const all=[...first.sessions,...first.catalog.projects];
 assert.equal(new Set(all.map(x=>x.id)).size,11);
 for(const {id} of all)assert.match(id,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
 for(const p of first.catalog.projects)assert.equal(first.sessions.filter(s=>s.project_id===p.id&&!s.archived).length,2);
 assert.equal(first.sessions.filter(s=>s.project_id===null&&!s.archived).length,1);
 assert.equal(first.sessions.filter(s=>s.archived).length,1);
 const keyboard=first.sessions.find(s=>s.id===sessionIds.keyboard);
 assert.equal(keyboard.run_id,a.runId);assert.notEqual(a.runId,b.runId);
 assert.equal(keyboard.observation.message_id,keyboard.messages.at(-1).id);
 const report=first.catalog.reports[0],run=await(await a.request('/api/agent-runs/'+a.runId)).json();
 assert.equal(report.run_id,run.run.id);
 assert.ok(run.events.some(e=>e.seq===report.seq&&e.slot===report.slot&&e.received_at===report.at));
 assert.equal(first.catalog.reports.some(r=>r.slot===2),false);
 assert.equal(first.sessions.find(s=>s.id===sessionIds.notes).observation,undefined);
 const msg=await owned(a,'/api/chat/sessions/'+keyboard.id+'/messages',{text:'GPT-4o high',target:'coordinator'});
 assert.equal(msg.status,201);
 assert.equal((await chat(a)).sessions.find(s=>s.id===keyboard.id).observation,undefined);
 assert.deepEqual(await chat(b),second);
});

test('rename, move, archive and restore preserve IDs, run provenance and every original transcript',async t=>{
 const f=await createDemoFixture(worker,{projects:true});t.after(f.close);
 const view=async()=> (await f.request('/api/chat')).json(),before=await view();
 const path='/api/chat/organization',edit=(data,key)=>owned(f,path,data,key);
 const [a,b]=before.catalog.projects,s=before.sessions.find(s=>s.id===sessionIds.keyboard);
 const key=crypto.randomUUID(),project={project_id:b.id,title:a.title,revision:0};
 assert.equal((await edit(project,key)).status,200);
 assert.equal((await (await edit(project,key)).json()).deduplicated,true);
 assert.equal((await edit({...project,title:'Changed'},key)).status,409);
 assert.equal((await edit(project)).status,409);
 const rename={session_id:s.id,title:before.sessions.find(x=>x.id===sessionIds.notes).title,project_id:b.id,archived:false,revision:0};
 const race=await Promise.all([edit(rename),edit(rename)]);
 assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
 const changed=(await view()).sessions.find(x=>x.id===s.id);
 assert.equal(changed.project_id,b.id);assert.equal(changed.title,rename.title);
 assert.equal(changed.revision,1);
 assert.equal((await edit({...rename,revision:1,archived:true})).status,200);
 assert.equal((await view()).sessions.find(x=>x.id===s.id).archived,true);
 assert.equal((await edit({...rename,revision:2,archived:false})).status,200);
 const final=await view(),restored=final.sessions.find(x=>x.id===s.id);
 assert.equal(restored.archived,false);assert.equal(restored.project_id,b.id);
 assert.equal(final.catalog.projects[0].revision,0);assert.equal(final.catalog.projects[1].revision,1);
 for(const [i,row] of before.sessions.entries()){
   const result=final.sessions[i];
   if(row.id!==s.id)assert.deepEqual(result,row);
   assert.equal(result.id,row.id);assert.equal(result.run_id,row.run_id);
   assert.deepEqual(result.messages,row.messages);assert.deepEqual(result.observation,row.observation);
 }
 const extra=await (await owned(f,'/api/chat/sessions',{title:rename.title})).json();
 const fresh=(await view()).sessions.find(x=>x.id===extra.session.id);
 assert.equal(fresh.project_id,null);assert.equal(fresh.observation,undefined);
 assert.equal((await edit({...rename,session_id:fresh.id})).status,200);
});

test('organization metadata is loopback-only, owner-gated and cannot introduce assignment or model evidence',async t=>{
 const f=await createDemoFixture(worker,{projects:true}),plain=await createDemoFixture(worker);
 t.after(f.close);t.after(plain.close);
 const path='/api/chat/organization',get=async()=> (await f.request('/api/chat')).json(),before=await get();
 const body={project_id:null,title:'Renamed',session_id:sessionIds.notes,revision:0,archived:false};
 for(const bad of [{model:'GPT-4o'},{reasoning_effort:'high'},{run_id:f.runId},{observation:{}},{archived:0},{revision:-1},{project_id:[]},{title:' '}])
  assert.equal((await owned(f,path,{...body,...bad})).status,422);
 for(const bad of [{project_id:crypto.randomUUID()},{session_id:crypto.randomUUID()}])
  assert.equal((await owned(f,path,{...body,...bad})).status,404);
 assert.equal((await owned(plain,path,body)).status,404);
 assert.equal((await(await plain.request('/api/chat')).json()).catalog,undefined);
 const call=(host,who,patch={},read=false)=>worker.fetch(new Request(host+(read?'/api/chat':path),{
   method:read?'GET':'POST',headers:{origin:host,'content-type':'application/json','x-control-room-chat':'1',
   'idempotency-key':crypto.randomUUID(),...(who?{'oai-authenticated-user-id':who}:{}),...patch},
   ...(!read?{body:JSON.stringify(body)}:{})
 }),f.env);
 assert.equal((await call(origin,null)).status,401);
 assert.equal((await call(origin,'another-reader')).status,403);
 const owner=f.env.OWNER_SITE_USER_ID;
 for(const patch of [{origin:'https://example.invalid'},{'x-control-room-chat':''},{'sec-fetch-site':'cross-site'}])
  assert.equal((await call(origin,owner,patch)).status,403);
 const hosted='https://example.invalid';
 assert.equal((await call(hosted,owner)).status,404);
 assert.equal((await(await call(hosted,owner,{},true)).json()).catalog,undefined);
 assert.deepEqual(await get(),before);
});
