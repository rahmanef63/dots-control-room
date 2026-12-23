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
test('TRIGGERS guide is allowed by exact path only and is still scanned for private content',async()=>fixture(async(root,run)=>{
 const guide=join(root,'docs','TRIGGERS.md');
 await writeFile(guide,'# Trigger guide\n');assert.equal(run(['--source']).status,0);
 const adjacent=join(root,'docs','TRIGGERS.local.md');await writeFile(adjacent,'synthetic notes');
 assert.notEqual(run(['--source']).status,0);await rm(adjacent);
 const marker=['synthetic','trigger','private'].join('-');await writeFile(guide,marker);
 const result=run(['--source'],{DOTS_PRIVATE_MARKERS:marker});
 assert.notEqual(result.status,0);assert.ok(!(result.stdout+result.stderr).includes(marker));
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

test('a modified image staged in Git fails even when the working-tree copy is clean',async()=>fixture(async(root,run)=>{
 const git=(...args)=>assert.equal(spawnSync('git',['-C',root,...args],{encoding:'utf8'}).status,0);
 git('init','-q');await mkdir(join(root,'docs/media'));
 const p=reviewedGallery[0],dest=join(root,p);
 const approved=await readFile(galleryUrl(p)),altered=Buffer.from(approved);altered[altered.length-1]^=1;
 await writeFile(dest,altered);git('add','--',p);await writeFile(dest,approved);
 const result=run([]);assert.notEqual(result.status,0);assert.match(result.stderr,/digest/);
}));

test('README gallery links to the published local fixtures, including two non-animated alternatives',async()=>{
 const readme=await readFile(new URL('../README.md',import.meta.url),'utf8');
 for(const path of reviewedGallery)assert.ok(readme.includes(']('+path+')'));
 assert.ok(/<details>[\s\S]*agent-walkthrough\.gif[\s\S]*<\/details>/u.test(readme));
});
