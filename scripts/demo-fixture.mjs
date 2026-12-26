// Offline example only. NEVER import this module from the Worker or hosted build.
// Each instance owns a new in-memory SQLite fixture. No external fetches or credentials.
import {installProjects} from './project-fixture.mjs';
import {installSwarm} from './swarm-fixture.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fixtureDB} from '../tests/sqlite-fixture.mjs';

export const sessionIds = Object.freeze({
  keyboard:'00000000-0000-4000-8000-000000000001',
  notes:'00000000-0000-4000-8000-000000000002'
});
const sample = 'demo-reader';
const hash = x => createHash('sha256').update(x).digest('hex');

const assignments = ['Check keyboard navigation','Review the mobile drawer'];
const reports = [
  [1,1,'running','Checking the focus order on the sample page.','Follow the Tab key from the message to the Inspector.'],
  [2,1,'running','Opening the Inspector at a narrow viewport.','Find the close control.'],
  [2,2,'blocked','The first draft does not label the close control.','Add an accessible label and repeat the sample check.'],
  [1,2,'done','Focus returns to the trigger after the Inspector closes.','No further step for the keyboard check.'],
  [2,3,'done','The revised example labels Close and fits the narrow viewport.','No further step for the drawer check.']
];
const slots = [
  ['done','Check keyboard navigation','Focus returns to the original button.'],
  ['done','Review the mobile drawer','The revised close control has an accessible name.'],
  ['blocked','Review the translation','Waiting for the sample language review.'],
  ['running','Compare contrast in two themes','Reviewing the secondary labels.'],
  ['queued','Write the handoff','The handoff follows the contrast review.'],
  ['idle','','No assignment in this example.']
];
const turns = [
  ['notes','Handoff notes',[
    ['What should the handoff include?','Include the keyboard path, the mobile close control, and the remaining language review.']
  ]],
  ['keyboard','Keyboard review',[
    ['What should we check before the demo?','Check keyboard navigation and the mobile Inspector. The two example assignments are linked to this session.'],
    ['What changed in the mobile drawer?','Its close control now has an accessible name. The Inspector shows the sample reports behind that conclusion.']
  ]]
];

// The display labels and the backend mode must both make clear that these are examples.
// Stable selection is useful for a screenshot; run IDs and write tickets are never shared.
export async function createDemoFixture(worker, {origin='http://127.0.0.1:4173',now=Date.now(),swarm=false,projects=false,pause}={}) {
  const base=new URL(origin);
  assert.equal(base.protocol,'http:');
  assert.equal(base.hostname,'127.0.0.1');
  assert.equal(origin,base.origin);
  const DB=fixtureDB(), env={DB,OWNER_SITE_USER_ID:sample,LOCAL_CHAT_DEMO:'true'};
  const req=(path, options={})=>{
    const url=new URL(path,origin);
    assert.equal(url.origin,origin);
    const headers=new Headers(options.headers);
    // A real private Site injects verified identity. Only this loopback sample owns its identity.
    headers.delete('authorization');headers.delete('cookie');headers.set('oai-authenticated-user-id', sample);
    return worker.fetch(new Request(url,{...options,headers}),env);
  };
  async function post(path,body,marker,code=200){
    const res=await req(path,{method:'POST',headers:{origin,'content-type':'application/json',...marker},body:JSON.stringify(body)});
    assert.equal(res.status,code,'Could not seed local fixture: '+path.split('/').slice(0,3).join('/'));
    return res.json();
  }
  const at=seconds=>new Date(now-seconds*1000).toISOString();
  try{
    for(const [age,current] of [[86430,false],[70,true]]){
      await post('/api/status',{
        schema_version:2,observed_at:at(age),coordinator:current?'running':'idle',
        coordinator_report:{summary:current?'Synthetic workspace review. Two example checks are complete.':'Previous sample checkpoint.'},
        agents:slots.map(([state,task,summary],i)=>({slot:i+1,state:current?state:'idle',task:current?task:'',
          ...(current&&task?{report:{summary,steps:[{label:task,state,at:at(age)}]}}:{})})),work:[]
      },{'x-control-room-update':'checkpoint'});
    }
    const marker={'x-control-room-log':'1'};
    const {run,tickets}=await post('/api/agent-runs',{title:'Keyboard and mobile review',tasks:assignments},marker,201);
    for(const [slot,seq,state,summary,next_step] of reports)
      await post('/api/agent-runs/'+run.id+'/reports',{slot,seq,state,report:{summary:'Example: '+summary,next_step,
        steps:[{label:assignments[slot-1],state,result:summary}]}},
        {...marker,'x-control-room-agent-ticket':tickets.find(t=>t.slot===slot).ticket},201);
    let ix=20;
    for(const [key,title,dialogue] of turns){
      const id=sessionIds[key],offset=key==='keyboard'?120:920;
      await DB.prepare('INSERT INTO chat_sessions (id,title,created_at,updated_at,run_id,creation_fingerprint) VALUES (?,?,?,?,?,?)')
        .bind(id,title,at(offset+190),at(offset),key==='keyboard'?run.id:null,hash('demo-session:'+key)).run();
      for(const [i,[prompt,reply]] of dialogue.entries())for(const [n,[role,text]] of [[0,['owner',prompt]],[1,['coordinator',reply]]]){
        const msg='00000000-0000-4000-8000-'+String(ix++).padStart(12,'0'), ts=at(offset+(dialogue.length-i)*28-n*4);
        await DB.prepare('INSERT INTO chat_messages (id,session_id,role,text,timestamp,source,target) VALUES (?,?,?,?,?,?,?)')
          .bind(msg,id,role,text,ts,'fixture','coordinator').run();
      }
    }
    if(projects)env.LOCAL_PROJECTS=await installProjects({DB,at,runId:run.id,sessionIds});
    const replay=swarm?await installSwarm({DB,req,post,origin,at,pause}):null;
    return {env,request:replay?.request||req,runId:run.id,sessionIds,
      close:async()=>{if(replay)await replay.stop();DB.close();}};
  }catch(error){DB.close();throw error;}
}
