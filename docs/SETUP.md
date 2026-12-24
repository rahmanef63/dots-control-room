# Set up your own Dots Control Room

**Local first.** The dashboard works on loopback without a ChatGPT account, tokens, a cloud database, or an agent runner. Hosting it for real is a separate, optional step. A public source template does **not** make anyone’s installed dashboard or data public.

## 1. Start in a fresh directory

Use a new copy of the approved ZIP or a new checkout. Do not use a working Site, a copy of its Git history, or an existing database. To extract the supplied ZIP from the folder containing it:

**macOS / Linux** (requires `unzip`):

```sh
scratch="$(mktemp -d)"
unzip Dots-Control-Room.zip -d "$scratch"
cd "$scratch/Dots-Control-Room"
```

**Windows PowerShell**:

```powershell
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("dots-control-room-" + [guid]::NewGuid())
Expand-Archive -LiteralPath .\Dots-Control-Room.zip -DestinationPath $scratch
Set-Location (Join-Path $scratch "Dots-Control-Room")
```

If your download service chose a different ZIP or wrapper name, enter the **newly extracted directory containing `package.json`**. A source checkout already at that directory needs no extraction.

## 2. Run the local demo

Install **Node.js 24 or later, including npm**. The test fixture uses Node’s built-in SQLite. There are no npm dependencies: skip both `npm install` and `npm ci`. No network access is needed by the project commands.

```sh
node --version
npm --version
npm test
npm run privacy
npm run dev
```

If PowerShell blocks the npm script shim, use `npm.cmd` in its place. Git is only needed for the optional tracked-file audit; an extracted ZIP has no Git history to check. Check each command succeeds before continuing.

Open the **127.0.0.1** address printed by the dev server. Start in **Chat → Keyboard review** and expand **Subagent activity**, then use **Inspector → Activity** to read the five synthetic updates for that run. Select **Handoff notes**, which has no linked run, then try **Agents** and **Activity history**. The loopback adapter supplies synthetic data, not messages or activity from your account. Changes are in memory and reset when you stop the server with Ctrl+C. Don’t expose it through a tunnel or change the bind address: the local preview supplies a fake owner identity for testing. Adding an assignment never starts an agent. Use invented text only: sending to the demo coordinator returns a simulated reply. File attachments, peer delivery and native MCP are not included. A fresh hosted install can create and list empty owner sessions; it cannot send a prompt. For offline build checks and what the tests actually prove, see [Reproducibility](REPRODUCIBILITY.md).

For the optional six-agent rehearsal, stop the server and run `npm run demo:swarm`. Use **Release review** and send one invented text message. Compare **Selected chat** with **Workspace** and switch to **Checkpoints** for the coordinator’s separate snapshot. See [the capture and replay instructions](REPRODUCIBILITY.md#reproduce-the-v44-interface-and-media).

## 3. Optional: a new owner-only hosted Site

**Stop at the local demo** unless the destination account provides all of these: private ChatGPT Sites with a trusted sign-in ingress, a fresh D1 binding, a way to set secure runtime configuration, and permission to create a new private Site. You do not need to buy credits or enable extra services to try the template locally. Do not substitute a public Site, a direct Worker URL, a guessed owner ID or someone else’s configured checkout.

1. In the intended account, use the supported Sites workflow to register **one new private, owner-only Site**. Work only in its separate source checkout. Bring in the reviewed template source; exclude `.git`, `dist`, real manifests, environment files, snapshots and logs. Never share a configured checkout.
2. **Only in this instance checkout**, copy `.openai/hosting.example.json` to `.openai/hosting.json`. Replace `<NEW_PRIVATE_SITE_ID>` with the ID returned for **this** new Site. Retain exactly the D1 binding `"d1": "DB"`, used by the Worker as `env.DB`. Use a fresh DB. The supported manifest contains only `project_id` and `d1`; extra fields are rejected, not silently removed. Do not modify an existing deployment’s settings to make a template test pass. Ensure the private Sites source workflow receives the configured manifest: the distributable template intentionally ignores it. Never add it to the shared template or paste IDs into chat.
3. In that instance checkout, run `npm test` and `npm run build:hosted`. Check for the ES module `dist/server/index.js`, the instance manifest `dist/.openai/hosting.json`, and the ordered `dist/drizzle/*.sql` migrations. Local builds omit any host identity. Only the explicit `build:hosted` packages a manifest; it does not deploy the Site. After reviewing its artifacts, use the authorized **private** Sites deployment workflow. Read [data and rollback notes](DATA.md) before retrying a failed migration. Do not seed a production database.
4. In a signed-in owner browser, open `/api/whoami` **on your private Site**. Put its `site_user_id` in secure runtime configuration as `OWNER_SITE_USER_ID`. Leave `ENABLE_SCOPED_REPORTS` off. Do not put the identifier in source, logs, screenshots, tickets or chat. A 503 for data before this is configured is expected. Read `GET /api/chat` as the owner: on a hosted instance the mode is `unconfigured`, `capabilities.send` is `false` and `capabilities.external_delivery` is `false`. Follow [security boundaries](SECURITY.md); client-set headers are not authentication.
5. Confirm the **private** owner can read the dashboard. In a new, untouched database, authenticated `GET /api/status` returns JSON `null`, not the demo data. Check signed-out access cannot read it, and non-owner denial when an authorized test identity already exists. Do not grant anyone access or create an account just to check. For the remaining hosted checklist see [Reproducibility](REPRODUCIBILITY.md). With no scope for a durable synthetic write, record the untested items rather than writing to the Site.

## Copy-paste prompt for a hosting-capable assistant

```text
Set up one new owner-only Dots Control Room in my intended ChatGPT Sites account. Preserve all existing Sites, repos, audiences, databases, billing and account settings.

Start in a fresh, unconfigured copy. Follow docs/SETUP.md and docs/REPRODUCIBILITY.md. With Node 24+ run npm test and npm run privacy. No npm install or third-party service is needed for local testing. If private Sites, a fresh D1, trusted sign-in, secure owner configuration, or required approvals aren't available, leave hosting pending and offer the loopback demo. Do not switch accounts or substitute a public endpoint.

Only in the new private instance checkout, use its actual Sites project ID, the D1 binding DB, a Worker ES module and ordered drizzle migrations. Omit static hosting and R2. Verify the hosted-build artifacts before a private deployment. Get the site-scoped owner ID through signed-in /api/whoami and store it securely, never in chat or the shared template. Keep reporting delegation off. Check private owner access, empty initial data, and denial of public access; persistent synthetic records or extra collaborators need separate permission.

Do not launch agents, call external integrations, change credentials, or import someone else's activity. Review Chat and its selected-run inspector, Agents Table/Kanban, History, English/Bahasa Indonesia, theme, local time and stale states. Verify that an unpaired peer remains unavailable; do not connect a live peer just to exercise the UI. Separate local proof, actual hosted checks and blockers. For a separately authorized reporter, follow docs/API.md: distinguish available vs used MCP tools, omit unconfirmed model/effort, and do not send secrets, transcripts, raw logs or private reasoning.
```
