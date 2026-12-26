import { fileURLToPath, pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import { realpathSync, lstatSync } from 'node:fs';
import { lifecycle } from './lifecycle.mjs';
import { check } from './store.mjs';

const events = ['UserPromptSubmit', 'SubagentStart', 'SubagentStop', 'PreModelRequest', 'Stop', 'Interrupt'];
const entry = fileURLToPath(import.meta.url);
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
export function configuration(adapter) {
  check(isAbsolute(adapter) && !/[\r\n]/.test(adapter), 'ADAPTER_PATH');
  const command = [process.execPath, '--disable-warning=ExperimentalWarning', entry, adapter].map(quote).join(' ');
  return { hooks: Object.fromEntries(events.map(event => [event, [{ hooks: [
    { type: 'command', command, timeout: event === 'Interrupt' ? 3 : 15 }
  ] }]])) };
}

// Drop prompts, user text, transcript paths, tool arguments, assistant output and errors.
export async function hook(raw, connect) {
  const name = raw.hook_event_name;
  check(events.includes(name), 'HOOK_EVENT');
  if (name === 'PreModelRequest' && !raw.agent_id) return {};
  check(typeof raw.cwd === 'string' && typeof raw.session_id === 'string' &&
    typeof raw.turn_id === 'string', 'HOOK_SCOPE');
  const agent = ['PreModelRequest', 'SubagentStart', 'SubagentStop'].includes(name);
  if (agent) check(typeof raw.agent_id === 'string', 'HOOK_AGENT');
  const envelope = Object.freeze({ name, cwd: realpathSync(raw.cwd),
    session_id: raw.session_id, turn_id: raw.turn_id,
    ...(agent ? { agent_id: raw.agent_id, model: raw.model } : {}) });
  const bridge = await connect(envelope);
  check(bridge?.root === envelope.cwd && bridge.options.session === envelope.session_id &&
    bridge.options.turn === envelope.turn_id, 'HOOK_BINDING');
  const run = lifecycle(bridge.options);
  if (name === 'UserPromptSubmit') {
    check(!raw.agent_id && await bridge.arm() === true, 'FEED_UNAVAILABLE');
    let started = false;
    try {
      const receipt = await run.start();
      started = true;
      check(await bridge.ready(receipt) === true, 'FEED_UNAVAILABLE');
    } catch (e) {
      if (started || e.code === 'DISPATCH_UNKNOWN') await run.cancel();
      throw e;
    }
  } else if (name === 'Interrupt') await run.cancel();
  else if (agent) {
    // Stop is an opportunity for another hook to continue. Only a separately
    // authenticated host observation can establish identity or completion.
    const observed = await bridge.correlate(envelope);
    if (observed) await run.observe(observed);
  } else {
    const state = await run.status();
    if (!['closed','cancelled'].includes(state.phase))
      return { systemMessage: 'DCR has no confirmed closure yet. Check the owner relay.' };
  }
  return {};
}

async function main() {
  let name;
  try {
    const adapter = process.argv[2];
    if (adapter === '--config') return configuration(process.argv[3]);
    let data = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      data += chunk;
      check(data.length <= 2_000_000, 'SIZE');
    }
    const raw = JSON.parse(data);
    name = raw.hook_event_name;
    check(isAbsolute(adapter) && realpathSync(adapter) === adapter, 'ADAPTER_PATH');
    const s = lstatSync(adapter);
    check(s.isFile() && s.uid === process.getuid() && !(s.mode & 0o022), 'ADAPTER_MODE');
    const { connect } = await import(pathToFileURL(adapter).href);
    return await hook(raw, connect);
  } catch {
    const reason = 'Native orchestration is unverified. Check the owner relay before continuing.';
    return name === 'UserPromptSubmit' || !name ? { decision: 'block', reason } : { systemMessage: reason };
  }
}
if (process.argv[1] && resolve(process.argv[1]) === entry) {
  process.stdout.write(JSON.stringify(await main()) + '\n');
}
