import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../ui/dashboard.html',import.meta.url),'utf8');
const section=(start,end)=>{const i=html.indexOf(start),j=html.indexOf(end,i+start.length);assert.ok(i>=0&&j>i,start);return html.slice(i,j);};
test('both views accessible by keyboard; preference is browser-local (no persistence of private tasks)',()=>{
 const state=new Map(),nodes=new Map();
 function el(id){if(!nodes.has(id))nodes.set(id,{hidden:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;}});return nodes.get(id);}
 const ctx=vm.createContext({el,localStorage:{getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v)}});
 vm.runInContext(section('const VIEW_KEY=','function bindSwitch')+"\nselectAgentView('kanban');",ctx);
 assert.equal(el('viewKanban').attrs['aria-pressed'],'true');assert.equal(el('agentBoard').hidden,false);assert.equal(el('agentTableView').hidden,true);
 vm.runInContext("selectAgentView('table')",ctx);assert.equal(el('agentBoard').hidden,true);
 assert.match(section('function bindSwitch','bindSwitch([el('),/ArrowRight/);assert.match(section('function bindSwitch','bindSwitch([el('),/ArrowLeft/);
 assert.ok([...state.values()].every(x=>x==='kanban'||x==='table'));
});
test('a stale report is exclusively unknown; idle and running remain distinguishable',()=>{
 const c=vm.createContext({});vm.runInContext(section('const kanbanGroups=','function evidence'),c);
 for(const s of ['running','idle','queued','done','blocked','unknown'])assert.equal(vm.runInContext('kanbanGroup("'+s+'",true)',c),'unknown');
 assert.equal(vm.runInContext("kanbanGroup('idle',false)",c),'queued');assert.equal(vm.runInContext("kanbanGroup('running',false)",c),'running');
});
test('a stale running step cannot masquerade as current; unknown-only board hides all empty lanes',()=>{
 const c=section('function kanbanCard','function draw(){');
 assert.ok(c.includes("if(!count||(key==='running'&&state!=='running'))continue"));assert.match(c,/Terakhir:/);
 assert.match(c,/onlyUnknown/);assert.match(c,/!items\.length&&\(onlyUnknown\|\|key==='unknown'\)/);
});
test('denied access clears private details, listeners and forms and rejects earlier fetch generations',()=>{
 const a=section('function noAccess(){','async function readJSON'),b=section('async function readJSON','function ');
 for(const x of ['accessEpoch++','resetSheet()','resetArchive()','stopStream()','logs.clear()','last=null','form.reset()','directEventList.replaceChildren()','listWork.replaceChildren()'])assert.ok(a.includes(x),x);
 assert.ok(b.includes('epoch!==accessEpoch'));assert.match(html,/function resetSheet\(/);
});
test('no client key for stored activity, no trackers or external font/analytics requests',()=>{
 const urls=[...html.matchAll(/(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)/gi)].map(x=>x[1]);assert.deepEqual(urls,[]);
 const storage=[...html.matchAll(/localStorage\.setItem\(([^,]+),/g)].map(x=>x[1]);assert.deepEqual(storage.sort(),["'dots.control-room.pause-motion'",'VIEW_KEY','languageKey','themeKey'].sort());
 assert.ok(!html.includes('sessionStorage'));assert.ok(!html.includes('indexedDB'));
 assert.match(html,/new EventSource\('\/api\/live'\)/);assert.match(html,/aria-label=/);
});
test('single unknown lane has an accessible heading; refresh stays named even on a narrow display',()=>{
 assert.match(html,/heading\.id='unknownLaneTitle'/);assert.match(html,/aria-describedby','unknownLaneTitle'/);
 assert.match(html,/<button id="refresh" aria-label="Refresh" title="Refresh">/);
 assert.match(html,/@media\(max-width:22em\)/);assert.match(html,/height:fit-content/);
});
