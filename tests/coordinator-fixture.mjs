// Test-only ordering contract. The real local Worker owns assignments and reports.
// Capability identity, spawn confirmation, binding and closure are synthetic.
// None of those operations is a hosted API or a browser credential.
import {randomUUID} from 'node:crypto';
import {createDemoFixture} from '../scripts/demo-fixture.mjs';

const origin='http://127.0.0.1:4173',root='/api/agent-runs';
const bad=status=>({status});
const same=(a,b)=>a?.project_id===b.project_id&&a.session_id===b.session_id&&a.run_id===b.run_id;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const phrases={spawn:'Example launch confirmed',message:'Example check in progress',
  result:'Example result recorded',done:'Example check complete',blocked:'Example dependency unavailable'};
const terminal=state=>state==='done'||state==='blocked';

export async function coordinatorFixture(worker){
 const demo=await createDemoFixture(worker,{projects:true});
 // Scoped reporting is enabled in this isolated test environment only. A slot
 // writer has its own ticket and never receives the preview owner's identity.
 const env={...demo.env,ENABLE_SCOPED_REPORTS:'true'};
 const owner=Object.freeze({}),capabilities=new WeakMap(),receipts=new Map();
 const slots=new Map(),confirmed=new Set();
 let binding,closed=false,busy=Promise.resolve();
 // One test process serializes the transitions. This does not model durable multi-host locking.
 function serialize(fn){
   const result=busy.then(fn);busy=result.catch(()=>{});return result;
 }
 async function request(path,actor,body,ticket){
   const headers={};
   if(actor)headers['oai-authenticated-user-id']=actor===owner?env.OWNER_SITE_USER_ID:'different-fixture-owner';
   if(body)Object.assign(headers,{origin,'content-type':'application/json','x-control-room-log':'1'});
   if(ticket)headers['x-control-room-agent-ticket']=ticket;
   const res=await worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body)}),env);
   return {status:res.status,data:await res.json()};
 }
 const find=(v,scope)=>v.sessions.find(s=>s.project_id===scope?.project_id&&s.id===scope.session_id&&!s.archived);
 const catalog=await request('/api/chat',owner);
 const chat=catalog.data.sessions.find(s=>s.id===demo.sessionIds.notes);
 const destination=Object.freeze({project_id:chat.project_id,session_id:chat.id});
 function begin(actor,to,tasks){
   return serialize(async()=>{
     const view=await request('/api/chat',actor);
     if(view.status!==200)return bad(view.status);
     const target=find(view.data,to);
     if(!target||!uuid(target.project_id)||to.session_id!==destination.session_id)return bad(404);
     if(binding||target.run_id)return bad(409);
     // The bundled Worker checks the nonempty, one-to-six assignment list.
     const created=await request(root,actor,{title:'Coordinator ordering example',tasks});
     if(created.status!==201)return bad(created.status);
     const {run,tickets}=created.data;
     // Fixture seeding only. The hosted chat API cannot set this foreign key.
     const saved=await env.DB.prepare('UPDATE chat_sessions SET run_id=? WHERE id=? AND run_id IS NULL').bind(run.id,target.id).run();
     if(saved.meta.changes!==1)throw Error('fixture link failed');
     binding=Object.freeze({project_id:target.project_id,session_id:target.id,run_id:run.id});
     for(const {slot} of run.slots)slots.set(slot,{slot,state:'queued',seq:0});
     for(const {slot,ticket} of tickets)slots.get(slot).ticket=ticket;
     return {status:201,link:binding};
   });
 }
 // Simulates a separate host callback. The browser cannot claim a successful spawn.
 function confirmSpawn(actor,scope,slot){
   if(actor!==owner)return bad(403);
   if(!binding||!same(scope,binding)||!slots.has(slot))return bad(404);
   if(closed||confirmed.has(slot))return bad(409);
   confirmed.add(slot);
   const grant=Object.freeze(Object.create(null));
   capabilities.set(grant,slot);
   return {status:201,grant};
 }
 async function snapshot(actor,scope){
   const view=await request('/api/chat',actor);
   if(view.status!==200)return bad(view.status);
   if(!binding||!same(scope,binding)||find(view.data,binding)?.run_id!==binding.run_id)return bad(404);
   const detail=await request(root+'/'+binding.run_id,actor);
   if(detail.status!==200)return bad(detail.status);
   const {run,events}=detail.data;
   if(run.id!==binding.run_id||run.slots.length!==slots.size||run.slots.some(s=>!slots.has(s.slot)))return bad(409);
   // A reconnect must reconcile with authenticated reads, never a notification or cached count.
   const records=[...receipts.values()],timeline=records.filter(r=>r.kind!=='close');
   if(events.length!==timeline.length||timeline.some(r=>!events.some(e=>e.slot===r.slot&&e.seq===r.seq&&
     e.source==='agent_direct'&&e.received_at===r.at&&e.state===r.state&&e.report.summary===phrases[r.kind])))return bad(409);
   return {status:200,link:binding,closed,revision:records.length,events:records.map(r=>({...r})),
     slots:run.slots.map(({slot})=>{
       const last=events.filter(e=>e.slot===slot).sort((a,b)=>b.seq-a.seq)[0];
       return {slot,state:last?.state??'queued',seq:last?.seq??0};
     })};
 }
 function append(actor,scope,event){
   return serialize(async()=>{
     const {id,slot,seq,kind}=event;
     if(!uuid(id)||Object.keys(event).sort().join(',')!=='id,kind,seq,slot'||
        !Number.isInteger(seq)||!Number.isInteger(slot)||typeof kind!=='string')return bad(422);
     const finish=kind==='close';
     if(finish?actor!==owner||slot!==0:!slots.has(slot)||capabilities.get(actor)!==slot)return bad(403);
     const view=await snapshot(owner,scope);
     if(view.status!==200)return bad(view.status);
     const prior=receipts.get(id);
     if(prior)return prior.kind===kind&&prior.slot===slot&&prior.seq===seq?
       {status:200,deduplicated:true,revision:prior.revision}:bad(409);
     if(closed)return bad(409);
     const revision=receipts.size+1;
     if(finish){
       if(seq!==1||!slots.size||view.slots.some(s=>!terminal(s.state)))return bad(409);
       closed=true;
       receipts.set(id,{id,slot,seq,kind,revision});
     }else{
       const row=slots.get(slot);
       if(seq!==row.seq+1||terminal(row.state))return bad(409);
       const allowed=row.state==='queued'?['spawn']:row.result?['done','blocked']:['message','result'];
       if(!allowed.includes(kind))return bad(409);
       const state=terminal(kind)?kind:'running';
       const saved=await request(root+'/'+binding.run_id+'/reports',null,
         {slot,seq,state,report:{summary:phrases[kind]}},row.ticket);
       if(saved.status!==201)return bad(saved.status===200?409:saved.status);
       Object.assign(row,{seq,state,result:kind==='result'});
       receipts.set(id,{id,slot,seq,kind,revision,state,at:saved.data.event.received_at});
     }
     return {status:201,revision};
   });
 }
 return {owner,destination,begin,confirmSpawn,append,
   reconnect:(actor,scope)=>serialize(()=>snapshot(actor,scope)),dispose:demo.close};
}
