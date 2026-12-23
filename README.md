# Dots Control Room

A private progress board for work you give a ChatGPT Dot and its subagents. If you ask a Dot to review a change, one agent might finish the tests while another is waiting for a screenshot. The board puts their reports side by side so you can see **what passed, what is blocked, and where you can help**, without piecing it together from chat.

**The stable template (v18) reports work; it does not run it.** It shows checkpoints from a coordinator and up to six agents. A fresh install has no connection to your Dot, chats or apps. The local demo has example data; an empty hosted board means nothing has been reported yet.

## See the stable board

These captures show the **local v18 demo with synthetic tasks**, not a live account. The private v29 chat interface and its mention picker are not part of this download.

**Table** shows who owns each task and what they last reported.

![Stable v18 Table: the coordinator and six demo agent slots, with task and status in each row.](docs/media/agents-table.png)

**Kanban** groups the same tasks by their reported state.

![Stable v18 Kanban: the same demo tasks grouped by status, including blocked work.](docs/media/agents-kanban.png)

<details>
<summary>Watch the 12-second v18 walkthrough (animated GIF, 2.34 MiB)</summary>

![An example blocked task opens to its next step; the view changes to Kanban, then History, and returns to Table.](docs/media/agent-walkthrough.gif)

</details>

## What you can do today

- **Find the agent that needs you.** Table and Kanban show the same checkpoint. Open a row or card to see its reported steps, results and next step; on a phone the details open in a drawer. If nobody sends a new checkpoint for 120 seconds, current status changes to **Unknown**, not **Done** or **Idle**. The last report stays in History.
- **Separate the to-do list from the evidence.** Create, edit, archive or restore a manual task without changing what an agent reported. When a separately authorized reporter posts a result, that result can be traced to its run and slot. A tool marked *available* is not a tool the agent says it *used*.
- **Keep the handoff small and private.** An owner can keep checkpoints in their own private Site with D1. A reporter can be given append-only access for one run and slot; it cannot read the board. You do not need to send chat transcripts or account credentials.

## Quick start: see it locally

Use **Node.js 24+ with npm**. Clone the source or select **Code → Download ZIP** and extract it. In the folder containing `package.json`, run:

```sh
npm run dev
```

Open the **127.0.0.1** address printed in the terminal. No `npm install`, API key, cloud account or running Dot is needed. Keep the demo on loopback: the server supplies a synthetic owner, and stopping it clears the in-memory database.

1. Open **Example task 3** in Table, then find the same blocked task in Kanban. These are two views of one report, not two runs.
2. Leave the demo open without sending another checkpoint. After two minutes the current state becomes **Unknown**; open History to see what the agent last reported.
3. To post a synthetic checkpoint yourself, try the [local API walkthrough](docs/examples.md). You can see the board update without launching a real agent.

Stop the server with Ctrl+C. To verify the checkout, run `npm test` and `npm run privacy`. For a local build only, run `npm run build`. The demo includes English and Bahasa Indonesia; timestamps use your browser's time zone. [Full setup and troubleshooting](docs/SETUP.md).

## How a Dot gets work: stable vs. pilot

| Path | What it means |
| --- | --- |
| **Stable v18: agent → board** | Give the Dot its task separately. Once an authorized reporter sends a checkpoint or a run/slot report, the board can show it. Adding a card does not send a prompt, start a Dot or activate an MCP integration. |
| **Command inbox pilot (v21): board → Dot → board** | In a separately configured installation, an owner submits a prompt. A native Dot runner checks the queue, claims the command and writes back the result. **Queued** is not evidence it ran. The stable local quick start does not install that runner or schedule. |
| **Agent-to-agent (A2A), email, webhooks** | These can notify an independently configured runner to check for work. A scheduled check does not require an incoming event, but adds delay between checks; an email wake requires a supported mailbox trigger. A relay or webhook notification is not an owner instruction. The stable template ships no email listener, A2A agent or public webhook for executing commands. |

See [trigger options and their limits](docs/TRIGGERS.md) before choosing between polling and an event. Keep the authorized command in the private inbox, not in the notification.

## Optional: host your own private dashboard

Use the [copy-paste setup prompt](docs/SETUP.md) or follow this outline. Source distribution and runtime access are separate: **even if the source is shared, deploy the actual dashboard as owner-only**.

1. In your own account, create a **new private ChatGPT Site** with a separate checkout, a fresh D1 database, and secure runtime configuration. If those capabilities are unavailable, use the local demo; do not substitute a public origin. Do not copy another installation's database, Git history, credentials, screenshots, logs, or built files.
2. In that new private checkout, copy `.openai/hosting.example.json` to `.openai/hosting.json`. Set `project_id` to the ID of **your new Site**, keeping the D1 binding named `DB`. The real manifest is intentionally ignored by Git; include it only in your private deployment workflow. Use the Worker ES module with `env.DB`; omit static hosting and R2.
3. Run `npm test` and `npm run build:hosted`. Verify that `dist/server/index.js`, `dist/.openai/hosting.json`, and `dist/drizzle/*.sql` exist before deploying privately. See [migrations and rollback](docs/DATA.md) before retrying a failed deployment.
4. While signed in as the owner, read `/api/whoami` **on your own private Site** and set its `site_user_id` as `OWNER_SITE_USER_ID` in secure runtime configuration. Do not put the value in source, chat, or logs. Until configured, dashboard data is unavailable (`503`). Leave `ENABLE_SCOPED_REPORTS` off for an owner-only install.
5. Verify that the owner sees `null` from an initially empty `GET /api/status`, while unauthenticated or non-owner access is denied. Do not grant someone access just to test rejection. With authorization to persist synthetic records, test a checkpoint in both views, live updates, history, task edits, archive/restore, and a scoped report. Record which hosted checks passed separately from local results.

## Connect an authorized reporter

Start with the [HTTP reporting contract](docs/API.md) and its [machine-readable OpenAPI definition](docs/openapi.yaml). Only the private Sites ingress can establish owner identity. Request markers do not authenticate a caller. If a separately authorized agent needs to append a report, first configure private service access, then give it a short-lived ticket limited to one run and slot. Never log the run-creation response or place tickets in URLs.

Report facts the runner observed. For instance, when a tool was available and actually used, the steps are separate:

```json
[
  {"label":"MCP available","state":"done","result":"GitHub, Google Drive"},
  {"label":"MCP used","state":"done","result":"GitHub"}
]
```

The Indonesian labels are `MCP tersedia` and `MCP digunakan`. Use recognized names only, comma-separated, up to eight names and 100 characters per result. Omit unknowns rather than reporting no usage. Send brief outcomes, not transcripts, credentials, private reasoning, or raw logs.

For an agent run you separately authorize, choose only a model and effort actually offered by your host. Where you want the highest supported effort, the optional `scripts/run-preference.mjs` helper prefers Max if offered; otherwise it selects the highest available option from the supplied low-to-high list. With no effort selector it returns an empty object. It does not launch a run or change account settings.

```js
import { runPreference } from './scripts/run-preference.mjs';
const requestOptions = runPreference(['low', 'medium', 'high', 'max']);
```

A requested configuration is not evidence of what ran. Include `model` and `reasoning_effort` in a checkpoint only when confirmed by the runtime; omit unconfirmed fields.

## Reference

- [Setup prompt](docs/SETUP.md): provision a new installation, not a copy of someone else's Site.
- [Reproducibility](docs/REPRODUCIBILITY.md): repeat offline checks and distinguish them from hosted verification.
- [HTTP API](docs/API.md) · [OpenAPI](docs/openapi.yaml): checkpoint, history, task, and report contracts.
- [Data & migrations](docs/DATA.md): schema, persistence, and rollback boundaries.
- [Security & sharing](docs/SECURITY.md): identity, tickets, release checks, and what never belongs in the source.
- [Public release checklist](docs/PUBLIC_RELEASE.md): review the exact source archive and Git history before distribution.

## License and affiliation

The template source is licensed under the [MIT License](LICENSE). Sharing the source does not share any running Site, database, account, or credentials. `private: true` in `package.json` prevents publication to npm; it is not a repository visibility or dashboard access setting.

Dots Control Room is independently developed. It is not affiliated with, sponsored by, or endorsed by OpenAI. ChatGPT and OpenAI are trademarks of OpenAI; their names are used only to identify the optional hosting platform. The source license does not grant rights to third-party trademarks, any hosted service, or private data.
