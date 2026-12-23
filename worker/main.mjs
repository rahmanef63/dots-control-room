// Dots Control Room. Small, dependency-free Cloudflare Worker ES module.
// Build places the local, sanitized UI in DASHBOARD_HTML. No credentials here.
const common = {'cache-control':'private, no-store', 'x-content-type-options':'nosniff','referrer-policy':'no-referrer','vary':'cookie'};
const json=(v,status=200,extra={})=>Response.json(v,{status,headers:{...common,...extra}});
class HttpFailure extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}
function fail(status,code){throw new HttpFailure(status,code);}
const states=new Set(['queued','running','blocked','done','idle','unknown']), workStates=new Set(['queued','running','blocked','done']),directStates=new Set(['running','blocked','done']),efforts=new Set(['low','medium','high','xhigh','max','ultra','persistent']);
const uuidRE=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid=()=>crypto.randomUUID(), iso=()=>new Date().toISOString();
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const field=(x,n)=>typeof x==='string'?x.trim().slice(0,n):'';
const encode=new TextEncoder();
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(value))),n=>n.toString(16).padStart(2,'0')).join('');}
const stmt=(db,sql,...a)=>a.length?db.prepare(sql).bind(...a):db.prepare(sql);
const rows=async s=>(await s.all()).results;
async function readJSON(req,max){
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')fail(415,'content_type');
  if(Number(req.headers.get('content-length'))>max)fail(413,'size');
  if(!req.body)fail(400,'bad_json');
  const reader=req.body.getReader(),parts=[];let length=0;
  while(true){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>max){await reader.cancel();fail(413,'size');}parts.push(r.value);}
  const buffer=new Uint8Array(length);let off=0;for(const part of parts){buffer.set(part,off);off+=part.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));}catch{fail(400,'bad_json');}
}
function safeOrigin(req,u){
  const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
  if((origin&&origin!==u.origin)||(site&&site!=='same-origin'))fail(403,'cross_origin');
}
function humanOrScoped(req,env,u){
  const id=req.headers.get('oai-authenticated-user-id');
  if(u.pathname==='/api/whoami'&&req.method==='GET'){
    if(!id)fail(401,'sign_in_required');
    if(env.OWNER_SITE_USER_ID&&id!==env.OWNER_SITE_USER_ID)fail(403,'owner_only');
    return json({site_user_id:id,owner_configured:Boolean(env.OWNER_SITE_USER_ID)});
  }
  if(!env.OWNER_SITE_USER_ID)fail(503,'owner_setup_required');
  if(id!==env.OWNER_SITE_USER_ID){
    // Optional, exact write-only route for a delegated reporter that reached private Sites.
    // The hosting boundary is necessary but not sufficient: the handler validates a per-slot ticket.
    if(!id && env.ENABLE_SCOPED_REPORTS==='true' && req.method==='POST' &&
       /^\/api\/agent-runs\/[0-9a-f-]{36}\/reports$/i.test(u.pathname))return null;
    fail(id?403:401,id?'owner_only':'sign_in_required');
  }
  return null;
}
function cleanReport(v,cutoff){
  if(!isObj(v))return;
  const r={}, model=field(v.model,45);
  if(/^[a-z0-9][a-z0-9. _-]{0,44}$/i.test(model))r.model=model;
  if(efforts.has(v.reasoning_effort))r.reasoning_effort=v.reasoning_effort;
  for(const k of ['started_at','completed_at','completion_observed_at']){
    const t=typeof v[k]==='string'?Date.parse(v[k]):NaN;
    if(Number.isFinite(t)&&t<=cutoff)r[k]=new Date(t).toISOString();
  }
  if(r.started_at&&r.completed_at&&r.started_at>r.completed_at)delete r.completed_at;
  if(r.completed_at&&r.completion_observed_at&&r.completed_at>r.completion_observed_at)delete r.completed_at;
  for(const k of ['summary','next_step']){const s=field(v[k],180);if(s)r[k]=s;}
  const steps=[];
  for(const item of (Array.isArray(v.steps)?v.steps:[]).slice(0,6)){
    if(!isObj(item)||!workStates.has(item.state)||!field(item.label,100))continue;
    const step={label:field(item.label,100),state:item.state};
    const t=typeof item.at==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(item.at)?Date.parse(item.at):NaN;
    if(Number.isFinite(t)&&t<=cutoff)step.at=new Date(t).toISOString();
    if(field(item.result,100))step.result=field(item.result,100);
    steps.push(step);
  }
  if(steps.length)r.steps=steps;
  return Object.keys(r).length?r:undefined;
}
function cleanSnapshot(v){
  if(!isObj(v)||!states.has(v.coordinator)||!Array.isArray(v.agents)||v.agents.length!==6||!Array.isArray(v.work)||v.work.length>8)fail(422,'invalid_status');
  const t=typeof v.observed_at==='string'?Date.parse(v.observed_at):NaN;
  if(!Number.isFinite(t)||t>Date.now()+15000)fail(422,'invalid_status');
  const out={...(v.schema_version===2?{schema_version:2}:{}),observed_at:new Date(t).toISOString(),coordinator:v.coordinator};
  const meta=cleanReport(v.coordinator_report,t);if(meta)out.coordinator_report=meta;
  out.agents=v.agents.map((a,i)=>{if(!isObj(a)||a.slot!==i+1||!states.has(a.state))fail(422,'invalid_status');const r=cleanReport(a.report,t);return {slot:a.slot,state:a.state,task:field(a.task,80),...(r?{report:r}:{})};});
  out.work=v.work.filter(w=>isObj(w)&&states.has(w.state)).map(w=>({title:field(w.title,100),state:w.state,note:field(w.note,180)}));
  return out;
}
async function writeSnapshot(db,raw){
  const v=cleanSnapshot(raw),k=v.observed_at,id=uuid(),f=await digest(JSON.stringify(v));
  // Batch is atomic. The write marker guards every child on a racing/duplicate/stale header.
  const ops=[stmt(db,'INSERT OR IGNORE INTO snapshots(observed_at,write_id,fingerprint,coordinator,schema_v,coordinator_report) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM snapshots WHERE observed_at>=?)',k,id,f,v.coordinator,v.schema_version||1,v.coordinator_report?JSON.stringify(v.coordinator_report):null,k)];
  for(const a of v.agents)ops.push(stmt(db,'INSERT INTO snapshot_agents(observed_at,slot,state,task,report_json) SELECT observed_at,?,?,?,? FROM snapshots WHERE observed_at=? AND write_id=?',a.slot,a.state,a.task,a.report?JSON.stringify(a.report):null,k,id));
  v.work.forEach((w,i)=>ops.push(stmt(db,'INSERT INTO snapshot_work(observed_at,position,title,state,note) SELECT observed_at,?,?,?,? FROM snapshots WHERE observed_at=? AND write_id=?',i,w.title,w.state,w.note,k,id)));
  const [result]=await db.batch(ops);
  if(result.meta.changes>0)return json({saved:true,observed_at:k});
  const current=await stmt(db,'SELECT observed_at,fingerprint FROM snapshots ORDER BY observed_at DESC LIMIT 1').first();
  if(current?.observed_at===k&&current.fingerprint===f)return json({saved:true,observed_at:k,deduplicated:true});
  fail(409,'stale');
}
async function statusPage(db,cursor,pageSize){
  const headerRows=await rows(cursor?stmt(db,'SELECT observed_at,coordinator,schema_v,coordinator_report FROM snapshots WHERE observed_at<? ORDER BY observed_at DESC LIMIT ?',cursor,pageSize+1):stmt(db,'SELECT observed_at,coordinator,schema_v,coordinator_report FROM snapshots ORDER BY observed_at DESC LIMIT ?',pageSize+1));
  const page=headerRows.slice(0,pageSize);if(!page.length)return {items:[],cursor:null};
  const keys=page.map(x=>x.observed_at),qs=keys.map(()=>'?').join(','),m=new Map();
  for(const r of page)m.set(r.observed_at,{...(r.schema_v===2?{schema_version:2}:{}),observed_at:r.observed_at,coordinator:r.coordinator,...(r.coordinator_report?{coordinator_report:JSON.parse(r.coordinator_report)}:{}),agents:[],work:[]});
  const [a,w]=await db.batch([stmt(db,'SELECT * FROM snapshot_agents WHERE observed_at IN ('+qs+') ORDER BY observed_at,slot',...keys),stmt(db,'SELECT * FROM snapshot_work WHERE observed_at IN ('+qs+') ORDER BY observed_at,position',...keys)]);
  for(const r of a.results)m.get(r.observed_at).agents.push({slot:r.slot,state:r.state,task:r.task,...(r.report_json?{report:JSON.parse(r.report_json)}:{})});
  for(const r of w.results)m.get(r.observed_at).work.push({title:r.title,state:r.state,note:r.note});
  return {items:[...m.values()],cursor:headerRows.length>pageSize?keys.at(-1):null};
}
async function latest(db){return (await statusPage(db,null,1)).items[0]??null;}
function live(req,db){
  let stopped=false,wake=()=>{},timer;
  const stop=()=>{stopped=true;clearTimeout(timer);wake();};
  return new Response(new ReadableStream({
    async start(c){
      req.signal.addEventListener('abort',stop,{once:true});
      const send=s=>{if(!stopped)c.enqueue(encode.encode(s));};
      try{let previous;send('retry: 1000\n\n');
        for(let i=0;i<12&&!stopped;i++){
          if(i%4===0)send('event: pulse\ndata: {}\n\n');
          const meta=await stmt(db,'SELECT observed_at FROM snapshots ORDER BY observed_at DESC LIMIT 1').first(),key=meta?.observed_at??'';
          if(i===0||key!==previous){previous=key;const x=await latest(db);send('event: snapshot\ndata: '+JSON.stringify(x)+'\n\n');}
          if(!stopped)await new Promise(r=>{wake=r;timer=setTimeout(r,2000);});
        }
        if(!stopped){send('event: renew\ndata: {}\n\n');c.close();}
      }catch{if(!stopped)c.error(new Error('feed_unavailable'));}finally{req.signal.removeEventListener('abort',stop);stop();}
    },cancel:stop
  }),{headers:{...common,'content-type':'text/event-stream; charset=utf-8','x-accel-buffering':'no'}});
}
function workFields(v,base=null){
  if(!isObj(v)||!Object.keys(v).length||Object.keys(v).some(k=>!['title','state','note',...(base?['archived']:[])].includes(k)))fail(422,'validation');
  const title=v.title===undefined?base?.title:typeof v.title==='string'?v.title.trim():null;
  const note=v.note===undefined?(base?.note??''):typeof v.note==='string'?v.note.trim():null;
  const state=v.state===undefined?(base?.state??'queued'):v.state;
  if(!title||title.length>100||note===null||note.length>500||!workStates.has(state)||('archived'in v&&typeof v.archived!=='boolean'))fail(422,'validation');
  return {title,note,state};
}
const workProjection='id,title,note,state,created_at,updated_at,archived_at,version';
const workRecord=(db,id)=>stmt(db,'SELECT '+workProjection+' FROM work_items WHERE id=?',id).first();
const sendWork=(r,status=200,extras={})=>json(r,status,{etag:'"'+r.version+'"',...extras});
async function workAPI(req,u,db,id){
 const m=req.method;
 if(id&&!uuidRE.test(id))fail(404,'not_found');
 if(!['GET','POST','PATCH','DELETE'].includes(m)||(m==='POST'&&id)||(['PATCH','DELETE'].includes(m)&&!id))fail(405,'method');
 if(m==='GET'){
   if(id){const r=await workRecord(db,id);if(!r)fail(404,'not_found');return sendWork(r);}
   const where=u.searchParams.get('archived')==='1'?'IS NOT NULL':'IS NULL';
   return json({items:await rows(stmt(db,'SELECT '+workProjection+' FROM work_items WHERE archived_at '+where+' ORDER BY updated_at DESC,id LIMIT 150'))});
 }
 safeOrigin(req,u);
 if(req.headers.get('x-control-room-work')!=='1')fail(403,'mutation_header');
 const now=iso(),ver=uuid();
 if(m==='POST'){
   const data=workFields(await readJSON(req,4096)),idem=req.headers.get('idempotency-key')?.toLowerCase();
   if(idem&&!uuidRE.test(idem))fail(422,'idempotency_key');
   const key=idem||uuid(),finger=await digest(JSON.stringify(data));
   const result=await stmt(db,'INSERT OR IGNORE INTO work_items(id,title,note,state,created_at,updated_at,archived_at,version,creation_fingerprint) SELECT ?,?,?,?,?,?,NULL,?,? WHERE (SELECT COUNT(*) FROM work_items)<150',key,data.title,data.note,data.state,now,now,ver,finger).run();
   const rec=await workRecord(db,key);
   if(result.meta.changes)return sendWork(rec,201,{location:'/api/work/'+key});
   const prior=await stmt(db,'SELECT creation_fingerprint FROM work_items WHERE id=?',key).first();
   if(!prior)fail(409,'capacity');
   if(prior.creation_fingerprint!==finger)fail(409,'idempotency_conflict');
   return sendWork(rec);
 }
 const r=await workRecord(db,id);if(!r)fail(404,'not_found');const tag=req.headers.get('if-match');
 if(!tag)fail(428,'precondition_required');if(tag!=='"'+r.version+'"')fail(412,'stale');
 if(m==='DELETE'&&r.archived_at)return sendWork(r);
 const raw=m==='PATCH'?await readJSON(req,4096):{},d=m==='PATCH'?workFields(raw,r):r;
 const archived=m==='DELETE'||raw.archived===true?(r.archived_at||now):raw.archived===false?null:r.archived_at;
 const result=await stmt(db,'UPDATE work_items SET title=?,note=?,state=?,updated_at=?,archived_at=?,version=? WHERE id=? AND version=?',d.title,d.note,d.state,now,archived,ver,id,r.version).run();
 if(!result.meta.changes)fail(412,'stale');
 return sendWork({id,title:d.title,note:d.note,state:d.state,created_at:r.created_at,updated_at:now,archived_at:archived,version:ver});
}
const runProjection='id,title,created_at,expires_at';
async function hydrateRuns(db,runs){
 if(!runs.length)return [];
 const map=new Map(runs.map(r=>[r.id,{...r,slots:[]}]));
 const ids=[...map.keys()],q=ids.map(()=>'?').join(',');
 for(const a of await rows(stmt(db,'SELECT run_id,slot,task FROM assignments WHERE run_id IN ('+q+') ORDER BY run_id,slot',...ids)))map.get(a.run_id).slots.push({slot:a.slot,task:a.task});
 return [...map.values()];
}
const recentRuns=db=>rows(stmt(db,'SELECT '+runProjection+' FROM runs ORDER BY created_at DESC,id LIMIT 20'));
async function eventsFor(db,runIds,slot){
 if(!runIds.length)return [];
 const q=runIds.map(()=>'?').join(','),pred='run_id IN ('+q+')'+(slot?' AND slot=?':''),a=slot?[...runIds,slot]:runIds;
 // For the per-slot list fetch only the latest sequence of each of the last 20 runs.
 const filter=(t,additional)=>' WHERE '+pred+(slot?' AND seq=(SELECT max(x.seq) FROM agent_reports x WHERE x.run_id='+t+'.run_id AND x.slot='+t+'.slot)':'')+additional;
 const [er,sr]=await db.batch([stmt(db,'SELECT run_id,slot,seq,state,summary,next_step,received_at FROM agent_reports'+filter('agent_reports',' ORDER BY received_at DESC,seq DESC'),...a),
   stmt(db,'SELECT run_id,slot,seq,label,state,at,result FROM report_steps'+filter('report_steps',' ORDER BY run_id,slot,seq,position'),...a)]);
 const m=new Map();for(const e of er.results)m.set(e.run_id+'/'+e.slot+'/'+e.seq,{run_id:e.run_id,slot:e.slot,seq:e.seq,state:e.state,report:{...(e.summary?{summary:e.summary}:{}),...(e.next_step?{next_step:e.next_step}:{})},received_at:e.received_at,source:'agent_direct'});
 for(const s of sr.results){const report=m.get(s.run_id+'/'+s.slot+'/'+s.seq)?.report;if(report)(report.steps??=[]).push({label:s.label,state:s.state,...(s.at?{at:s.at}:{}),...(s.result?{result:s.result}:{})});}
 return [...m.values()];
}
const stripRun=({run_id,...e})=>e;
async function runAPI(req,u,db){
 const p=u.pathname,root='/api/agent-runs',s=p.slice(root.length),m=req.method;
 if(m==='POST'){
   safeOrigin(req,u);if(req.headers.get('x-control-room-log')!=='1')fail(403,'mutation_header');
 }
 if(s===''){
   if(m==='GET')return json({runs:await hydrateRuns(db,await recentRuns(db))});
   if(m!=='POST')fail(405,'method');
   const v=await readJSON(req,6000);if(!isObj(v)||!field(v.title,100)||!Array.isArray(v.tasks)||!v.tasks.length||v.tasks.length>6||v.tasks.some(t=>!field(t,80)))fail(422,'invalid_run');
   const now=Date.now(),r={id:uuid(),title:field(v.title,100),created_at:new Date(now).toISOString(),expires_at:new Date(now+30*60000).toISOString(),slots:[]},tickets=[];
   const ops=[stmt(db,'INSERT INTO runs(id,title,created_at,expires_at) VALUES(?,?,?,?)',r.id,r.title,r.created_at,r.expires_at)];
   for(const [idx,vv] of v.tasks.entries()){
    const slot=idx+1,task=field(vv,80),ticket=(uuid()+uuid()).replaceAll('-','');
    r.slots.push({slot,task});tickets.push({slot,ticket});
    ops.push(stmt(db,'INSERT INTO assignments(run_id,slot,task,ticket_digest) VALUES(?,?,?,?)',r.id,slot,task,await digest(ticket)));
   }
   await db.batch(ops);return json({run:r,tickets},201);
 }
 const taskMatch=/^\/tasks\/([1-6])$/.exec(s);
 if(taskMatch){
   if(m!=='GET')fail(405,'method');const slot=Number(taskMatch[1]);
   const runs=(await hydrateRuns(db,await recentRuns(db))).filter(r=>r.slots.some(a=>a.slot===slot));
   const events=new Map((await eventsFor(db,runs.map(r=>r.id),slot)).map(e=>[e.run_id,stripRun(e)]));
   return json({tasks:runs.map(r=>({run_id:r.id,title:r.title,task:r.slots.find(a=>a.slot===slot).task,created_at:r.created_at,expires_at:r.expires_at,event:events.get(r.id)||null})),partial:false});
 }
 const a=/^\/([a-f0-9-]{36})(\/reports)?$/i.exec(s);if(!a||!uuidRE.test(a[1]))fail(404,'not_found');
 const id=a[1].toLowerCase();
 if(!a[2]){
  if(m!=='GET')fail(405,'method');
  const rr=await stmt(db,'SELECT '+runProjection+' FROM runs WHERE id=?',id).first();if(!rr)fail(404,'not_found');
  return json({run:(await hydrateRuns(db,[rr]))[0],events:(await eventsFor(db,[id])).map(stripRun)});
 }
 if(m!=='POST')fail(405,'method');
 const ticket=req.headers.get('x-control-room-agent-ticket')||'';
 if(!/^[0-9a-f]{64}$/.test(ticket))fail(403,'invalid_ticket');
 const d=await digest(ticket),assignment=await stmt(db,'SELECT a.slot,r.expires_at FROM assignments a JOIN runs r ON r.id=a.run_id WHERE a.run_id=? AND a.ticket_digest=?',id,d).first();
 if(!assignment)fail(403,'invalid_ticket');
 const now=Date.now();if(now>=Date.parse(assignment.expires_at))fail(410,'report_window_closed');
 const raw=await readJSON(req,6000);
 if(!isObj(raw)||raw.slot!==assignment.slot||!Number.isInteger(raw.seq)||raw.seq<1||raw.seq>12||!directStates.has(raw.state))fail(422,'invalid_event');
 const report=cleanReport({summary:raw.report?.summary,next_step:raw.report?.next_step,steps:raw.report?.steps},now);
 if(!report)fail(422,'empty_report');
 const item={slot:raw.slot,seq:raw.seq,state:raw.state,report},f=await digest(JSON.stringify(item)),t=new Date(now).toISOString(),wid=uuid();
 const ops=[stmt(db,'INSERT OR IGNORE INTO agent_reports(run_id,slot,seq,state,summary,next_step,received_at,fingerprint,write_id) VALUES(?,?,?,?,?,?,?,?,?)',id,item.slot,item.seq,item.state,report.summary??null,report.next_step??null,t,f,wid)];
 (report.steps||[]).forEach((step,i)=>ops.push(stmt(db,'INSERT INTO report_steps(run_id,slot,seq,position,label,state,at,result) SELECT run_id,slot,seq,?,?,?,?,? FROM agent_reports WHERE write_id=?',i,step.label,step.state,step.at??null,step.result??null,wid)));
 const [res]=await db.batch(ops);
 if(res.meta.changes)return json({saved:true,event:{...item,received_at:t,source:'agent_direct'}},201);
 const prev=await stmt(db,'SELECT fingerprint,received_at FROM agent_reports WHERE run_id=? AND slot=? AND seq=?',id,item.slot,item.seq).first();
 if(prev?.fingerprint!==f)fail(409,'sequence_taken');
 return json({saved:true,deduplicated:true,event:{...item,received_at:prev.received_at,source:'agent_direct'}});
}
const schemaDoc={schema_version:2,chat:'/api/chat',feeds:{status:'/api/status',stream:'/api/live',history:'/api/history'},snapshot:{observed_at:'ISO 8601',coordinator:'reported state',coordinator_report:'optional',agents:'six ordered slots (1–6)',work:'zero to eight observations'},state:[...states],tasks:'/api/work',runs:'/api/agent-runs',report:'/api/agent-runs/:id/reports',writes:'Owner-only by default; see docs/API.md for report delegation, required headers and limits.'};
async function handle(req,env){
 const u=new URL(req.url),p=u.pathname,m=req.method,gate=humanOrScoped(req,env,u);if(gate)return gate;
 if(p==='/'&&m==='GET'){
  const nonce=uuid().replaceAll('-',''),csp="default-src 'none'; script-src 'self' 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
  return new Response(DASHBOARD_HTML.replaceAll('<script>','<script nonce="'+nonce+'">'),{headers:{...common,'content-type':'text/html; charset=utf-8','content-security-policy':csp}});
 }
 if(p==='/api/schema'&&m==='GET')return json(schemaDoc);
 if(!env.DB)fail(503,'database_not_configured');
 const db=env.DB;
 if(p==='/api/chat'||p.startsWith('/api/chat/'))return chatAPI(req,u,env);
 if(p==='/api/agent-runs'||p.startsWith('/api/agent-runs/'))return runAPI(req,u,db);
 const work=/^\/api\/work(?:\/([0-9a-f-]{36}))?$/i.exec(p);if(work)return workAPI(req,u,db,work[1]);
 if(p==='/api/live'&&m==='GET')return live(req,db);
 if(p==='/api/history'&&m==='GET'){
   const k=u.searchParams.get('cursor');
   if(k && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(k)||!Number.isFinite(Date.parse(k))))fail(400,'invalid_cursor');
   return json(await statusPage(db,k,20));
 }
 if(p==='/api/status'){
  if(m==='GET')return json(await latest(db));
  if(m!=='POST')fail(405,'method');
  safeOrigin(req,u);if(req.headers.get('x-control-room-update')!=='checkpoint')fail(403,'mutation_header');
  return writeSnapshot(db,await readJSON(req,24576));
 }
 fail(404,'not_found');
}
export default {async fetch(req,env){try{return await handle(req,env);}catch(e){return e instanceof HttpFailure?json({error:e.code},e.status):json({error:'storage_unavailable'},503);}}};
