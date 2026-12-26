import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import worker from '../dist/server/index.js';
import {coordinatorFixture} from './coordinator-fixture.mjs';

const event=(slot,seq,kind)=>({id:randomUUID(),slot,seq,kind});
async function setup(t,count=2){
 const f=await coordinatorFixture(worker);t.after(f.dispose);
 const result=await f.begin(f.owner,f.destination,Array.from({length:count},(_,i)=>'Check '+(i+1)));
 assert.equal(result.status,201);return {...f,link:result.link};
}
test('begin requires an authorized chat and actual assignments, never infers a spawn',async t=>{
 const f=await coordinatorFixture(worker);t.after(f.dispose);
 const start=(tasks,to=f.destination,actor=f.owner)=>f.begin(actor,to,tasks);
 assert.equal((await start([])).status,422);
 assert.equal((await start(Array(7).fill('Task'))).status,422);
 assert.equal((await start(['Task'],f.destination,{})).status,403);
 assert.equal((await start(['Task'],{...f.destination,project_id:randomUUID()})).status,404);
 const {link,status}=await start(Array(6).fill('Task'));assert.equal(status,201);
 assert.equal((await start(['Task'])).status,409);
 const state=await f.reconnect(f.owner,link);
 assert.equal(state.slots.length,6);assert.equal(state.events.length,0);
 assert.ok(state.slots.every(s=>s.state==='queued'&&s.seq===0));
 assert.equal((await f.append(f.owner,link,event(1,1,'spawn'))).status,403);
 assert.equal(f.confirmSpawn({},link,1).status,403);
 assert.equal(f.confirmSpawn(f.owner,link,7).status,404);
 assert.equal((await f.append(f.owner,link,event(0,1,'close'))).status,409);
});
test('private capabilities cannot cross slot, project, session or run and never reach an owner projection',async t=>{
 const f=await setup(t),{owner,link}=f;
 const first=f.confirmSpawn(owner,link,1),second=f.confirmSpawn(owner,link,2);
 assert.equal(first.status,201);assert.equal(second.status,201);
 assert.equal(f.confirmSpawn(owner,link,1).status,409);
 const spawn=event(1,1,'spawn');
 assert.equal((await f.append(second.grant,link,spawn)).status,403);
 assert.equal((await f.append(structuredClone(first.grant),link,spawn)).status,403);
 assert.equal((await f.append(first.grant,link,{...spawn,summary:'Unverified'})).status,422);
 assert.equal((await f.append(first.grant,link,event(1,1,'result'))).status,409);
 for(const field of ['project_id','session_id','run_id']){
   const wrong={...link,[field]:randomUUID()};
   assert.equal((await f.append(first.grant,wrong,spawn)).status,404);
   assert.equal((await f.reconnect(owner,wrong)).status,404);
 }
 assert.equal((await f.reconnect(null,link)).status,401);
 assert.equal((await f.reconnect(first.grant,link)).status,403);
 assert.equal((await f.append(first.grant,link,spawn)).status,201);
 assert.equal((await f.append(second.grant,link,spawn)).status,403);
 const read=await f.reconnect(owner,link);
 assert.deepEqual(read.link,link);assert.deepEqual(read.slots.map(s=>s.state),['running','queued']);
 assert.doesNotMatch(JSON.stringify(read),/ticket|grant|lease|digest|fingerprint|payload|raw_input|[a-f0-9]{64}/i);
});
test('result precedes terminal, every slot precedes closure and new late events conflict',async t=>{
 const f=await setup(t),{owner,link}=f;
 const append=async(actor,e)=>(await f.append(actor,link,e)).status;
 const close=event(0,1,'close');
 for(const slot of [1,2]){
   const {grant}=f.confirmSpawn(owner,link,slot);
   assert.equal(await append(grant,event(slot,1,'spawn')),201);
   assert.equal(await append(grant,event(slot,2,'message')),201);
   assert.equal(await append(grant,event(slot,3,'done')),409);
   assert.equal(await append(grant,event(slot,4,'result')),409);
   assert.equal(await append(grant,event(slot,3,'result')),201);
   assert.equal(await append(owner,close),409);
   assert.equal(await append(grant,event(slot,4,'message')),409);
   assert.equal(await append(grant,event(slot,4,slot===1?'done':'blocked')),201);
   assert.equal(await append(grant,event(slot,5,'result')),409);
   assert.equal(await append(grant,close),403);
 }
 assert.equal(await append(owner,close),201);
 assert.equal(await append(owner,event(0,1,'close')),409);
 const read=await f.reconnect(owner,link);
 assert.equal(read.closed,true);assert.equal(read.revision,9);
 assert.deepEqual(read.slots.map(s=>s.state),['done','blocked']);
 assert.deepEqual(read.events.map(e=>e.kind),['spawn','message','result','done','spawn','message','result','blocked','close']);
});
test('duplicate delivery and reconnect reconcile one authenticated timeline without restarting',async t=>{
 const f=await setup(t,1),{owner,link}=f;
 const {grant}=f.confirmSpawn(owner,link,1);
 const events=[event(1,1,'spawn'),event(1,2,'result'),event(1,3,'done'),event(0,1,'close')];
 for(const e of events){
   const who=e.kind==='close'?owner:grant;
   const race=await Promise.all([f.append(who,link,e),f.append(who,link,{...e})]);
   assert.deepEqual(race.map(r=>r.status).sort(),[200,201]);
   assert.equal(race[0].revision,race[1].revision);
   const fresh=await f.reconnect(owner,link);
   assert.equal(fresh.revision,events.indexOf(e)+1);
   assert.equal(fresh.events.at(-1).id,e.id);
 }
 const saved=await f.reconnect(owner,link);
 assert.equal((await f.append(grant,link,events[1])).deduplicated,true);
 assert.equal((await f.append(grant,link,{...events[1],kind:'message'})).status,409);
 assert.equal((await f.append(grant,link,event(1,4,'message'))).status,409);
 assert.equal((await f.reconnect({},link)).status,403);
 assert.deepEqual(await f.reconnect(owner,link),saved);
});

test('reconnect rejects stale authenticated state until the same run and complete evidence return',async t=>{
 let fault='';
 const wrapped={async fetch(req,env){
   const res=await worker.fetch(req,env);
   if(!fault||req.method!=='GET'||!res.ok)return res;
   const path=new URL(req.url).pathname;
   if(fault==='moved'&&path==='/api/chat'){
     const body=await res.json();
     for(const chat of body.sessions)chat.project_id=randomUUID();
     return Response.json(body);
   }
   if(path.startsWith('/api/agent-runs/')){
     const body=await res.json();
     if(fault==='wrong-run')body.run.id=randomUUID();
     if(fault==='missing')body.events.pop();
     if(fault==='changed')body.events[0].state='done';
     return Response.json(body);
   }
   return res;
 }};
 const f=await coordinatorFixture(wrapped);t.after(f.dispose);
 const {link}=await f.begin(f.owner,f.destination,['Review one example']);
 const {grant}=f.confirmSpawn(f.owner,link,1);
 assert.equal((await f.append(grant,link,event(1,1,'spawn'))).status,201);
 const prior=await f.reconnect(f.owner,link);
 for(const [name,status] of [['moved',404],['wrong-run',409],['missing',409],['changed',409]]){
   fault=name;
   assert.deepEqual(await f.reconnect(f.owner,link),{status});
   assert.equal((await f.append(grant,link,event(1,2,'result'))).status,status);
 }
 fault='';
 assert.deepEqual(await f.reconnect(f.owner,link),prior);
});
