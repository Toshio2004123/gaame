CREATE TABLE kr_head (
  id INTEGER PRIMARY KEY CHECK(id=1),
  serial INTEGER NOT NULL CHECK(serial>0)
);
--> statement-breakpoint
CREATE TABLE kr_parts (
  n INTEGER PRIMARY KEY,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE kr_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  login TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  proof TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE kr_sessions (
  digest TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  expiry INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX kr_session_users ON kr_sessions(uid);
--> statement-breakpoint
CREATE TABLE kr_invitations (
  digest TEXT PRIMARY KEY NOT NULL,
  department TEXT NOT NULL,
  expiry INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE kr_uploads (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  item TEXT,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE kr_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  until_at INTEGER NOT NULL,
  requests INTEGER NOT NULL
);
