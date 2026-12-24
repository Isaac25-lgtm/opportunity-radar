-- Files to remove from storage. Each is deleted at once and once more an hour later, so an upload that was
-- still on its way when its document was deleted cannot leave a file behind.
CREATE TABLE file_deletions (
  storage_key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
-- Printing the same unchanged CV again within a day does not use another export.
ALTER TABLE cvs ADD COLUMN exported_at TEXT;
