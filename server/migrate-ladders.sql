-- Run ONCE on a database made before build 24 (one ladder) to turn it into many ladders, then run schema.sql
-- for the new indexes and views. Nothing is deleted: the one ladder becomes the ladder with id 'main'.
-- One row: the app itself.
CREATE TABLE IF NOT EXISTS app (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  min_build         INTEGER NOT NULL DEFAULT 0,      -- apps older than this are told to update
  latest_build      INTEGER NOT NULL DEFAULT 0,      -- the newest Android app; older apps show "Update" with the link below
  app_download_url  TEXT,                            -- where the newest Android app file can be downloaded
  owner_user_id     TEXT                             -- the account that runs the app
);

-- One row per ladder: its name, the code people type to join it, and its ranking rules.
CREATE TABLE IF NOT EXISTS ladders (
  id                    TEXT PRIMARY KEY,
  code                  TEXT    NOT NULL UNIQUE,     -- small letters; written by whoever created the ladder
  name                  TEXT    NOT NULL,
  owner_user_id         TEXT    NOT NULL,            -- who created it: the main admin
  approval              INTEGER NOT NULL DEFAULT 0,  -- 0: anyone with the code is in straight away. 1: an admin lets each person in
  version               INTEGER NOT NULL DEFAULT 1,  -- goes up by one with every change; phones ask "anything newer than N?"
  cushion               INTEGER NOT NULL DEFAULT 0,  -- points of protection before dropping a rank (0, 20 or 40)
  singles_count         INTEGER NOT NULL DEFAULT 1,
  golden_point          INTEGER NOT NULL DEFAULT 1,
  max_points_best_of_3  INTEGER NOT NULL DEFAULT 30, -- the most one player can win or lose in a match
  max_points_best_of_5  INTEGER NOT NULL DEFAULT 40,
  max_points_best_of_7  INTEGER NOT NULL DEFAULT 50,
  max_points_best_of_9  INTEGER NOT NULL DEFAULT 60,
  score_counts          INTEGER NOT NULL DEFAULT 0,  -- 1: a 3-0 win is worth more than a 3-2 win
  partner_split         INTEGER NOT NULL DEFAULT 1,  -- 1: the stronger partner takes more of a loss
  created_at            TEXT    NOT NULL,
  updated_at            TEXT    NOT NULL
);

-- Who is in which ladder. To make someone an admin of a ladder, set role to admin on their row.
CREATE TABLE IF NOT EXISTS members (
  ladder_id  TEXT NOT NULL REFERENCES ladders(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending')),  -- pending: asked to join, waiting for an admin
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (ladder_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);

INSERT OR IGNORE INTO app (id, min_build, latest_build, app_download_url, owner_user_id)
  SELECT 1, min_build, latest_build, app_download_url, owner_user_id FROM ladder WHERE id = 1;
INSERT OR IGNORE INTO ladders (id, code, name, owner_user_id, approval, version, cushion, singles_count, golden_point,
    max_points_best_of_3, max_points_best_of_5, max_points_best_of_7, max_points_best_of_9, score_counts, partner_split, created_at, updated_at)
  SELECT 'main', 'elregala', name, owner_user_id, 0, version, cushion, singles_count, golden_point,
    max_points_best_of_3, max_points_best_of_5, max_points_best_of_7, max_points_best_of_9, score_counts, partner_split, updated_at, updated_at FROM ladder WHERE id = 1;
INSERT OR IGNORE INTO members (ladder_id, user_id, role, status, joined_at)
  SELECT 'main', owner_user_id, 'admin', 'active', updated_at FROM ladder WHERE id = 1 AND owner_user_id IN (SELECT id FROM users);
INSERT OR IGNORE INTO members (ladder_id, user_id, role, status, joined_at)
  SELECT 'main', u.id, 'admin', 'active', a.added_at FROM admins a JOIN users u ON u.email = lower(trim(a.email));
INSERT OR IGNORE INTO members (ladder_id, user_id, role, status, joined_at)
  SELECT 'main', p.user_id, 'member', 'active', p.created_at FROM players p WHERE p.user_id IN (SELECT id FROM users);
DROP VIEW IF EXISTS view_ladder;
DROP VIEW IF EXISTS view_matches;
DROP VIEW IF EXISTS view_points;
ALTER TABLE players ADD COLUMN ladder_id TEXT NOT NULL DEFAULT 'main';
ALTER TABLE tournaments ADD COLUMN ladder_id TEXT NOT NULL DEFAULT 'main';
ALTER TABLE matches ADD COLUMN ladder_id TEXT NOT NULL DEFAULT 'main';
ALTER TABLE users ADD COLUMN created_by TEXT;
DROP INDEX IF EXISTS players_user;
