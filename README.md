# Dots Control Room

See what one coordinator and up to six agents have actually reported: what is done, what is still open, what is blocked, and what happens next. **Table** and **Kanban** show the same checkpoint. Select a row or card for details; on a phone the detail view opens as a drawer. After 120 seconds without a new checkpoint, an agent's **current** state becomes unknown. Its earlier report stays in History.

This is a software template, not a hosted account, agent runner, or shared feed. It contains synthetic examples, not anyone's working dashboard. Adding a task does not start an agent. The dashboard does not automatically read chats, inspect sessions, install integrations, or contact connected apps.

## Quick start: local demo

Use **Node.js 24 or later**. Extract or clone the template, open the directory containing `package.json`, then run:

```sh
node --version
npm test
npm run privacy
npm run dev
```

No third-party dependencies, API key, cloud account, or `npm install` are required for this local path. Open the loopback address printed in the terminal. The demo runs with a synthetic owner and an in-memory database; restarting it discards its example data. Keep it bound to loopback. Stop it with Ctrl+C. To make a local build without a Site ID, run `npm run build`.

To check the two views yourself, open an example agent from Table, note its state, and open the same card in Kanban. Switch to Bahasa Indonesia if preferred. History → Debug log shows event types and error codes without request bodies. Times follow your browser's time zone. Local or synthetic tests do not establish that another account can provision a hosted instance.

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
