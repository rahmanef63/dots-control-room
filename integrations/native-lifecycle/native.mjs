import { Fault, check } from './store.mjs';
import { setTimeout as pause } from 'node:timers/promises';

export const tools = Object.freeze({
  begin: 'agent_run_begin_native', report: 'agent_run_report', exchange: 'agent_run_exchange',
  close: 'agent_run_close_native', status: 'agent_run_status'
});

// Only the authenticated response adapter may assert definite non-commit.
// Never infer this from an arbitrary error message, MCP isError or a timeout.
export class Rejected extends Error {
  constructor(status, retryMs = null) {
    super('REJECTED'); this.status = status; this.retryMs = retryMs;
  }
}

// callTool is bound to ONE already authenticated owner/server. Do not log frames.
// Response envelopes vary by deployment, so the host must provide a verified decoder.
export function mcp({ owner, project, server, names, callTool, decode }) {
  check(typeof callTool === 'function' && typeof decode === 'function' &&
    Array.isArray(names) && Object.values(tools).every(n => names.includes(n)), 'MCP_UNAVAILABLE');
  return Object.freeze({ owner, project, server,
    async send(op, args, signal) {
      check(Object.hasOwn(tools, op), 'MCP_UNAVAILABLE');
      const response = await callTool({ name: tools[op], arguments: structuredClone(args) }, { signal });
      // Even an error envelope needs affirmative non-commit evidence before retry.
      const parsed = decode(op, response, structuredClone(args));
      check(!response?.isError && parsed?.verified === true, 'NO_RECEIPT');
      return parsed;
    }
  });
}

export async function timed(invoke, ms) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => invoke(controller.signal)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Fault('TIMEOUT'));
          controller.abort();
        }, ms);
      })
    ]);
  } finally { clearTimeout(timer); }
}

export async function request(transport, op, args, timeout, delay = pause) {
  for (let n = 0; ; n++) {
    try {
      return await timed(signal => transport.send(op, structuredClone(args), signal), timeout);
    } catch (e) {
      if (!(e instanceof Rejected)) throw new Fault('OUTCOME_UNKNOWN');
      if (e.status === 409) throw new Fault('CONFLICT');
      if (e.status !== 429) throw new Fault('REJECTED');
      if (n >= 2 || !Number.isSafeInteger(e.retryMs) || e.retryMs < 0 || e.retryMs > 1000) {
        const fault = new Fault('RATE_LIMIT');
        fault.retryAt = Date.now() + (Number.isSafeInteger(e.retryMs) && e.retryMs > 0 ? e.retryMs : 1000);
        throw fault;
      }
      await delay(Math.max(e.retryMs, 50 * (2 ** n)));
    }
  }
}
