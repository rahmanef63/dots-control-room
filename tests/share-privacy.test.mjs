import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const scanner=fileURLToPath(new URL('../scripts/check-share.mjs',import.meta.url));
async function fixture(fn){
 const root=await mkdtemp(join(tmpdir(),'share-fixture-'));
 try{
  for(const dir of ['.openai','docs','scripts'])await mkdir(join(root,dir));
  await cp(scanner,join(root,'scripts/check-share.mjs'));
  await cp(new URL('../scripts/share-media.mjs',import.meta.url),join(root,'scripts/share-media.mjs'));
  for(const [p,s] of [['.gitignore','dist/\n'],['README.md','# Fixture\n'],['LICENSE','Synthetic license fixture\n'],['package.json','{}'],['.openai/hosting.example.json','{"project_id":"<NEW_PRIVATE_SITE_ID>","d1":"DB"}'],['docs/openapi.yaml','openapi: 3.1.0\n']])await writeFile(join(root,p),s);
  const run=(args=[],env={})=>spawnSync(process.execPath,[join(root,'scripts/check-share.mjs'),...args],{encoding:'utf8',env:{...process.env,DOTS_PRIVATE_MARKERS:'',...env}});
  await fn(root,run);
 }finally{await rm(root,{recursive:true,force:true});}
}
test('strict archive allowlist accepts candidate license and spec, rejects hidden artifacts and symlinks',async()=>fixture(async(root,run)=>{
 assert.equal(run(['--source']).status,0);
 await mkdir(join(root,'dist'));assert.equal(run().status,0);assert.notEqual(run(['--source']).status,0);await rm(join(root,'dist'),{recursive:true,force:true});
 await writeFile(join(root,'.env'),'synthetic only');assert.notEqual(run(['--source']).status,0);await rm(join(root,'.env'));
 await symlink('README.md',join(root,'docs','extra.md'));assert.notEqual(run(['--source']).status,0);
}));
test('only the reviewed CI workflow path is allowed and its contents are scanned',async()=>fixture(async(root,run)=>{
 const dir=join(root,'.github','workflows'),ci=join(dir,'ci.yml');
 await mkdir(dir,{recursive:true});
 await writeFile(ci,'name: Example\n');
 assert.equal(run(['--source']).status,0);
 for(const file of [join(dir,'extra.yml'),join(root,'.github','settings.yml')]){
  await writeFile(file,'name: Example\n');
  assert.notEqual(run(['--source']).status,0);
  await rm(file);
 }
 const marker=['synthetic','workflow','private'].join('-');
 await writeFile(ci,'name: '+marker+'\n');
 const result=run(['--source'],{DOTS_PRIVATE_MARKERS:marker});
 assert.notEqual(result.status,0);
 assert.ok(!(result.stdout+result.stderr).includes(marker));
}));
test('TRIGGERS guide is allowed by exact path only and is still scanned for private content',async()=>fixture(async(root,run)=>{
 const guide=join(root,'docs','TRIGGERS.md');
 await writeFile(guide,'# Trigger guide\n');assert.equal(run(['--source']).status,0);
 const adjacent=join(root,'docs','TRIGGERS.local.md');await writeFile(adjacent,'synthetic notes');
 assert.notEqual(run(['--source']).status,0);await rm(adjacent);
 const marker=['synthetic','trigger','private'].join('-');await writeFile(guide,marker);
 const result=run(['--source'],{DOTS_PRIVATE_MARKERS:marker});
 assert.notEqual(result.status,0);assert.ok(!(result.stdout+result.stderr).includes(marker));
}));
test('only the reviewed normative design file path is admitted',async()=>fixture(async(root,run)=>{
 await writeFile(join(root,'docs','DESIGN.md'),'# Local interface contract');
 assert.equal(run(['--source']).status,0);
 await writeFile(join(root,'docs','DESIGN.local.md'),'# Unreviewed notes');
 assert.notEqual(run(['--source']).status,0);
}));
test('known marker in a real file is rejected without echoing its value',async()=>fixture(async(root,run)=>{
 const marker=['synthetic','confidential','owner'].join('-');await writeFile(join(root,'docs','API.md'),marker);
 const r=run(['--source'],{DOTS_PRIVATE_MARKERS:marker});assert.notEqual(r.status,0);assert.ok(!(r.stdout+r.stderr).includes(marker));
}));
test('history mode detects text deleted from HEAD without printing the marker',async()=>fixture(async(root,run)=>{
 const git=(...args)=>assert.equal(spawnSync('git',['-C',root,...args],{encoding:'utf8'}).status,0);
 git('init','-q');git('config','user.name','Synthetic Fixture');git('config','user.email','fixture@'+'example.invalid');
 const marker=['fixture','confidential','historical'].join('-');
 await writeFile(join(root,'docs','API.md'),marker);git('add','.');git('commit','-qm','initial fixture');
 await rm(join(root,'docs','API.md'));git('add','-A');git('commit','-qm','remove fixture');
 assert.equal(run([],{DOTS_PRIVATE_MARKERS:marker}).status,0);
 const r=run(['--history'],{DOTS_PRIVATE_MARKERS:marker});assert.notEqual(r.status,0);assert.ok(!(r.stdout+r.stderr).includes(marker));
}));

test('GitHub web-merge no-reply is allowed only as the exact system committer, not in source or the commit message',async()=>fixture(async(root,run)=>{
 const service=['noreply','github.com'].join('@');
 const synth=['fixture','example.invalid'].join('@');
 const git=(args,env={})=>assert.equal(spawnSync('git',['-C',root,...args],{encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'Synthetic Fixture',GIT_AUTHOR_EMAIL:synth,GIT_COMMITTER_NAME:'GitHub',GIT_COMMITTER_EMAIL:service,...env}}).status,0);
 git(['init','-q']);git(['add','.']);git(['commit','-qm','public merge example']);
 assert.equal(run(['--history']).status,0);
 await writeFile(join(root,'docs','API.md'),service);assert.notEqual(run().status,0);
 await rm(join(root,'docs','API.md'));git(['commit','--allow-empty','-qm','unrelated release note'],{GIT_COMMITTER_NAME:'Some other committer'});
 assert.notEqual(run(['--history']).status,0);
 git(['commit','--allow-empty','--amend','-qm','release note '+service]);
 assert.notEqual(run(['--history']).status,0);
 git(['commit','--allow-empty','--amend','-qm','safe note'],{GIT_COMMITTER_EMAIL:['not-the-service','github.com'].join('@')});
 assert.notEqual(run(['--history']).status,0);
 git(['commit','--allow-empty','--amend','--reset-author','-qm','safe note'],{GIT_AUTHOR_NAME:'GitHub',GIT_AUTHOR_EMAIL:service});
 assert.notEqual(run(['--history']).status,0);
}));
test('unreviewed source files or private-looking source filenames cannot be published',async()=>fixture(async(root,run)=>{
 const token='proj_'+'synthetic'.repeat(3);
 await writeFile(join(root,'scripts',token+'.mjs'),'// harmless body');
 const reply=run(['--source']);assert.notEqual(reply.status,0);assert.ok(!(reply.stderr+reply.stdout).includes(token));
 await rm(join(root,'scripts',token+'.mjs'));await writeFile(join(root,'scripts','local-only.mjs'),'// unreviewed, even if ordinary text');assert.notEqual(run(['--source']).status,0);
}));

const reviewedGallery = [
 'docs/media/agents-table.png', 'docs/media/agents-kanban.png', 'docs/media/agent-walkthrough.gif',
];
const galleryUrl = p => new URL('../'+p, import.meta.url);

test('PNG and GIF structural gate rejects free-text metadata, animation in a still, and trailing data',async()=>{
 const {inspectDemoImage}=await import('../scripts/share-media.mjs');
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f0001040100b51c0c020000000049454e44ae426082','hex');
 const gif=Buffer.from('47494638396101000100800000000000ffffff21f90400000000002c00000000010001000002024401003b','hex');
 assert.deepEqual(inspectDemoImage(png,'png'),{width:1,height:1,frames:1});
 assert.deepEqual(inspectDemoImage(gif,'gif'),{width:1,height:1,frames:1});
 for(const type of ['tEXt','iTXt','eXIf','acTL']){
  const chunk=Buffer.alloc(12);chunk.write(type,4,'latin1');
  assert.throws(()=>inspectDemoImage(Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]),'png'));
 }
 // A numeric NETSCAPE loop is supported; comments, text and arbitrary app records are not.
 const loop=Buffer.from('21ff0b4e45545343415045322e300301000000','hex');
 assert.equal(inspectDemoImage(Buffer.concat([gif.subarray(0,19),loop,gif.subarray(19)]),'gif').frames,1);
 for(const record of [Buffer.from([33,254,1,65,0]),Buffer.from([33,1,0]),Buffer.from([33,255,0])])
  assert.throws(()=>inspectDemoImage(Buffer.concat([gif.subarray(0,-1),record,gif.subarray(-1)]),'gif'));
 for(const [bytes,format] of [[png,'png'],[gif,'gif']])
  assert.throws(()=>inspectDemoImage(Buffer.concat([bytes,Buffer.from([0])]),format));
 assert.throws(()=>inspectDemoImage(gif,'png'));
});

test('the three reviewed images pass from their precise gallery paths; mutations, extra paths and arbitrary binaries fail',async()=>fixture(async(root,run)=>{
 await mkdir(join(root,'docs/media'));
 for(const p of reviewedGallery)await cp(galleryUrl(p),join(root,p));
 await writeFile(join(root,'README.md'),reviewedGallery.map(p=>'![Demo]('+p+')').join('\n'));
 let result=run(['--source']);assert.equal(result.status,0,result.stderr);
 const first=reviewedGallery[0],file=join(root,first),original=await readFile(file);
 const edited=Buffer.from(original);edited[edited.length-1]^=1;
 await writeFile(file,edited);result=run(['--source']);
 assert.notEqual(result.status,0);assert.match(result.stderr,/digest/);
 await writeFile(file,original.subarray(0,-1));result=run(['--source']);
 assert.notEqual(result.status,0);assert.match(result.stderr,/length/);
 await writeFile(file,original);
 for(const p of ['docs/media/another.png','docs/media/AGENTS-TABLE.PNG','docs/agents-table.png','scripts/table.png']){
  await writeFile(join(root,p),original);assert.notEqual(run(['--source']).status,0);await rm(join(root,p));
 }
 await writeFile(join(root,'docs/API.md'),Buffer.from([0,255,128]));
 assert.notEqual(run(['--source']).status,0);await rm(join(root,'docs/API.md'));
 await rm(join(root,reviewedGallery[2]));assert.notEqual(run(['--source']).status,0);
}));

test('README image links fail closed when the file is external or has no reviewed pin',async()=>fixture(async(root,run)=>{
 const dest=join(root,'README.md');
 const remote=['https://example.invalid','demo.png'].join('/');
 for(const markup of ['![Synthetic example](docs/media/not-reviewed.png)','![External]('+remote+')','<img src="'+remote+'">','![Reference][demo]\n\n[demo]: '+remote,'[Unreviewed download](docs/media/not-reviewed.png)']){
  await writeFile(dest,markup);
  const result=run(['--source']);assert.notEqual(result.status,0);assert.match(result.stderr,/approved local demo media/);
 }
}));

test('a modified image staged in Git fails even when the working-tree copy is clean',async()=>fixture(async(root,run)=>{
 const git=(...args)=>assert.equal(spawnSync('git',['-C',root,...args],{encoding:'utf8'}).status,0);
 git('init','-q');await mkdir(join(root,'docs/media'));
 const p=reviewedGallery[0],dest=join(root,p);
 const approved=await readFile(galleryUrl(p)),altered=Buffer.from(approved);altered[altered.length-1]^=1;
 await writeFile(dest,altered);git('add','--',p);await writeFile(dest,approved);
 const result=run([]);assert.notEqual(result.status,0);assert.match(result.stderr,/digest/);
}));

const v29Gallery = ['public-chat.png','public-inspector.png','public-agents-table.png','public-agents-kanban.png','public-history.png','public-workflow.gif'].map(f=>'docs/media/'+f);
const v36Gallery=['chat','tree','agents-table','agents-kanban','history','mobile-chat','mobile-inspector','workflow']
 .map(f=>'docs/media/v36-'+f+(f==='workflow'?'.gif':'.png'));
const currentGallery=v36Gallery.map(p=>p.replace('/v36-','/v44-'));
test('current and historical media remain pinned separately; files match approved hashes, dimensions and frame counts',async()=>{
 const {mediaGalleries,mediaSpec,verifyDemoMedia}=await import('../scripts/share-media.mjs');
 assert.equal(mediaGalleries.length,4);
 assert.deepEqual([...mediaGalleries[0]].sort(),[...reviewedGallery].sort());
 assert.deepEqual([...mediaGalleries[1]].sort(),[...v29Gallery].sort());
 assert.deepEqual([...mediaGalleries[2]].sort(),[...v36Gallery].sort());
 assert.deepEqual([...mediaGalleries[3]].sort(),[...currentGallery].sort());
 for(const path of [...reviewedGallery,...v29Gallery,...v36Gallery,...currentGallery]){
  const content=await readFile(galleryUrl(path));const spec=mediaSpec(path);
  assert.equal(content.length,spec.size,path);verifyDemoMedia(content,path);
  if(path.endsWith('v36-workflow.gif')||path.endsWith('v44-workflow.gif')){assert.ok(spec.size<4_000_000);assert.equal(spec.frames,144);}
  if(path.endsWith('public-workflow.gif')){assert.ok(spec.size<4_000_000);assert.ok(spec.frames>1);}
 }
});
test('the README displays the current synthetic chat, inspector, agent views and history, not the historical walkthrough',async()=>{
 const readme=await readFile(new URL('../README.md',import.meta.url),'utf8');
 const embeds=new Set([...readme.matchAll(/!\[[^\]\n]*\]\(([^)]+)\)/g)].map(m=>m[1]));
 for(const path of currentGallery)assert.ok(embeds.has(path),path);
 for(const [,alt,path] of readme.matchAll(/!\[([^\]\n]*)\]\(([^)]+)\)/g))assert.ok(alt.length>30,path);
 assert.ok(readme.includes('docs/TRIGGERS.md#openbot-quickstart'));
 for(const path of [...reviewedGallery,...v29Gallery,...v36Gallery])assert.ok(!embeds.has(path),path); // Historical download links are fine.
 assert.ok(/<details>[\s\S]*v44-workflow\.gif[\s\S]*<\/details>/u.test(readme));
});
test('the source only permits the two placeholder bindings and no instance hosting registration',async()=>fixture(async(root,run)=>{
 const manifest=join(root,'.openai','hosting.example.json'), base={project_id:'<NEW_PRIVATE_SITE_ID>',d1:'DB'};
 for(const value of [{...base,project_id:'my-synthetic-instance'},{...base,r2:'SAMPLE_BUCKET'},{...base,owner:'fixture'}]){
  await writeFile(manifest,JSON.stringify(value));const res=run(['--source']);assert.notEqual(res.status,0);assert.match(res.stderr,/Unsafe sample manifest/);
 }
 await writeFile(manifest,JSON.stringify(base));await writeFile(join(root,'.openai','hosting.json'),'{}');
 assert.notEqual(run(['--source']).status,0);
}));
