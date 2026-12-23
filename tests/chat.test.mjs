import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {fixtureDB} from './sqlite-fixture.mjs';

const loop='http://127.0.0.1:4173',remote='https://example.invalid';
const fresh=()=>crypto.randomUUID();
function scenario(t){
 const DB=fixtureDB(),owner='sample-owner';t.after(()=>DB.close());
 async function call(path,opts={}){
  const loc=opts.loc??loop,env={DB,OWNER_SITE_USER_ID:owner,LOCAL_CHAT_DEMO:'true',...opts.env},h=new Headers(opts.headers);
  if(opts.identity!==null)h.set('oai-authenticated-user-id',opts.identity??owner);
  if(opts.body!==undefined&&!h.has('content-type'))h.set('content-type','application/json');
  const res=await worker.fetch(new Request(loc+path,{method:opts.method??(opts.body===undefined?'GET':'POST'),headers:h,body:opts.body===undefined?undefined:JSON.stringify(opts.body)}),env);
  return {s:res.status,v:await res.json(),headers:res.headers};
 }
 const h=(key=fresh(),loc=loop)=>({'x-control-room-chat':'1','idempotency-key':key,origin:loc});
 const session=(title='Example session',opts={})=>call('/api/chat/sessions',{body:{title},headers:h(),...opts});
 const send=(id,text='Example note',target='coordinator',opts={})=>call('/api/chat/sessions/'+id+'/messages',{body:{text,target},headers:h(),...opts});
 return {call,h,session,send,DB};
}
test('no chat auth fallback: owner configuration and trusted visitor identity required on all public chat routes',async t=>{
 const {call,h}=scenario(t),apps=[['/api/chat'],['/api/chat/sessions',{title:'Example'}],['/api/chat/sessions/'+fresh()+'/messages',{text:'Hello',target:'coordinator'}]];
 for(const [path,body] of apps){
  const opts={body,headers:h()};
  assert.equal((await call(path,{...opts,env:{OWNER_SITE_USER_ID:undefined}})).s,503);
  assert.equal((await call(path,{...opts,identity:null})).s,401);
  assert.equal((await call(path,{...opts,identity:'different-owner'})).s,403);
  assert.equal((await call(path,{...opts,identity:null,env:{ENABLE_SCOPED_REPORTS:'true'},headers:{...h(),'x-control-room-agent-ticket':'synthetic'}})).s,401);
 }
});
test('empty hosted dashboard is truthful: unconfigured coordinator, unpaired peer, no sample records, delivery or attachments',async t=>{
 const {call,h,session,send}=scenario(t);
 for(const opts of [{loc:remote},{loc:loop,env:{LOCAL_CHAT_DEMO:'false'}},{loc:'http://localhost:4173'},{loc:'https://127.0.0.1:4173'}]){
  const view=await call('/api/chat',opts);
  assert.equal(view.v.mode,'unconfigured');assert.deepEqual(view.v.sessions,[]);
  assert.deepEqual(view.v.capabilities,{create_session:true,send:false,attachments:false,external_delivery:false});
  assert.equal(view.v.participants.some(x=>x.ready),false);assert.match(view.headers.get('cache-control'),/no-store/);
 }
 const saved=await session('Owner-only empty thread',{loc:remote,headers:h(fresh(),remote)});assert.equal(saved.s,201);
 const id=saved.v.session.id;
 for(const [target,err] of [['coordinator','runner_not_configured'],['peer','peer_unpaired']]){
  const x=await send(id,'No live dispatch',target,{loc:remote,headers:h(fresh(),remote)});
  assert.equal(x.s,409);assert.equal(x.v.error,err);
 }
 assert.deepEqual((await call('/api/chat',{loc:remote})).v.sessions[0].messages,[]);
 for(const path of ['/mcp','/api/commands','/api/command-runner/status','/api/chat/attachments','/api/chat/peers'])assert.equal((await call(path,{loc:remote})).s,404);
});
test('local simulation writes exactly an owner message and a labeled synthetic reply; per-instance threads and provenance are scoped',async t=>{
 const {call,session,send,h,DB}=scenario(t);const k=fresh();
 const a=await session('Design review',{headers:h(k)}),b=await session('Second example');
 assert.equal(a.s,201);assert.equal(a.v.session.run_id,null);
 const again=await session('Design review',{headers:h(k)});assert.equal(again.s,200);assert.equal(again.v.deduplicated,true);
 assert.equal((await session('Another title',{headers:h(k)})).v.error,'idempotency_conflict');
 const id=a.v.session.id,mk=fresh(),opts={headers:h(mk)},body='Keep <sample> as ordinary text.';
 const pair=await send(id,body,'coordinator',opts);assert.equal(pair.s,201);assert.equal(pair.v.messages.length,2);
 const [owner,preview]=pair.v.messages;assert.equal(owner.text,body);assert.equal(owner.source,'owner_session');
 assert.equal(preview.role,'coordinator');assert.equal(preview.source,'demo_local');assert.equal(preview.state,'simulated');assert.match(preview.text,/No agent was contacted/);
 assert.equal((await send(id,body,'coordinator',opts)).v.deduplicated,true);
 assert.equal((await send(id,'Different text','coordinator',opts)).v.error,'idempotency_conflict');
 assert.equal((await send(b.v.session.id,body,'coordinator',opts)).v.error,'idempotency_conflict');
 assert.equal((await send(id,body,'peer')).v.error,'peer_unpaired');
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,2);
 const view=(await call('/api/chat')).v;assert.equal(view.mode,'demo');assert.equal(view.participants.find(p=>p.id==='peer').ready,false);
 assert.deepEqual(view.sessions.find(s=>s.id===id).messages,pair.v.messages);
 assert.deepEqual(view.sessions.find(s=>s.id===b.v.session.id).messages,[]);
 assert.doesNotMatch(JSON.stringify(view),/creation_fingerprint|write_id|sample-owner|ticket_digest/);
});
test('origin, schema, local target, payload and UTF-8 byte boundaries enforced before storing input',async t=>{
 const {session,call,h,send,DB}=scenario(t),id=(await session()).v.session.id,p='/api/chat/sessions/'+id+'/messages';
 for(const [head,c] of [[{},'origin_required'],[{origin:loop},'mutation_header'],[{...h(),origin:'https://unrelated.invalid'},'cross_origin'],[{...h(),'sec-fetch-site':'cross-site'},'cross_origin'],[{...h(),'idempotency-key':'no'},'idempotency_key']]){
  assert.equal((await call(p,{body:{text:'sample',target:'coordinator'},headers:head})).v.error,c);
 }
 for(const b of [{text:'sample',target:'someone'},{text:'sample',target:'coordinator',files:[]},{text:'sample',target:'coordinator',role:'peer'},{text:'\0',target:'coordinator'},{text:'é'.repeat(801),target:'coordinator'},{text:String.fromCharCode(55296),target:'coordinator'}])
  assert.equal((await call(p,{body:b,headers:h()})).s,422);
 assert.equal((await call(p,{body:{text:'a'.repeat(12500),target:'coordinator'},headers:h()})).s,413);
 assert.equal((await call(p,{body:{text:'sample',target:'coordinator'},headers:{...h(),'content-type':'text/plain'}})).s,415);
 assert.equal((await session('é'.repeat(49))).s,422);
 assert.equal((await call('/api/chat/sessions',{body:{title:'x',run_id:fresh()},headers:h()})).s,422);
 assert.equal((await call('/api/chat/sessions',{body:{title:'x',peer_endpoint:'unsupported'},headers:h()})).s,422);
 assert.equal((await send(fresh())).s,404);assert.equal((await call('/api/chat/sessions/no/messages',{body:{text:'hello',target:'coordinator'},headers:h()})).s,404);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,0);
 assert.equal((await send(id,'é'.repeat(800))).s,201);
});
test('bounded threads and atomic reply pairs reject overflow but successful retries survive at capacity',async t=>{
 const {session,send,h,DB}=scenario(t);const titleKey=fresh(),sid=(await session('First',{headers:h(titleKey)})).v.session.id;
 for(let i=1;i<16;i++)assert.equal((await session('Thread '+i)).s,201);
 assert.equal((await session('Past limit')).v.error,'session_capacity');assert.equal((await session('First',{headers:h(titleKey)})).s,200);
 const msgKey=fresh(),opts={headers:h(msgKey)};
 assert.equal((await send(sid,'First','coordinator',opts)).s,201);
 for(let i=1;i<18;i++)assert.equal((await send(sid,'Note '+i)).s,201);
 assert.equal((await send(sid,'Past limit')).v.error,'message_capacity');assert.equal((await send(sid,'First','coordinator',opts)).s,200);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_sessions').first()).n,16);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,36);
});
test('session-linked evidence is not guessed from newest run; both databases remain independent',async t=>{
 const {call,DB,session,send}=scenario(t);const s=await session('No implicit link');await send(s.v.session.id);
 await DB.prepare('INSERT INTO runs(id,title,created_at,expires_at) VALUES(?,?,?,?)').bind(fresh(),'Other run','2026-01-01','2026-01-02').run();
 assert.equal((await call('/api/chat')).v.sessions[0].run_id,null);
 const other=fixtureDB();t.after(()=>other.close());assert.deepEqual((await call('/api/chat',{env:{DB:other}})).v.sessions,[]);
});
test('concurrent retries cannot append duplicate replies or create conflicting sessions',async t=>{
 const {h,session,send,DB}=scenario(t);const id=fresh(),key=fresh();
 const ss=await Promise.all([session('Same',{headers:h(id)}),session('Same',{headers:h(id)})]);assert.deepEqual(ss.map(x=>x.s).sort(),[200,201]);
 const results=await Promise.all([send(id,'Same','coordinator',{headers:h(key)}),send(id,'Same','coordinator',{headers:h(key)})]);
 assert.deepEqual(results.map(x=>x.s).sort(),[200,201]);assert.deepEqual(results[0].v.messages,results[1].v.messages);
 assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,2);
});

test('applying the additive migration to a populated v18 database preserves old reports and creates no synthetic actors',()=>{
 // Exercise the actual upgrade sequence against local SQLite, not a hosted database.
 const db=new DatabaseSync(':memory:');
 try {
  db.exec('PRAGMA foreign_keys=ON');
  const apply=name=>db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8').split('--> statement-breakpoint').join('\n'));
  apply('0000_initial.sql');
  const id=fresh(),t='2026-01-01T00:00:00.000Z',report='{"summary":"Earlier owner report"}';
  db.prepare('INSERT INTO snapshots(observed_at,write_id,fingerprint,coordinator,schema_v,coordinator_report) VALUES(?,?,?,?,?,?)').run(t,fresh(),'example','done',2,report);
  db.prepare('INSERT INTO snapshot_agents(observed_at,slot,state,task,report_json) VALUES(?,?,?,?,?)').run(t,1,'done','Old fixture step',report);
  db.prepare('INSERT INTO runs(id,title,created_at,expires_at) VALUES(?,?,?,?)').run(id,'Existing fixture run',t,t);
  const old=()=>JSON.stringify(['snapshots','snapshot_agents','runs'].map(n=>db.prepare('SELECT * FROM '+n).all()));
  const prior=old();apply('0001_chat.sql');assert.equal(old(),prior);
  assert.equal(db.prepare('SELECT count(*) n FROM chat_sessions').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM chat_messages').get().n,0);
  // Only an explicit foreign key can connect a run. Removing one unlinks, but never deletes the user's chat.
  const chat=fresh();
  db.prepare('INSERT INTO chat_sessions(id,title,created_at,updated_at,run_id,creation_fingerprint) VALUES(?,?,?,?,?,?)').run(chat,'Local',t,t,id,'example');
  db.prepare('DELETE FROM runs WHERE id=?').run(id);
  assert.equal(db.prepare('SELECT run_id FROM chat_sessions WHERE id=?').get(chat).run_id,null);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
});
