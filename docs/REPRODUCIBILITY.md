# Reproducing a clean installation

Start from the new unconfigured source directory in [Setup](SETUP.md). Use a disposable copy, not a configured Site or a working database. This template has **no npm packages to install**. The Worker uses platform APIs; local tests use Node 24+ and an in-memory SQLite D1 adapter. Running a local check does not create a Site or provision D1.

## Offline acceptance

| Check | Command or observation | What a pass proves |
| --- | --- | --- |
| Contracts and UI | `npm test` | The Worker builds; request/response, SQL fixture and UI logic work in the tested local runtime. No real Sites sign-in, billing or D1 service is involved. |
| Share hygiene | `npm run privacy` on the unconfigured distributable | The checker did not match known private markers in its allowed files. It cannot clear Git history, prove provenance, or certify that secrets are absent. |
| Local build | `npm run build` | Produces `dist/server/index.js` and ordered SQL in `dist/drizzle/`. There is no hosted manifest unless an instance manifest was supplied. |
| Preview | `npm run dev`; then open the printed loopback URL | The page says DEMO; local `/api/status` starts with six synthetic slots. Unlike a new hosted DB, local preview seeds a fixture. Stop with Ctrl+C. |
| Unconfigured hosted build | `npm run build:hosted` **before** writing any real manifest | The command **must fail**. This is an expected protection, not proof of a broken download. Copying the literal placeholder unchanged must also fail. |

The demo does not read your real chats, start agents, call connected apps or persist records between restarts. A second copy started elsewhere has its own temporary data.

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
- In the actual owner UI, check Table/Kanban, language, theme and History. A checkpoint older than 120 seconds must no longer appear current. If authorized to persist synthetic data, also test a checkpoint, stream update, work CRUD/archive/restore and history. Exercise a scoped reporter only in a separately authorized setup; leave it disabled otherwise.
- Record environment, build/test result and the exact checks performed without IDs, tickets, raw request bodies or credentials. Mark unchecked items pending; do not use a second account, public endpoint or production data to manufacture a passing test.
