# Reproducing a clean installation

Start from the new unconfigured source directory in [Setup](SETUP.md). Use a disposable copy, not a configured Site or a working database. This template has **no npm packages to install**. The Worker uses platform APIs; local tests use Node 24+ and an in-memory SQLite D1 adapter. Running a local check does not create a Site or provision D1.

## Offline acceptance

| Check | Command or observation | What a pass proves |
| --- | --- | --- |
| Syntax | `npm run lint` | Node parses the JavaScript modules and the embedded dashboard scripts without executing them. |
| Contracts and UI | `npm test` | The Worker builds; request/response, SQL fixture and UI logic work in the tested local runtime. No real Sites sign-in, billing or D1 service is involved. |
| Share hygiene | `npm run privacy` on the unconfigured distributable | The checker did not match known private markers in its allowed files. It cannot clear Git history, prove provenance, or certify that secrets are absent. |
| Local build | `npm run build` | Produces `dist/server/index.js` and ordered SQL in `dist/drizzle/`. The local build never reads a private source manifest and removes any prior manifest from its output. `dev` and `test` also use the local build. |
| Preview | `npm run dev`; then open the printed loopback URL | The three primary views open: Chat, Agents and History; the local fixture contains synthetic data. Unlike a new hosted DB, local preview seeds a fixture. Stop with Ctrl+C. |
| Unconfigured hosted build | `npm run build:hosted` **before** writing any real manifest | The command **must fail**. The hosted build accepts only `project_id` and `d1: "DB"`; it rejects missing, placeholder or extra fields instead of silently dropping configuration. It does not modify platform settings or deploy. |

On loopback, `GET /api/chat` reports `mode: "demo"`. A message to the local coordinator returns an explicitly simulated reply; the peer stays unpaired. The demo does not read your real chats, start agents, upload files, call connected apps or persist records between restarts. A second copy started elsewhere has its own temporary data.

### Reproduce the GitHub Actions checks

The [workflow](../.github/workflows/ci.yml) checks out the pull request head SHA or the pushed `main` SHA with read-only repository access. It runs on Node 24 with no package installation, deployment or application credentials. Use a fresh Git checkout at the revision being reviewed. The archive check reads committed files, so it cannot see unstaged changes.

```sh
git rev-parse HEAD
export_dir="$(mktemp -d)"
git archive HEAD | tar -x -C "$export_dir"
node "$export_dir/scripts/check-share.mjs" --source
npm run lint
npm run build
node --check dist/server/index.js
test ! -e dist/.openai/hosting.json
npm test
npm run privacy
```

The Node suite covers owner access, report tickets, replay, project isolation and the packaging boundary. Use the [release checklist](PUBLIC_RELEASE.md) for a full history review. The hosted job does not run browser automation or verify a live deployment.

### Verify the public workspace

For the chat contract and demo data alone, run these from the repository root. They use isolated SQLite fixtures and neither call a model nor connect a peer.

```sh
npm run build
node --test tests/chat.test.mjs tests/demo-fixture.test.mjs
```

The **Keyboard review** fixture links to its own run (two assignments, five updates); **Handoff notes** has no such link. Use the [loopback chat walkthrough](examples.md#5-inspect-the-local-chat-then-create-one-synthetic-exchange) to verify a local reply, retry the same request and confirm that the original session still contains only two messages. By contrast, a hosted-mode fixture starts empty: the owner can create a session, but sending is unavailable. This does not test a hosted provider, a live runner or any external participant.

For optional visual acceptance, a separately installed Playwright and a Chromium that supports its sandbox are needed. Make Playwright resolvable by Node, build locally, then run `node scripts/check-demo-browser.mjs --deep`. The checks route synthetic requests through the built Worker and block external network access. They are not an account or hosting test; do not disable a browser sandbox to make them run.

### Optional: check hosted packaging entirely offline

Only do this **in a fresh, disposable extraction**; never upload the synthetic build or run it in an existing private checkout. This single command works in a terminal from the project root. It refuses to overwrite an existing source manifest, checks the missing and placeholder cases, builds with a synthetic ID, inspects the output and returns the folder to a build without a hosted identity. It checks **packaging**, not service access or ownership.

```sh
node --input-type=module -e "
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const p = '.openai/hosting.json';
const output = 'dist/.openai/hosting.json';
const build = (...args) => spawnSync(process.execPath, ['scripts/build.mjs', ...args], { stdio: 'inherit' }).status;
const check = (ok, why) => { if (ok === false) throw Error(why); };
check(existsSync(p) === false, 'Existing instance: stop and use a fresh extraction.');
check(build('--hosted') === 1, 'Missing manifest was not rejected.');
writeFileSync(p, readFileSync('.openai/hosting.example.json'), {flag:'wx'});
try {
  check(build('--hosted') === 1, 'Unchanged placeholder was not rejected.');
  writeFileSync(p, JSON.stringify({project_id:'local-synthetic-demo',d1:'DB'}));
  check(build('--hosted') === 0, 'Could not package the synthetic example.');
  check(existsSync('dist/server/index.js') && existsSync('dist/drizzle/0000_initial.sql'), 'Missing Worker or migration.');
  const result = JSON.parse(readFileSync(output, 'utf8'));
  check(result.project_id === 'local-synthetic-demo' && result.d1 === 'DB', 'Unexpected output manifest.');
} finally { unlinkSync(p); }
check(build() === 0 && existsSync(output) === false, 'Local build retained hosted state.');
console.log('Offline packaging checks passed; nothing was deployed.');
"
```

The two errors printed for the missing and placeholder manifests are intentional. A valid-looking dummy ID can build locally. Only the actual private hosting platform can confirm a real Site, its audience, the binding, migration application and owner configuration.

## Evidence and limits

On the v18 source baseline the clean-room check passed on **Linux, Node 24.24.0, npm 11.21.3**, with npm offline, no dependency install and no existing account configuration: all **49** tests passed, none skipped; the source checker completed; the loopback page returned HTTP 200 and its synthetic status contained six agent slots. The hosted build refused both an absent manifest and the unchanged placeholder, accepted a synthetic manifest locally, and a subsequent unconfigured local build removed the old output manifest. This is a dated baseline, not a fixed expected test count for future versions. Windows/macOS, another account, real D1 provisioning and a private hosting deployment were **not** exercised in that run.

### Before calling a particular hosted installation verified

- Confirm it is **your new private Site**, authenticated only through trusted Sites ingress, with an independent D1 `DB` and the signed-in owner configured securely. A build, a status code from the home page, or a local fixture is not enough.
- Confirm the authenticated owner can read it, a fresh `GET /api/status` returns `null`, and signed-out/unauthorized callers cannot read the timeline. A platform sign-in screen and an application 401/403 are not the same. Record which boundary actually denied access. Do not invite another user for this test.
- In the actual owner UI, check Chat, the selected-chat inspector, the two Agents views (Table/Kanban), language, theme and History. The hosted chat state should return `mode: "unconfigured"`, `send: false` under `capabilities`, and no working peer or external attachment route. An empty session created with owner permission is not a dispatched request. A checkpoint older than 120 seconds must no longer appear current. If authorized to persist synthetic data, also test a checkpoint, stream update, work CRUD/archive/restore and history. Exercise a scoped reporter only in a separately authorized setup; leave it disabled otherwise.
- Record environment, build/test result and the exact checks performed without IDs, tickets, raw request bodies or credentials. Mark unchecked items pending; do not use a second account, public endpoint or production data to manufacture a passing test.

## Verify composer feedback

Run `npm run build` then `node scripts/check-demo-browser.mjs --deep` in a clean tree with Playwright and Chromium. The local browser test delays a real fixture response, checks the input and button positions, verifies keyboard focus, and inspects the floating error and retry path. For a manual check, type a new draft while the first request is pending. On confirmation the second draft must still be in its original chat.

## Reproduce the v44 interface and media

The current synthetic gallery comes from 0.4.0. The v18, v29 and v36 media keep their original filenames and byte checks. Use revision 0.3.0 for the v36 capture script.

Use a clean extraction. `npm run demo:swarm` runs the public build and the same loopback preview with an extra Release review session. Open the printed URL in a fresh profile. A first saved coordinator message there schedules one synthetic sequence. A second send or replay does not start a duplicate run. No other chat starts that scenario. After a short local wait, observe six reported active, then five, four and finally zero. One of the six checks remains blocked. Reload and compare the selected chat, Inspector, Table, Kanban and History. Stop the process before restarting.

The ordinary demo and hosted HTTP contracts are unchanged. Only the optional loopback scenario adds a `simulation` phase to the example run response. It uses the existing assignment and direct-report endpoints with temporary tickets. While the replay is queued or playing, the visible client checks the selected run every 500 ms. Other linked runs refresh every five seconds while visible. Workspace requests the most recent 20 headers and reads up to three run details per pass, including the current selection. A pending scan with no active evidence continues at 500 ms intervals. A new active run can take several passes to appear. These UI reads have no relation to an external runner’s standby window.

For maintainers with Node 24+, a locally resolvable Playwright, sandbox-capable Chromium and FFmpeg with GIF palette filters, use a **new** sibling directory.

```sh
npm run build
node scripts/check-demo-browser.mjs --deep
node scripts/capture-v44.mjs ../dots-captures
```

Set `CHROME_PATH` to a local Chromium executable if needed. The capture script starts a fresh loopback server, blocks requests to other origins, performs the real form submission and clicks, takes seven PNGs and encodes a time-compressed 12-second GIF at 12 fps. It never installs dependencies or updates approved media automatically. Captures vary with local timestamps, fonts and animation phases. Review every image and every distinct animation frame, including any SVG references and metadata. New editions need new filenames and SHA-256 pins. Follow [the release checklist](PUBLIC_RELEASE.md).

The deep browser test separately injects stale, mismatched, offline and denied cases into isolated fixtures. It checks expiry and recovery, rejects conflicting evidence and compares individual slots across the avatar, Inspector, Table, Kanban and history after leaving Checkpoints. It checks visible SVG geometry and Inspector counts at 320, 390, 768 and 1440 CSS pixels with reduced motion, using English/dark and Indonesian/light cases. No staging account, private gateway or real phone is involved.

## Run the optional project catalog locally

Run `npm run demo:projects` on loopback to start a separate in-memory example. The entry point passes `--projects` to the existing preview server. The fixture links three projects to six chat UUIDs and keeps two additional records in Unassigned and Archive. No schema migration or hosted account is involved.

```sh
npm run build
node --test tests/demo-fixture.test.mjs
node scripts/check-demo-browser.mjs --projects
```

The browser check uses the same optional Playwright and sandboxed Chromium setup as the full `--deep` check. It exercises the built Worker against the project fixture in offline contexts at 320, 390, 768 and 1440 CSS pixels. It covers selection after rename and reload, keyboard disclosure, moving a chat to and from Archive, rejected cross-scope metadata and owner denial.

The catalog is a process-local overlay keyed by UUID. It never writes to the original transcripts or run links. Its bounded edit ledger remembers 512 changes per process. Refresh before retrying a conflicting edit. Restarting discards the ledger, aliases, assignments to projects and any new local chats. Archive is a reversible display category, not an access-control rule.

Session evidence belongs to the latest recorded coordinator message in that exact chat. Assignment evidence belongs to one run, slot, sequence and timestamp. The synthetic fixture provides those separate examples outside the Worker. An unrecognized model, missing effort or mismatched observation stays **Unknown** independently. Local text replies, assignment names and report summaries cannot create observations. The demo does not test provider execution or collect runtime telemetry.
