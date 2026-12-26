# Coordinator event order

This is an **offline contract test** for an optional native coordinator. Run it with Node 24 or later.

```sh
npm run build
node --test tests/coordinator.test.mjs
```

The [fixture](../tests/coordinator-fixture.mjs) uses the built Worker and fresh in-memory SQLite. It creates assignments and writes reports through the [existing API](API.md). The synthetic host supplies the chat link, launch confirmations, per-slot permissions, event ledger and close operation. The test adds no HTTP route and starts no agents.

## Required order

1. **Assign.** Verify the owner, project and session. Begin one run only when one to six named assignments exist. Bind the exact project, session and returned run ID. Each assigned slot begins queued.
2. **Confirm launch.** Only trusted host evidence for the assigned slot allows a running report. A reservation, notification, message or visible avatar cannot establish a launch. Keep grants and report tickets private to that run and slot.
3. **Record evidence.** Append any safe progress messages and then a result or blocker before reporting the terminal state. In this fixture, the result is a nonterminal progress report followed by a separate `done` or `blocked` report. No prompt, tool output, grant or private reasoning belongs in the timeline.
4. **Close.** Only the coordinator may close after every assignment is terminal. The fixture returns `409` for new messages after a result, updates after a terminal report, early closure or new events after closure. An identical replay with the same authorized event ID and payload returns the original revision without another write. A conflicting replay returns `409`.
5. **Reconnect.** Reauthorize and fetch the same conversation and run. Reconcile slot, sequence, state, timestamp and evidence with the accepted ledger. A mismatched scope, absent report or denied read cannot establish current progress. Never restart work to fill a gap.

The fixture serializes writes in one process and enables scoped ticket checks only in its temporary environment. It cannot prove native launches, durable ordering across restarts, delivery latency or a live connection. A real integration needs a private host identity, confirmed lifecycle callbacks, durable atomic event storage and revocable permissions. The hosted starter supplies no such coordinator. Its report API permits higher-sequence revisions and does not enforce this fixture's closure rules. See the [integration boundaries](TRIGGERS.md).
