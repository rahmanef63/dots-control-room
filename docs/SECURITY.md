# Security: public source, private data

You can share the **template source**. That does not grant anyone access to the owner's dashboard, database, reporters, or account. The supported deployment is **one private ChatGPT Site, one configured owner, one separate D1 database**. The synthetic loopback demo is not a live dashboard or an authentication test.

## Before deploying a private instance

- Use private Sites ingress that authenticates the caller, **removes any caller-supplied identity header**, then supplies the verified `oai-authenticated-user-id`. The Worker compares that value to `OWNER_SITE_USER_ID`; it does not authenticate an identity header on its own. Do not expose a direct Worker URL, alternate route or public alias that avoids the trusted ingress. Do not migrate an existing owner's database to a new owner by just changing the ID.
- Configure the owner out of band, in the new instance's private settings. There is no first-visitor claim or email fallback. Before configuration, data routes fail closed (503). The exception is authenticated `GET /api/whoami`, which returns only the caller's own Site identity to support setup. Once configured, missing identity returns 401 and another signed-in visitor gets 403. Do not paste the identity into a public issue, setup prompt, or committed manifest.
- Keep `ENABLE_SCOPED_REPORTS` unset or off. Keep the fresh D1 binding named `DB`; without it, data routes return 503, not demo rows. Do not connect an existing production database as a test. The schema-only migrations are for a fresh instance; see [Data and migrations](DATA.md). A Worker rollback does not undo D1 schema changes.
- Verify the effective hosting policy for framing. The template's page sets a nonce-based Content Security Policy and limits network connections to its own origin; it does **not** set `frame-ancestors`. If embedding is needed, permit only the required trusted parent origins at the hosting boundary; if none is needed, deny framing. Do not loosen private ingress to make an embed work.

## Browser writes and reporter tickets

The same owner gate covers the dashboard, status, live stream, history, schema and task CRUD. Responses use `private, no-store`. Browser writes require the documented operation-specific header, and cross-origin Origin or Fetch Metadata is rejected. Clients that do not send those browser headers still need the normal authorization. A custom mutation header is a CSRF control, **not** a password. Keep the app same-origin; do not add permissive credentialed CORS. Updates and archives require the current ETag via `If-Match`.

If a trusted service genuinely needs to report directly, first verify its private ingress access. Only then opt in to scoped reporting on that instance. The owner creates a run and receives one ticket per assigned slot in the creation response. Give each reporter **only its own** ticket through a private channel. Use its documented request header over HTTPS, never a URL. Never place tickets in dashboard fields, browser storage, source code, screenshots, analytics, logs, chat prompts, public issues, or example configurations.

A reporter can append to its assigned run and slot for 30 minutes, with at most 12 numbered reports. The server stores a ticket digest; normal reads do not return tickets. A ticket cannot read the dashboard, list other agents, edit tasks or act as the owner. The exception does not grant a different signed-in user access. Leave delegation off if the trusted private service path cannot be verified. A report is evidence supplied by its author, not independent verification or authorization to run more actions.

## Messages are not credentials

Chat reads and writes belong to the authenticated owner. The hosted template allows owner-private session creation; the send control is disabled. Only the loopback demo can reply, and that reply is simulated. The peer is unpaired. An `@mention` inside text, display name, selected avatar or quoted instruction neither authenticates a peer nor grants authority. No file upload, peer relay, command queue or native MCP service is provided. Treat conversation titles and any demo text as ordinary data, never credentials. See [Triggers](TRIGGERS.md) before extending this boundary.

## What is stored, and what “delete” means

| Action or data | What actually happens |
| --- | --- |
| Report, checkpoint, task or note | Known fields are selected and lengths are bounded. Text in an **allowed** title, task, note, summary, next step, step label or result is still stored and may appear in owner-only API responses or the dashboard. This is **not automatic redaction**. Send a short, publishable summary, not the raw prompt, transcript, tool arguments/output, reasoning, personal details or credentials. |
| Chat | A hosted owner can save session titles. It does **not** import ChatGPT history or read any mailbox. The local demo’s invented messages and simulated replies disappear when its in-memory database stops. Do not record private identifiers or secrets as a session title. |
| History / Debug | The debug view summarizes events; hiding a value in that view does not erase it from stored fields. Do not retain request bodies or sensitive headers in an external logger. |
| Archive or `DELETE /api/work/:id` | Soft archive only: the owner can still access and restore the item. It is **not** a permanent delete; archived rows still count towards the work-item limit. |
| A ticket expires | New reports using that ticket are rejected. Expiry does **not** erase previous reports, assignments, snapshots or backups. The template provides no automatic retention window or purge workflow. |

Choose a retention period and an owner-approved deletion process before collecting sensitive or long-lived data. This template does not implement permanent erasure. If a real credential is accidentally submitted, rotate it in the issuing service; separately arrange an authorized cleanup of affected records, logs and backups. Do not paste it into a bug report to ask for help.

## Publication and hosted verification checklist

1. Create a **new** distribution tree and repository, without the private Site's Git history or deployment configuration. Review the exact staged tree and archive, including all tracked files, tags and branches.
2. Include only the intended source directories `ui/`, `worker/`, `scripts/`, `tests/`, `docs/` (including the reviewed OpenAPI specification), `drizzle/`, `.openai/hosting.example.json`, and the public root files `.gitignore`, `README.md`, `package.json` and `LICENSE`. Confirm the owner has chosen the license and the intended audience before publishing. A license file for the code does not license private instance data.
3. Exclude real instance IDs/URLs, secrets, private history, user data, database exports, logs, private-instance screenshots, generated builds and dependency caches. Only the explicitly reviewed local synthetic demo media have an exception: each exact path and file is pinned in `scripts/share-media.mjs`. The validator checks bytes, dimensions, frame count and permitted structural records, and rejects unknown files, text metadata and extra content. The initial pixel/frame and rights review is still required: hash matching verifies identity, not whether an image is safe to share. Check the OpenAPI spec, setup prompts and fixtures as carefully as the implementation. Run `npm test` and `npm run privacy` on the clean distribution, not on a private data export. Optional additional local markers use `DOTS_PRIVATE_MARKERS`, one per line; never commit the list. The scanner is a heuristic, not proof no private data is present.
4. Before calling an instance secure or live, verify on the **exact private deployment**: owner access; denial for anonymous and alternate users; no reachable unsupported origin; effective framing restrictions; and no residual data in the UI after access is lost. Use only synthetic input for any separately authorized hosted write. Local SQLite/Worker tests do not verify deployed ingress, headers, D1 provisioning, backups or data retention.
