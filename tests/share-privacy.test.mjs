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
