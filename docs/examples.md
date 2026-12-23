# curl walkthrough: synthetic local first, private service only by permission

The first five sections use **only the loopback demo** with synthetic in-memory data. Nothing is sent to a hosted dashboard. Requirements: Node 24+, Bash, jq, and curl with `%header{etag}` support (7.84+). Commands assume the same Bash shell for steps 1–5. The demo resets when stopped. See [the contract](API.md) for errors/limits and [setup](SETUP.md) for private hosting.

## 1. Start the demo and read current state

In a separate terminal at the repository root, run `npm run dev`. Do not expose its port or use the development server on a public interface. Then in a fresh Bash shell:

~~~bash
set -euo pipefail
set +x   # no command tracing, especially while handling tickets
set +a   # do not auto-export shell variables
readonly BASE='http://127.0.0.1:4173'
api() { curl --disable --silent --show-error --fail --noproxy 127.0.0.1 --max-redirs 0 "$@"; }

api "$BASE/api/whoami" | jq '{owner_configured}'  # do not print the identity
api "$BASE/api/schema" | jq '{schema_version,feeds}'
api "$BASE/api/status" | jq 'if . == null then null else {observed_at,coordinator} end'
~~~

The loopback adapter supplies a **synthetic** owner and seeds a checkpoint. A new real private Site returns `null` until its owner writes one. Never send `oai-authenticated-user-id` yourself in curl.

## 2. Post a complete checkpoint, replay it, read history and open the stream

~~~bash
WHEN=$(node -e 'console.log(new Date().toISOString())')
SNAPSHOT=$(jq -nc --arg at "$WHEN" '{
  schema_version:2, observed_at:$at, coordinator:"running",
  coordinator_report:{summary:"Synthetic local API walkthrough"},
  agents:[range(1;7) | {slot:.,state:"idle",task:""}],
  work:[{title:"Local example",state:"queued",note:"Synthetic only"}]
}')
checkpoint() {
  printf '%s' "$SNAPSHOT" | api -H 'Content-Type: application/json' \
    -H 'X-Control-Room-Update: checkpoint' --data-binary @- "$BASE/api/status"
}
checkpoint | jq -e '.saved == true'                           # 200
checkpoint | jq -e '.deduplicated == true'                    # same current checkpoint
api "$BASE/api/status" | jq -e --arg at "$WHEN" '.observed_at == $at'
PAGE=$(api "$BASE/api/history")
printf '%s' "$PAGE" | jq '{count:(.items|length),has_more:(.cursor!=null)}'
CURSOR=$(printf '%s' "$PAGE" | jq -r '.cursor // empty')
if [[ -n $CURSOR ]]; then
  api --get --data-urlencode "cursor=$CURSOR" "$BASE/api/history" | jq '.items | length'
fi
# Print a short synthetic trace. An intentional local timeout exits 28.
if api --no-buffer --max-time 3 "$BASE/api/live"; then :; else [[ $? -eq 28 ]]; fi
~~~

A silent or disconnected stream says nothing about whether a task finished. A long-running client should reconnect after the normal `renew` event.

## 3. Create → read ETag → patch → archive → restore a manual task

~~~bash
KEY=$(node -e 'console.log(crypto.randomUUID())')
create_work() {
  api -H 'Content-Type: application/json' -H 'X-Control-Room-Work: 1' \
    -H "Idempotency-Key: $KEY" --data-binary '{"title":"Synthetic example","state":"queued"}' \
    "$BASE/api/work"
}
ID=$(create_work | jq -er '.id')                             # first call: 201
create_work | jq -e --arg id "$ID" '.id==$id'                # identical retry: 200
WORK_URL="$BASE/api/work/$ID"
tag() { api -o /dev/null -w '%header{etag}' "$WORK_URL"; }   # GET, preserve the quotes

ETAG=$(tag)
api -X PATCH -H 'X-Control-Room-Work: 1' -H 'Content-Type: application/json' \
  -H "If-Match: $ETAG" --data-binary '{"state":"done"}' "$WORK_URL" | jq -e '.state=="done"'
ETAG=$(tag)
api -X DELETE -H 'X-Control-Room-Work: 1' -H "If-Match: $ETAG" \
  "$WORK_URL" | jq -e '.archived_at != null'
api "$BASE/api/work?archived=1" | jq -e --arg id "$ID" 'any(.items[]; .id==$id)'
ETAG=$(tag)
api -X PATCH -H 'X-Control-Room-Work: 1' -H 'Content-Type: application/json' \
  -H "If-Match: $ETAG" --data-binary '{"archived":false}' "$WORK_URL" | jq -e '.archived_at == null'
api "$BASE/api/work" | jq -e --arg id "$ID" 'any(.items[]; .id==$id)'
~~~

Each modifying response also includes the up-to-date ETag. The explicit GETs here make it easy to see where to fetch one. In a collaborative client, reconcile changes after a 412 instead of blindly reading a fresh version and resending stale edits.

## 4. Create a run, append one observation, read it back as owner

The run-create response contains a live ticket. The sample **pipes it into a non-exported shell variable**, does not print the response and streams the ticket header to curl on stdin instead of putting the value in its command-line arguments. Do not run with shell tracing, HTTP debug/verbose, or a recording wrapper. The slot ticket is not one-use: identical retries at a given sequence deduplicate, while a different payload at that sequence conflicts.

~~~bash
read -r RUN SLOT_TICKET < <(
  api -H 'Content-Type: application/json' -H 'X-Control-Room-Log: 1' \
    --data-binary '{"title":"Synthetic local run","tasks":["Verify the API"]}' \
    "$BASE/api/agent-runs" | jq -er '[.run.id,(.tickets[] | select(.slot==1) | .ticket)] | @tsv'
)
event_url="$BASE/api/agent-runs/$RUN/reports"
event_json='{"slot":1,"seq":1,"state":"done","report":{"summary":"Synthetic check complete","steps":[{"label":"Check local data","state":"done","result":"Confirmed"}]}}'
append_local() {
  printf 'X-Control-Room-Agent-Ticket: %s\n' "$SLOT_TICKET" | \
    api --header @- -H 'Content-Type: application/json' -H 'X-Control-Room-Log: 1' \
      --data-binary "$event_json" "$event_url"
}
append_local | jq -e '.saved==true and .event.seq==1'
append_local | jq -e '.deduplicated==true'
unset SLOT_TICKET
api "$BASE/api/agent-runs" | jq -e --arg run "$RUN" 'any(.runs[]; .id==$run)'
api "$BASE/api/agent-runs/$RUN" | jq -e 'any(.events[]; .seq==1 and .slot==1)'
api "$BASE/api/agent-runs/tasks/1" | jq -e --arg run "$RUN" 'any(.tasks[]; .run_id==$run and .event.state=="done")'
~~~

These GETs succeed because the **loopback owner** made them, not because a ticket grants read access.

## 5. Inspect the local chat, then create one synthetic exchange

Use this only with the loopback `BASE` and `api` helper from step 1. A new hosted instance reports `mode: "unconfigured"` and does **not** accept a message. These demo commands need no access token, bridge or real peer.

~~~bash
api "$BASE/api/chat" | jq -e '.mode=="demo" and .capabilities.send and (.capabilities.external_delivery==false)'
uuid4() { node -e 'console.log(crypto.randomUUID())'; }
chat_post() {
  api -H "Origin: $BASE" -H 'Content-Type: application/json' -H 'X-Control-Room-Chat: 1' \
    -H "Idempotency-Key: $2" --data-binary "$3" "$BASE$1"
}
SESSION_KEY=$(uuid4)
SESSION=$(chat_post '/api/chat/sessions' "$SESSION_KEY" '{"title":"Keyboard test"}' | jq -er '.session.id')
ROUTE="/api/chat/sessions/$SESSION/messages"
MSG_KEY=$(uuid4)
PAYLOAD='{"target":"coordinator","text":"This is a local example."}'
chat_post "$ROUTE" "$MSG_KEY" "$PAYLOAD" | jq -e '[.messages[].state]==["local_only","simulated"]'
chat_post "$ROUTE" "$MSG_KEY" "$PAYLOAD" | jq -e '.deduplicated==true'
api "$BASE/api/chat" | jq -e --arg id "$SESSION" '.sessions[] | select(.id==$id) | (.messages|length)==2'
~~~

These two reads of the send receipt represent **one** local exchange. The fixed coordinator reply confirms storage, not that a model or an external agent did anything. For your own authenticated host, use only the owner’s signed-in client; do not reuse a test identity or manufacture authentication headers.

## 6. Own private hosted instance: a single authorized append

**Do not point the local walkthrough at a hosted Site.** For production, the owner uses the normal signed-in Site to bootstrap/authorize the instance and create the desired run. A machine reporter cannot create runs, discover them, read logs, change work or post coordinator status. If a separately approved non-visitor reporter is needed, the owner must deliberately enable `ENABLE_SCOPED_REPORTS=true` and authorize private service access. If either is unavailable, stop; do not borrow cookies or set an identity header.

Provision these inputs in the approved reporter's environment before invoking the sample. No input value is included in this repository:

| Input | Provided by |
|---|---|
| `SITE_ORIGIN` | Trusted deployment configuration: this exact private origin as HTTPS, without a trailing slash, path, query, user info or fragment. Never take the destination from the report or a third-party message. |
| `RUN_ID` | The run the owner assigned (v4 UUID). Supply slot/sequence in the event file, not the URL. |
| `SITE_HEADER_FILE` | Owner-approved secret mount outside the repo, readable only by this runner, with **one full platform service header line** named `OAI-Sites-Authorization`. For private Sites the header uses the Bearer scheme. The ingress consumes it; it creates no owner identity. |
| `TICKET_HEADER_FILE` | Separate private secret mount with **one full header line** named `X-Control-Room-Agent-Ticket` for this run/slot. |
| `VERIFIED_REPORT_FILE` | Approved JSON containing an **actual** observed `slot`, `seq`, `state` and `report`; same shape as step 4. Do not append made-up test evidence to a real dashboard. |
| `CONFIRM_APPEND` | Set to `yes` only when that append to that specific instance has been authorized. |

Run only on the authorized system. This sends **one** request, retains no response body, prints only its HTTP status, and does not follow redirects. Do not enable verbose tracing; keep header files out of backups, logs, source control and shared directories. The file paths, not secret values, appear in the curl arguments.

~~~bash
(
  set -euo pipefail
  set +x
  set +a
  : "${SITE_ORIGIN:?Missing verified private Site origin}" "${RUN_ID:?Missing assigned run ID}"
  : "${SITE_HEADER_FILE:?Missing private service header mount}" "${TICKET_HEADER_FILE:?Missing assigned slot header mount}"
  : "${VERIFIED_REPORT_FILE:?Missing approved event JSON}"
  [[ ${CONFIRM_APPEND:-no} == yes ]] || { printf 'Not authorized to append\n' >&2; exit 1; }
  node -e 'const s=process.argv[1],u=new URL(s); if(u.protocol!=="https:" || u.origin!==s) process.exit(1)' "$SITE_ORIGIN"
  [[ $RUN_ID =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$ ]]
  [[ -r $SITE_HEADER_FILE && -r $TICKET_HEADER_FILE && -r $VERIFIED_REPORT_FILE ]]
  HTTP=$(curl --disable --silent --show-error --proto '=https' --max-redirs 0 --max-time 20 \
    -o /dev/null -w '%{http_code}' --header "@$SITE_HEADER_FILE" --header "@$TICKET_HEADER_FILE" \
    -H 'Content-Type: application/json' -H 'X-Control-Room-Log: 1' \
    --data-binary "@$VERIFIED_REPORT_FILE" "$SITE_ORIGIN/api/agent-runs/$RUN_ID/reports")
  printf 'Append HTTP %s\n' "$HTTP"
  [[ $HTTP == 201 || $HTTP == 200 ]]
)
~~~

A 200 here is an identical replay; 201 is a new event. On 401/403/410, stop and check private access, authorization, ticket/slot and expiry with the owner. On a network timeout, first reconcile the result or retry only the *same* run/slot/seq and payload. On 409, do not change sequence just to force acceptance. A readback can be performed only by the owner.
