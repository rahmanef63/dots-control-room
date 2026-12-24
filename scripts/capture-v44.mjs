// Optional maintainer task. Start the exact local --swarm server on a fresh port.
// Use real clicks and raw viewport captures. No testing hooks, clock edits or seeded profiles.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {randomInt} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {inspectDemoImage} from './share-media.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
assert.ok(process.argv[2],'Supply a new output directory outside the checkout');
const out=resolve(process.argv[2]);
assert.ok(!out.startsWith(process.cwd()),'Review captures outside the checkout');
mkdirSync(out);
const scratch=mkdtempSync(join(tmpdir(),'dots-frames-')),errors=[],frames=[];
const port=randomInt(41000,60000),origin='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['scripts/preview.mjs','--swarm'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','inherit']});
let browser,recording,stop=false;
async function start(width,height){
 const ctx=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width,height},serviceWorkers:'block',reducedMotion:'no-preference',isMobile:width<720,hasTouch:width<720});
 await ctx.route('**/*',route=>{
   if(new URL(route.request().url()).origin!==origin){errors.push('Unexpected origin');return route.abort()}
   return route.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.waitForSelector('#linkedWorkLabel');
 assert.match(await page.innerText('#workspaceNotice'),/Synthetic demo/);
 assert.equal(await page.innerText('#workspaceTitle'),'Release review');
 return page;
}
async function still(page,key){
 await page.mouse.move(1,1);
 await sleep(160);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth&&scrollY===0));
 const bytes=await page.screenshot({path:join(out,'v44-'+key+'.png')});
 console.log(key,inspectDemoImage(bytes,'png'));
}
async function record(page){
 while(!stop){
   const at=performance.now(),png=await page.screenshot();
   frames.push({at,png});
   await sleep(Math.max(0,145-performance.now()+at));
 }
}
try{
 const first=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Preview failed to start')})]);
 assert.ok(first[0].toString().includes('Synthetic local preview: '+origin+' '));
 const bin=process.env.CHROME_PATH||['/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync);
 browser=await chromium.launch({executablePath:bin,chromiumSandbox:true,headless:true});
 const page=await start(1440,900),phone=await start(390,844);
 const click=sel=>page.locator(sel).click();
 async function count(n){
   await page.waitForSelector('#workspaceAvatar[data-count="'+n+'"]');
   await page.waitForFunction(n=>[...document.querySelectorAll('.ws-member')].filter(x=>getComputedStyle(x).visibility==='visible').length===n,n);
   console.log('Visible linked slots',n);
 }
 const childRow=(scope,n)=>scope+' [data-slot="'+n+'"] .ws-branch > summary';
 recording=record(page);
 await sleep(300);await page.locator('#cmdInput').pressSequentially('Check the release and flag any blockers.',{delay:19});
 await click('#cmdSend');await page.getByText(/Waiting for reply/).waitFor();
 await page.getByText(/Queued · local example/).waitFor();
 await count(6);await sleep(370);
 if(await page.isVisible('#dismissToast'))await click('#dismissToast');
 await page.waitForSelector('#cmdToast',{state:'hidden'});
 await click('#linkedWorkLabel');await sleep(480);
 await still(page,'chat');
 await click(childRow('#linkedWorkRows',2));
 await phone.reload({waitUntil:'domcontentloaded'});await phone.waitForSelector('#linkedWorkLabel');
 await still(phone,'mobile-chat');
 await count(5);
 await click(childRow('#linkedWorkRows',2));
 await click(childRow('#linkedWorkRows',1));
 await click('#linkedWorkRows [data-slot="1"] .ws-archive summary');
 await sleep(580);
 await click(childRow('#linkedWorkRows',1));
 await count(4);
 await click(childRow('#linkedRoster',3));
 await phone.click('#showInspector');await phone.click(childRow('#linkedRoster',3));
 await sleep(450);
 await page.mouse.move(540,260);await page.mouse.wheel(0,-900);await sleep(210);
 await still(page,'tree');await still(phone,'mobile-inspector');
 await click('#tab-agents');
 assert.equal(await page.getAttribute('#agentScopeChat','aria-pressed'),'true');
 await click('#agentScopeWorkspace');
 await page.waitForSelector('#agentScopeData li[data-slot]');
 assert.equal(await page.locator('#agentScopeData li[data-state=running]').count(),4);
 assert.match(await page.innerText('#agentScopeData .ws-inspect-sub'),/Last report .+UTC/);
 await sleep(450);await still(page,'agents-table');await sleep(680);
 await page.locator('#agentScopeData').getByRole('button',{name:'Kanban',exact:true}).click();
 await sleep(370);await still(page,'agents-kanban');await sleep(800);
 await click('#tab-logs');
 assert.equal(await page.getAttribute('#historyScopeWorkspace','aria-pressed'),'true');
 await page.waitForSelector('#historyScopeData li[data-slot]');
 await sleep(600);await still(page,'history');await sleep(780);
 await click('#tab-chat');await click(childRow('#linkedRoster',3));
 await count(0);
 await page.getByText('5 of 6 reported done').waitFor();
 await sleep(1150);stop=true;await recording;
 assert.deepEqual(errors,[]);
 // Uniform time compression, selecting the nearest actual browser frame at each output timestamp.
 const fps=12,total=144;
 let ix=0;
 for(let i=0;i<total;i++){
   const at=frames[0].at+(frames.at(-1).at-frames[0].at)*i/(total-1);
   while(ix+1<frames.length&&Math.abs(frames[ix+1].at-at)<Math.abs(frames[ix].at-at))ix++;
   writeFileSync(join(scratch,String(i).padStart(3,'0')+'.png'),frames[ix].png);
 }
 const gif=join(out,'v44-workflow.gif');
 const result=spawnSync('ffmpeg',['-v','error','-framerate',String(fps),'-i',join(scratch,'%03d.png'),
   '-filter_complex','scale=1088:-1:flags=lanczos,split[s][p];[p]palettegen=max_colors=144[pal];[s][pal]paletteuse=dither=none:diff_mode=rectangle',
   '-map_metadata','-1','-loop','0',gif],{stdio:'inherit'});
 assert.equal(result.status,0);
 const encoded=readFileSync(gif),spec=inspectDemoImage(encoded,'gif');
 assert.equal(spec.frames,total);assert.ok(encoded.length<4_000_000);
 console.log('Synthetic workflow',spec,encoded.length,'bytes from',frames.length,'raw captures');
}finally{
 stop=true;await recording?.catch(()=>{});await browser?.close();child.kill();rmSync(scratch,{recursive:true,force:true});
}
