// For proof.mjs ONLY. Bind real local Codex thread events to a synthetic owner and MCP transport.
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { fixture } from './fixture.mjs';
import { lifecycle } from './lifecycle.mjs';
import { codexWorkers, stdioClient } from './workers.mjs';

export async function testConnect(e, {cwd, db, key, result, blocked, env}) {
  if (e.cwd !== cwd || !env.OPENAI_BASE_URL.startsWith('http://127.0.0.1:')) throw Error('fixture');
  const f = fixture(db, {session:e.session_id, turn:e.turn_id, origin:'quick', timeout:5000, key:readFileSync(key)});
  f.options.plan.requested = {};
  f.options.plan.models.push('fixture-model');
  Object.assign(f.options.plan.labels, {
    done:'Worker turn completed', failed:'Worker turn failed', cancelled:'Worker interrupted',
    output:'A response was received'
  });
  const log = x => appendFileSync(result,JSON.stringify(x)+'\n',{mode:0o600});
  log({event:e.name});
  let client, workers, started = 0, completed = 0;
  const times = new Map(), lag = [];
  if (e.name === 'UserPromptSubmit' && !existsSync(blocked)) {
    const child = spawn('codex',['app-server','--stdio'],{cwd,env,stdio:['pipe','pipe','ignore']});
    client = await stdioClient(child);
    client.subscribe(({method,params})=>{
      if (method === 'turn/started' || method === 'turn/completed')
        times.set(params.threadId + method, performance.now());
      if (method === 'turn/started') started++;
      if (method === 'turn/completed') completed++;
    });
    workers = codexWorkers({...client, cwd, permit:f.host.permit});
    f.options.host = workers.host;
    setTimeout(()=>{ workers.dispose(); client.dispose(); },11000).unref();
  }
  return {root:cwd, options:f.options, arm:async()=>!!workers, correlate:async()=>null,
    async ready(start) {
      try {
        const run = lifecycle(f.options);
        const counts = [];
        let r = start;
        for await (const event of workers.events()) {
          r = await run.observe(event);
          counts.push(r.active);
          const method = event.state === 'running' ? 'turn/started' : 'turn/completed';
          lag.push(performance.now() - times.get(event.handle + method));
          if (r.phase === 'closed') break;
        }
        lag.sort((a,b)=>a-b);
        log({latency:'local observation to mock acknowledgement',n:lag.length,
          median_ms:Math.round((lag[5]+lag[6])/2), max_ms:Math.round(lag.at(-1))});
        log({mode:'local-threads/mock-mcp',counts,phase:r.phase,
          threads:new Set(r.slots.map(s=>s.worker_ref)).size,started,completed,
          begin:f.calls.filter(x=>x.op==='begin').length, reports:f.state.events.length,
          messages:f.state.messages.length,close:f.calls.filter(x=>x.op==='close').length});
        return r.phase === 'closed';
      } finally { workers.dispose(); client.dispose(); }
    }};
}
