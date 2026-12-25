CREATE TABLE kr_push_keys (
  id INTEGER PRIMARY KEY CHECK(id=1),
  public_key TEXT NOT NULL,
  signing_key TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE kr_push_devices (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES kr_sessions(digest) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  credential TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  cursor_at INTEGER NOT NULL,
  cursor_ids TEXT NOT NULL,
  nonce TEXT NOT NULL,
  retry_at INTEGER NOT NULL DEFAULT 0,
  last_error INTEGER NOT NULL DEFAULT 0
);
