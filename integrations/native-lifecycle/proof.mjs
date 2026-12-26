import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { configuration } from './hook.mjs';

// Real local Codex hooks. The only provider is a loopback SSE fixture. No live model,
// owner credentials, DCR traffic or changes to an existing profile.
process.umask(0o077);
const root = realpathSync(mkdtempSync(join(tmpdir(), 'dcr-fixture-')));
const home = join(root, 'profile'), cwd = join(root, 'empty'), db = join(root, 'vault');
for (const d of [home, cwd, db, join(root, "tmp")]) mkdirSync(d, {mode: 0o700});
const workerHome = join(root,'workers');
mkdirSync(workerHome,{mode:0o700});
const adapter = join(root, 'synthetic.mjs'), result = join(root, 'record'), key = join(root, 'key');
const cfg = join(home, 'config.toml'), json = JSON.stringify;
const path = join(home, 'hooks.json'), expected = configuration(adapter);
const write = (p, s) => writeFileSync(p, s, {mode: 0o600});
write(key, randomBytes(32));
write(path, json(expected));
let requests = 0;
const waiting = [];
const server = createServer((req, res) => {
  req.resume();
  if (req.method !== 'POST' || req.url !== '/v1/responses') {
    res.writeHead(404); res.end(); return;
  }
  requests++;
  // Hold the first six synthetic replies until all worker turns are running.
  if (requests <= 6) {
    waiting.push(res);
    if (waiting.length < 6) return;
    for (const connection of waiting) answer(connection);
    return;
  }
  answer(res);
});
function answer(res) {
  res.writeHead(200, {'Content-Type':'text/event-stream','Cache-Control':'no-store'});
  const send = e => res.write('event: ' + e.type + '\ndata: ' + json(e) + '\n\n');
  const item = { id:'fixture-message',type:'message',role:'assistant',status:'completed',
    content:[{type:'output_text',text:'Local fixture finished.',annotations:[]}] };
  send({type:'response.created',response:{id:'r-fixture',status:'in_progress'}});
  send({type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress',content:[]}});
  send({type:'response.output_item.done',output_index:0,item});
  send({type:'response.completed',response:{id:'r-fixture',status:'completed',output:[item],
    usage:{input_tokens:1,output_tokens:1,total_tokens:2}}});
  res.end();
}
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1';
const env = { HOME:home, CODEX_HOME:home, XDG_CONFIG_HOME:home, XDG_RUNTIME_DIR:root, TMPDIR:join(root, "tmp"), PATH:process.env.PATH,
  OPENAI_BASE_URL:endpoint, NO_PROXY:'127.0.0.1', LANG:'C.UTF-8', TERM:'dumb' };
const base = [
  'project_doc_max_bytes=0', 'model="fixture-model"', 'model_provider="fixture"', 'check_for_update_on_startup=false',
  '[analytics]', 'enabled=false', '[model_providers.fixture]', 'name="Local fixture"',
  'base_url=' + json(endpoint), 'wire_api="responses"', 'requires_openai_auth=false',
  'request_max_retries=0','stream_max_retries=0',''
].join('\n');
write(join(workerHome, 'config.toml'),base);
const blocked = join(root,'offline');
const bind = {cwd,db,key,result,blocked, env:{...env, HOME:workerHome,CODEX_HOME:workerHome,XDG_CONFIG_HOME:workerHome}};
write(adapter, 'import {testConnect} from '+ json(new URL('./proof-relay.mjs',import.meta.url).href) +
  ';\nexport const connect = e => testConnect(e,' + json(bind) + ');\n');
const launch = args => spawn('codex', args, {cwd, env, stdio:['pipe','pipe','pipe']});
async function inventory() {
  const child = launch(['app-server','--stdio']);
  child.stderr.resume();
  const send = msg => child.stdin.write(json(msg) + '\n');
  const deadline = setTimeout(()=>child.kill(), 15000);
  const lines = createInterface({input:child.stdout});
  try {
    send({id:1,method:'initialize',params:{clientInfo:{name:'fixture',version:'1.0.0'}}});
    for await (const line of lines) {
      const m = JSON.parse(line);
      if (m.error) throw Error('inventory RPC ' + m.error.code);
      if (m.id === 1) {
        send({method:'initialized'});
        send({id:2,method:'hooks/list',params:{cwds:[cwd]}});
      } else if (m.id === 2) {
        const row = m.result.data[0];
        assert.equal(row.errors.length,0);
        return row.hooks;
      }
    }
    throw Error('local inventory unavailable');
  } finally {
    clearTimeout(deadline); lines.close(); child.stdin.end(); child.kill();
  }
}
const read = () => existsSync(result) ? readFileSync(result,'utf8').trim().split('\n').map(JSON.parse) : [];
async function trial(enabled, missing = false) {
  if (missing) write(blocked,'unavailable');
  const before = read().length, count = requests;
  const child = launch(['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
    '--json', enabled ? '--enable' : '--disable', 'hooks', 'OK?']);
  child.stdin.end();
  let output='', errors='';
  child.stdout.on('data', b => { output += b; });
  child.stderr.on('data', b => { errors += b; });
  const deadline = setTimeout(()=>child.kill(),25000);
  const code = await new Promise(resolve => child.on('close', resolve));
  clearTimeout(deadline);
  const logs = read().slice(before);
  console.log(json({ enabled, missing, code, providerRequests:requests-count, observations:logs }));
  if (missing) {
    assert.notEqual(code,null);
    assert.equal(requests-count,0);
    assert.equal(logs.filter(x=>x.event==='UserPromptSubmit').length,1);
    assert.equal(logs.filter(x=>x.mode).length,0);
    return;
  }
  assert.equal(code, 0, 'Codex fixture exit ' + code + ' (timeout=' + (code===null) +
    ', configError=' + /configuration|config.toml/i.test(errors) + ')');
  assert.ok(output.includes('Local fixture finished.'), 'missing synthetic provider answer');
  assert.equal(requests-count,enabled ? 7 : 1);
  if (!enabled) { assert.equal(logs.length,0); return; }
  assert.deepEqual(logs.filter(x=>x.event).map(x=>x.event), ['UserPromptSubmit','Stop']);
  assert.deepEqual(logs.filter(x=>x.mode), [{mode:'local-threads/mock-mcp',counts:[1,2,3,4,5,6,5,4,3,2,1,0],phase:'closed',
    threads:6,started:6,completed:6,begin:1,reports:12,messages:6,close:1}]);
}
try {
  console.log(execFileSync('codex',['--version'],{cwd, env, encoding:'utf8'}).trim());
  write(cfg,base);
  const hooks = await inventory();
  assert.equal(hooks.length,Object.keys(expected.hooks).length);
  const manifest = [];
  for (const h of hooks) {
    const name = h.eventName[0].toUpperCase() + h.eventName.slice(1);
    const local = expected.hooks[name]?.[0]?.hooks?.[0];
    // Trust ONLY the generated commands in this fresh temporary test profile.
    assert.ok(h.source === 'user' && h.sourcePath === path && h.handlerType === 'command' &&
      h.trustStatus === 'untrusted' && h.enabled && h.command === local?.command &&
      h.timeoutSec === local.timeout && !h.matcher && !h.async && !h.isManaged &&
      /^sha256:[a-f0-9]{64}$/.test(h.currentHash), 'unexpected hook metadata');
    manifest.push('[hooks.state.' + json(h.key) + ']\ntrusted_hash=' + json(h.currentHash));
  }
  write(cfg,base + manifest.join('\n') + '\n');
  const checked = await inventory();
  assert.ok(checked.length===hooks.length && checked.every(h=>h.trustStatus==='trusted' &&
    hooks.some(a=>a.key===h.key && a.currentHash===h.currentHash)), 'fixture trust not effective');
  console.log(json({registered:checked.map(h=>h.eventName),trusted:checked.length}));
  await trial(true);
  await trial(false);
  await trial(true,true);
} finally {
  server.closeAllConnections(); server.close();
  rmSync(root, {recursive:true, force:true});
}
