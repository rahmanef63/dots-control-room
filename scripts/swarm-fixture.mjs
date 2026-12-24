// Opt-in loopback scenario. These are synthetic reports, never a remote transport.
// The driver is deliberately outside the Worker. Nothing is scheduled on the Site.
import {setTimeout as wait} from 'node:timers/promises';
import {createHash} from 'node:crypto';

const room='00000000-0000-4000-8000-000000000003';
const marker={'x-control-room-log':'1'};
const reviews=[
 ['Keyboard navigation','Trace the tab order','Return focus after closing','Focus returned to the opener.'],
 ['Mobile layout','Measure touch targets','Test the narrow drawer','The drawer fits a 320 px screen.'],
 ['Language review','Compare translation keys','Approve the glossary','Two labels still need an editor.'],
 ['Color contrast','Sample text colors','Check both themes','Labels are readable in both themes.'],
 ['Session isolation','Switch conversations','Reload the selected chat','Each chat kept its own messages.'],
 ['Release notes','Gather the changes','Draft the handoff','The handoff includes the language blocker.']
];

export async function installSwarm({DB,req,post,origin,at,pause=wait}){
 const {run,tickets}=await post('/api/agent-runs',{title:'Release readiness',tasks:reviews.map(([title])=>title)},marker,201);
 await DB.prepare('INSERT INTO chat_sessions (id,title,created_at,updated_at,run_id,creation_fingerprint) VALUES (?,?,?,?,?,?)')
   .bind(room,'Release review',at(30),at(20),run.id,createHash('sha256').update('demo:release').digest('hex')).run();
 await DB.prepare('INSERT INTO chat_messages (id,session_id,role,text,timestamp,source,target) VALUES (?,?,?,?,?,?,?)')
   .bind(crypto.randomUUID(),room,'coordinator','Send a message to start six simulated release checks.',at(20),'fixture','coordinator').run();
 const runPath='/api/agent-runs/'+run.id, sendPath='/api/chat/sessions/'+room+'/messages';
 const controller=new AbortController(),delay=ms=>pause(ms,undefined,{signal:controller.signal});
 let phase='ready',playback;
 async function report(slot,state){
   const [,first,second,outcome]=reviews[slot-1],active=state==='running',blocked=state==='blocked';
   const steps=[{label:first,state:'done'},{label:second,state},
     {label:'Record the finding',state:active||blocked?'queued':'done'}];
   await post(runPath+'/reports',{slot,seq:active?1:2,state,report:{
     summary:active?second+'.':outcome,steps,...(blocked?{next_step:'Ask an editor to approve the two labels.'}:{})
   }},{...marker,'x-control-room-agent-ticket':tickets[slot-1].ticket},201);
 }
 async function play(){
   await delay(2000);
   for(let slot=1;slot<=6;slot++)await report(slot,'running');
   phase='playing';
   for(const [ms,slot] of [[3000,1],[2600,3],[6800,2],[950,4],[950,5],[950,6]]){
     await delay(ms);await report(slot,slot===3?'blocked':'done');
   }
   phase='finished';
 }
 async function request(path,options={}){
   const url=new URL(path,origin),method=options.method||'GET';
   const response=await req(path,options);
   // Only the first authorized, newly committed example turn starts the replay.
   if(method==='POST'&&url.pathname===sendPath&&response.status===201&&phase==='ready'){
     phase='queued';
     playback=play().catch(error=>{
       if(error.name!=='AbortError'){phase='failed';console.error('Local replay stopped. Restart the example.');}
     });
     await delay(980); // Keep the network wait indicator visible in this example only.
   }
   if(method==='GET'&&url.pathname===runPath&&response.ok){
     const result=await response.json();
     return Response.json({...result,simulation:phase},{headers:response.headers});
   }
   return response;
 }
 return {request,stop(){controller.abort();return playback;}};
}
