ALTER TABLE kr_uploads ADD COLUMN phase TEXT NOT NULL DEFAULT 'ready'
  CHECK (phase IN ('writing','ready','deleting') AND (item IS NULL OR phase='ready'));
--> statement-breakpoint
CREATE INDEX kr_uploads_staged ON kr_uploads(created) WHERE item IS NULL;
--> statement-breakpoint
CREATE TABLE kr_storage_usage (
  id INTEGER PRIMARY KEY CHECK (id=1),
  used INTEGER NOT NULL CHECK (used>=0),
  files INTEGER NOT NULL CHECK (files>=0)
);
--> statement-breakpoint
INSERT INTO kr_storage_usage(id,used,files)
SELECT 1,COALESCE(SUM(bytes),0),COUNT(*) FROM kr_uploads;
