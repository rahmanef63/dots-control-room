// Optional loopback-only catalog. Never imported from the Worker. The original
// chat tables and foreign keys are authoritative, even after a rename or move.
import {createHash} from 'node:crypto';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash=x=>createHash('sha256').update(x).digest('hex');
const examples=[
 [4,'First-run guide','Where should the guide start?','Show the first saved draft and the keyboard shortcut.'],
 [5,'Search tips','How can people narrow the results?','Use a specific phrase and check the active project.'],
 [6,'Release checklist','Which checks remain?','Verify the glossary and check the final layout.'],
 [7,'Launch notes','What belongs in the short version?','Lead with the change and include one example.'],
 [8,'Scratchpad','Where do unsorted ideas go?','Leave this conversation in Unassigned.'],
 [9,'Previous edition','What did the previous edition cover?','It covered navigation and the first report view.']
];
export async function installProjects({DB,at,runId,sessionIds}){
 const projects=['Interface review','Help center','Release planning'].map((title,i)=>({id:id(101+i),title,revision:0}));
 const folders=new Map(),actions=new Map(),messages=new Map();
 const fixture=[sessionIds.keyboard,sessionIds.notes,...examples.map(([n])=>id(n))];
 for(const [i,sid] of fixture.entries()){
   folders.set(sid,{project_id:projects[Math.floor(i/2)]?.id??null,archived:i===7,revision:0});
 }
 for(const [n,title,question,reply] of examples){
   const offset=n*420;
   await DB.prepare('INSERT INTO chat_sessions (id,title,created_at,updated_at,run_id,creation_fingerprint) VALUES (?,?,?,?,NULL,?)')
    .bind(id(n),title,at(offset+80),at(offset),hash('example:'+n)).run();
   for(const [i,text] of [question,reply].entries())
    await DB.prepare('INSERT INTO chat_messages (id,session_id,role,text,timestamp,source,target) VALUES (?,?,?,?,?,?,?)')
      .bind(id(n*2+200+i),id(n),i?'coordinator':'owner',text,at(offset+(i?0:50)),'fixture','coordinator').run();
 }
 // Only explicit, synthetic observations. Freeze their identities at seeding.
 // Never assign them to a later reply or to another slot sharing the same name.
 for(const [sid,meta] of [[sessionIds.keyboard,{model:'o3-mini',reasoning_effort:'medium'}],
                           [id(4),{model:'GPT-4o'}],[id(6),{reasoning_effort:'low'}]]){
   const row=await DB.prepare("SELECT id,timestamp FROM chat_messages WHERE session_id=? AND role='coordinator' AND source='fixture' ORDER BY timestamp DESC LIMIT 1").bind(sid).first();
   messages.set(sid,{session_id:sid,message_id:row.id,at:row.timestamp,source:'synthetic_fixture',...meta});
 }
 const first=await DB.prepare('SELECT run_id,slot,seq,received_at FROM agent_reports WHERE run_id=? AND slot=1 ORDER BY seq DESC LIMIT 1').bind(runId).first();
 const observation={run_id:runId,slot:first.slot,seq:first.seq,at:first.received_at,
   source:'synthetic_fixture',model:'o3',reasoning_effort:'high'};
 const empty={project_id:null,archived:false,revision:0};
 function view(chat){
   const sessions=chat.sessions.map(s=>{
     const saved=folders.get(s.id)||empty,meta=messages.get(s.id),last=s.messages.at(-1);
     const match=meta&&last?.id===meta.message_id&&last.role==='coordinator'&&last.source==='fixture'&&last.timestamp===meta.at;
     return {...s,...saved,...(match?{observation:meta}:{})};
   });
   return {...chat,sessions,catalog:{source:'synthetic_fixture',projects,
     reports:sessions.some(s=>s.run_id===runId)?[observation]:[]}};
 }
 // All catalog operations below are synchronous within this one local process.
 // Store only metadata, keyed by immutable IDs. Replays never restore old data.
 function change(chat,key,v){
   const fingerprint=hash(JSON.stringify([v.session_id,v.project_id,v.title,v.archived,v.revision]));
   const prior=actions.get(key);
   if(prior)return prior.fingerprint===fingerprint?{...prior.result,deduplicated:true}:{error:'idempotency_conflict',status:409};
   if(actions.size>=512)return {error:'demo_limit',status:409};
   const project=projects.find(p=>p.id===v.project_id);
   if(v.project_id!==null&&!project)return {error:'project_not_found',status:404};
   if(v.session_id&&!chat.sessions.some(s=>s.id===v.session_id))return {error:'session_not_found',status:404};
   const previous=v.session_id?(folders.get(v.session_id)||empty):project;
   if(previous.revision!==v.revision)return {error:'revision_conflict',status:409};
   const result={id:v.session_id||v.project_id,revision:v.revision+1};
   if(v.session_id)folders.set(v.session_id,{title:v.title,project_id:v.project_id,archived:v.archived,revision:result.revision});
   else Object.assign(project,{title:v.title,revision:result.revision});
   actions.set(key,{fingerprint,result});
   return result;
 }
 return {view,change};
}
