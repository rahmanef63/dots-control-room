import {readFile,writeFile,mkdir,cp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=join(root,'dist'),hosted=process.argv.includes('--hosted');
const ui=await readFile(join(root,'ui/dashboard.html'),'utf8'),worker=await readFile(join(root,'worker/main.mjs'),'utf8');
const manifestPath=join(root,'.openai/hosting.json');
let manifest;try{manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(hosted && !manifest)throw Error('Register a new PRIVATE Site, retain its private checkout, then configure .openai/hosting.json. No hosted manifest supplied.');
if(manifest&&(!manifest.project_id || /[<>]|replace|placeholder/i.test(manifest.project_id)||manifest.static||manifest.d1!=='DB'))throw Error('Expected a generated Site ID, DB D1 binding, and no static field.');
await mkdir(join(dist,'server'),{recursive:true});await mkdir(join(dist,'.openai'),{recursive:true});
await writeFile(join(dist,'server/index.js'),'const DASHBOARD_HTML = '+JSON.stringify(ui)+';\n'+worker);
await cp(join(root,'drizzle'),join(dist,'drizzle'),{recursive:true});
if(manifest)await writeFile(join(dist,'.openai/hosting.json'),JSON.stringify(manifest,null,2)+'\n');
else await rm(join(dist,'.openai/hosting.json'),{force:true});
console.log('Worker ES module + ordered schema built'+(manifest?' with per-instance hosting manifest.':' locally (no deploy identity).'));
