# HTTP API

Use the API on **your own private Site**. For runnable requests, start with the [local curl walkthrough](examples.md); for tool/client generation, use [OpenAPI 3.1](openapi.yaml). `GET /api/schema` is a compact discovery response, not a substitute for this contract.

## Who may do what?

| Caller | Reads | Writes |
|---|---|---|
| Signed-in owner, identity verified by private Sites | Dashboard, chat sessions, identity, status, history, stream, manual work, runs and events | Empty chat session creation, checkpoints, manual work and run creation. Appending an event also requires that run's slot ticket. |
| Signed-in visitor before an owner is configured | `GET /api/whoami` for **that visitor's own** site-scoped identity | None. After setup, a different signed-in user is denied. |
| Approved, non-visitor private service caller | None, including identity and run lookup | Only `POST /api/agent-runs/:id/reports`, and only if scoped reporting is on for the instance **and** it has the right run/slot ticket. |
| Anonymous caller or ticket alone | None | None. |

Use the owner's usual signed-in browser for owner actions. Private Sites, not this Worker, verifies platform authentication. Do not copy login cookies, send a visitor identity header yourself, put credentials in URLs, or treat mutation markers as credentials. In OpenAPI, `x-default-access` / `x-required-platform-access` document the **platform-injected** gate. There is intentionally no “Authorize” input for the owner identity header. An omitted client credential scheme is not anonymous access. A service credential supplies **no visitor identity** and cannot post coordinator status. `ENABLE_SCOPED_REPORTS` defaults to off. Enable only for an explicitly authorized private integration. See [security](SECURITY.md) and [setup](SETUP.md).

## Endpoint index

| Operation | Successful result | Constraints |
|---|---|---|
| `GET /api/whoami` | `{site_user_id, owner_configured}` | Signed-in identity bootstrap. Keep the returned ID private. Requires no DB binding. |
| `GET /api/schema` | Compact v2 contract summary | Owner access; no DB required. |
| `GET /api/chat` | `{mode,sessions,participants,capabilities}` | Owner-only. Each session includes its messages; no raw write markers. `mode` is `demo` on the loopback fixture or `unconfigured` on a fresh private host. |
| `POST /api/chat/sessions` | 201 `{session}`, or 200 with `deduplicated:true` | Owner; `{"title":"A local example"}`. The receipt includes an empty messages array. Use `GET /api/chat` for the current conversation after a retry. |
| `POST /api/chat/sessions/:id/messages` | 201 `{messages:[owner,simulatedReply]}`, or 200 with `deduplicated:true` | **Loopback demo only.** Submit exactly `text` and `target`. For `coordinator`, the owner message is `local_only` and the fixed reply is `simulated`. `peer` gives 409 `peer_unpaired`; a hosted coordinator gives 409 `runner_not_configured`. Neither dispatches externally. |
| `GET /api/status` | Latest checkpoint, or JSON `null` if empty | Empty or stale data is not proof of inactivity. |
| `POST /api/status` | 200 with `saved` and `observed_at` | JSON; `X-Control-Room-Update: checkpoint`. Later timestamp required; an identical **current** normalized retry returns `deduplicated:true`. Conflicting or older write: 409. |
| `GET /api/history` | `{items,cursor}`, newest first | Up to 20 items. Pass the returned cursor back unchanged via `?cursor=…`; stop at `null`. |
| `GET /api/live` | `text/event-stream`: `pulse`, `snapshot`, `renew` | First snapshot can be `null`. Reconnect after the short normal stream ends. The browser falls back to authenticated status reads after a malformed event, silent stream (20 seconds), or transport error. Invalid snapshots cannot replace the last complete valid report. No client-supplied revision/Last-Event-ID contract. |
| `GET /api/work` | `{items:[…]}` active manual work | `?archived=1` returns only archived items. Not the same as checkpoint `work`. |
| `POST /api/work` | 201 item + `Location` and quoted `ETag`; 200 for identical idempotent retry | JSON; `X-Control-Room-Work: 1`. Required `title` (nonblank, ≤100); optional `note` (≤500) and `state` (default `queued`). Optional UUID v4 `Idempotency-Key`. |
| `GET /api/work/:id` | Current item + `ETag` | Includes `archived_at`, which is `null` for an active task. |
| `PATCH /api/work/:id` | Updated item + new `ETag` | Same work marker; JSON nonempty subset of `title`, `note`, `state`, `archived`. Exact current `If-Match` required. |
| `DELETE /api/work/:id` | Archived item + `ETag` | **Soft archive only**, no body; work marker + current `If-Match`. Restore with `PATCH {"archived":false}` and latest ETag. |
| `POST /api/agent-runs` | 201 `{run,tickets}` | Owner; JSON `{title,tasks}` + `X-Control-Room-Log: 1`. One raw ticket per assigned slot is returned only now. Do not print or log this response. No idempotency key for run creation: do not retry blindly. |
| `GET /api/agent-runs` | `{runs:[…]}` | Latest 20 runs with assignment slots. No tickets or ticket digests. |
| `GET /api/agent-runs/:id` | `{run,events}` | Events ordered by receipt time descending; `seq` breaks ties. |
| `GET /api/agent-runs/tasks/:slot` | `{tasks,partial:false}` | For that slot in the latest 20 runs: highest-sequence event per run, or `null`. |
| `POST /api/agent-runs/:id/reports` | 201 `{saved,event}`; 200 on identical retry | JSON, log marker and `X-Control-Room-Agent-Ticket`. Wrong ticket: 403; wrong body slot: 422; conflicting content at same sequence: 409; expired run: 410. No read/update/delete privileges from a ticket. |

Browser mutations must be same-origin. JSON bodies require `Content-Type: application/json`. API reads and responses are private and not cached. Manual work states: `queued`, `running`, `blocked`, `done`. Snapshots may additionally say `idle` or `unknown`; direct event states are only `running`, `blocked` or `done`.

### Chat limits and caller contract

Both chat POSTs require an authenticated owner, an **exact matching `Origin`**, `Content-Type: application/json`, `X-Control-Room-Chat: 1` and one UUID-v4 `Idempotency-Key`. The marker and key are not credentials. The key must be fresh for each new operation; reuse it only for an identical retry. Different normalized content for a used key returns 409 `idempotency_conflict`.

- At most **16 sessions per instance**; no deletion route. A new title is nonblank, one line and at most **96 UTF-8 bytes** after trimming.
- At most **36 messages per session**; one local exchange takes two slots. Message text is nonblank and at most **1,600 UTF-8 bytes** after trimming. Only documented fields are accepted. Maximum JSON body: **12,288 bytes** for either POST. Each bound is separate; byte limits are not character counts.
- Chat is not an agent or attachment API: no external delivery, uploads, command dispatcher, pairing endpoint or native MCP server is provided. A session with `run_id: null` has no linked run. If `send` is false, do not infer that a send must have been queued.

## Payloads and limits

- **Checkpoint:** send `schema_version:2`, UTC `observed_at`, `coordinator` state, six `agents` in exact slot order 1–6 and `work` (0–8 observations). Optional `coordinator_report` and per-agent `report`. Maximum body **24,576 bytes**; an observation over 15 seconds into the future returns 422.
- **Manual work:** create/PATCH body **4,096 bytes**. Up to **150 records in total**, including archived records; archiving does not free capacity. A different create with the same idempotency key conflicts rather than overwriting. On `412` re-read the task, reconcile changes, then send a new conditional request; never overwrite blindly.
- **Run and report:** create or append body **6,000 bytes**. Run title ≤100 characters and 1–6 ordered nonblank task labels, up to 80 characters retained each. Tickets expire **30 minutes from run creation**. One ticket per run + slot with sequence integers **1–12**: not a one-use ticket, but each sequence's normalized content is immutable. Do not reallocate a used sequence when only the response was lost.
- **Evidence:** `summary` and `next_step` retain up to 180 characters each. At most the first 6 input steps are considered; each requires a label, a work state, and optionally `at` (UTC, not after the report) and `result`. Label/result retain up to 100 characters. Direct reports retain only `summary`, `next_step` and `steps`, not model/effort or arbitrary tool arguments. Normalization is **not** a secret scrubber: never submit credentials, raw inputs/outputs, transcripts or private reasoning even inside allowed text fields.

Common response bodies are `{"error":"code"}`:

| HTTP | Examples | What to do |
|---|---|---|
| 400 / 415 | `bad_json`, `invalid_cursor` / `content_type` | Use UTF-8 JSON and the proper media type, or a cursor returned by the server. |
| 401 / 403 | `sign_in_required` / `owner_only`, `cross_origin`, `mutation_header`, `invalid_ticket` | Use the intended owner session or separately authorized append route. Never spoof identity or relax the origin guard. |
| 404 / 405 | `not_found` / `method` | Check ID, route and method. Not every wrong method has a dedicated 405; some unrecognized forms return 404. |
| 409 / 410 | `stale`, `idempotency_conflict`, `sequence_taken`, `capacity` / `report_window_closed` | Inspect the authoritative record for a conflict. An expired run needs a newly authorized assignment. |
| 412 / 428 | `stale` / `precondition_required` | Supply the current ETag, including quotes, in `If-Match`. |
| 413 / 422 | `size` / `validation`, `invalid_status`, `invalid_event`, `empty_report`, `invalid_run`, `idempotency_key` | Trim or correct payload; do not retry it unchanged. |
| 503 | `owner_setup_required`, `database_not_configured`, `storage_unavailable` | Check your private configuration; do not claim a run succeeded. |

## Reporting model, MCP and debug metadata

Checkpoint reports can state the confirmed `model` and `reasoning_effort` (`low`, `medium`, `high`, `xhigh`, `max`, `ultra` or `persistent`). A configured preference is not observed execution. Omit unknown values. Do not infer one agent's model from another's or from a successful task.

For MCP evidence, use a completed step labelled **MCP used** or **MCP digunakan** for confirmed use, and a separate **MCP available** or **MCP tersedia** step for availability. A completed metadata check does *not* mark its task complete. The UI expects comma-separated recognized service names; no more than eight names or 100 characters per result. Each metadata row occupies one of six allowed steps but is excluded from task-progress counts. Missing or unrecognized values mean *not reported*, not *none*. Recognized names are defined by `mcpNames` in `ui/dashboard.html`.

~~~json
{"steps":[{"label":"MCP available","state":"done","result":"GitHub, Sites"},{"label":"MCP used","state":"done","result":"GitHub"}]}
~~~

Debug history displays bounded timestamps, slot, category, state, HTTP status and an optional valid correlation/run UUID. Private labels, raw error bodies, headers and call payloads are not debug fields. Connection issues stay in tab memory (not D1), and access denial clears the tab's log. A direct report is evidence supplied by that agent, not proof that the platform executed a tool.
