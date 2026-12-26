import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID, randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { lifecycle } from './lifecycle.mjs';
import { fixture } from './fixture.mjs';
import { configuration, hook } from './hook.mjs';
import { mcp, tools, Rejected } from './native.mjs';
import { appServerMcp, codexWorkers } from './workers.mjs';

function scenario(t, overrides) {
  const dir = mkdtempSync(join(tmpdir(), 'dcr-offline-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const f = fixture(dir,overrides);
  return { ...f, dir, run:lifecycle(f.options), resume:()=>lifecycle(f.options),
    count: op => f.calls.filter(x=>x.op === op).length };
}
const error = code => ({code});
// Synthetic trust boundary for the generic replay consumer. No external subscription.
const armed = (stream, overrides = {}) => async snapshot => ({
  run_ref: snapshot.run_ref, project_id: snapshot.project_id, session_id: snapshot.session_id,
  armed: true, durable: true, replayable: true, cursor: 'test-offset-0',
  signal: new AbortController().signal, events: stream(snapshot), ack: async()=>true,
  release: async()=>{}, ...overrides
});
const chat = (f,i,extra) => f.event(i,{kind:'exchange', via:'relayed', ...extra});
async function finish(f) { for(let i=1;i<=6;i++) await f.run.observe(f.done(i)); }

test('one begin and real observations only, 6 to 5 to 0, result before each final report', async t => {
  const f = scenario(t);
  const a = await f.run.start();
  assert.equal(a.dispatched,6); assert.equal(a.active,0);
  assert.equal(f.state.events.length,0);
  for(let i=1;i<=6;i++) await f.run.observe(f.event(i));
  assert.equal((await f.run.status()).active,6);
  for(let i=1;i<=6;i++){
    const r = await f.run.observe(f.done(i)); assert.equal(r.active,6-i);
    assert.deepEqual(f.calls.filter(x=>x.slot===i).map(x=>x.op), ['report','exchange','report']);
    assert.equal(f.count('close'),Number(i===6));
  }
  assert.equal((await f.resume().start()).phase,'closed');
  assert.equal(f.count('begin'),1); assert.equal(f.dispatched.length,6);
  assert.equal(f.count('close'),1);
});
test('quick prompt follows the same policy as a complex task',async t=>{
  const f=scenario(t,{origin:'quick'});
  assert.equal((await f.run.start()).dispatched,6);
});
test('system and automation need independent capability and permission',async t=>{
  for(const origin of ['system','automation']){
    const f=scenario(t,{origin}); f.controls.allowed=false;
    await assert.rejects(f.run.start(),error('NOT_AUTHORIZED'));
    assert.equal(f.calls.length,0);
    f.controls.allowed=true; assert.equal((await f.run.start()).origin,origin);
  }
});
test('inbox command cannot fall through to ordinary native registration',t=>{
  const f=scenario(t);
  assert.throws(()=>lifecycle({...f.options,origin:'inbox'}),error('ORIGIN'));
  assert.equal(f.calls.length,0);
});
test('fewer than six slots, missing host, unverified native binding or wrong owner do not begin', async t=>{
  const f=scenario(t); f.controls.capacity=3;
  await assert.rejects(f.run.start(),error('CAPACITY'));
  await assert.rejects(lifecycle({...f.options,host:null}).start(),error('HOST_UNAVAILABLE'));
  await assert.rejects(lifecycle({...f.options,owner:'other'}).start(),error('MCP_SCOPE'));
  f.controls.native=false;
  await assert.rejects(f.run.start(),error('NOT_AUTHORIZED'));
  assert.equal(f.calls.length,0); assert.equal(f.dispatched.length,0);
});
test('all five MCP tools and a decoder required',()=>{
  for(const name of Object.values(tools)){
    assert.throws(()=>mcp({names:Object.values(tools).filter(n=>n!==name),
      decode(){},callTool(){}}),error('MCP_UNAVAILABLE'));
  }
  assert.throws(()=>mcp({names:Object.values(tools),callTool(){}}),error('MCP_UNAVAILABLE'));
});
test('reordered grants and assignment revision two stay bound to the correct slot',async t=>{
  const f=scenario(t); f.controls.revision=2;
  f.controls.after=(op,out)=>{if(op==='begin')out.slots.reverse();};
  await f.run.start(); await f.run.observe(f.done(6));
  assert.equal(f.state.events[0].assignment_revision,2);
  assert.equal(f.state.messages[0].assignment_revision,2);
  await assert.rejects(f.run.observe(f.event(5,{assignment_revision:1})),error('SLOT_SCOPE'));
});
test('incomplete grant set prevents any dispatch or second begin',async t=>{
  const f=scenario(t); f.controls.after=(op,out)=>{if(op==='begin')out.slots.pop();};
  await assert.rejects(f.run.start(),error('BEGIN_UNKNOWN'));
  await assert.rejects(f.resume().start(),error('BEGIN_UNKNOWN'));
  assert.equal(f.dispatched.length,0); assert.equal(f.count('begin'),1);
});
test('first response lost without secure lookup stays unresolved',async t=>{
  const f=scenario(t); f.controls.after=()=>{throw Error('lost');};
  await assert.rejects(f.run.start(),error('BEGIN_UNKNOWN'));
  await assert.rejects(f.resume().start(),error('BEGIN_UNKNOWN'));
  assert.equal(f.count('begin'),1); assert.equal(f.count('status'),0);
});
test('secure first receipt recovery requires a matching status read before dispatch',async t=>{
  const f=scenario(t); f.controls.after=op=>{if(op==='begin')throw Error('lost');};
  await assert.rejects(f.run.start(),error('BEGIN_UNKNOWN'));
  f.host.recoverBegin=f.receipt;
  const r=await f.resume().start();
  assert.equal(r.dispatched,6); assert.equal(f.count('status'),1); assert.equal(f.count('begin'),1);
});
test('dispatch acknowledgement lost triggers lookup only',async t=>{
  const f=scenario(t); f.controls.lostDispatch=3;
  await assert.rejects(f.run.start(),error('DISPATCH_UNKNOWN'));
  assert.equal((await f.run.status()).dispatched,5);
  assert.equal((await f.resume().start()).dispatched,6);
  assert.equal(f.dispatched.length,6); assert.equal(f.count('report'),0);
});
test('permanently unknown sixth dispatch stops known handles without inventing a terminal',async t=>{
  const f=scenario(t); f.controls.drop=6;
  await assert.rejects(f.run.run(armed(async function*(){})),error('CLEANUP_PENDING'));
  assert.equal(f.cancelled.length,5);
  assert.equal(f.count('report'),5); assert.equal(f.count('close'),0);
  assert.equal((await f.run.status()).slots[5].state,'reserved');
});
test('source comes from validated channel, missing metadata remains Unknown',async t=>{
  const f=scenario(t); const start=await f.run.start();
  assert.equal(start.requested.effort,'max'); assert.equal(start.slots[0].admitted.model,'test-admission');
  const a=await f.run.observe(f.event(1,{source:'agent_direct',model:'not-reviewed'}));
  assert.equal(a.slots[0].source,'master_observed');
  assert.deepEqual(a.slots[0].observed,{model:'Unknown',effort:'Unknown'});
  assert.match(f.state.events[0].report.summary,/Model Unknown.*Effort Unknown/);
  const b=await f.run.observe(f.event(2,{model:'test-observed',effort:'medium'},'agent_direct'));
  assert.equal(b.slots[1].source,'agent_direct');
  assert.equal(b.slots[1].observed.effort,'medium');
  assert.equal('model' in f.state.events[1],false);
});
test('unknown, mismatched or unsigned observations do not write',async t=>{
  const f=scenario(t); await f.run.start();
  for(const changes of [{project:'wrong'},{provider:'wrong'},{session:'wrong'},{turn:'wrong'},{run_ref:randomUUID()}])
    await assert.rejects(f.run.observe(f.event(1,changes)),error('EVENT_SCOPE'));
  await assert.rejects(f.run.observe({...f.event(1),label:'note'}),error('UNVERIFIED'));
  await assert.rejects(f.run.observe(f.event(1,{handle:'worker-2'})),error('SLOT_SCOPE'));
  await assert.rejects(f.run.observe(f.event(1,{label:'raw transcript'})),error('UNKNOWN_LABEL'));
  assert.equal(f.count('report'),0);
});
test('running, blocked, resumed with a step and a worker crash are genuine states',async t=>{
  const f=scenario(t); await f.run.start();
  for(const e of [f.event(1),f.event(1,{state:'blocked',label:'hold'}),
    f.event(1,{step:{label:'start',state:'running'}}),f.event(1,{state:'failed',label:'crash'})])
    await f.run.observe(e);
  assert.deepEqual(f.state.events.map(x=>x.state),['running','blocked','running','failed']);
  assert.deepEqual(f.state.events[2].report.steps,[{label:'Check started',state:'running'}]);
  assert.equal(f.count('exchange'),0);
  for(let i=2;i<=6;i++) await f.run.observe(f.done(i));
  assert.equal(f.state.state,'closed');
});
test('reserve sequence 12 and record suppressed progress without extra writes',async t=>{
  const f=scenario(t); await f.run.start();
  for(let i=0;i<16;i++) await f.run.observe(f.event(1));
  assert.equal((await f.run.status()).slots[0].suppressed,5);
  await f.run.observe(f.done(1));
  assert.deepEqual(f.state.events.map(x=>x.seq),Array.from({length:12},(_,i)=>i+1));
  assert.equal(f.state.events[11].state,'done');
});
test('terminal replay is inert, conflict and late message cannot revive a slot',async t=>{
  const f=scenario(t); await f.run.start(); const e=f.done(1);
  await f.run.observe(e); await f.resume().observe(e);
  await assert.rejects(f.run.observe(f.seal({...e,label:'hold'})),error('EVENT_CONFLICT'));
  await assert.rejects(f.run.observe(chat(f,1,{action:'result',label:'ok'})),error('TERMINAL_OR_REASSIGNED'));
  assert.equal(f.count('exchange'),1); assert.equal(f.count('report'),1);
});
test('message, result, help, ack, assign and decline use verified senders and real reply references',async t=>{
  const f=scenario(t); await f.run.start();
  const id=randomUUID();
  await f.run.observe(chat(f,1,{action:'help',label:'help',message_id:id}));
  await f.run.observe(chat(f,0,{action:'ack',reply_to:id}));
  await f.run.observe(chat(f,0,{action:'assign',reply_to:id,label:'next'}));
  const id2=randomUUID();
  await f.run.observe(chat(f,2,{action:'help',label:'help',message_id:id2}));
  await f.run.observe(chat(f,0,{action:'decline',reply_to:id2,label:'hold'}));
  await f.run.observe(chat(f,2,{action:'message',to:3,to_revision:1,label:'note'}));
  await f.run.observe(chat(f,3,{action:'result',label:'answer'}));
  assert.deepEqual(f.state.messages.map(m=>m.action),['help','ack','assign','help','decline','message','result']);
  assert.equal(f.state.messages[1].reply_to,id);
  assert.equal(f.state.messages[0].to,0);
  await assert.rejects(f.run.observe(chat(f,2,{action:'assign',reply_to:id,label:'next'})),error('COORDINATOR_ONLY'));
  await assert.rejects(f.run.observe(chat(f,2,{action:'message',to:3,to_revision:2,label:'note'})),error('PEER_REVISION'));
  assert.equal(f.dispatched.length,6);
});

for(const op of ['report','exchange','close']){
  test('lost '+op+' response reconciles from exact owner state and never resends',async t=>{
    const f=scenario(t); await f.run.start();
    f.controls.after=k=>{if(k===op) throw Error('dropped response');};
    await finish(f);
    assert.equal(f.state.state,'closed');
    assert.equal(f.count(op),op==='close'?1:6);
    assert.equal(f.count('status'),op==='close'?1:6);
  });
}
test('lost exchange plus status failure persists the same envelope, then drains before terminal',async t=>{
  const f=scenario(t); await f.run.start();
  const e=f.done(1);
  f.controls.after=op=>{if(op==='exchange'||op==='status') throw Error('down');};
  await assert.rejects(f.run.observe(e),error('RECONCILE_REQUIRED'));
  assert.equal(f.state.events.length,0);
  assert.equal((await f.run.status()).pending,'exchange');
  f.controls.after=null;
  await f.resume().observe(e);
  assert.equal(f.count('exchange'),1); assert.equal(f.count('report'),1);
  assert.equal(f.calls.at(-1).seq,1);
});
test('same sequence with different authoritative content cannot be treated as success',async t=>{
  const f=scenario(t); await f.run.start();
  f.controls.after=op=>{if(op==='report'){f.state.events[0].report.summary='unrelated'; throw Error('lost');}};
  const e=f.event(1);
  await assert.rejects(f.run.observe(e),error('RECONCILE_REQUIRED'));
  await assert.rejects(f.resume().observe(e),error('RECONCILE_REQUIRED'));
  assert.equal(f.count('report'),1);
});
test('409 on result does not write a terminal, increment sequence or retry',async t=>{
  const f=scenario(t); await f.run.start();
  f.controls.before=op=>{if(op==='exchange')throw new Rejected(409);};
  await assert.rejects(f.run.observe(f.done(1)),error('RECONCILE_REQUIRED'));
  await assert.rejects(f.resume().start(),error('RECONCILE_REQUIRED'));
  assert.equal(f.count('exchange'),1); assert.equal(f.count('report'),0);
  assert.equal(f.count('status'),2);
});
test('422 rejection does not loop or silently skip a failed report',async t=>{
  const f=scenario(t); await f.run.start();
  f.controls.before=op=>{if(op==='report')throw new Rejected(422);};
  await assert.rejects(f.run.observe(f.event(1)),error('REJECTED'));
  await assert.rejects(f.resume().start(),error('REJECTED'));
  assert.equal(f.count('report'),1); assert.equal(f.count('close'),0);
});
test('definite 429 respects bounded backoff with stable message UUID',async t=>{
  const delays=[], f=scenario(t,{delay:async ms=>delays.push(ms)}); await f.run.start();
  f.controls.before=op=>{if(op==='exchange'&&f.count('exchange')<3)throw new Rejected(429,75);};
  await f.run.observe(f.done(1));
  assert.deepEqual(delays,[75,100]);
  assert.equal(new Set(f.calls.filter(x=>x.op==='exchange').map(x=>x.message_id)).size,1);
  assert.equal(f.count('report'),1);
});
test('persistent 429 stops after three attempts and resumes only the saved payload',async t=>{
  const f=scenario(t,{delay:async()=>{}}); await f.run.start();
  f.controls.before=op=>{if(op==='report')throw new Rejected(429,0);};
  await assert.rejects(f.run.observe(f.event(1)),error('RATE_LIMIT'));
  assert.equal(f.count('report'),3); f.controls.before=null;
  await assert.rejects(f.resume().start(),error('RATE_LIMIT'));
  assert.equal(f.count('report'),3);
  const due=(await f.run.status()).retry_at_ms;
  await wait(Math.max(0,due-Date.now())+10);
  await f.resume().start(); assert.equal(f.state.events.length,1);
  assert.equal(f.state.events[0].seq,1);
});
test('timeout aborts a slow write and reads state before any replay',async t=>{
  const f=scenario(t,{timeout:40}); await f.run.start();
  let aborted=false;
  f.controls.before=async (op,a,signal)=>{
    if(op==='report') await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
      aborted=true; reject(Error('timeout'));
    },{once:true}));
  };
  const at=performance.now();
  await assert.rejects(f.run.observe(f.event(1)),error('RECONCILE_REQUIRED'));
  const elapsed=performance.now()-at;
  assert.ok(aborted && elapsed>=30 && elapsed<1500);
  assert.equal(f.count('report'),1); assert.equal(f.count('status'),1);
});
test('two concurrent clients serialize duplicate start and duplicate event on disk',async t=>{
  const f=scenario(t); const b=f.resume();
  f.controls.before=async()=>wait(5);
  const [x,y]=await Promise.all([f.run.start(),b.start()]);
  assert.equal(x.run_ref,y.run_ref); assert.equal(f.dispatched.length,6);
  const e=f.event(1);
  await Promise.all([f.run.observe(e),b.observe(e)]);
  assert.equal(f.count('begin'),1); assert.equal(f.count('report'),1);
});
test('new turn and different session generate independent keys and references',async t=>{
  const f=scenario(t); const a=await f.run.start();
  const g=fixture(f.dir,{key:f.options.key,turn:'turn-B'});
  const b=await lifecycle(g.options).start();
  const h=fixture(f.dir,{key:f.options.key,session:'session-B'});
  const c=await lifecycle(h.options).start();
  assert.equal(a.session_id,b.session_id); assert.notEqual(a.session_id,c.session_id);
  assert.equal(new Set([a.run_ref,b.run_ref,c.run_ref]).size,3);
  assert.throws(()=>lifecycle({...f.options,plan:{...f.options.plan,title:'wrong@invalid'}}),error('PLAN'));
  await assert.rejects(lifecycle({...f.options,plan:{...f.options.plan,title:'Changed'}}).start(),error('PLAN_CONFLICT'));
});
test('grant material never appears in public views, error strings or local plaintext',async t=>{
  const f=scenario(t); await f.run.start();
  const secret=f.receipt();
  f.controls.before=op=>{if(op==='report')throw Error(secret.master_grant);};
  let message;
  try { await f.run.observe(f.event(1)); } catch (e) {message=String(e);}
  assert.equal(message,'Error: RECONCILE_REQUIRED');
  const bytes=Buffer.concat(readdirSync(f.dir).map(name=>readFileSync(join(f.dir,name))));
  const text=JSON.stringify([await f.run.status(),f.calls,message]);
  for (const s of [secret.master_grant,...secret.slots.map(x=>x.grant)]) {
    assert.ok(!bytes.includes(s) && !text.includes(s));
  }
  assert.ok(!bytes.includes('worker-1') && !bytes.includes('session-A'));
  await assert.rejects(lifecycle({...f.options,key:randomBytes(32)}).start(),error('STORE_INTEGRITY'));
});
test('permissive directory and modified sealed state fail closed',async t=>{
  const f=scenario(t); await f.run.start(); chmodSync(f.dir,0o755);
  assert.throws(f.resume,error('STORE_PERMISSIONS'));
  chmodSync(f.dir,0o700);
  const file=join(f.dir,readdirSync(f.dir).find(n=>n.endsWith('.sealed')));
  writeFileSync(file,'changed');
  await assert.rejects(f.resume().start(),error('STORE_INTEGRITY'));
  assert.equal(f.count('begin'),1);
});
test('cancellation waits for six terminal observations even when one confirmation is delayed',async t=>{
  const f=scenario(t); await f.run.start(); f.controls.cancelLost=5;
  await assert.rejects(f.run.cancel(),error('CANCELLATION_PENDING'));
  assert.equal(f.count('close'),0);
  await f.resume().observe(f.event(5,{state:'cancelled',label:'cancel'}));
  assert.equal(f.state.state,'cancelled'); assert.equal(f.count('close'),1);
  await f.run.cancel(); assert.equal(f.cancelled.length,6);
});
test('exception stops known workers, no raw exception leaks',async t=>{
  const f=scenario(t);
  await assert.rejects(f.run.run(armed(async function*(){
    yield f.event(1); throw Error('sensitive');
  })),error('INTEGRATION_FAILURE'));
  assert.equal(f.cancelled.length,6); assert.equal(f.state.state,'cancelled');
});
test('abort interrupts an idle feed and never fabricates a result',async t=>{
  const f=scenario(t), controller=new AbortController();
  await assert.rejects(f.run.run(armed(async function*(){
    yield f.event(1);
    controller.abort(); await new Promise(()=>{});
  }),controller.signal),error('ABORTED'));
  assert.equal(f.state.messages.length,0); assert.equal(f.state.state,'cancelled');
});
test('consumer completes only after the genuine final event',async t=>{
  const f=scenario(t);
  const result=await f.run.run(armed(async function*(){
    for(let i=1;i<=6;i++)yield f.done(i);
  }));
  assert.equal(result.phase,'closed'); assert.equal(f.cancelled.length,0);
});
test('root hook never forwards prompt, transcript path or assistant text',async t=>{
  const f=scenario(t); let seen;
  const input={hook_event_name:'UserPromptSubmit',cwd:f.dir,session_id:f.options.session,turn_id:f.options.turn,
    prompt:'raw',transcript_path:'private',last_assistant_message:'content',tool_input:'tool'};
  const connect=e=>{seen=e;return {root:f.dir,options:f.options,arm:async()=>true,ready:async()=>true};};
  await hook(input,connect); await hook(input,connect);
  assert.deepEqual(Object.keys(seen).sort(),['cwd','name','session_id','turn_id']);
  assert.equal(f.count('begin'),1);
  const pending=await hook({...input,hook_event_name:'Stop'},connect);
  assert.match(pending.systemMessage,/no confirmed/);
  assert.equal(f.count('close'),0);
  await hook({...input,hook_event_name:'Interrupt'},connect);
  assert.equal(f.state.state,'cancelled');
});
test('missing durable feed and unbound subagent stop produce no evidence',async t=>{
  const f=scenario(t);
  const connect=()=>({root:f.dir,options:f.options,arm:async()=>false,correlate:async()=>null});
  const base={cwd:f.dir,session_id:f.options.session,turn_id:f.options.turn};
  await assert.rejects(hook({...base,hook_event_name:'UserPromptSubmit'},connect),error('FEED_UNAVAILABLE'));
  await hook({...base,hook_event_name:'SubagentStop',agent_id:'unbound'},connect);
  assert.equal(f.calls.length,0);
});
test('configuration requires absolute paths and uses supported interrupt timeout',()=>{
  assert.throws(()=>configuration('relative.mjs'),error('ADAPTER_PATH'));
  const x=configuration('/opt/private relay/adapter.mjs');
  assert.equal(Object.keys(x.hooks).length,6);
  assert.equal(x.hooks.Interrupt[0].hooks[0].timeout,3);
  assert.equal(x.hooks.UserPromptSubmit[0].hooks[0].type,'command');
});
test('app-server MCP RPC is pinned to the exact environment, server and thread',async()=>{
  let request;
  const x=appServerMcp({threadId:'thread',environmentId:'isolated',server:'fixture',owner:'owner',
    project:'project',names:Object.values(tools),decode:(_,r)=>r.structuredContent,
    rpc:async(method,params)=>{request={method,params};return {structuredContent:{verified:true}};}});
  await x.send('status',{run_id:'id'});
  assert.deepEqual(request,{method:'mcpServer/tool/call',params:{threadId:'thread',
    environmentId:'isolated',server:'fixture',tool:'agent_run_status',arguments:{run_id:'id'}}});
});
test('worker adapter ignores mismatched thread and turn, drops raw output, never treats acceptance as running',async()=>{
  let notify;
  const x=codexWorkers({cwd:'/example',permit:async()=>true,subscribe:fn=>{notify=fn;return ()=>{};},
    rpc:async method=>method==='thread/start'?{thread:{id:'child'},sandbox:{type:'readOnly',networkAccess:false},cwd:'/example'}:
      {turn:{id:'turn'}}});
  const ctx={project:'alpha',session:'S',turn:'T',provider:'local'};
  await x.host.permit(ctx,{});
  await x.host.dispatch(ctx,{requested:{model:'Unknown',effort:'Unknown'},task:'Check',slot:1,run_ref:randomUUID(),
    assignment_revision:1,dispatch_id:randomUUID()});
  for (const [threadId,id,status] of [['other','turn','completed'],['child','other','completed'],['child','turn','failed']])
    notify({method:'turn/completed',params:{threadId,turn:{id,status,error:'raw'}}});
  const e=(await x.events().next()).value;
  assert.equal(e.state,'failed'); assert.equal(e.result,undefined);
  assert.equal(JSON.stringify(e).includes('raw'),false); x.dispose();
});

test('rotated assignment halts the old mapping before another grant can be sent', async t=>{
  const f=scenario(t); await f.run.start();
  const id=randomUUID();
  await f.run.observe(chat(f,1,{action:'help',label:'help',message_id:id}));
  f.controls.after=(op,r)=>{if(op==='exchange')r.reassigned=true;};
  await assert.rejects(f.run.observe(chat(f,0,{action:'assign',reply_to:id,label:'next'})),error('REASSIGNMENT_PENDING'));
  assert.equal((await f.run.status()).phase,'reassignment_pending');
  await assert.rejects(f.resume().observe(f.event(1)),error('REASSIGNMENT_PENDING'));
  assert.equal(f.count('report'),0);
});
test('canonical event replay ignores reordered object keys',async t=>{
  const f=scenario(t); await f.run.start(); const first=f.event(1);
  await f.run.observe(first); await f.run.observe(Object.fromEntries(Object.entries(first).reverse()));
  assert.equal(f.count('report'),1);
});
test('a foreign event cannot flush a pending write for this project',async t=>{
  const f=scenario(t); await f.run.start();
  f.controls.before=op=>{if(op==='report')throw new Rejected(429,30000);};
  await assert.rejects(f.run.observe(f.event(1)),error('RATE_LIMIT'));
  f.controls.before=null;
  await assert.rejects(f.run.observe(f.event(1,{project:'other'})),error('EVENT_SCOPE'));
  await assert.rejects(f.resume().start(),error('RATE_LIMIT'));
  assert.equal(f.count('report'),1); assert.equal(f.state.events.length,0);
});
test('owner permission revoked mid-run prevents further outbound calls',async t=>{
  const f=scenario(t); await f.run.start(); f.controls.allowed=false;
  await assert.rejects(f.run.observe(f.done(1)),error('NOT_AUTHORIZED'));
  assert.equal(f.calls.length,1);
});
test('MCP isError with a misleading success body is never accepted',async()=>{
  const x=mcp({names:Object.values(tools),decode:()=>({verified:true,ok:true}),
    callTool:async()=>({isError:true})});
  await assert.rejects(x.send('status',{run_id:'test'}),error('NO_RECEIPT'));
});
test('a disconnected worker stream ends without fabricated data',async()=>{
  let notify;
  const x=codexWorkers({subscribe:fn=>{notify=fn;return ()=>{};}});
  const iterator=x.events(); const event=iterator.next();
  notify({method:'connection/closed'});
  assert.equal((await event).done,true);
  x.dispose();
});
test('offline feed ending early triggers cleanup only from acknowledged worker stops',async t=>{
  const f=scenario(t);
  await assert.rejects(f.run.run(armed(async function*(){ yield f.event(1); })),error('STREAM_ENDED'));
  assert.equal(f.count('close'),1); assert.equal(f.state.state,'cancelled');
  assert.equal(f.state.messages.length,0);
});

test('generic consumer refuses an unarmed, volatile, stale or unacknowledged source before begin',async t=>{
  const f=scenario(t);
  const empty=async function*(){};
  for(const invalid of [undefined,empty,async()=>null,
    async s=>{ s.project_id='wrong'; return armed(empty)(s); }, ...[
    {armed:false},{durable:false},{replayable:false},{cursor:''},{signal:null},
    {run_ref:randomUUID()},{project_id:'wrong'},{session_id:'wrong'},
    {ack:null},{events:[]},{release:null},{signal:AbortSignal.abort()}
  ].map(x=>armed(empty,x))]){
    await assert.rejects(f.run.run(invalid),error('FEED_UNAVAILABLE'));
  }
  assert.equal(f.calls.length,0);
  assert.equal(f.dispatched.length,0);
});
test('generic feed is confirmed before begin, captures immediate dispatch and acks only durable reports',async t=>{
  const f=scenario(t), buffer=[], order=[], acknowledgements=[];
  const dispatch=f.host.dispatch;
  const openFeed=async snapshot=>{
    assert.equal(snapshot.run_id,null);
    assert.equal(f.calls.length,0);
    await wait(5);
    order.push('armed');
    return armed(async function*(){ yield* buffer; },{
      async ack(a){
        assert.equal(a.run_ref,snapshot.run_ref);
        assert.equal(f.state.events.find(row=>row.slot===a.slot)?.state,'done');
        acknowledgements.push(a.event_id); return true;
      },
      async release(){order.push('release');}
    })(snapshot);
  };
  f.controls.before=op=>{if(op==='begin')order.push('begin');};
  f.host.dispatch=async(ctx,a,signal)=>{
    order.push('dispatch');
    buffer.push(f.done(a.slot));
    return dispatch(ctx,a,signal);
  };
  const result=await f.run.run(openFeed);
  assert.equal(result.phase,'closed');
  assert.deepEqual(order,['armed','begin',...Array(6).fill('dispatch'),'release']);
  assert.deepEqual(acknowledgements,buffer.map(e=>e.id));
  assert.equal((await f.resume().run(()=>{throw Error('must stay closed');})).phase,'closed');
});
test('feed loss during begin blocks dispatch, resume retains the original run identity',async t=>{
  const f=scenario(t), c=new AbortController();
  f.controls.after=op=>{if(op==='begin') c.abort();};
  await assert.rejects(f.run.run(armed(async function*(){},{signal:c.signal})),error('FEED_UNAVAILABLE'));
  assert.equal(f.dispatched.length,0);
  const ref=(await f.run.status()).run_ref;
  const result=await f.resume().run(armed(async function*(){
    for(let i=1;i<=6;i++)yield f.done(i);
  }));
  assert.equal(result.run_ref,ref); assert.equal(f.count('begin'),1);
});
test('unverified event never advances a replay cursor',async t=>{
  const f=scenario(t); let acks=0;
  const feed=armed(async function*(){yield {...f.event(1),label:'changed'};},
    {async ack(){acks++;return true;}});
  await assert.rejects(f.run.run(feed),error('UNVERIFIED'));
  assert.equal(acks,0); assert.equal(f.cancelled.length,6);
});
test('network denial must be explicit before a worker turn can start',async()=>{
  for(const extra of [{},{networkAccess:undefined},{networkAccess:true},{networkAccess:null},
    {networkAccess:'false'},{networkAccess:0}]){
    const methods=[];
    const x=codexWorkers({cwd:'/example',permit:async()=>true,subscribe:()=>()=>{},
      rpc:async method=>{
        methods.push(method);
        return {thread:{id:'child'},cwd:'/example',sandbox:{type:'readOnly',...extra}};
      }});
    const ctx={project:'A',session:'B',turn:'C',provider:'local'};
    await x.host.permit(ctx,{});
    await assert.rejects(x.host.dispatch(ctx,{requested:{model:'Unknown',effort:'Unknown'},
      task:'Check',slot:1,run_ref:randomUUID(),assignment_revision:1,dispatch_id:randomUUID()}),
      error('WORKER_SCOPE'));
    assert.deepEqual(methods,['thread/start']); x.dispose();
  }
});
