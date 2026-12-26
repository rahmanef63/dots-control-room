// Optional browser acceptance: build first, provide Playwright and a sandbox-capable Chromium.
// No external origin is fetched, including CDN assets. Requests are answered by the real
// built Worker and isolated SQLite data. No public or private deployment is contacted.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createDemoFixture} from './demo-fixture.mjs';
import {fixtureDB} from '../tests/sqlite-fixture.mjs';
const artifact=fileURLToPath(new URL('../dist/server/index.js',import.meta.url));
const bytes=readFileSync(artifact),artifactSha=createHash('sha256').update(bytes).digest('hex');
// Import precisely these bundled, dependency-free bytes; a parallel rebuild must not
// change which bundle executed or which checksum appears in the acceptance result.
const {default:worker}=await import('data:text/javascript;base64,'+bytes.toString('base64'));
const {chromium}=createRequire(import.meta.url)('playwright');
const bin=process.env.CHROME_PATH||['/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync);
const options=bin?{executablePath:bin}:{};
const browser=await chromium.launch({...options,headless:true,chromiumSandbox:true});
const output=[],audit=process.argv.includes('--deep');
const readable = async (page,sel,txt) => {
 const n=page.locator(sel).getByText(txt,{exact:false}).first();await n.waitFor({state:'visible'});
};
async function caseRun(width,height,mode,deep){
 const hosted=mode!=='demo',unavailable=mode==='backend-offline',origin=hosted?'https://public-template.example.invalid':'http://127.0.0.1:4173';
 const fixture=hosted?null:await createDemoFixture(worker,{origin}),DB=hosted?fixtureDB():null;
 const env=hosted?{...(unavailable?{}:{DB}),OWNER_SITE_USER_ID:'demo-reader'}:null;
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height},hasTouch:width<720,
   isMobile:width<720,locale:'en-US',colorScheme:'light',reducedMotion:'reduce'});
 const errors=[],foreign=new Set(),routes={},checks=[];
 const check=(ok,msg)=>{assert.ok(ok,msg);checks.push(msg);};
 try{
   await ctx.route('**/*',async route=>{
     try{
       const req=route.request(),u=new URL(req.url());
       if(u.origin!==origin){foreign.add(u.origin);return route.abort();}
       const p=u.pathname,method=req.method(),h=new Headers(await req.allHeaders());
       routes[method+' '+p]=(routes[method+' '+p]||0)+1;
       const body=req.postDataBuffer();
       const opts={method,headers:h,...(body&&method!=='GET'&&method!=='HEAD'?{body}:{})};
       let resp;
       if(fixture)resp=await fixture.request(u.href,opts);
       else {
         h.set('oai-authenticated-user-id','demo-reader');
         resp=await worker.fetch(new Request(u,opts),env);
       }
       let bytes;
       if(p==='/api/live'&&resp.ok){
         // Observe one genuine snapshot then close the stream. Browser reconnection is normal.
         const reader=resp.body.getReader(),packets=[];let len=0,hasSnapshot=false;
         try{for(let i=0;i<6&&!hasSnapshot&&len<65536;i++){
           const r=await reader.read();if(r.done)break;packets.push(Buffer.from(r.value));len+=r.value.length;
           hasSnapshot=Buffer.concat(packets).includes(Buffer.from('event: snapshot'));
         }}finally{await reader.cancel();}
         bytes=Buffer.concat(packets);
       }else bytes=Buffer.from(await resp.arrayBuffer());
       await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:bytes});
     }catch(e){if(!String(e).includes('closed'))errors.push(String(e).slice(0,130));try{await route.abort();}catch{}}
   });
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message.slice(0,130)));page.setDefaultTimeout(7000);
   // The isolated context can reach only the intercepted Worker. Report that
   // local connection as online. checkRunScope toggles actual offline events.
   await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{value:true}));
   await page.goto(origin,{waitUntil:'domcontentloaded'});
   const el=id=>page.locator('#'+id), small=width<720;let keepActivity=false;
   const has=async id=>await el(id).count()>0&&await el(id).isVisible();
   async function drawer(){
     if(!await has('tab-chat')){
       await el('showSessions').click();
       await el('tab-chat').waitFor({state:'visible'});
     }
   }
   async function tab(id){await drawer();await el('tab-'+id).click();await el('screen-'+id).waitFor({state:'visible'});await shell(id);}
   async function shell(view){
     const geo=await page.evaluate(()=>{
       const rect=id=>document.getElementById(id)?.getBoundingClientRect();
       const center=rect('threadIdentity'),bar=rect('threadBar'),pane=rect('conversationPane'),rail=rect('chatInspector'),avatar=rect('workspaceAvatar');
       return {center:center&&center.width?center.x+center.width/2:null,bar:bar&&bar.x+bar.width/2,avatarWidth:avatar?.width,
         avatarHidden:document.querySelector('#workspaceAvatar')?.getAttribute('aria-hidden'),railWidth:rail?.width,railRight:rail?.right,railLeft:rail?.left,paneRight:pane?.right,W:innerWidth};
     });
     check(geo.center!==null&&Math.abs(geo.center-geo.bar)<=6&&geo.avatarWidth>=16&&geo.avatarHidden==='true','centered heading and decorative avatar on '+view);
     if(!small)check(geo.railWidth>=240&&Math.abs(geo.railRight-geo.W)<=3&&geo.paneRight<=geo.railLeft+2,'right Inspector stays docked without overlap on '+view);
     else check(!await has('chatInspector'),'mobile Inspector remains a drawer on '+view);
     if(!small&&keepActivity){
       await readable(page,'#wsInspection','Keyboard and mobile review');
       check((await el('inspectLabel').innerText()).trim()==='Activity','selected session and active Inspector section survive navigation to '+view);
     }
   }
   async function session(name){await drawer();await el('sessionList').getByText(name,{exact:true}).first().click();}
   async function within(){
     const g=await page.evaluate(()=>({v:document.documentElement.clientWidth,w:document.documentElement.scrollWidth,ih:innerHeight}));
     check(g.w<=g.v+1,'no page-level horizontal overflow at '+width+'px');
   }
   await el('cmdInput').waitFor({state:'visible'});
   await within();await shell('chat');
   check(await page.locator('html').getAttribute('data-theme')==='dark','fresh profile defaults to dark despite light OS preference');
   if(hosted){
     await el('workspaceNotice').getByText(unavailable?/unavailable|tidak tersedia/i:/no agent connected|no runner|belum terhubung/i).waitFor({state:'visible'});
     check(await el('cmdSend').isDisabled()&&await el('cmdInput').evaluate(x=>x.disabled||x.readOnly),'unavailable or unconfigured instance blocks sending');
     check((await el('cmdFeed').innerText()).trim().length===0||!(await el('cmdFeed').innerText()).includes('What should we check before the demo?'),'no seeded session in private empty instance');
   }else{
     await readable(page,'#cmdFeed','What should we check before the demo?');
     await readable(page,'#cmdFeed','What changed in the mobile drawer?');
     await readable(page,'#workspaceNotice',/synthetic demo|demo sintetis/iu);
     check(true,'local example and two prior turns visible');
     await el('linkedWorkLabel').waitFor({state:'visible'});
     const group=await el('linkedWorkLabel').innerText();
     check(/2\s+assignments/i.test(group)&&/5\s+updates/i.test(group),'two assignments and five updates shown before expanding');
     check(!await el('linkedWork').evaluate(x=>x.open),'linked activity is collapsed initially');
     await el('linkedWorkLabel').click();await readable(page,'#linkedWorkRows','Check keyboard navigation');
     await readable(page,'#linkedWorkRows','Review the mobile drawer');
     const branches=el('linkedWorkRows').locator('.ws-branch');
     check(await branches.count()===2,'one branch per assigned slot');
     await branches.last().locator(':scope > summary').focus();await page.keyboard.press('Enter');
     await branches.last().locator('.ws-archive summary').click();
     await readable(page,'#linkedWorkRows','first draft does not label the close control');
     check(true,'group contains actual sample tasks, blocker and reports');
     check(await el('linkedWorkRows').locator('.ws-state-mark[data-state="blocked"]').count()>0,'earlier blocked report remains visibly distinct from final completion');
     await el('linkedWorkLabel').click();
     check(await el('cmdAttach').isDisabled(),'attachment is visibly unavailable for this template');
     if(small&&await has('showInspector')){
       await el('showInspector').click();
       check(await el('chatInspector').getAttribute('aria-modal')==='true'&&await el('conversationPane').evaluate(n=>n.inert),'mobile Inspector is modal and background is inert');
     }
     await el('inspectSummary').click();
     const meter=el('linkedProgress').locator('progress');await meter.waitFor({state:'visible'});
     check(await meter.evaluate(x=>x.value===2&&x.max===2),'completion is two latest slot states out of two assigned, not five reports');
     const roster=el('linkedRoster').locator('[data-slot]');
     check(await roster.count()===2&&(await roster.allInnerTexts()).every(x=>/done|complete|finish/i.test(x)),'both slot labels show their latest recorded status');
     if(deep&&!small){
       await el('inspectPreferences').click();await el('theme').selectOption('light');
       check(await page.locator('html').getAttribute('data-theme')==='light','explicit light preference takes precedence');
       await page.reload({waitUntil:'domcontentloaded'});await readable(page,'#cmdFeed','What changed in the mobile drawer?');
       check(await page.locator('html').getAttribute('data-theme')==='light','explicit light preference survives reload');
       await el('inspectPreferences').click();await el('theme').selectOption('dark');
       check(await page.locator('html').getAttribute('data-theme')==='dark','switching back to dark updates live');
     }
     await el('inspectActivity').click();
     await readable(page,'#chatInspector','Keyboard and mobile review');
     await readable(page,'#chatInspector',/recorded reports|reports|updates/i);
     await readable(page,'#wsInspection > .ws-scoped-list','Focus returns to the trigger');
     check(true,'selected Inspector reads the explicitly linked run');
     if(small){await page.keyboard.press('Escape');}
     await session('Handoff notes');await readable(page,'#cmdFeed','What should the handoff include?');
     check(!(await el('cmdFeed').innerText()).includes('What changed in the mobile drawer?'),'session switch isolates messages');
     check(!await has('linkedWork'),'unlinked session cannot acquire workspace or previous-session reports');
     if(small)await el('showInspector').click();await el('inspectSummary').click();
     await readable(page,'#wsInspection','Handoff notes');
     check(await el('linkedProgress').locator('progress').count()===0,'unlinked session never shows inferred progress');
     if(small)await page.keyboard.press('Escape');
     if(deep){await page.reload({waitUntil:'domcontentloaded'});await readable(page,'#cmdFeed','What should the handoff include?');
       check(!await has('linkedWork'),'reload restores selected older session without cross-session evidence');}
     await session('Keyboard review');await readable(page,'#cmdFeed','What changed in the mobile drawer?');
     if(deep){
       const phrase='Browser fixture follow-up '+width;
       await el('cmdInput').fill(phrase);await el('cmdSend').click();
       await readable(page,'#cmdFeed',phrase);await readable(page,'#cmdFeed','No agent was contacted.');
       await el('cmdToast').waitFor({state:'visible'});
       await tab('agents');
       check(!await has('cmdToast'),'the chat success toast cannot cover Workspace or Checkpoints');
       await tab('chat');
       await page.reload({waitUntil:'domcontentloaded'});await readable(page,'#cmdFeed',phrase);
       check(true,'reply labelled local and transcript persists after browser reload');
       await session('Handoff notes');check(!(await el('cmdFeed').innerText()).includes(phrase),'new local follow-up never appears in other session');
       await session('Keyboard review');await readable(page,'#cmdFeed',phrase);
       await el('cmdInput').fill('@');await el('peerOptions').waitFor({state:'visible'});
       const peer=el('peerOptions').getByText(/unpaired|not paired|belum terhubung/i).first();await peer.waitFor({state:'visible'});
       check(await peer.getAttribute('aria-disabled')==='true','unpaired peer option cannot be selected for delivery');
       await el('cmdInput').fill('');await page.keyboard.press('Escape');
       check(true,'unpaired peer is labelled at composer');
     }
     if(!small){await el('inspectActivity').click();await readable(page,'#wsInspection','Keyboard and mobile review');keepActivity=true;}
     await tab('agents');
     check(await el('agentScopeChat').getAttribute('aria-pressed')==='true','a linked session opens its own run by default');
     await readable(page,'#agentScopeData','Review the mobile drawer');
     await el('agentScopeWorkspace').click();
     await readable(page,'#agentScopeData','Keyboard and mobile review');
     check(await el('agentScopeData').locator('li[data-slot]').count()===2,'Workspace chooses one reported run, excluding coordinator and other checkpoints');
     await el('agentScopeArchive').click();await el('viewTable').click();
     await readable(page,'#agentTableView','Review the translation');
     check(await el('agents').locator('[data-trigger^="agent:"]').count()===7,'Checkpoints retain the coordinator and six separate agent slots');
     if(deep){const contribution=el('agents').locator('[data-trigger="agent:3"]');await contribution.click();
       await el('sheet').waitFor({state:'visible'});await readable(page,'#sheet','Review the translation');
       await page.keyboard.press('Escape');await el('sheet').waitFor({state:'hidden'});
       check(await contribution.evaluate(n=>n===document.activeElement),'agent details opens and returns keyboard focus on close');}
     await el('viewKanban').click();await readable(page,'#agentBoard','Review the translation');
     await within();check(true,'Checkpoint Table and Kanban read the same sample assignment');
     await el('agentScopeChat').click();const sub=el('agentScopeData');
     await readable(page,'#agentScopeData','Review the mobile drawer');await sub.getByRole('button',{name:'Kanban',exact:true}).click();
     check(await sub.locator('.ws-scoped-cards .ws-linked-row').count()===2,'selected chat Kanban holds exactly its two assignments');
     check(!(await sub.innerText()).includes('Review the translation'),'unrelated Workspace slot excluded from selected chat view');
     await tab('logs');
     check(await el('historyScopeChat').getAttribute('aria-pressed')==='true','History preserves the selected scope');
     await el('historyScopeArchive').click();await page.locator('#history button').first().waitFor({state:'visible'});
     check(await page.locator('#history button').count()===2,'both workspace checkpoints present in Activity history');await within();
     await el('historyScopeChat').click();await readable(page,'#historyScopeData','first draft does not label');
     check(await el('historyScopeData').locator('.ws-linked-row').count()===5,'selected chat History shows exactly the five actual reports');
     await tab('chat');await readable(page,'#cmdFeed','What changed in the mobile drawer?');
     check(true,'three-view navigation preserves selected conversation');
   }
   check(routes['GET /api/chat']>0,'real Worker chat API read');
   if(deep&&!hosted)check(Object.keys(routes).some(x=>x.startsWith('POST /api/chat/sessions/')&&x.endsWith('/messages')),'real Worker received local-only send');
   check(foreign.size===0,'no external browser requests');
   check(errors.length===0,'no unexpected runtime exceptions'+(errors.length?': '+errors.join(';'):''));
   output.push({width,height,mode,checks:checks.length,coverage:checks});
 }finally{await ctx.close();fixture?.close();DB?.close();}
}
// Time only moves between the fixture's report batches when the test advances it.
// An unrelated coordinator snapshot is already old before the selected run begins.
async function checkRunScope(width,height,theme){
 const origin='http://127.0.0.1:4173',queue=[],checks=[],errors=[];
 const pause=(ms,_,{signal})=>ms===980?Promise.resolve():new Promise((resolve,reject)=>{
   queue.push(resolve);signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 });
 const f=await createDemoFixture(worker,{origin,now:Date.now()-360000,swarm:true,pause});
 const ctx=await browser.newContext({viewport:{width,height},locale:'en-US',serviceWorkers:'block',reducedMotion:'reduce'});
 const check=(ok,msg)=>{assert.ok(ok,msg);checks.push(msg)};
 const mobile=width<1100;
 let scenario='';
 try{
   const chat=await (await f.request('/api/chat')).json(),session=chat.sessions.find(x=>x.title==='Release review');
   const runPath='/api/agent-runs/'+session.run_id;
   await ctx.route('**/*',async route=>{
     const request=route.request(),url=new URL(request.url());
     if(url.origin!==origin){errors.push('external request');return route.abort()}
     if(url.pathname==='/api/live')return route.fulfill({status:204,body:''});
     if(scenario==='denied'&&url.pathname===runPath)return route.fulfill({status:403,body:'{}'});
     const resp=await f.request(url.href,{method:request.method(),headers:await request.allHeaders(),body:request.postDataBuffer()||undefined});
     let body=Buffer.from(await resp.arrayBuffer());
     if(url.pathname===runPath&&scenario){
       const result=JSON.parse(body);
       if(scenario==='expired')result.run.expires_at=new Date(Date.now()-1).toISOString();
       if(scenario==='old')for(const event of result.events)event.received_at=new Date(Date.now()-180000).toISOString();
       if(scenario==='wrong')result.run.id=f.runId;
       if(scenario==='overlap'){
         const foreign={...result.events[0],slot:1,seq:12,state:'running'};
         result.events.push(result.events[0],{...foreign,source:'unverified'},
           {...foreign,run_id:f.runId},{...foreign,session_id:'another-session'});
       }
       body=Buffer.from(JSON.stringify(result));
     }
     await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(5500);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin,{waitUntil:'domcontentloaded'});
   const click=sel=>page.locator(sel).click();
   const fit=async()=>check(await page.evaluate(()=>['cmdThread','inspectBody','conversationPane','appShell'].every(id=>{
     const n=document.getElementById(id);return n.scrollWidth<=n.clientWidth+1;
   })&&document.documentElement.scrollWidth===innerWidth),'panes fit at '+width);
   const count=async n=>{
     await page.waitForSelector('#workspaceAvatar[data-count="'+n+'"]');
     await page.waitForFunction(n=>[...document.querySelectorAll('.ws-member')].filter(x=>getComputedStyle(x).visibility==='visible').length===n,n);
     const geo=await page.evaluate(()=>{
       const face=document.querySelector('.ws-face').getBoundingClientRect(),bar=document.querySelector('#threadBar').getBoundingClientRect();
       const seen=[...document.querySelectorAll('.ws-member')].filter(el=>getComputedStyle(el).visibility==='visible').map(x=>x.getBoundingClientRect());
       return [seen.filter(x=>x.right<=face.left+1).length,seen.filter(x=>x.left>=face.right-1).length,
         seen.every(x=>x.width>8&&x.left>=bar.left&&x.right<=bar.right&&x.bottom<=bar.bottom&&x.top>=bar.top),
         document.querySelectorAll('#linkedRoster .ws-branch>summary [data-state="running"].ws-state-line').length];
     });
     check(geo[0]===Math.ceil(n/2)&&geo[1]===Math.floor(n/2)&&geo[2]&&geo[3]===n,'localized linked run, balanced '+n+' visible agents, same Inspector tally');
   };
   const refresh=async mode=>{
     scenario=mode;
     const read=page.waitForResponse(r=>new URL(r.url()).pathname===runPath);
     await click('#refreshChat');await read;
   };
   await page.waitForSelector('#linkedWorkLabel');
   if(theme==='light'){
     if(mobile)await click('#showInspector');
     await click('#inspectPreferences');await page.selectOption('#theme','light');await page.selectOption('#language','id');
     await click('#inspectSummary');if(mobile)await page.keyboard.press('Escape');
   }
   await count(0);await fit();
   await page.fill('#cmdInput','Check the release.');await click('#cmdSend');
   await page.waitForSelector('#workspaceAvatar[data-count="0"]');
   await page.getByText(/Queued · local example|Antre · contoh lokal/).waitFor();
   const advance=async n=>{
     assert.equal(queue.length,1);queue.shift()();await count(n);
   };
   await advance(6);
   check(await page.evaluate(()=>document.getElementById('workspaceAvatar').getAnimations({subtree:true}).length===0),'reduced motion stops all mascot animations');
   await click('#linkedWorkLabel');
   const branch='#linkedWorkRows [data-slot="6"] .ws-branch';
   await page.locator(branch+'>summary').focus();await page.keyboard.press('Enter');
   await page.waitForFunction(sel=>{
     const row=document.querySelector(sel+' .ws-steps').getBoundingClientRect(),pane=document.getElementById('cmdThread').getBoundingClientRect();
     return row.top>=pane.top&&row.bottom<=pane.bottom+1;
   },branch);
   check(true,'last branch auto-scrolls inside the thread, clear of the composer');
   await fit();await advance(5);
   check(await page.locator(branch+'>summary').evaluate(el=>el.parentElement.open&&document.activeElement===el),'incoming reports preserve keyboard focus and expanded state');
   await refresh('overlap');await count(5);
   check(/\b7\s/.test(await page.innerText('#linkedWorkLabel')),'identical replay counted once and wrong origin, session or run excluded');
   await refresh('old');await page.waitForSelector('#workspaceAvatar[data-mood="unknown"][data-count="0"]');
   check(await page.locator('.ws-member[visibility="visible"]').count()===0,'stale linked reports never infer presence');
   await refresh('expired');await page.waitForFunction(()=>document.querySelector('#swarmStatus').textContent.match(/unknown|tidak diketahui/i));
   await refresh('wrong');await page.locator('#linkedWork').waitFor({state:'hidden'});
   check(await page.locator('#linkedRoster').count()===0,'wrong run rejected');
   await refresh('');await count(5);
   await ctx.setOffline(true);await page.waitForSelector('#workspaceAvatar[data-mood="sleep"][data-count="0"]');
   await ctx.setOffline(false);await count(5);check(true,'offline sleeps and reconnect restores selected run');
   const tab=async name=>{
     if(!await page.locator('#tab-'+name).isVisible())await click('#showSessions');
     await click('#tab-'+name);await page.waitForSelector('#screen-'+name);
   };
   const parity=async (name,slots)=>{
     await count(slots.length);
     const actual=await page.evaluate(name=>{
       const ids=selector=>Array.from(document.querySelectorAll(selector),el=>+el.closest('[data-slot]').dataset.slot).sort();
       return [
         ids('.ws-member[visibility="visible"]'),
         ids('#linkedRoster .ws-branch>summary .ws-state-line[data-state=running]'),
         ids(name==='logs'?'#historyScopeData .ws-state-line[data-state=running]':'#agentScopeData li[data-state=running]')
       ];
     },name);
     assert.deepEqual(actual,[slots,slots,slots]);
     check(true,'avatar, Inspector and '+name+' show exactly slots '+slots.join(','));
     await fit();
   };
   await tab('agents');await parity('agents',[2,3,4,5,6]);
   await click('#agentScopeWorkspace');await parity('agents',[2,3,4,5,6]);
   check(/\d{2}[:.]\d{2}/.test(await page.innerText('#agentScopeData .ws-inspect-sub')),'last report has a localized timestamp');
   await click('#agentScopeData .ws-scope-switch button:last-child');await parity('agents',[2,3,4,5,6]);
   // Advance only the browser clock. Persisted reports and their sequence numbers stay unchanged.
   await page.clock.install({time:new Date(Date.now()+125000)});
   await page.waitForSelector('#workspaceAvatar[data-mood=unknown]');
   await parity('agents',[]);
   check(await page.locator('#agentScopeData li[data-state=unknown]').count()===6,'expiry clears presence and preserves the six archived states');
   await page.clock.setSystemTime(new Date(Date.now()+1000));await parity('agents',[2,3,4,5,6]);
   await tab('logs');await parity('logs',[2,3,4,5,6]);
   await click('#historyScopeArchive');
   await page.waitForSelector('#workspaceAvatar[data-mood="unknown"][data-count="0"]');
   await page.selectOption('#direct-run-select',f.runId);
   await click('#historyScopeWorkspace');await parity('logs',[2,3,4,5,6]);
   await advance(4);await parity('logs',[2,4,5,6]);
   await tab('chat');await count(4);
   for(const n of [3,2,1,0])await advance(n);
   await tab('agents');await page.waitForSelector('#workspaceAvatar[data-mood=awake]');
   await parity('agents',[]);
   check(await page.locator('#agentScopeData li[data-state=done]').count()===5&&
     await page.locator('#agentScopeData li[data-state=blocked]').count()===1,'five results, one blocker, no active agents');
   await tab('chat');await count(0);
   check(await page.locator('#linkedProgress progress').evaluate(n=>n.max===6&&n.value===5),'blocked is neither done nor active');
   if(mobile){
     await click('#showInspector');await click('#linkedRoster [data-slot="3"] .ws-branch > summary');await fit();
     await page.keyboard.press('Escape');check(await page.locator('#showInspector').evaluate(el=>document.activeElement===el),'Escape restores focus');
   }
   await refresh('denied');await page.locator('#linkedWork').waitFor({state:'hidden'});
   check(await page.locator('#linkedRoster,.ws-branch,.ws-turn,.ws-member[visibility="visible"]').count()===0,'denial wipes tree, bubbles and active counts');
   check(!errors.length,'no unintended request or browser error');
   output.push({width,height,mode:'linked run / stale workspace / '+theme,checks:checks.length,coverage:checks});
 }finally{await ctx.close();await f.close()}
}
// Exercise the built Worker and a delayed loopback reply. Only the second
// response is deliberately lost, after the real fixture has saved the pair.
async function checkComposer(width,height){
 const origin='http://127.0.0.1:4173',f=await createDemoFixture(worker,{origin});
 const tap=width<720,ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height},
    isMobile:tap,hasTouch:tap,reducedMotion:tap?'reduce':'no-preference',colorScheme:tap?'dark':'light'});
 const checks=[],keys=[],errors=[],gate=Promise.withResolvers();
 const check=(v,msg)=>{assert.ok(v,msg);checks.push(msg)};
 try{
  await ctx.route('**/*',async route=>{
   const r=route.request(),url=new URL(r.url());
   if(url.origin!==origin){errors.push('foreign origin');return route.abort()}
   if(url.pathname==='/api/live')return route.fulfill({status:204,body:''});
   const send=r.method()==='POST'&&url.pathname.endsWith('/messages');
   if(send)keys.push(await r.headerValue('idempotency-key'));
   const response=await f.request(url.href,{method:r.method(),headers:await r.allHeaders(),body:r.postDataBuffer()||undefined});
   if(send&&keys.length===1)await gate.promise;
   if(send&&keys.length===2)return route.fulfill({status:503,json:{error:'unavailable'}});
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.name));page.setDefaultTimeout(8000);
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  const input=page.locator('#cmdInput'),send=page.locator('#cmdSend');
  const box=()=>page.evaluate(()=>['cmdForm','cmdInput','cmdSend'].map(id=>{
   const {x,y,width,height}=document.getElementById(id).getBoundingClientRect();return [x,y,width,height];
  }));
  const stable=async stage=>{
   assert.deepEqual(await box(),bounds,stage);
   check(await input.evaluate(e=>document.activeElement===e),stage+' retains focus and geometry');
  };
  await readable(page,'#cmdFeed','What changed in the mobile drawer?');
  await page.evaluate(()=>document.fonts.ready);
  const tally=await page.locator('#workspaceAvatar').getAttribute('data-count');
  await input.focus();
  const bounds=await box();
  await input.fill('Check the sample spacing.');
  check(keys.length===0&&tally===await page.locator('#workspaceAvatar').getAttribute('data-count'),'activation never sends a draft or changes the tally');
  if(tap)await send.tap();else await input.press('Enter');
  await readable(page,'#waitText','Waiting for reply');
  await stable('Pending');
  await input.press('Enter');await input.fill('Second sample draft');
  check(keys.length===1&&await send.isDisabled(),'only one submission while the first is pending');
  gate.resolve();
  await readable(page,'#cmdFeed','Check the sample spacing.');
  await stable('First reply');
  check(await input.inputValue()==='Second sample draft','later draft retained');
  await input.press('Enter');await readable(page,'#cmdAlert','not confirmed');
  await stable('Missing confirmation');
  const close=await page.locator('#dismissToast').boundingBox();
  check(close&&close.width>=44&&close.height>=44&&close.y+close.height<=bounds[0][1],'dismissible error above input');
  await page.keyboard.press('Escape');await page.locator('#dismissToast').waitFor({state:'hidden'});
  check(await input.inputValue()==='Second sample draft','Escape retains unsaved content');
  await input.press('Enter');await readable(page,'#cmdStatus','Saved locally');
  await stable('Retry');
  check(keys.length===3&&keys[1]&&keys[1]===keys[2]&&keys[1]!==keys[0],'same retry key, distinct turns');
  await page.reload({waitUntil:'domcontentloaded'});
  await readable(page,'#cmdFeed','Second sample draft');
  check(await page.locator('#cmdFeed').getByText('Second sample draft',{exact:true}).count()===1,'one stored copy after retry and reload');
  check(!errors.length,'no page errors or external requests');
  output.push({width,height,mode:'composer / '+(tap?'tap':'Enter'),checks:checks.length,coverage:checks});
 }finally{gate.resolve();await ctx.close();await f.close()}
}
async function checkProjects(width,height,theme){
 const origin='http://127.0.0.1:4173',f=await createDemoFixture(worker,{origin,projects:true});
 const mobile=width<1100,ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height},
   isMobile:width<720,hasTouch:width<720,reducedMotion:'reduce',locale:'en-US'});
 const errors=[],checks=[];
 let fault='';
 const check=(v,msg)=>{assert.ok(v,msg);checks.push(msg)};
 try{
   await ctx.route('**/*',async route=>{
     try{
       const r=route.request(),url=new URL(r.url());
       if(url.origin!==origin){errors.push('foreign');return route.abort()}
       if(url.pathname==='/api/live')return route.fulfill({status:204});
       const chat=url.pathname==='/api/chat';
       if(chat&&fault==='denied')return route.fulfill({status:403,json:{error:'owner_only'}});
       const response=await f.request(url.href,{method:r.method(),headers:await r.allHeaders(),body:r.postDataBuffer()||undefined});
       if(chat&&fault==='mismatch'){
         const data=await response.json();
         data.sessions.find(s=>s.id===f.sessionIds.keyboard).observation.session_id=f.sessionIds.notes;
         data.catalog.reports[0].run_id=crypto.randomUUID();
         return route.fulfill({status:200,json:data});
       }
       await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
     }catch{errors.push('route');await route.abort().catch(()=>{})}
   });
   const page=await ctx.newPage();page.setDefaultTimeout(10000);page.on('pageerror',()=>errors.push('browser'));
   await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{value:true}));
   const el=id=>page.locator('#'+id),click=sel=>page.locator(sel).click();
   const rail=async()=>{if(!await el('sessionList').isVisible())await el('showSessions').click()};
   const inspect=async()=>{if(!await el('chatInspector').isVisible())await el('showInspector').click()};
   const close=async()=>{if(mobile)await page.keyboard.press('Escape')};
   const field=async name=>page.locator('#wsInspection dt').filter({hasText:new RegExp('^'+name+'$')}).locator('..').locator('dd').innerText();
   const sid=f.sessionIds.keyboard,notes=f.sessionIds.notes;
   const select=async id=>{await rail();await click('[data-session="'+id+'"]')};
   const listedModel=id=>page.locator('#sessionList [data-session="'+id+'"] .ws-session-model').textContent();
   const ready=()=>page.waitForSelector('[data-session="'+sid+'"]',{state:'attached'});
   const fit=async()=>check(await page.evaluate(()=>
     document.documentElement.scrollWidth<=innerWidth+1&&['sessionList','inspectBody'].every(id=>{
       const el=document.getElementById(id);return el.scrollWidth<=el.clientWidth+1;
     })),'no horizontal overflow');
   await page.goto(origin,{waitUntil:'domcontentloaded'});await ready();
   await inspect();await el('inspectPreferences').click();await el('theme').selectOption(theme);await el('inspectSummary').click();
   await el('linkedRoster').waitFor();
   check(await field('Model')==='o3-mini'&&await field('Effort')==='medium'&&await field('Source')==='Synthetic fixture','session model and effort use a distinct synthetic source');
   await click('#linkedRoster [data-slot="1"] > .ws-branch > summary');
   await readable(page,'#linkedRoster [data-slot="1"] .ws-observation','Model: o3');
   await click('#linkedRoster [data-slot="2"] > .ws-branch > summary');
   await readable(page,'#linkedRoster [data-slot="2"] .ws-observation','Model: Unknown');
   check(true,'agent model follows exact report, missing stays unknown');
   await fit();await close();await rail();
   await el('tab-agents').click();
   const line='#agentScopeData [data-slot="1"] .ws-observation';
   await readable(page,line,'Model: o3');
   await click('#agentScopeData .ws-scope-switch button:last-child');
   await readable(page,line,'Effort: high');await fit();
   await rail();await el('tab-logs').click();
   await readable(page,'#historyScopeData [data-slot="1"] .ws-observation','Model: o3');
   check(await page.locator('#historyScopeData .ws-observation').filter({hasText:'Model: Unknown'}).count()===4,
     'Table, Kanban and history retain only the exact observed report');
   await rail();await el('tab-chat').click();await rail();
   const folders=page.locator('#sessionList > li[data-folder]');
   check(await folders.count()===5,'three project folders, Unassigned and Archive');
   check(await listedModel(sid)==='Model · o3-mini'&&await listedModel(notes)==='Model · Unknown',
     'rail uses only the current observation for each individual chat');
   check(await el('sessionList').locator('button:visible').evaluateAll(items=>items.every(b=>{
     const rect=b.getBoundingClientRect();return rect.width>=44&&rect.height>=44;
   })),'visible project controls have 44-pixel targets');
   for(let i=0;i<3;i++)assert.equal(await folders.nth(i).locator('[data-session]').count(),2);
   const group=folders.first(),folder=await group.getAttribute('data-folder'),toggle=group.locator('[aria-expanded]');
   await toggle.focus();await page.keyboard.press('Enter');
   check(await toggle.getAttribute('aria-expanded')==='false','keyboard collapses folder');
   await page.keyboard.press('Enter');await fit();
   const projectEdit='[data-edit="'+folder+'"]';
   await click(projectEdit);await page.keyboard.press('Escape');
   await el('organizeTitle').waitFor({state:'detached'});
   check(await page.locator(projectEdit).evaluate(el=>el===document.activeElement),'Escape returns to the project menu');
   await click(projectEdit);await el('organizeTitle').fill('Interaction checks');await el('organizeSave').click();
   await readable(page,'#sessionList','Interaction checks');
   await click('[data-edit="'+sid+'"]');await el('organizeTitle').fill('Review saved by ID');await el('organizeSave').click();
   await readable(page,'#sessionList','Review saved by ID');
   await select(notes);await readable(page,'#cmdFeed','What should the handoff include?');
   await inspect();check(await field('Model')==='Unknown'&&await field('Effort')==='Unknown'&&
     await el('linkedRoster').count()===0,'unlinked chat borrows neither model nor run');
   await close();await rail();
   await el('findChats').click();await el('sessionSearch').fill('Help center');
   check(await page.locator('#sessionList [data-session]').count()===2,'project search scopes both chats');
   await page.locator('#sessionList [data-session]').first().click();await inspect();
   check(await field('Model')==='GPT-4o'&&await field('Effort')==='Unknown','reported model does not imply an effort');
   await close();await rail();await el('sessionSearch').fill('Release checklist');
   await page.locator('#sessionList [data-session]').first().click();await inspect();
   check(await field('Model')==='Unknown'&&await field('Effort')==='low','reported effort does not imply a model');
   await close();await rail();await el('sessionSearch').fill('');await el('findChats').click();await select(sid);
   await page.reload({waitUntil:'domcontentloaded'});await ready();
   await readable(page,'#workspaceTitle','Review saved by ID');
   await inspect();check(await field('Project')==='Interaction checks'&&await field('Model')==='o3-mini','renames retain selected chat and observation through reload');
   await close();await rail();
   await click('[data-edit="'+sid+'"]');await el('organizeArchive').check();await el('organizeSave').click();
   await page.waitForSelector('[data-folder=archive] [data-session="'+sid+'"]');
   check(await page.locator('[data-session="'+sid+'"]').count()===1,'archive has a single copy');
   await click('[data-edit="'+sid+'"]');await el('organizeArchive').uncheck();
   await el('organizeProject').selectOption('');await el('organizeSave').click();
   await page.waitForSelector('[data-folder=unassigned] [data-session="'+sid+'"]');
   await close();await fit();
   fault='mismatch';await page.reload({waitUntil:'domcontentloaded'});await ready();await inspect();
   await el('linkedRoster').waitFor();await click('#linkedRoster [data-slot="1"] > .ws-branch > summary');
   await readable(page,'#linkedRoster [data-slot="1"] .ws-observation','Model: Unknown');
   check(await field('Model')==='Unknown'&&await field('Effort')==='Unknown','wrong-session and wrong-run metadata rejected');
   check(await listedModel(sid)==='Model · Unknown','wrong-session proof is not displayed in the rail');
   await close();fault='';await el('refreshChat').click();await inspect();
   await readable(page,'#wsInspection','o3-mini');await close();
   await el('cmdInput').fill('Use GPT-4o with high effort');await el('cmdSend').click();
   await readable(page,'#cmdFeed','No agent was contacted.');
   await inspect();check(await field('Model')==='Unknown'&&await field('Effort')==='Unknown'&&await field('Source')==='Local demo','new local reply does not inherit model or parse a prompt');
   check(await listedModel(sid)==='Model · Unknown','newest message replaces old rail evidence');
   await close();fault='denied';await el('refreshChat').click();
   await page.waitForSelector('[data-session]',{state:'detached'});
   check(await page.locator('[data-folder],.ws-observation,.ws-turn').count()===0&&
     !await page.evaluate(()=>document.body.innerText.includes('Interaction checks')),'owner denial purges projects and evidence');
   check(!errors.length,'no page error or external request');
   output.push({width,height,mode:'projects / '+theme,checks:checks.length,coverage:checks});
 }finally{await ctx.close();await f.close()}
}
try{
 if(audit||process.argv.includes('--projects'))for(const [w,h,theme] of [[1440,900,'dark'],[390,844,'light'],[320,700,'dark'],[768,920,'light']])await checkProjects(w,h,theme);
 if(!process.argv.includes('--projects')){
 if(audit)for(const [width,height] of [[1440,900],[390,844],[320,480]])await checkComposer(width,height);
 if(audit)for(const [width,height,theme] of [[320,700,'light'],[390,844,'dark'],[768,920,'light'],[1440,900,'dark']])await checkRunScope(width,height,theme);
 await caseRun(1440,900,'demo',true);
 await caseRun(390,844,'demo',true);
 if(audit)await caseRun(320,700,'demo',false);
 await caseRun(390,844,'no-runner',false);
 await caseRun(1440,900,'backend-offline',false);
 }
 console.log(JSON.stringify({browser:browser.version(),network:'isolated; real Worker + in-memory SQLite',artifact_sha256:artifactSha,cases:output},null,2));
}finally{await browser.close();}
