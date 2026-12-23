import {readFile,writeFile,mkdir,cp,rm,lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=join(root,'dist'),hosted=process.argv.includes('--hosted');
const ui=await readFile(join(root,'ui/dashboard.html'),'utf8'),chat=await readFile(join(root,'worker/chat.mjs'),'utf8'),worker=await readFile(join(root,'worker/main.mjs'),'utf8');
const manifestPath=join(root,'.openai/hosting.json');
const outputManifest=join(dist,'.openai/hosting.json');
// An unsuccessful hosted build must not leave an earlier registration ready to package.
for(const path of [dist,join(dist,'.openai')]){
 try{const stat=await lstat(path);if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('Unsafe generated directory');}
 catch(e){if(e.code!=='ENOENT')throw e;}
}
await rm(outputManifest,{force:true});
let manifest;
if(hosted){
 try{manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 if(!manifest)throw Error('Register a new PRIVATE Site, retain its private checkout, then configure .openai/hosting.json. No hosted manifest supplied.');
 if(typeof manifest!=='object'||Array.isArray(manifest)||Object.keys(manifest).sort().join(',')!=='d1,project_id'||typeof manifest.project_id!=='string'||
   !/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(manifest.project_id)||/replace|placeholder/i.test(manifest.project_id)||manifest.d1!=='DB')
   throw Error('Only a generated Site ID and the DB D1 binding are supported; no extra capabilities, credentials or bindings.');
}
await mkdir(join(dist,'server'),{recursive:true});await mkdir(join(dist,'.openai'),{recursive:true});
await writeFile(join(dist,'server/index.js'),'const DASHBOARD_HTML = '+JSON.stringify(ui)+';\n'+chat+'\n'+worker);
await cp(join(root,'drizzle'),join(dist,'drizzle'),{recursive:true});
if(manifest)await writeFile(outputManifest,JSON.stringify(manifest,null,2)+'\n');
console.log('Worker ES module + ordered schema built'+(manifest?' with per-instance hosting manifest.':' locally (no deploy identity).'));
