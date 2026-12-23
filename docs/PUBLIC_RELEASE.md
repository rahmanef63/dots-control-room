# Public source release checklist

Releasing source is separate from deploying or sharing a live dashboard. The MIT-licensed source is a generic template; the runtime is private by default.

## Before distributing a source archive

- [ ] Confirm the intended release and audience, license and copyright notice. Review permissions for third-party materials.
- [ ] Run `npm test` and `npm run privacy`.
- [ ] Archive the approved source allowlist only. Include the sample manifest and LICENSE, not an actual hosting manifest. Exclude Git, credentials, environment files, generated files, database files, raw snapshots, logs, or screenshots from any private instance. The only media exception is the three reviewed synthetic v18 demo captures listed in the README.
- [ ] Unpack into a new directory; run `node scripts/check-share.mjs --source`. Review all fixtures and text. Optionally set `DOTS_PRIVATE_MARKERS` privately. Never commit or print the marker values.
- [ ] Review the two PNGs and the full animated GIF under `docs/media/`. Capture only the local synthetic v18 fixture: inspect the actual pixels and all distinct frames for private data, browser UI and third-party materials. Strip free-text metadata. A file being small, or having the right extension, is not approval.
- [ ] The scanner pins each exact path, SHA-256, byte length, format, dimensions and frame count. Treat these three exports as immutable. Simply replacing a pin will invalidate the older Git object during history audit. A future replacement needs its own review and tests that pin the previous version for **history only**, distinct from the current working tree and index. Never allow every file in a directory or rewrite history to silence a failed audit.
- [ ] Record the archive SHA-256 and confirm that the distributed artifact matches it.

## Before changing repository visibility

- [ ] Obtain owner authorization for the exact repository, visibility, and license.
- [ ] Run `node scripts/check-share.mjs --history` in the exact Git checkout. Review all reachable and remote refs, author/committer/signature metadata, commit messages, issues, releases, build artifacts and settings privately. Do not publish incomplete or failed audits.
- [ ] Keep the hosted dashboard, D1 instance, account configuration, and access private. Repository visibility changes do not authorize deployment or runtime access changes.
- [ ] Verify a fresh local replica; hosted installation requires separate owner-only Sites, D1, and secure runtime configuration. Do not claim independent-account hosted verification until it actually passes with synthetic records and owner-only access.

Automated checks are heuristics, not proof of license clearance or absence of undiscovered secrets. Review findings privately. Never put a secret into a public commit, issue, release note, or test log.
