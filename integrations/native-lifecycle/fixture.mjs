import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { mcp, tools } from './native.mjs';
import { digest } from './store.mjs';

// Entirely in-memory fake. No production import reaches this file.
export function fixture(dir, overrides = {}) {
  const plan = { title: 'Synthetic validation', tasks: Array.from({length: 6}, (_, i) => 'Check ' + (i + 1)),
    requested: { model: 'test-request', effort: 'max' },
    models: ['test-request','test-admission','test-observed'],
    labels: { start: 'Check started', hold: 'Waiting for input', ok: 'Check complete',
      crash: 'Worker stopped unexpectedly', cancel: 'Cancellation confirmed', note: 'Scope reviewed',
      answer: 'Validation passed', help: 'Please review the edge case', next: 'Review the edge case' } };
  const owner = 'fixture-owner', project = 'fixture-project', server = 'mock-only';
  const calls = [], dispatched = [], cancelled = [], receipts = new Map(), proofs = new Map();
  const state = { events: [], messages: [], state: 'open' };
  const controls = { capacity: 6, allowed: true, available: true, native: true, revision: 1 };
  let begin;
  function seal(event, source = 'master_observed') {
    proofs.set(digest(event), { verified: true, source, via: event.via, received: event.reply_to });
    return event;
  }
  function event(slot, changes = {}, source) {
    return seal({ project, provider: options.provider, session: options.session, turn: options.turn,
      id: randomUUID(), run_ref: begin.run_ref, slot,
      ...(slot ? { handle: 'worker-' + slot, assignment_revision: controls.revision } : {}),
      kind: 'report', state: 'running', label: 'start', ...changes }, source);
  }
  function done(i) {
    return event(i, { state: 'done', label: 'ok', via: 'relayed', result: 'answer' });
  }
  const host = {
    async permit(ctx) {
      return { owner, project, server, origin: ctx.origin, allowed: controls.allowed,
        native: controls.native, capacity: controls.capacity };
    },
    async dispatch(ctx, a) {
      dispatched.push(a.slot);
      if (controls.drop === a.slot) throw Error('unavailable');
      const receipt = { accepted: true, run_ref: a.run_ref, dispatch_id: a.dispatch_id,
        slot: a.slot, handle: 'worker-' + a.slot, admitted: {model: 'test-admission', effort: 'high'} };
      receipts.set(a.dispatch_id, receipt);
      if (controls.lostDispatch === a.slot) throw Error('connection');
      return receipt;
    },
    async lookup(ctx, a) { return receipts.get(a.dispatch_id); },
    async verify(ctx, e) { return proofs.get(digest(e)); },
    async cancel(ctx, a) {
      cancelled.push(a.slot);
      if (controls.cancelLost !== a.slot) return event(a.slot, {state: 'cancelled', label: 'cancel'});
    }
  };
  const ensure = ok => { if (!ok) throw Error('mock rejected malformed call'); };
  async function callTool({ name, arguments: a }, { signal }) {
    const op = Object.keys(tools).find(k => tools[k] === name);
    const { grant, master_grant, ...plain } = a;
    calls.push({ op, ...structuredClone(plain), at: performance.now() });
    if (!controls.available) throw Error('offline');
    await controls.before?.(op, plain, signal);
    let out = { ok: true, verified: true, run_id: a.run_id };
    if (op === 'begin') {
      ensure(!begin && a.tasks.length === 6 && !grant && !master_grant);
      state.run_id = randomUUID();
      begin = { ...out, run_id: state.run_id, run_ref: a.run_ref, master_grant: randomUUID(),
        slots: a.tasks.map((_, i) => ({slot:i + 1, assignment_revision: controls.revision, grant: randomUUID()})) };
      out = structuredClone(begin);
    } else {
      ensure(begin && begin.run_id === a.run_id);
      if (op === 'status') {
        ensure(!grant && !master_grant);
        out = { ...out, ...structuredClone(state) };
      } else {
        ensure(state.state === 'open');
        if (op === 'close' || a.slot === 0) ensure(master_grant === begin.master_grant && !grant);
        else ensure(!master_grant && grant === begin.slots[a.slot - 1].grant &&
          a.assignment_revision === begin.slots[a.slot - 1].assignment_revision);
        const prev = state.events.filter(e => e.slot === a.slot);
        ensure(!['done','cancelled','failed'].includes(prev.at(-1)?.state));
        if (op === 'report') {
          ensure(a.seq === prev.length + 1 && a.seq <= 12 && a.report.summary.length <= 180);
          state.events.push(plain);
        } else if (op === 'exchange') {
          ensure(!state.messages.some(m => m.message_id === a.message_id));
          state.messages.push(plain);
          out.message_id = a.message_id;
          if (a.action === 'assign') out.reassigned = false;
        } else if (op === 'close') {
          ensure(new Set(state.events.filter(e => ['done','failed','cancelled'].includes(e.state))
            .map(e => e.slot)).size === 6);
          state.state = a.state;
        } else ensure(false);
      }
    }
    await controls.after?.(op, out, signal);
    return { structuredContent: out, isError: false };
  }
  const transport = mcp({owner, project, server, names: Object.values(tools),
    callTool, decode: (op, response) => response.structuredContent});
  const options = { owner, project, server, provider: 'synthetic', session: 'session-A', turn: 'turn-A',
    origin: 'task', plan, host, transport, dir, key: randomBytes(32), timeout: 500, ...overrides };
  return { options, calls, dispatched, cancelled, state, controls, event, done, host, seal,
    receipt: () => structuredClone(begin) };
}
