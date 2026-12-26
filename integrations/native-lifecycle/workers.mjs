import { check, digest, Fault } from './store.mjs';
import { mcp } from './native.mjs';

// Pass an initialized, private app-server connection with the exact thread and
// registered MCP server. Never reuse a worker connection for coordinator grants.
export function appServerMcp({ rpc, threadId, environmentId, ...binding }) {
  check(typeof rpc === 'function' && typeof threadId === 'string' && threadId.length, 'MCP_SCOPE');
  return mcp({ ...binding, callTool: ({name, arguments: args}, {signal}) =>
    rpc('mcpServer/tool/call', {server: binding.server, threadId, tool: name,
      ...(environmentId ? {environmentId} : {}), arguments: args}, signal) });
}

// One isolated owner/project/run per instance. This transport does not inherit a
// parent conversation. Issue six distinct, pre-approved task labels in new threads.
// The host must authorize this read-only worker profile and any connector access.
export function codexWorkers({ rpc, subscribe, permit, cwd, remember, recover }) {
  const workers = new Map(), byId = new Map(), proofs = new Set(), queue = [];
  let pending, stopped = false, scope;
  function publish(worker, kind, label, hasOutput = false) {
    const a = worker.a;
    const e = { project: scope.project, session: scope.session, provider: scope.provider,
      turn: scope.turn, run_ref: a.run_ref, slot: a.slot, assignment_revision: a.assignment_revision,
      handle: worker.handle, kind: 'report', state: kind, label, id: kind + '-' + worker.turn,
      ...(hasOutput ? { via: 'relayed', result: 'output' } : {}) };
    if (kind !== 'running') worker.terminal = e;
    proofs.add(digest(e));
    queue.push(e);
    pending?.(); pending = null;
  }
  function consume(w, v) {
    if (v.id !== w.turn || w.terminal) return;
    if (v.type === 'turn/started' && v.status === 'inProgress' && !w.started) {
      w.started = true;
      publish(w,'running','start');
    } else if (v.type === 'item/completed' && v.agentMessage) w.output = true;
    else if (v.type === 'turn/completed') {
      const states = {completed:'done', failed:'failed', interrupted:'cancelled'};
      if (!Object.hasOwn(states, v.status)) return;
      const state = states[v.status];
      publish(w,state,state,state === 'done' && (w.output || v.agentMessage));
    }
  }
  const unsubscribe = subscribe(({ method, params }) => {
    if (method === 'connection/closed') { stopped = true; pending?.(); return; }
    if (!['turn/started','turn/completed','item/completed'].includes(method)) return;
    const w = workers.get(params?.threadId);
    if (!w || stopped) return;
    // Retain only identifiers, state and presence of an observed agent message.
    const v = { type:method, id:params.turn?.id ?? params.turnId, status:params.turn?.status,
      agentMessage:params.item?.type === 'agentMessage' ||
        params.turn?.items?.some(i => i.type === 'agentMessage') === true };
    if (!w.turn) { if (w.early.length < 32) w.early.push(v); }
    else consume(w, v);
  });
  const host = {
    async permit(ctx, plan, signal) {
      if (scope) check(digest(ctx) === digest(scope), 'SCOPE');
      scope = ctx;
      return permit(ctx, plan, signal);
    },
    async dispatch(ctx, a, signal) {
      check(!stopped && scope && digest(ctx) === digest(scope) && workers.size < 6 && !byId.has(a.dispatch_id), 'SCOPE');
      const requested = a.requested;
      const opened = await rpc('thread/start', { cwd, ephemeral:true, sandbox:'read-only',
        approvalPolicy:'never', ...(requested.model !== 'Unknown' ? {model:requested.model} : {}) }, signal);
      const handle = opened.thread?.id;
      check(!stopped && handle && !workers.has(handle) && opened.cwd === cwd && opened.sandbox?.type === 'readOnly' &&
        Object.hasOwn(opened.sandbox, 'networkAccess') && opened.sandbox.networkAccess === false,
        'WORKER_SCOPE');
      const w = { handle, a, early:[] };
      workers.set(handle,w);
      const response = await rpc('turn/start', { threadId:handle, input:[{type:'text',text:a.task}],
        ...(requested.effort !== 'Unknown' ? {effort:requested.effort} : {}) }, signal);
      check(response.turn?.id, 'TURN_UNKNOWN');
      w.turn = response.turn.id;
      const receipt = { handle, run_ref:a.run_ref, slot:a.slot, dispatch_id:a.dispatch_id,
        accepted:true, admitted:{model:opened.model, effort:opened.reasoningEffort} };
      byId.set(a.dispatch_id,receipt);
      for (const v of w.early) consume(w, v);
      w.early = [];
      if (remember) await remember(ctx, { ...receipt, turnId:w.turn }, signal);
      return receipt;
    },
    async lookup(ctx, a, signal) {
      return byId.get(a.dispatch_id) ?? (recover && await recover(ctx, a, signal));
    },
    async verify(ctx, event) {
      return {verified:proofs.has(digest(event)),source:'master_observed', via:'relayed'};
    },
    async cancel(ctx, a, signal) {
      const w = workers.get(a.handle);
      check(w?.a.run_ref === a.run_ref && w.a.slot === a.slot && w.turn, 'SCOPE');
      if (!w.terminal) await rpc('turn/interrupt', {threadId:w.handle, turnId:w.turn}, signal);
      return w.terminal;
    },
    async cancelStatus(ctx, a) { return workers.get(a.handle)?.terminal; }
  };
  async function* events() {
    while (!stopped) {
      if (queue.length) yield queue.shift();
      else await new Promise(resolve => { pending = resolve; });
    }
  }
  return Object.freeze({host, events, dispose() {stopped = true; unsubscribe(); pending?.();}});
}

// JSONL adapter for an already launched, dedicated local app-server. Agent approval
// requests and unsupported RPCs are never auto-approved. Keep stdout/stderr private.
export async function stdioClient(child) {
  const { createInterface } = await import('node:readline');
  const lines = createInterface({input:child.stdout});
  const pending = new Map(), listeners = new Set();
  let sequence = 0, ended = false;
  const write = obj => child.stdin.write(JSON.stringify(obj) + '\n');
  function dispose() {
    if (ended) return;
    ended = true;
    for (const entry of pending.values()) entry.reject(new Fault('CONNECTION_LOST'));
    pending.clear();
    for (const listener of listeners) {
      try { listener({method:'connection/closed'}); } catch { /* do not expose errors */ }
    }
    listeners.clear();
    lines.close(); child.stdin.end();
    child.kill();
  }
  child.on('error',dispose); child.on('close',dispose); child.stdin.on('error',dispose);
  lines.on('line', line => {
    try {
      const m = JSON.parse(line);
      if (m.method && m.id !== undefined) {
        write({id:m.id,error:{code:-32601,message:'No approval handler'}});
      } else if (m.method) {
        for (const listener of listeners) listener(m);
      } else {
        const entry = pending.get(m.id);
        if (!entry) return;
        pending.delete(m.id);
        if (m.error) entry.reject(new Fault('RPC_ERROR'));
        else entry.resolve(m.result);
      }
    } catch { dispose(); }
  });
  async function rpc(method, params, signal) {
    check(!signal?.aborted && !ended, 'CONNECTION_LOST');
    const id = ++sequence;
    let abort;
    try {
      return await new Promise((resolve, reject) => {
        abort = () => reject(new Fault('RPC_ABORTED'));
        signal?.addEventListener('abort', abort, {once:true});
        pending.set(id,{resolve,reject});
        write({id,method,params});
      });
    } finally { signal?.removeEventListener('abort', abort); pending.delete(id); }
  }
  try {
    await rpc('initialize',{clientInfo:{name:'native_lifecycle',version:'1.0.0'}},AbortSignal.timeout(5000));
    write({method:'initialized'});
  } catch (e) { dispose(); throw e; }
  return {rpc, subscribe(fn) {listeners.add(fn); return () => listeners.delete(fn);}, dispose};
}
