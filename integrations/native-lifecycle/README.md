# Native run lifecycle for an owner-bound coordinator

This optional Node 24+ module runs outside the Worker. It adds no endpoint, deployment, account settings, provider credentials or enabled hooks to the public starter. Keep the owner adapter and its state outside the checkout. The released demo has no native mailbox or agent runtime.

## Reproduce the offline checks

From the repo root on a POSIX host, run the following commands.

```sh
node --disable-warning=ExperimentalWarning --test integrations/native-lifecycle/lifecycle.test.mjs
node --disable-warning=ExperimentalWarning integrations/native-lifecycle/proof.mjs
npm test
```

The first suite needs only Node. The second requires a local Codex CLI with App Server v2, hook inventory and hash trust. Tested on 0.172.0-alpha.2. Read the fixture before running it. It creates an empty temporary project, two isolated profiles and a loopback-only response server. Its uncredentialed clients use a custom synthetic provider. It checks the exact command, source, event, timeout, handler and current hash before trusting each generated hook in the disposable coordinator profile. No global trust changes or trust bypass flag. Project instruction reads are disabled only in the empty fixture. The separate worker profile has no coordinator hook. Temporary files are removed after the checks.

The fixture submits a short prompt to real Codex with the hook enabled. Six independent ephemeral Codex worker threads use predetermined loopback responses. The adapter consumes actual thread notifications. A barrier releases synthetic replies once six requests arrive. The MCP transport and labels are synthetic. The disabled control submits the same prompt with hooks off. A third control removes the event feed and expects zero provider requests. The blocking case can return process exit code zero. Check notifications, provider requests and readback together. Timings measure local observation through fake acknowledgement only.

## Coverage and authority

- Turn entry covers every authorized task and short prompt reaching the coordinator. The driver contains no size, topic or significance filter. It requires six distinct approved tasks, authenticated owner, project, provider, session, turn and server, six available workers and all five tools. Missing capacity fails before begin. An accepted dispatch is not a running observation.
- Run a separate host integration for other event sources. System and automation entry require an explicit matching origin and permission. Exclude linked inbox commands from ordinary native registration. Do not re-enter this coordinator from the worker profile, model retries, a status poll, a dashboard view or a self-generated event.
- Cloud orchestration does not load local files, even on a connected desktop. Personal dots do not use enterprise remote hooks. Eligible administrators can bind supported global MCP hooks, with incomplete event coverage. Local command hooks cannot install a universal cloud interceptor. A queued inbox subscription covers only its event. A skill, repository file or preference cannot execute this module by itself.
- A command handler returns an explicit blocking decision for submission failures it observes. A missing hook, interpreter failure, untrusted configuration or timeout may prevent the decision. The host must verify readiness, record missing coverage and own the dispatch boundary if strict enforcement is required. A Stop event can be continued. It never authorizes a terminal report.

## Wiring a private installation

1. Use a dedicated supported local coordinator profile. Keep its approved adapter, Node runtime and module at reviewed absolute paths writable only by their owner. Keep worker threads in a separate restricted profile with no coordinator hook, inherited chats or coordinator grants. Review the worker permissions, tools, authenticated server scope, costs and actual six-worker capacity before admission.
2. Provide an external adapter module exporting `async connect(envelope)`. Return `{root,options,arm,ready,correlate}`. Match the canonical root and the exact session and turn. The hook strips prompt, transcript, tool arguments and final message. Resolve the approved work plan through a trusted task registry keyed by that scope. Never execute untrusted text or use an arbitrary path from a prompt.
3. Arm a durable, deduplicating owner feed before dispatch. `arm()` must return true. `ready(snapshot)` confirms the subscribed consumer, which calls `observe` on authenticated observations and acknowledges the source cursor only after success. Both must be idempotent. `correlate` must return null for unbound hooks. It may map verified worker metadata to a scoped event. An uncorrelated subagent stop cannot prove completion. Keep a resident supervisor for cancellation, restarts and deadlines. Normal submit must return inside 15 seconds, Interrupt inside 3. Do not run a long swarm inside the hook. The small fixture deliberately waits synchronously to make the check reproducible.
4. Supply options below. Run `node integrations/native-lifecycle/hook.mjs --config /absolute/path/to/owner-adapter.mjs` to print the exact POSIX registration. Review and merge it once into the coordinator's `$CODEX_HOME/hooks.json` or a single trusted project layer. Never overwrite existing definitions or double-register the same command. Review the exact hashes with `/hooks` after each change. Verify hook inventory, enable and disable controls and malformed input handling in an isolated profile before any separate live authorization.
5. For a cooperative runtime owning task entry, call `lifecycle(options).run(openFeed, signal)` on every admitted task. The driver awaits `openFeed(snapshot, signal)` under the scope lock before registration and dispatch. It requires a scope-bound receipt from an already armed, durable replay source. A bare iterator is rejected. A host managing lifecycle callbacks directly must arm its own durable receiver before using the lower-level `start()`, `observe(event)`, `status()` and `cancel()`. On restart use the same scope and protected key. Never rerun an ambiguous external action to regenerate evidence.
6. For rollback, disable only these hook definitions, stop new admissions and drain confirmed work via the supervisor. Keep sealed journals for outstanding reconciliations. An independent resident supervisor must hold separately authorized provider cancellation rights, monitor revocation, stop the bound workers and retain terminal evidence. Once reporting authority is revoked the driver must stop writing, including cancellation reports. Its own cancel call may also be denied. Never reuse revoked credentials or infer a successful stop.

## Private adapter boundary

```js
import { lifecycle } from './lifecycle.mjs';
import { codexWorkers, appServerMcp } from './workers.mjs';

// Inputs come from trusted private services. No user text is passed to these bindings.
export async function runTask(scope, plan, vault, workerConnection, ownerBinding, policy, supervisor, signal) {
  const workers = codexWorkers({ ...workerConnection, cwd: policy.root, permit: policy.permit });
  try {
    const transport = appServerMcp(ownerBinding);
    const run = lifecycle({ ...scope, plan, dir: vault.dir, key: vault.key, host: workers.host, transport });
    // The supervisor must subscribe before returning a verified receipt.
    return await run.run((snapshot, deadline) =>
      supervisor.arm(snapshot, workers.events(), deadline), signal);
  } finally {
    workers.dispose();
  }
}
```

The trusted supervisor returns `{project_id, session_id, run_ref, armed:true, durable:true, replayable:true, cursor, signal, events, ack, release}`. Echo the three exact identifiers from the snapshot. The server run ID may still be null. Bind the receipt to a real durable subscription, with a nonempty opaque cursor, a live AbortSignal for subscription loss and an async iterable of verified events. Resolve only after capturing all events from the cursor is guaranteed. A disconnected or missing receipt blocks worker dispatch. Never declare the in-memory worker queue durable. The driver cannot independently attest a third-party store.

Advance the cursor only from `ack({run_ref,slot,event_id}, deadline)` after the event has been committed. Return true for a confirmed checkpoint. Make acknowledgement idempotent, including recovery of a final acknowledgement after closure. `release(deadline)` detaches the consumer without deleting replay evidence. The supervisor must handle late opens, timeouts, cancellation and abandoned subscriptions independently. The open callback must not re-enter the same locked run.

This short example assumes a supervisor owns the initialized connections, event durability, timeouts and cleanup. Persist dispatch receipts using the worker adapter's `remember` and `recover` callbacks where available. An in-memory stream alone cannot recover events lost when the provider dies. Ephemeral workers cannot be reattached after provider loss. A newly authenticated evidence source is then required. The driver leaves unconfirmed work unresolved.

| Binding | Required values |
| --- | --- |
| Scope | Opaque identifiers for owner, project, provider, server, session and turn. Origin is task, quick, system or automation. A changed origin or plan for the same scope is rejected. |
| Plan | Safe title, six unique brief task labels, reviewed labels object, allowlisted model slugs and optional requested model and effort. For the Codex adapter provide start, done, failed, cancelled and output labels. Use the last label only to state receipt of a response. No raw content, logs or reasoning. |
| Vault | Existing local directory owned by the service user with mode 0700, no symlinks. Supply a stable 32-byte Buffer from protected key storage. Keep keys out of arguments, stdout, repository files and the state directory. Protect against storage rollback and deletion. Use a single authoritative store per scope. |
| Host | Methods receive context, bounded input and AbortSignal. Permit returns authenticated owner, project, server, allowed, native, origin and capacity. Dispatch returns an accepted receipt with matching dispatch_id, run_ref, slot and real handle. Lookup uses the same ID after uncertainty. Verify returns verified, source and when relevant via and received reply reference. Cancel and optional cancelStatus return a terminal event only after confirmation. |
| Transport | Bind one established owner-specific client to its actual project and server. Provide names from tool inventory, exact threadId, environmentId when applicable, rpc and a verified synchronous reply decoder to appServerMcp. The mcp function in native.mjs also accepts an authenticated callTool. Never put grants on agent threads, in client bundles, logs or hook output. |

The stdioClient helper accepts a dedicated child process with private pipes and no external listeners. It rejects unsupported server requests. Worker admission requires a read-only sandbox and an explicit boolean `networkAccess: false` in the thread response. Missing or ambiguous policy stops the turn before task text is sent. This field describes the sandbox, not transport connectivity or permission to call connected apps. Apply stronger provider controls as appropriate. Separate coordinator and worker audiences. The adapter admits only the threads it opened. Thread configuration is admission metadata. A confirmed provider model or effort may be supplied by an authenticated event only. Unknown fields stay Unknown. Host labels and identifiers must already be non-sensitive. The small input checks are defense in depth.

## Wire contract

Only ordinary run calls are issued. All field names below are MCP argument names. The driver deliberately uses a subset of optional fields.

- `agent_run_begin_native({run_ref,title,tasks})` uses one stable UUID for the scope. The response grants reporting authority. It does not dispatch workers.
- `agent_run_report({run_id,slot,assignment_revision,grant,seq,source,state,report})` uses slots 1–6 and sequences 1–12. Source is agent_direct or master_observed. State is running, blocked, done, failed or cancelled. A report may include summary, evidence, next_step and steps. A step can include at, label, result and state queued, running, blocked or done. Optional spawn_receipt and terminal_receipt require real non-secret references. This adapter omits them. No dedicated project, session, model, effort or percent field exists in the observed input schema. Observed model and effort go into a safe summary and typed local view.
- `agent_run_exchange` requires run_id, action and speaking slot. Slot zero uses master_grant. Workers use their exact grant and assignment_revision 1 or 2. Optional fields are message_id, reply_to, text, to, to_revision and via direct or relayed. The separate linked-command credentials id, lease and receipt are never used here. Supported actions are inbox, message, result, help, ack, assign and decline. The driver sends observed exchanges only. A new message has a stable UUID. Help and results go to zero. Replies require actual receipt. Assignment reserves work without dispatch. A changed or ambiguous reassignment pauses the old mapping until the host supplies newly verified authority. No inferred slot reuse.
- `agent_run_status({run_id})` reads owner state. A normalized view must preserve exact content, revision and source before it can settle an uncertain write. Partial history or a missing message is insufficient.
- `agent_run_close_native({run_id,master_grant,state})` uses closed or cancelled only after all known slots have genuine terminal evidence. A close is never a worker cancellation request.

The following is the **internal decoder interface**. Verify it against the private deployment's actual reply envelopes before enabling the bridge. Do not fabricate a match or assume the wire responses have this shape.

```ts
type Begin = { verified:true, run_ref:string, run_id:string, master_grant:string,
  slots:Array<{slot:number, assignment_revision:1|2, grant:string}> }
type Ack = { verified:true, ok:true, run_id:string, message_id?:string, reassigned?:boolean }
type Status = { verified:true, run_id:string, state:'open'|'closed'|'cancelled',
  events?:Array<Record<string,unknown>>, messages?:Array<Record<string,unknown>> }
```

Decode only positive receipts tied to the request. Require message_id for exchange and an explicit unchanged assignment for continued operation after assign. Only throw Rejected when an authoritative outcome proves non-commit. MCP error text or transport failure alone is insufficient. Handle verified 429 with bounded retries and server delay, preserve the pending envelope on exhaustion. A definite 422 blocks the invalid operation. A 409 or timeout triggers an exact readback. A lost first response with no run_id requires a private receipt lookup by run_ref and a verified open run. Otherwise halt without a second begin.

## Observation and UI contract

Every event must carry a stable id, project, provider, session, turn, run_ref, slot, handle and assignment_revision for a worker. A coordinator exchange uses zero without a handle. The verifier binds these to the authenticated emitter. Report events supply kind report, state and a label key. Optional inputs include model, effort, one step or a genuine result label with via. Exchange events use kind exchange, action, via, applicable label, addressing and receipt fields. Deduplication uses slot and event ID plus a canonical content digest. Never forward transcripts. The local UI view uses opaque project_id, session_id, run_ref, run_id, worker_ref, assignment_revision, slot, seq, source, admitted and observed model and effort. Requested metadata is separate. No browser or database changes are included here.

The sealed state machine writes dispatch and send intent before each side effect. SQLite serializes each run across processes. A secret-backed authenticated checkpoint records receipts and remaining operations atomically. Send results before terminal reports, never after. Reserve sequence 12 for terminal evidence. Count suppressed progress and store retry deadlines. The default timeout is 3 seconds per request, plus bounded retries only for known non-commit. No real-time delivery or freshness guarantee follows from these bounds. Missing receipts, unresolved cancellations, lost events or assignment changes require the owner relay to reconcile. Never reset state to force a run green.

## References

- [Codex hooks and cloud orchestration](https://learn.chatgpt.com/docs/hooks)
- [Local access limits for cloud orchestration](https://learn.chatgpt.com/docs/enterprise/cloud-local-access)
- [Codex App Server protocol](https://learn.chatgpt.com/docs/app-server)
- [Supported dot tasks and triggers](https://learn.chatgpt.com/docs/dots/tasks-and-memory)
- [Public template trigger limits](../../docs/TRIGGERS.md)
