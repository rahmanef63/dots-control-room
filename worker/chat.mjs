// Additive, owner-only chat UI. Bundled into the same Worker ES module as main.mjs.
// Never dispatches an external task, uploads media or implicitly associates a run.
const chatMaxSessions=16, chatMaxMessages=36, chatMaxTitle=96, chatMaxText=1600;
const chatSessionCols='id,title,created_at,updated_at,run_id';
const chatMessageCols='id,session_id,role,text,timestamp,source,target,state';
const chatPublicMessage=({session_id,...m})=>Object.fromEntries(Object.entries(m).filter(([,v])=>v!==null));
const chatDemo=(u,env)=>env.LOCAL_CHAT_DEMO==='true'&&u.protocol==='http:'&&u.hostname==='127.0.0.1';
const chatFields=(v,fields)=>isObj(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
function chatText(raw,max,multiline=false){
 if(typeof raw!=='string')fail(422,'invalid_chat');
 const v=raw.trim();
 if(!v||encode.encode(v).length>max||/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v)||(!multiline&&/[\t\n]/u.test(v)))fail(422,'invalid_chat');
 return v;
}
function chatIdempotency(req,u){
 safeOrigin(req,u);
 if(req.headers.get('origin')!==u.origin)fail(403,'origin_required');
 if(req.headers.get('x-control-room-chat')!=='1')fail(403,'mutation_header');
 const key=req.headers.get('idempotency-key')?.toLowerCase();
 if(!key||!uuidRE.test(key))fail(422,'idempotency_key');
 return key;
}
async function chatView(db,demo){
 // One bounded transaction aligns message and session reads without leaking the internal write marker.
 const [ss,ms]=await db.batch([
  stmt(db,'SELECT '+chatSessionCols+' FROM chat_sessions ORDER BY updated_at DESC,id LIMIT ?',chatMaxSessions),
  stmt(db,'SELECT '+chatMessageCols+' FROM chat_messages WHERE session_id IN (SELECT id FROM chat_sessions ORDER BY updated_at DESC,id LIMIT ?) ORDER BY session_id,timestamp,rowid LIMIT ?',chatMaxSessions,chatMaxSessions*chatMaxMessages)
 ]);
 const sessions=new Map(ss.results.map(s=>[s.id,{...s,messages:[]}]));
 for(const m of ms.results){const s=sessions.get(m.session_id);if(s&&s.messages.length<chatMaxMessages)s.messages.push(chatPublicMessage(m));}
 return {mode:demo?'demo':'unconfigured',sessions:[...sessions.values()],participants:[
  {id:'coordinator',label:'Coordinator',ready:demo,reason:demo?'local_simulation':'runner_not_configured'},
  {id:'peer',label:'Peer',ready:false,reason:'peer_unpaired'}
 ],capabilities:{create_session:true,send:demo,attachments:false,external_delivery:false}};
}
async function chatAPI(req,u,env){
 const db=env.DB,p=u.pathname,demo=chatDemo(u,env);
 // Optional loopback-only fixture. No project seed, store or writer is packaged.
 const catalog=demo&&env.LOCAL_PROJECTS;
 if(p==='/api/chat'){
  if(req.method!=='GET')fail(405,'method');
  const view=await chatView(db,demo);
  return json(catalog?catalog.view(view):view);
 }
 if(p==='/api/chat/organization'&&catalog){
  if(req.method!=='POST')fail(405,'method');
  const key=chatIdempotency(req,u),v=await readJSON(req,1024);
  const chat=chatFields(v,['session_id','title','revision','project_id','archived']);
  if(!chat&&!chatFields(v,['project_id','title','revision']))fail(422,'invalid_edit');
  if(!Number.isSafeInteger(v.revision)||v.revision<0||
     (chat&&(typeof v.session_id!=='string'||!uuidRE.test(v.session_id)||typeof v.archived!=='boolean'))||
     ((!chat||v.project_id!==null)&&(typeof v.project_id!=='string'||!uuidRE.test(v.project_id))))fail(422,'invalid_edit');
  const title=chatText(v.title,chatMaxTitle);
  // Never accept a browser-provided transcript, assignment or model observation.
  const result=catalog.change(await chatView(db,demo),key,{...v,title});
  if(result.error)fail(result.status,result.error);
  return json(result);
 }
 const create=p==='/api/chat/sessions';
 const route=!create&&/^\/api\/chat\/sessions\/([^/]+)\/messages$/.exec(p);
 if(!create&&(!route||!uuidRE.test(route[1])))fail(404,'not_found');
 if(req.method!=='POST')fail(405,'method');
 const key=chatIdempotency(req,u);
 const v=await readJSON(req,12288);
 if(create){
  if(!chatFields(v,['title']))fail(422,'invalid_chat');
  const title=chatText(v.title,chatMaxTitle),at=iso(),finger=await digest(title);
  const rs=await db.batch([
   stmt(db,'INSERT OR IGNORE INTO chat_sessions(id,title,created_at,updated_at,run_id,creation_fingerprint) SELECT ?,?,?,?,NULL,? WHERE (SELECT count(*) FROM chat_sessions)<?',key,title,at,at,finger,chatMaxSessions),
   stmt(db,'SELECT '+chatSessionCols+',creation_fingerprint FROM chat_sessions WHERE id=?',key),
   stmt(db,'SELECT '+chatMessageCols+' FROM chat_messages WHERE session_id=? ORDER BY timestamp,rowid LIMIT ?',key,chatMaxMessages)
  ]);
  const s=rs[1].results[0];if(!s)fail(409,'session_capacity');
  if(s.creation_fingerprint!==finger)fail(409,'idempotency_conflict');
  const {creation_fingerprint:_,...out}=s;return json({session:{...out,messages:rs[2].results.map(chatPublicMessage)},...(!rs[0].meta.changes?{deduplicated:true}:{})},rs[0].meta.changes?201:200);
 }
 if(!chatFields(v,['text','target'])||!['coordinator','peer'].includes(v.target))fail(422,'invalid_chat');
 const text=chatText(v.text,chatMaxText,true);
 if(v.target==='peer')fail(409,'peer_unpaired');
 if(!demo)fail(409,'runner_not_configured');
 const sid=route[1].toLowerCase(),at=iso(),wid=uuid(),reply=uuid();
 // An ack is an ordinary fixture string. It neither interprets input nor calls a model/provider.
 const answer='Local preview reply: your message is saved in this session. No agent was contacted.';
 const rs=await db.batch([
  stmt(db,'SELECT id FROM chat_sessions WHERE id=?',sid),
  stmt(db,"INSERT OR IGNORE INTO chat_messages(id,session_id,role,text,timestamp,source,target,state,write_id) SELECT ?,?,'owner',?,?,'owner_session','coordinator','local_only',? WHERE EXISTS(SELECT 1 FROM chat_sessions WHERE id=?) AND (SELECT count(*) FROM chat_messages WHERE session_id=?)<=?",key,sid,text,at,wid,sid,sid,chatMaxMessages-2),
  stmt(db,"INSERT INTO chat_messages(id,session_id,role,text,timestamp,source,target,state,reply_to) SELECT ?,session_id,'coordinator',?,?,'demo_local',NULL,'simulated',id FROM chat_messages WHERE id=? AND session_id=? AND write_id=?",reply,answer,at,key,sid,wid),
  stmt(db,'UPDATE chat_sessions SET updated_at=MAX(updated_at,?) WHERE id=? AND EXISTS(SELECT 1 FROM chat_messages WHERE id=? AND session_id=? AND write_id=?)',at,sid,key,sid,wid),
  stmt(db,'SELECT '+chatMessageCols+' FROM chat_messages WHERE id=? OR (session_id=? AND reply_to=?) ORDER BY rowid',key,sid,key)
 ]);
 if(!rs[0].results.length)fail(404,'not_found');
 const m=rs[4].results,original=m.find(x=>x.id===key);
 if(!original)fail(409,'message_capacity');
 if(original.session_id!==sid||original.role!=='owner'||original.text!==text||original.target!==v.target||original.source!=='owner_session')fail(409,'idempotency_conflict');
 // Do not infer a missing reply or enqueue a replacement if the stored state is inconsistent.
 if(m.length!==2||m[1].source!=='demo_local'||m[1].session_id!==sid)fail(409,'idempotency_conflict');
 const fresh=rs[1].meta.changes>0;return json({messages:m.map(chatPublicMessage),...(!fresh?{deduplicated:true}:{})},fresh?201:200);
}
