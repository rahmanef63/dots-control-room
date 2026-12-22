# Dots Control Room

**Table** and **Kanban** show the same checkpoint for one coordinator and six agent slots. Open a row or card to inspect steps, evidence, blockers and the next action. After 120 seconds without a fresh checkpoint, current status becomes unknown. Earlier observations remain in History.

The dashboard starts in English. You can switch to Bahasa Indonesia and change the theme. Times follow your browser’s time zone. In **History → Debug log**, filter status changes, direct reports and error codes by agent or event type. Keep diagnostic references private.

Adding a work item or recording an assignment does not launch an agent. The dashboard has no automatic access to chats, sessions or connected apps.

## Try it locally

With Node.js 24 or later, run these commands from the unconfigured template.

```sh
npm test
npm run privacy
npm run dev
```

Open the loopback URL printed by the dev server. It uses a synthetic identity and temporary data. The contract tests use in-memory SQLite through a D1 adapter. Run `npm run build` for a local build without a Site ID.

If your account lacks private Sites, D1 or secure runtime configuration, use the local preview. Keep the dev server on loopback. Leave hosted setup pending until those capabilities are available.

## Create your own private Site

Use the [copy-paste setup prompt](docs/SETUP.md) or follow these steps.

1. Create a **new owner-only ChatGPT Site** and open its separate source checkout. Copy the template source, excluding Git history, build output, local data and existing instance configuration. Use a fresh D1 database. Keep the template repository private.
2. In the new checkout only, copy `.openai/hosting.example.json` to `.openai/hosting.json`. Replace the placeholder below with the project ID returned by Sites. Ensure the Site source workflow includes the manifest despite the template’s ignore rule.

   ```json
   {"project_id":"<NEW_PRIVATE_SITE_ID>","d1":"DB"}
   ```

3. Use the Worker ES module with D1 bound to `env.DB`. Omit static hosting and R2. Run `npm test` and `npm run build:hosted`. Check for `dist/server/index.js`, `dist/.openai/hosting.json` and `dist/drizzle/*.sql`. Deploy privately through Sites. Review [migration and rollback notes](docs/DATA.md) before retrying a failed deployment.
4. While signed in as the owner, open `/api/whoami` on the private Site. Set its `site_user_id` as `OWNER_SITE_USER_ID` through secure runtime configuration. Keep the value out of source, chat and logs. Until configured, the Worker returns 503 for dashboard data.
5. Verify owner access and an empty `GET /api/status` response of `null`. Check that unauthenticated and non-owner access is denied without granting anyone access. With permission to persist synthetic records, check both views, stream updates, History, work edits, archive and restore, and a scoped report. Local tests alone cannot establish hosted readiness.

## Connect a reporter

Follow the [HTTP contract](docs/API.md) and [trust boundaries](docs/SECURITY.md). Only the private Sites ingress can establish owner identity. Request markers cannot authenticate a caller. Keep `ENABLE_SCOPED_REPORTS` off by default. Delegated reporting requires separate authorization, private service access and a short-lived ticket for one run and slot. Never log a run creation response or include tickets in URLs.

For each separately authorized agent, choose the highest reasoning effort offered for its account and model, preferring **Max** where available. **GPT-6.2 Astra with Max** is an example only if the host explicitly offers both together. Record `model` and `reasoning_effort` in a checkpoint report only when the runtime confirms them. Omit unconfirmed fields, even if the request named a model or effort.

Report MCP tools explicitly in `report.steps`. This synthetic example records that both tools were available and only GitHub was used.

```json
[
  {"label":"MCP available","state":"done","result":"GitHub, Google Drive"},
  {"label":"MCP used","state":"done","result":"GitHub"}
]
```

The equivalent Indonesian labels are `MCP tersedia` and `MCP digunakan`. Use a comma-separated list of recognized names only, up to eight names and 100 characters per result. Omit a step when the evidence is missing. Unreported usage remains unknown. Send brief outcomes only and exclude credentials, private reasoning, transcripts and raw logs.

### Effort preference for your own runner

The optional helper in `scripts/run-preference.mjs` accepts a list of effort choices supported by your selected model and account, ordered from lowest to highest. It prefers the exact Max option when available, falls back to the highest remaining option and returns an empty object when no selector exists. Call it from your own authorized runner. The helper does not start tasks, install integrations or change account settings.

```js
import { runPreference } from './scripts/run-preference.mjs';
const requestOptions = runPreference(['low', 'medium', 'high', 'max']);
```

Keep request options separate from report metadata. Only the runner can confirm which model and effort were used.

The template is private and distributed without an open-source license. Keep the owner's repository visibility and collaborators unchanged. Each installation needs independent access to the source and its own account capabilities.
