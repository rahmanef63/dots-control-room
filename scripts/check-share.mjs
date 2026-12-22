// Scans only the explicit distributable tree. Never feed snapshots, env files or Git history to this script.
import {readFile,readdir,lstat} from 'node:fs/promises';import {join,relative,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const allowDirs=['.openai','docs','drizzle','scripts','tests','ui','worker'],allowRoot=['.gitignore','README.md','package.json'];
const badNames=/^(?:\.env(?:\..+)?|\.dev\.vars(?:\..+)?|.*\.(?:log|sqlite3?|db|har|pem|p12|key|tgz|zip|tar|png|jpg|mp4))$/i;
const badText=[/\b(?:gh[pousr]_[a-z0-9]{25,}|github_pat_[a-z0-9_]{25,})\b/i,/-----BEGIN (?:\w+ )?PRIVATE KEY-----/,/\b(?:libfile|file|proj|user)_[a-z0-9]{16,}\b/i,/https?:\/\/[^ /"'\x60]+\.chatgpt\.site\b/i,/(?:^|\s)Bearer\s+[a-z0-9._~+/-]{16,}/i];
const excludeSelf='scripts/check-share.mjs';let count=0;
const privateTerms=(process.env.DOTS_PRIVATE_MARKERS||'').split('\n').map(x=>x.trim().toLowerCase()).filter(x=>x.length>=3);
const permitted=rel=>allowRoot.includes(rel)||allowDirs.some(dir=>rel.startsWith(dir+'/'));
const top=spawnSync('git',['-C',root,'rev-parse','--show-toplevel'],{encoding:'utf8'});
if(top.status===0&&resolve(top.stdout.trim())===resolve(root)){
 const index=spawnSync('git',['-C',root,'ls-files','-z'],{encoding:'utf8',maxBuffer:4*1024*1024});
 if(index.status!==0)throw Error('Unable to verify tracked tree');
 for(const rel of index.stdout.split('\0').filter(Boolean))if(!permitted(rel))throw Error('Unexpected tracked path: '+rel);
}

async function check(path){const stat=await lstat(path),rel=relative(root,path);if(stat.isSymbolicLink())throw Error('Symlink not permitted: '+rel);
 if(stat.isDirectory()){for(const f of await readdir(path))await check(join(path,f));return;}
 if(stat.size>1_000_000||badNames.test(rel.split('/').at(-1))||rel==='.openai/hosting.json')throw Error('Unexpected private artifact: '+rel);
 if(rel.startsWith('.openai/')&&rel!=='.openai/hosting.example.json')throw Error('Unexpected manifest: '+rel);
 const s=await readFile(path,'utf8');if(s.includes('\u0000'))throw Error('Binary file rejected: '+rel);
 if(rel!==excludeSelf&&(badText.some(rx=>rx.test(s))||privateTerms.some(t=>s.toLowerCase().includes(t))))throw Error('Potential private marker: '+rel);
 count++;
}
for(const p of [...allowRoot,...allowDirs])await check(join(root,p));
const sample=JSON.parse(await readFile(join(root,'.openai/hosting.example.json'),'utf8'));
if(sample.project_id!=='<NEW_PRIVATE_SITE_ID>'||sample.d1!=='DB'||'static'in sample)throw Error('Unsafe or invalid sample manifest');
console.log('Checked '+count+' source files; no known credential/identity markers in distributable paths. Also audit the staged Git tree and any Git history before sharing.');
