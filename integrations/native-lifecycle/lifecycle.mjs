import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { journal, digest, Fault, check, sanitized } from './store.mjs';
import { request, timed } from './native.mjs';

const terminal = state => ['done', 'failed', 'cancelled'].includes(state);
const token = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$/.test(x);
const uuid = x => typeof x === 'string' &&
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(x);
const safe = x => typeof x === 'string' && x.length > 0 && x.length <= 80 && x.trim() === x &&
  !/[\p{C}<>@]|:\/\/|(?:bearer|secret|token|password|grant|api[ -]?key)\b|[a-z0-9_-]{36,}/iu.test(x);
const numbered = i => Number.isInteger(i) && i >= 0 && i <= 6;
const efforts = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'];
const opaque = (...a) => digest(a).slice(0, 32);
const defaults = () => ({ model: 'Unknown', effort: 'Unknown' });
const sourceValues = ['master_observed', 'agent_direct'];

// This API is called by a trusted owner-bound relay, never by a public POST route.
// The host authenticates evidence, decides policy, and resolves worker handles.
export function lifecycle(options) {
  const { host, transport, owner, project, session, turn, server, provider, origin,
    dir, key, timeout = 3000, delay } = options;
  const plan = structuredClone(options.plan);
  check([owner, project, session, turn, server, provider].every(token), 'SCOPE');
  check(['task', 'quick', 'automation', 'system'].includes(origin), 'ORIGIN');
  check(Number.isInteger(timeout) && timeout > 0 && timeout <= 30000, 'TIMEOUT_SETUP');
  check(plan && safe(plan.title) && Array.isArray(plan.tasks) && plan.tasks.length === 6 &&
    plan.tasks.every(safe) && new Set(plan.tasks).size === 6 && plan.labels &&
    Object.values(plan.labels).every(safe) && Array.isArray(plan.models) &&
    plan.models.every(x => safe(x) && /^[a-zA-Z0-9][-a-zA-Z0-9_.]{0,47}$/.test(x)), 'PLAN');
  const metadata = x => ({
    model: plan.models.includes(x?.model) ? x.model : 'Unknown',
    effort: efforts.includes(x?.effort) ? x.effort : 'Unknown'
  });
  const context = Object.freeze({ owner, project, session, turn, server, provider, origin });
  const scope = digest([owner, server, provider, project, session, turn]);
  const lock = journal(dir, key, scope);
  const signature = digest([origin, plan]);
  const io = (op, args) => request(transport, op, args, timeout, delay);
  const call = (method, arg) => timed(s => host[method](context, structuredClone(arg), s), timeout);
  const label = k => {
    check(typeof k === 'string' && Object.hasOwn(plan.labels, k), 'UNKNOWN_LABEL');
    return plan.labels[k];
  };
  const view = r => structuredClone({
    project_id: opaque(owner, server, project),
    session_id: opaque(owner, server, project, provider, session),
    run_ref: r.ref, run_id: r.id ?? null, origin, phase: r.phase,
    pending: r.work?.queue[0]?.op ?? null,
    retry_at_ms: r.retryAt ?? r.work?.queue[0]?.retryAt ?? null,
    active: r.slots.filter(s => ['running', 'blocked'].includes(s.state)).length,
    dispatched: r.slots.filter(s => s.handle).length,
    requested: metadata(plan.requested),
    slots: r.slots.map(s => ({
      slot: s.slot, assignment_revision: s.rev, seq: s.seq, state: s.state,
      admitted: s.admitted, observed: s.observed, source: s.source,
      worker_ref: s.handle ? opaque(scope, s.handle) : null, suppressed: s.suppressed
    }))
  });

  async function authorize() {
    check(transport && typeof transport.send === 'function' && transport.owner === owner &&
      transport.project === project && transport.server === server, 'MCP_SCOPE');
    check(['permit', 'dispatch', 'lookup', 'verify', 'cancel'].every(k =>
      typeof host?.[k] === 'function'), 'HOST_UNAVAILABLE');
    const p = await call('permit', { signature, tasks: plan.tasks });
    check(p?.owner === owner && p.project === project && p.server === server &&
      p.allowed === true && p.native === true && p.origin === origin, 'NOT_AUTHORIZED');
    return p;
  }

  function install(r, response, save) {
    const slots = response?.slots;
    check(response?.verified === true && token(response.run_id) && response.run_ref === r.ref &&
      Array.isArray(slots) && slots.length === 6 && typeof response.master_grant === 'string' &&
      response.master_grant.length > 0 && new Set([response.master_grant, ...slots.map(s => s.grant)]).size === 7,
      'INCOMPLETE_BEGIN');
    const normalized = r.slots.map(s => {
      const match = slots.find(x => x.slot === s.slot);
      check(match && [1, 2].includes(match.assignment_revision) &&
        typeof match.grant === 'string' && match.grant.length > 0, 'INCOMPLETE_BEGIN');
      return { ...s, grant: match.grant, rev: match.assignment_revision };
    });
    r.id = response.run_id;
    r.master = response.master_grant;
    r.slots = normalized;
    r.phase = 'dispatching';
    save(r);
  }

  async function begin(r, save) {
    if (r.id) return;
    if (r.phase === 'begin_unknown') {
      // status needs a server run_id. A missing first receipt cannot safely be regenerated.
      check(typeof host.recoverBegin === 'function', 'BEGIN_UNKNOWN');
      const saved = await call('recoverBegin', { run_ref: r.ref });
      check(saved?.run_ref === r.ref && saved.verified === true, 'BEGIN_UNKNOWN');
      check(token(saved.run_id), 'BEGIN_UNKNOWN');
      const status = await io('status', { run_id: saved.run_id });
      check(status.verified && status.run_id === saved.run_id && status.state === 'open', 'BEGIN_UNKNOWN');
      return install(r, saved, save);
    }
    check(r.phase === 'new', 'BEGIN_BLOCKED');
    check(!(r.retryAt > Date.now()), 'RATE_LIMIT');
    delete r.retryAt;
    r.phase = 'begin_unknown';
    save(r);
    try {
      const response = await io('begin', { run_ref: r.ref, title: plan.title, tasks: plan.tasks });
      install(r, response, save);
    } catch (err) {
      if (err.code === 'RATE_LIMIT' || err.code === 'REJECTED') {
        if (err.retryAt) r.retryAt = err.retryAt;
        r.phase = err.code === 'RATE_LIMIT' ? 'new' : 'begin_rejected';
        save(r);
        throw err;
      }
      throw new Fault('BEGIN_UNKNOWN');
    }
  }

  function register(r, slot, receipt) {
    check(receipt?.accepted === true && receipt.dispatch_id === slot.dispatch_id &&
      receipt.run_ref === r.ref && receipt.slot === slot.slot && token(receipt.handle) &&
      !r.slots.some(x => x !== slot && x.handle === receipt.handle), 'DISPATCH_UNKNOWN');
    slot.handle = receipt.handle;
    slot.admitted = metadata(receipt.admitted);
    // An acceptance is not a running report.
    slot.state = 'accepted';
  }

  async function dispatch(r, save, p) {
    const missing = r.slots.filter(s => !s.handle);
    const newSlots = missing.filter(s => !s.attempted);
    if (newSlots.length) check(p.capacity >= newSlots.length, 'CAPACITY');
    const calls = missing.map(s => {
      const method = s.attempted ? 'lookup' : 'dispatch';
      s.attempted = true;
      return { s, method, args: { run_ref: r.ref, slot: s.slot, assignment_revision: s.rev,
        dispatch_id: s.dispatch_id, task: plan.tasks[s.slot - 1], requested: metadata(plan.requested) } };
    });
    save(r);
    const outcomes = await Promise.allSettled(calls.map(async ({s, method, args}) => {
      register(r, s, await call(method, args));
      save(r);
    }));
    if (outcomes.some(x => x.status === 'rejected')) {
      r.phase = 'dispatch_unknown'; save(r);
      throw new Fault('DISPATCH_UNKNOWN');
    }
    r.phase = 'open'; save(r);
  }

  const auth = (r, slot) => slot === 0 ? { master_grant: r.master } :
    { grant: r.slots[slot - 1].grant, assignment_revision: r.slots[slot - 1].rev };

  async function confirmed(r, item) {
    const a = item.args;
    let status;
    try { status = await io('status', { run_id: r.id }); } catch { return false; }
    if (status?.verified !== true || status.run_id !== r.id) return false;
    if (item.op === 'close') return status.state === a.state;
    const rows = item.op === 'exchange' ? status.messages : status.events;
    const required = Object.entries(a).filter(([k]) => k !== 'run_id');
    const rev = a.slot === 0 ? undefined : r.slots[a.slot - 1].rev;
    return Array.isArray(rows) && rows.some(row => row.assignment_revision === rev &&
      required.every(([k, v]) => isDeepStrictEqual(row[k], v)));
  }

  async function drain(r, save) {
    const w = r.work;
    if (!w) return;
    while (w.queue.length) {
      const item = w.queue[0];
      check(!item.rejected, 'REJECTED');
      check(!(item.retryAt > Date.now()), 'RATE_LIMIT');
      delete item.retryAt;
      if (item.sent) {
        check(await confirmed(r, item), 'RECONCILE_REQUIRED');
      } else {
        const payload = { ...item.args, ...auth(r, item.op === 'close' ? 0 : item.args.slot) };
        item.sent = true; save(r);
        try {
          const ack = await io(item.op, payload);
          check(ack?.verified === true && ack.run_id === r.id && ack.ok === true, 'NO_RECEIPT');
          if (item.op === 'exchange') {
            check(ack.message_id === item.args.message_id, 'NO_RECEIPT');
            if (item.args.action === 'assign') {
              // The ordinary driver never applies a different assignment on inference.
              item.assignmentVerified = ack.reassigned === false;
            }
          }
        } catch (err) {
          if (err.code === 'REJECTED' || err.code === 'RATE_LIMIT') {
            if (err.retryAt) item.retryAt = err.retryAt;
            item.rejected = err.code === 'REJECTED';
            item.sent = false;
            save(r);
            throw err;
          }
          check(await confirmed(r, item), 'RECONCILE_REQUIRED');
        }
      }
      if (item.args.action === 'assign' && !item.assignmentVerified) r.rotation = true;
      w.queue.shift();
      save(r);
    }
    if (w.key) r.seen[w.key] = w.fingerprint;
    if (w.patch) Object.assign(r.slots[w.patch.slot - 1], w.patch);
    if (w.close) {
      r.phase = w.close;
      delete r.master;
      for (const slot of r.slots) delete slot.grant;
    }
    delete r.work;
    if (r.rotation) r.phase = 'reassignment_pending';
    save(r);
    check(!r.rotation, 'REASSIGNMENT_PENDING');
  }

  async function close(r, save) {
    if (['closed','cancelled'].includes(r.phase) || !r.slots.every(s => terminal(s.state))) return;
    const state = r.stopping ? 'cancelled' : 'closed';
    r.work = { close: state, queue: [{ op: 'close', args: { run_id: r.id, state } }] };
    await drain(r, save);
  }

  function exchange(r, e, action, textKey) {
    const reply = ['ack', 'assign', 'decline'].includes(action);
    check(['message', 'result', 'help', 'ack', 'assign', 'decline'].includes(action), 'EXCHANGE');
    check(['direct', 'relayed'].includes(e.via), 'PROVENANCE');
    check(!['assign', 'decline'].includes(action) || e.slot === 0, 'COORDINATOR_ONLY');
    check(!['help', 'result'].includes(action) || e.slot > 0, 'WORKER_ONLY');
    const args = { run_id: r.id, slot: e.slot, action, via: e.via,
      message_id: e.message_id ?? randomUUID() };
    check(uuid(args.message_id), 'MESSAGE_ID');
    if (reply) { check(uuid(e.reply_to), 'REPLY'); args.reply_to = e.reply_to; }
    else {
      const to = ['help', 'result'].includes(action) ? 0 : e.to;
      check(numbered(to) && to !== e.slot && (e.to === undefined || e.to === to), 'DESTINATION');
      args.to = to;
      if (to > 0) {
        const peer = r.slots[to - 1];
        check(peer.handle && !terminal(peer.state) && peer.rev === e.to_revision, 'PEER_REVISION');
        args.to_revision = peer.rev;
      }
    }
    if (action !== 'ack' && (action !== 'decline' || textKey)) args.text = label(textKey);
    return { op: 'exchange', args };
  }

  async function apply(r, save, e) {
    check(e && token(e.id) && e.run_ref === r.ref && e.project === project &&
      e.session === session && e.turn === turn && e.provider === provider && numbered(e.slot), 'EVENT_SCOPE');
    const s = r.slots[e.slot - 1];
    check(s ? (s.handle && e.handle === s.handle && e.assignment_revision === s.rev) :
      (e.kind === 'exchange' && e.handle === undefined), 'SLOT_SCOPE');
    const proof = await call('verify', e);
    check(proof?.verified === true && sourceValues.includes(proof.source) &&
      (s || proof.source === 'master_observed'), 'UNVERIFIED');
    const k = digest([e.slot, e.id]), fingerprint = digest(e);
    if (Object.hasOwn(r.seen, k)) {
      check(r.seen[k] === fingerprint, 'EVENT_CONFLICT');
      return;
    }
    check(!r.rotation && !['closed', 'cancelled'].includes(r.phase) &&
      !terminal(s?.state), 'TERMINAL_OR_REASSIGNED');
    check(Object.keys(r.seen).length < 4096 || terminal(e.state), 'EVENT_LIMIT');
    const queue = [];
    let patch;
    if (e.kind === 'exchange') {
      check(e.via === proof.via, 'PROVENANCE');
      if (['ack','assign','decline'].includes(e.action)) check(proof.received === e.reply_to, 'REPLY');
      queue.push(exchange(r, e, e.action, e.label));
    } else {
      check(e.kind === 'report' && s && (terminal(e.state) ||
        ['running', 'blocked'].includes(e.state)), 'STATE');
      const observed = { ...s.observed };
      const meta = metadata(e);
      if (e.model !== undefined) observed.model = meta.model;
      if (e.effort !== undefined) observed.effort = meta.effort;
      patch = { slot: s.slot, observed, source: proof.source };
      if (e.result !== undefined) {
        check(terminal(e.state) && e.via === proof.via, 'RESULT');
        queue.push(exchange(r, e, 'result', e.result));
      }
      const summary = label(e.label);
      if (s.seq >= 11 && !terminal(e.state)) {
        // Keep the last sequence for terminal evidence. Never claim this progress was sent.
        patch.suppressed = s.suppressed + 1;
      } else {
        check(s.seq < 12, 'SEQUENCE_EXHAUSTED');
        patch.seq = s.seq + 1;
        patch.state = e.state;
        const report = { summary: summary + ' | Model ' + observed.model + ' | Effort ' + observed.effort };
        const args = { run_id: r.id, slot: s.slot, seq: patch.seq, state: e.state, source: proof.source, report };
        if (e.step !== undefined) {
          check(['queued', 'running', 'blocked', 'done'].includes(e.step.state), 'STEP');
          report.steps = [{ label: label(e.step.label), state: e.step.state }];
        }
        queue.push({ op: 'report', args });
      }
    }
    r.work = { key: k, fingerprint, queue, patch };
    save(r);
    await drain(r, save);
    await close(r, save);
  }

  async function stop(r, save) {
    if (['closed', 'cancelled'].includes(r.phase)) return;
    check(r.id, 'BEGIN_UNKNOWN');
    r.stopping = true; save(r);
    // A cancel request or a disconnected worker is NOT a terminal observation.
    // Cancel even when a DCR write is pending. Persist each actual receipt privately.
    const tasks = r.slots.filter(s => s.handle && !terminal(s.state) && !s.stopProof);
    await Promise.allSettled(tasks.map(async s => {
      const method = s.cancel_id ? 'cancelStatus' : 'cancel';
      if (typeof host[method] !== 'function') return;
      s.cancel_id ??= randomUUID(); save(r);
      const e = await call(method, { run_ref: r.ref, slot: s.slot, handle: s.handle,
        assignment_revision: s.rev, cancel_id: s.cancel_id });
      if (e?.kind === 'report' && e.slot === s.slot && terminal(e.state)) {
        s.stopProof = e; save(r);
      }
    }));
    await drain(r, save);
    for (const s of r.slots) {
      if (s.stopProof && !terminal(s.state)) await apply(r, save, s.stopProof);
      delete s.stopProof;
    }
    save(r);
    await close(r, save);
    check(r.slots.every(s => terminal(s.state)), 'CANCELLATION_PENDING');
  }

  const operate = async (mode, e, prepare) => lock(async (r, save) => {
    const p = await authorize();
    if (!r) {
      check(mode === 'start', 'RUN_NOT_FOUND');
      check(Number.isInteger(p.capacity) && p.capacity >= 6, 'CAPACITY');
      r = { signature, phase: 'new', ref: randomUUID(), seen: {},
        slots: plan.tasks.map((_, i) => ({ slot: i + 1, state: 'reserved', seq: 0,
          dispatch_id: randomUUID(), observed: defaults(), admitted: defaults(),
          source: 'Unknown', suppressed: 0 })) };
      save(r);
    }
    check(r.signature === signature, 'PLAN_CONFLICT');
    if (mode === 'status') return view(r);
    if (mode === 'event') {
      check(e?.run_ref === r.ref && e.project === project && e.session === session &&
        e.turn === turn && e.provider === provider, 'EVENT_SCOPE');
    }
    check(!r.rotation, 'REASSIGNMENT_PENDING');
    if (mode === 'stop') {
      if (r.phase === 'dispatch_unknown') {
        try { await dispatch(r, save, p); } catch { /* stop all known handles below */ }
      }
      await stop(r, save);
      return view(r);
    }
    if (mode === 'start') {
      if (['closed','cancelled'].includes(r.phase)) return view(r);
      // Arm the trusted replay source under the same scope lock as dispatch.
      // A fresh run has a stable run_ref here, before its first server write.
      const ensureReady = prepare && await prepare(view(r));
      await begin(r, save);
      ensureReady?.();
      if (['dispatching', 'dispatch_unknown'].includes(r.phase)) await dispatch(r, save, p);
    }
    check(r.id && r.phase !== 'dispatching', 'NOT_READY');
    await drain(r, save);
    await close(r, save);
    if (mode === 'event') await apply(r, save, e);
    if (r.stopping && mode === 'start') await stop(r, save);
    return view(r);
  });

  // Host events must be replayable from a stable cursor, acknowledged only on success.
  const start = () => operate('start');
  const observe = e => operate('event', structuredClone(e));
  const cancel = () => operate('stop');
  async function run(openFeed, signal) {
    let opened = false, iterator, feed;
    let abort;
    const interrupted = new Promise(resolve => {
      abort = () => resolve({ aborted: true });
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    });
    try {
      check(!signal?.aborted, 'ABORTED');
      check(typeof openFeed === 'function', 'FEED_UNAVAILABLE');
      let result = await operate('start', null, async snapshot => {
        feed = await timed(deadline => openFeed(structuredClone(snapshot), signal
          ? AbortSignal.any([signal, deadline]) : deadline), timeout);
        check(feed?.armed === true && feed.durable === true && feed.replayable === true &&
          token(feed.cursor) && feed.signal instanceof AbortSignal &&
          feed.run_ref === snapshot.run_ref && feed.project_id === snapshot.project_id &&
          feed.session_id === snapshot.session_id && typeof feed.ack === 'function' &&
          typeof feed.release === 'function' && typeof feed.events?.[Symbol.asyncIterator] === 'function',
          'FEED_UNAVAILABLE');
        iterator = feed.events[Symbol.asyncIterator]();
        check(typeof iterator?.next === 'function', 'FEED_UNAVAILABLE');
        const ensureReady = () => {
          check(!signal?.aborted, 'ABORTED');
          check(feed.armed === true && feed.durable === true && feed.replayable === true &&
            feed.run_ref === snapshot.run_ref && feed.project_id === snapshot.project_id &&
            feed.session_id === snapshot.session_id && !feed.signal.aborted, 'FEED_UNAVAILABLE');
        };
        ensureReady();
        feed.signal.addEventListener('abort', abort, { once: true });
        return ensureReady;
      });
      opened = true;
      if (['closed','cancelled'].includes(result.phase)) return result;
      for (;;) {
        const next = await Promise.race([iterator.next(), interrupted]);
        check(!next.aborted, 'ABORTED');
        check(!next.done, 'STREAM_ENDED');
        const event = structuredClone(next.value);
        result = await observe(event);
        const ack = { run_ref: result.run_ref, slot: event.slot, event_id: event.id };
        check(await timed(deadline => feed.ack(ack, deadline), timeout) === true, 'ACK_PENDING');
        if (['closed','cancelled'].includes(result.phase)) return result;
      }
    } catch (e) {
      if (opened || e.code === 'DISPATCH_UNKNOWN') {
        try { await cancel(); } catch { throw new Fault('CLEANUP_PENDING'); }
      }
      throw sanitized(e);
    } finally {
      signal?.removeEventListener('abort', abort);
      if (feed?.signal instanceof AbortSignal) feed.signal.removeEventListener('abort', abort);
      try { Promise.resolve(iterator?.return?.()).catch(() => {}); } catch { /* best effort */ }
      if (typeof feed?.release === 'function') {
        try { await timed(deadline => feed.release(deadline), timeout); }
        catch { /* the resident supervisor must expire abandoned subscriptions */ }
      }
    }
  }
  return Object.freeze({ start, observe, cancel, run, status: () => operate('status') });
}
