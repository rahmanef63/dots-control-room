-- Owner-private local conversations. This migration creates no accounts, rows, grants or peers.
-- The existing one-private-database-per-instance tenancy applies to these records as well.
CREATE TABLE chat_sessions (
  id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  creation_fingerprint TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX chat_sessions_updated ON chat_sessions(updated_at DESC,id);
--> statement-breakpoint
CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','coordinator','peer')),
  text TEXT NOT NULL, timestamp TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('fixture','demo_local','owner_session')),
  target TEXT CHECK(target IN ('coordinator','peer')), state TEXT,
  reply_to TEXT UNIQUE REFERENCES chat_messages(id), write_id TEXT
);
--> statement-breakpoint
CREATE INDEX chat_messages_session ON chat_messages(session_id,timestamp);
