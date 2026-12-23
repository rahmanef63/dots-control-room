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
   // Playwright's offline mode blocks real network. Only the routed local Worker is reachable.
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
     await readable(page,'#chatInspector','Focus returns to the trigger');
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
     await tab('agents');await el('viewTable').click();
     await el('agentScopeWorkspace').click();
     await readable(page,'#agentTableView','Review the translation');
     check(await el('agents').locator('[data-trigger^="agent:"]').count()===7,'Workspace shows the coordinator and six separate agent slots');
     if(deep){const contribution=el('agents').locator('[data-trigger="agent:3"]');await contribution.click();
       await el('sheet').waitFor({state:'visible'});await readable(page,'#sheet','Review the translation');
       await page.keyboard.press('Escape');await el('sheet').waitFor({state:'hidden'});
       check(await contribution.evaluate(n=>n===document.activeElement),'agent details opens and returns keyboard focus on close');}
     await el('viewKanban').click();await readable(page,'#agentBoard','Review the translation');
     await within();check(true,'Workspace Table and Kanban read the same sample assignment');
     await el('agentScopeChat').click();const sub=el('agentScopeData');
     await readable(page,'#agentScopeData','Review the mobile drawer');await sub.getByRole('button',{name:'Kanban',exact:true}).click();
     check(await sub.locator('.ws-scoped-cards .ws-linked-row').count()===2,'selected chat Kanban holds exactly its two assignments');
     check(!(await sub.innerText()).includes('Review the translation'),'unrelated Workspace slot excluded from selected chat view');
     await tab('logs');await page.locator('#history button').first().waitFor({state:'visible'});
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
try{
 await caseRun(1440,900,'demo',true);
 await caseRun(390,844,'demo',true);
 if(audit)await caseRun(320,700,'demo',false);
 await caseRun(390,844,'no-runner',false);
 await caseRun(1440,900,'backend-offline',false);
 console.log(JSON.stringify({browser:browser.version(),network:'isolated; real Worker + in-memory SQLite',artifact_sha256:artifactSha,cases:output},null,2));
}finally{await browser.close();}
