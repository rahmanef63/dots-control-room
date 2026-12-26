// Parse source without importing the Worker, launching a preview or running the UI.
import {execFileSync} from 'node:child_process';
import {globSync,readFileSync} from 'node:fs';
import {Script} from 'node:vm';

const modules=globSync(['scripts/*.mjs','tests/*.mjs','worker/*.mjs','integrations/native-lifecycle/*.mjs']);
for(const file of modules)execFileSync(process.execPath,['--check',file],{stdio:'inherit'});

const html=readFileSync('ui/dashboard.html','utf8');
const blocks=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if(!blocks.length)throw Error('Missing dashboard scripts');
for(const [i,block] of blocks.entries())new Script(block[1],{filename:'dashboard-'+(i+1)+'.js'});
console.log('Syntax checked for '+modules.length+' modules and '+blocks.length+' dashboard scripts.');
