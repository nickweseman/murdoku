-- Each row keeps its full record as JSON in "doc", checked by the schemas in src/model.
-- The other columns are copies used for listing, filtering and spotting conflicting edits.

CREATE TABLE puzzles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  book TEXT,
  case_number TEXT,
  difficulty TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'ready')),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  version INTEGER NOT NULL,
  doc TEXT NOT NULL CHECK (json_valid(doc)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX puzzles_by_update ON puzzles (archived, updated_at DESC);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  puzzle_id TEXT NOT NULL REFERENCES puzzles (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('in-progress', 'finished', 'abandoned')),
  revision INTEGER NOT NULL,
  doc TEXT NOT NULL CHECK (json_valid(doc)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX attempts_by_puzzle ON attempts (puzzle_id, updated_at DESC);

CREATE TABLE photo_imports (
  id TEXT PRIMARY KEY,
  puzzle_id TEXT REFERENCES puzzles (id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('captured', 'read', 'partial', 'failed', 'accepted')),
  doc TEXT NOT NULL CHECK (json_valid(doc)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- The picture itself is in R2 under the key "pictures/<id>".
CREATE TABLE pictures (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('page', 'object', 'portrait')),
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Custom palette objects, available to every board.
CREATE TABLE custom_objects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT,
  picture_id TEXT REFERENCES pictures (id),
  can_be_occupied INTEGER CHECK (can_be_occupied IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value)),
  updated_at TEXT NOT NULL
);
