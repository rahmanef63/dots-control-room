-- Schema-only. A private D1 per generated Site is the tenancy boundary.
CREATE TABLE snapshots (
  observed_at TEXT PRIMARY KEY,
  write_id TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  coordinator TEXT NOT NULL CHECK(coordinator IN ('running','queued','idle','done','blocked','unknown')),
  schema_v INTEGER NOT NULL CHECK(schema_v IN (1,2)),
  coordinator_report TEXT
);
--> statement-breakpoint
CREATE TABLE snapshot_agents (
  observed_at TEXT NOT NULL REFERENCES snapshots(observed_at) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 6),
  state TEXT NOT NULL CHECK(state IN ('running','queued','idle','done','blocked','unknown')),
  task TEXT NOT NULL,
  report_json TEXT,
  PRIMARY KEY(observed_at,slot)
);
--> statement-breakpoint
CREATE TABLE snapshot_work (
  observed_at TEXT NOT NULL REFERENCES snapshots(observed_at) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 7),
  title TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('running','queued','idle','done','blocked','unknown')),
  note TEXT NOT NULL,
  PRIMARY KEY(observed_at,position)
);
--> statement-breakpoint
CREATE TABLE work_items (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK(state IN ('queued','running','blocked','done')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  archived_at TEXT, version TEXT NOT NULL, creation_fingerprint TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX work_items_updated ON work_items(archived_at,updated_at DESC,id);
--> statement-breakpoint
CREATE TABLE runs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX runs_recent ON runs(created_at DESC,id);
--> statement-breakpoint
CREATE TABLE assignments (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 6),
  task TEXT NOT NULL, ticket_digest TEXT NOT NULL,
  PRIMARY KEY(run_id,slot)
);
--> statement-breakpoint
CREATE TABLE agent_reports (
  run_id TEXT NOT NULL, slot INTEGER NOT NULL,
  seq INTEGER NOT NULL CHECK(seq BETWEEN 1 AND 12),
  state TEXT NOT NULL CHECK(state IN ('running','blocked','done')),
  summary TEXT, next_step TEXT, received_at TEXT NOT NULL,
  fingerprint TEXT NOT NULL, write_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY(run_id,slot,seq), FOREIGN KEY(run_id,slot) REFERENCES assignments(run_id,slot) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE report_steps (
  run_id TEXT NOT NULL, slot INTEGER NOT NULL, seq INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 5),
  label TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('queued','running','blocked','done')),
  at TEXT, result TEXT,
  PRIMARY KEY(run_id,slot,seq,position),
  FOREIGN KEY(run_id,slot,seq) REFERENCES agent_reports(run_id,slot,seq) ON DELETE CASCADE
);
