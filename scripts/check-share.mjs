// Audit distributable source, pinned demo media, the staged index and (optionally) reachable Git trees.
import {readFile,readdir,lstat} from 'node:fs/promises';
import {join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {mediaGalleries,mediaSpec,verifyDemoMedia} from './share-media.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const strict=process.argv.includes('--source'), history=process.argv.includes('--history');
if((strict&&history)||process.argv.slice(2).some(x=>!['--source','--history'].includes(x)))throw Error('Unknown privacy-scan option');
const roots=new Set(['.gitignore','README.md','LICENSE','package.json']);
// Explicit source inventory: even innocently named scripts can contain private
// fixtures. Review every new path. Historical public paths must stay covered.
const reviewed={
 integrations:[],
 'integrations/native-lifecycle':['README.md','fixture.mjs','hook.mjs','lifecycle.mjs','lifecycle.test.mjs','native.mjs','proof-relay.mjs','proof.mjs','store.mjs','workers.mjs'],
 '.github/workflows':['ci.yml'],
 '.openai':['hosting.example.json'],
 docs:['API.md','COORDINATOR.md','DATA.md','DESIGN.md','SECURITY.md','SETUP.md','PUBLIC_RELEASE.md','REPRODUCIBILITY.md','TRIGGERS.md','examples.md','openapi.yaml'],
 drizzle:['0000_initial.sql','0001_chat.sql'],
 ui:['dashboard.html'],
 worker:['main.mjs','chat.mjs'],
 scripts:['build.mjs','lint.mjs','check-share.mjs','share-media.mjs','preview.mjs','run-preference.mjs','demo-fixture.mjs','project-fixture.mjs','check-demo-browser.mjs','swarm-fixture.mjs','capture-v36.mjs','capture-v44.mjs'],
 tests:['contracts.test.mjs','coordinator-fixture.mjs','coordinator.test.mjs','dashboard.test.mjs','run-preference.test.mjs','security-release.test.mjs','share-privacy.test.mjs','sqlite-fixture.mjs','ui.test.mjs','build-private-boundary.test.mjs','chat.test.mjs','demo-fixture.test.mjs'],
};
const dirs=new Set(['.github',...Object.keys(reviewed)]);
const knownPaths=new Set([...roots,...Object.entries(reviewed).flatMap(([dir,names])=>names.map(name=>dir+'/'+name))]);
const allowed=p=>!markers.some(m=>p.toLowerCase().includes(m))&&(knownPaths.has(p)||Boolean(mediaSpec(p)));
const markers=(process.env.DOTS_PRIVATE_MARKERS||'').split('\n').map(x=>x.trim().toLowerCase()).filter(x=>x.length>=3);
const patterns=[/\b(?:gh[pousr]_[a-z0-9]{25,}|github_pat_[a-z0-9_]{25,}|sk-[a-z0-9_-]{25,}|AKIA[A-Z0-9]{16})\b/i,
 /-----BEGIN (?:\w+ )?PRIVATE KEY-----/,/\b(?:libfile|file|proj|user|appgprj|appgver|ccarenv|TaskTopic|TaskItem|Sentinel)_[a-z0-9_~-]{16,}\b/i,
 /https?:\/\/[^ /"'\x60]+\.chatgpt\.site\b/i,/(?:^|\s)Bearer\s+[a-z0-9._~+/-]{16,}/i,
 /\beyJ[a-z0-9_-]{15,}\.eyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\b/i,/data:image\/[a-z0-9.+-]+;base64,/i,
 /(?:\/(?:workspace\/scratch|home\/agent|mnt\/c\/Users|Users)\/|[A-Za-z]:[\\/]+Users[\\/]+)/i];
const email=/\b[\w.%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}\b/ig;
const okayEmail=address=>/(?:@example\.(?:invalid|com|org|net)|@users\.noreply\.github\.com)$/i.test(address);
const text=(bytes,path)=>{
 if(bytes.length>1_000_000)throw Error('Oversized artifact');
 let s;
 try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Non-text artifact');}
 if(s.includes('\0'))throw Error('Binary artifact');
 if(markers.some(m=>s.toLowerCase().includes(m)))throw Error('Potential private marker');
 if(patterns.some(rx=>rx.test(s))||[...s.matchAll(email)].some(m=>!okayEmail(m[0])))throw Error('Potential credential or private identity marker');
 if(path==='.openai/hosting.example.json'){
  let v;try{v=JSON.parse(s)}catch{throw Error('Invalid sample manifest')}
  if(!v||Object.keys(v).sort().join(',')!=='d1,project_id'||v.project_id!=='<NEW_PRIVATE_SITE_ID>'||v.d1!=='DB')throw Error('Unsafe sample manifest');
 }
};
const maxBytes=p=>mediaSpec(p)?.size??1_000_000;
const artifact=(bytes,p)=>{
 // Executable and documentation filenames are part of the shared content too.
 text(Buffer.from(p),'relative-filename');
 return mediaSpec(p)?verifyDemoMedia(bytes,p):text(bytes,p);
};
const git=(args,binary=false)=>{
 const r=spawnSync('git',['-C',root,...args],{maxBuffer:24*1024*1024,...(binary?{}:{encoding:'utf8'})});
 if(r.status!==0)throw Error('Unable to verify Git tree');return r.stdout;
};
let count=0;
const top=spawnSync('git',['-C',root,'rev-parse','--show-toplevel'],{encoding:'utf8'});
const isGit=top.status===0&&resolve(top.stdout.trim())===resolve(root);
const seen=new Set();
const inspectBlob=(mode,oid,p)=>{
 if(!['100644','100755'].includes(mode)||!allowed(p)||!(/^[a-f0-9]{40,64}$/.test(oid)))throw Error('Unexpected Git artifact');
 if(mediaSpec(p)&&mode!=='100644')throw Error('Unexpected Git media mode');
 const key=oid+' '+p;if(seen.has(key))return;
 if(seen.size>=10000)throw Error('Git audit bound exceeded');
 seen.add(key);
 const len=Number(git(['cat-file','-s',oid]).trim());if(!Number.isSafeInteger(len)||len>maxBytes(p))throw Error('Oversized Git blob');
 artifact(git(['cat-file','blob',oid],true),p);
};
if(isGit){
 for(const row of git(['ls-files','--stage','-z']).split('\0').filter(Boolean)){
  const tab=row.indexOf('\t');if(tab<0)throw Error('Invalid index record');const meta=row.slice(0,tab),p=row.slice(tab+1);const [mode,oid,stage]=meta.split(' ');
  if(stage!=='0'||!p)throw Error('Unmerged index');
  inspectBlob(mode,oid,p);
 }
}
async function source(path){
 const s=await lstat(path),p=relative(root,path).split(sep).join('/');
 if(s.isSymbolicLink())throw Error('Symlink not permitted');
 if(s.isDirectory()){
  if(!dirs.has(p)&&p!=='docs/media')throw Error('Unexpected source directory');
  for(const n of await readdir(path))await source(join(path,n));return;
 }
 if(!s.isFile()||!allowed(p))throw Error('Unexpected source artifact');
 if(s.size>maxBytes(p))throw Error('Oversized source artifact');
 if(mediaSpec(p)&&(s.mode&0o111))throw Error('Executable media not permitted');
 artifact(await readFile(path),p);count++;
}
for(const n of await readdir(root)){
 if(!strict&&['.git','dist','node_modules'].includes(n)){if((await lstat(join(root,n))).isSymbolicLink())throw Error('Unexpected local symlink');continue;}
 await source(join(root,n));
}
for(const n of ['.gitignore','README.md','LICENSE','package.json','.openai/hosting.example.json']){
 const s=await lstat(join(root,n));if(!s.isFile()||s.isSymbolicLink())throw Error('Missing required distributable source');
}
// Detect broken or partial gallery bundles without requiring media for historical checkouts
// and minimal standalone scanner fixtures which make no gallery claim.
const readme=await readFile(join(root,'README.md'),'utf8');
const linkedMedia=[...readme.matchAll(/!\[[^\]\n]*\]\(\s*(?:\.\/)?([^\s)]+)[^)]*\)/g)].map(m=>m[1]);
const linkedLocalMedia=[...readme.matchAll(/\]\(\s*(?:\.\/)?(docs\/media\/[^\s)]+)[^)]*\)/g)].map(m=>m[1]);
if(/<\s*(?:img|picture|video|source|object|embed|iframe)\b/i.test(readme)||/!\[[^\]\n]*\][ \t]*\[/u.test(readme)||
   [...linkedMedia,...linkedLocalMedia].some(p=>!mediaSpec(p)))throw Error('README image is not approved local demo media');
for(const group of mediaGalleries)if(group.some(p=>linkedLocalMedia.includes(p)))for(const p of group){
 const s=await lstat(join(root,p));if(!s.isFile()||s.isSymbolicLink())throw Error('Missing required demo media');
}
if(history){
 if(!isGit)throw Error('History audit requires the exact Git checkout');
 if(git(['rev-parse','--is-shallow-repository']).trim()!=='false')throw Error('Shallow history is not adequate');
 const commits=git(['rev-list','--all','HEAD','--max-count=2001']).trim().split('\n').filter(Boolean);
 if(commits.length>2000)throw Error('History audit bound exceeded');
 for(const commit of commits){
  // Author identity will become public and requires manual owner review. Check known private markers and credential patterns in metadata.
  const fields=git(['show','--no-notes','--no-show-signature','-s','--format=%an%x00%ae%x00%cn%x00%ce%x00%B',commit]).split('\0');
  if(fields.length!==5)throw Error('Unexpected Git metadata');
  // GitHub uses its own public no-reply identity to sign merge commits created
  // through its website. Exempt only that *committer field*, never an author,
  // message, source file, or another address at the same domain.
  if(fields[2]==='GitHub' && fields[3]===['noreply','github.com'].join('@'))fields[3]='';
  text(Buffer.from(fields.join('\n')),'commit-metadata');
  for(const row of git(['ls-tree','-r','-z',commit]).split('\0').filter(Boolean)){
   const tab=row.indexOf('\t');if(tab<0)throw Error('Invalid tree record');const meta=row.slice(0,tab),p=row.slice(tab+1);const [mode,type,oid]=meta.split(' ');
   if(type!=='blob'||!p)throw Error('Unexpected historical artifact');
   inspectBlob(mode,oid,p);
  }
 }
 console.log('Audited '+commits.length+' reachable commits and '+seen.size+' path/blob pairs; manually review remote refs, authors and signatures.');
}
console.log('Checked '+count+' source files; no known credential/identity markers in distributable paths. A heuristic scan is not a disclosure guarantee.');
