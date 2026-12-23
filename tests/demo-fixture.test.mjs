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
