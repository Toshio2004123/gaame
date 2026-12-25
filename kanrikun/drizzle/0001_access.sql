ALTER TABLE kr_accounts ADD COLUMN last_login INTEGER;
--> statement-breakpoint
ALTER TABLE kr_invitations ADD COLUMN ref TEXT;
--> statement-breakpoint
ALTER TABLE kr_invitations ADD COLUMN issuer TEXT;
--> statement-breakpoint
ALTER TABLE kr_invitations ADD COLUMN login TEXT;
--> statement-breakpoint
ALTER TABLE kr_invitations ADD COLUMN employee TEXT;
--> statement-breakpoint
ALTER TABLE kr_invitations ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
--> statement-breakpoint
CREATE UNIQUE INDEX kr_invite_refs ON kr_invitations(ref);
--> statement-breakpoint
CREATE UNIQUE INDEX kr_invite_logins ON kr_invitations(login);
--> statement-breakpoint
CREATE TABLE kr_account_keys (
  uid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('backup','reset')),
  digest TEXT NOT NULL UNIQUE,
  issued_by TEXT NOT NULL,
  issued INTEGER NOT NULL,
  expiry INTEGER,
  PRIMARY KEY (uid,kind)
);
--> statement-breakpoint
CREATE TABLE kr_account_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  target TEXT NOT NULL,
  at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX kr_account_history_target ON kr_account_history(target,id);
