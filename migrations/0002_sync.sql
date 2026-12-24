-- Sync between devices. server/records.ts holds the rules.

-- One row. "change" goes up with every accepted write, and each record keeps the number it was
-- written with, so a device can ask for everything after the last one it saw. After a point-in-time
-- restore, set "epoch" to a new value, so devices notice that the numbers went back.
CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  change INTEGER NOT NULL,
  epoch TEXT NOT NULL
);
INSERT INTO sync_state (id, change, epoch) VALUES (1, 0, lower(hex(randomblob(8))));

-- "head" is the undo history without its steps. "step_count" is how many steps belong to this
-- revision. "generation" changes when the steps were replaced rather than added to.
ALTER TABLE puzzles ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE puzzles ADD COLUMN change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE puzzles ADD COLUMN push_id TEXT;
ALTER TABLE puzzles ADD COLUMN head TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(head));
ALTER TABLE puzzles ADD COLUMN step_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE puzzles ADD COLUMN generation TEXT;
CREATE INDEX puzzles_by_change ON puzzles (change);

ALTER TABLE attempts ADD COLUMN change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN push_id TEXT;
ALTER TABLE attempts ADD COLUMN head TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(head));
ALTER TABLE attempts ADD COLUMN step_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN generation TEXT;
CREATE INDEX attempts_by_change ON attempts (change);

-- Undo steps, several to a row, because a long history would outgrow one row.
CREATE TABLE puzzle_steps (
  owner_id TEXT NOT NULL REFERENCES puzzles (id) ON DELETE CASCADE,
  start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  steps TEXT NOT NULL CHECK (json_valid(steps)),
  PRIMARY KEY (owner_id, start)
);
CREATE TABLE attempt_steps (
  owner_id TEXT NOT NULL REFERENCES attempts (id) ON DELETE CASCADE,
  start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  steps TEXT NOT NULL CHECK (json_valid(steps)),
  PRIMARY KEY (owner_id, start)
);

-- Rebuilt while still empty, to keep the whole record as JSON like the other tables.
DROP TABLE custom_objects;
CREATE TABLE custom_objects (
  id TEXT PRIMARY KEY,
  doc TEXT NOT NULL CHECK (json_valid(doc)),
  revision INTEGER NOT NULL,
  change INTEGER NOT NULL,
  push_id TEXT
);
CREATE INDEX custom_objects_by_change ON custom_objects (change);

-- Tells other devices what was deleted. Deleting a board takes its attempts with it.
CREATE TABLE deletions (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  change INTEGER NOT NULL,
  push_id TEXT,
  PRIMARY KEY (kind, id)
);
CREATE INDEX deletions_by_change ON deletions (change);
