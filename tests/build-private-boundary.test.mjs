import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,cp,writeFile,readFile,rm,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';

test('local builds exclude instance identity; hosted build copies only the minimal two-field D1 manifest',async t=>{
 const root=await mkdtemp(join(tmpdir(),'control-room-build-'));t.after(()=>rm(root,{recursive:true,force:true}));
 for(const d of ['scripts','worker','ui','.openai'])await mkdir(join(root,d));
 for(const n of ['scripts/build.mjs','worker/main.mjs','worker/chat.mjs','ui/dashboard.html','drizzle'])
  await cp(new URL('../'+n,import.meta.url),join(root,n),{recursive:n==='drizzle'});
 const path=join(root,'.openai','hosting.json'),dest=join(root,'dist','.openai','hosting.json');
 const build=(...flags)=>spawnSync(process.execPath,['scripts/build.mjs',...flags],{cwd:root,encoding:'utf8'});
 const sample={project_id:'local-synthetic-demo',d1:'DB'};
 assert.notEqual(build('--hosted').status,0);
 await writeFile(path,JSON.stringify(sample));
 assert.equal(build('--hosted').status,0);assert.deepEqual(JSON.parse(await readFile(dest,'utf8')),sample);
 const bundled=await readFile(join(root,'dist','server','index.js'),'utf8');
 assert.doesNotMatch(bundled,/Interface review|Release planning|First-run guide|demo:projects|project-fixture\.mjs|installProjects|coordinatorFixture|Coordinator ordering example/);
 // The old generated registration must not survive failure or leak into the next export.
 await writeFile(path,JSON.stringify({...sample,unrelated:'example'}));
 assert.notEqual(build('--hosted').status,0);await assert.rejects(access(dest));
 await writeFile(path,JSON.stringify(sample));assert.equal(build('--hosted').status,0);
 assert.equal(build().status,0);await assert.rejects(access(dest));
 for(const cfg of [{...sample,example_extra:'synthetic'},{...sample,d1:'unused'},{...sample,project_id:'<NEW_PRIVATE_SITE_ID>'},{...sample,project_id:['x']},{...sample,project_id:'contains whitespace'},null]){
  await writeFile(path,JSON.stringify(cfg));const r=build('--hosted');
  assert.notEqual(r.status,0);await assert.rejects(access(dest));
 }
 // An invalid instance file from another context cannot enter a local preview's build.
 await writeFile(path,'not valid JSON');assert.equal(build().status,0);await assert.rejects(access(dest));
});
