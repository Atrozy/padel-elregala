-- Padel Elregala database (Cloudflare D1, SQLite). There can be many ladders; each has its own players, matches and rules.
-- Dates are text in UTC, like 2026-12-31T18:20:11.000Z. Yes/no columns are 1/0.
-- Results are the truth. Ratings, ranks and points are worked out by the server from the results
-- every time something changes, and saved here so they can be read straight from the tables.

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

-- Login accounts.
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,               -- small letters
  password_hash  TEXT,                               -- never the password itself. Empty: the account came from the old system and has not logged in here yet
  from_firebase  INTEGER NOT NULL DEFAULT 0,
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TEXT,
  created_at     TEXT NOT NULL,
  last_login_at  TEXT,
  created_by     TEXT                                -- the admin who made this account for someone, if any
);

-- Phones and browsers that are logged in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS players (
  id           TEXT PRIMARY KEY,
  ladder_id    TEXT NOT NULL DEFAULT 'main',         -- the ladder this player is on. Someone in two ladders has a row in each
  name         TEXT NOT NULL,
  start_level  TEXT NOT NULL CHECK (start_level IN ('Silver', 'Gold', 'Platinum')),
  side         TEXT NOT NULL DEFAULT 'Both' CHECK (side IN ('Left', 'Right', 'Both')),
  away         INTEGER NOT NULL DEFAULT 0,           -- 1: left out of matchmaking
  user_id      TEXT,                                 -- the account that said "this is me"; empty until someone does
  email        TEXT,                                 -- type a login email here: that account gets this profile the next time it opens the app
  created_by   TEXT,                                 -- the account that added this player
  -- worked out by the server from the results:
  rating       INTEGER NOT NULL DEFAULT 0,
  rank         TEXT    NOT NULL DEFAULT '',
  played       INTEGER NOT NULL DEFAULT 0,
  wins         INTEGER NOT NULL DEFAULT 0,
  draws        INTEGER NOT NULL DEFAULT 0,
  losses       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS players_ladder_user ON players(ladder_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS players_ladder ON players(ladder_id);

-- Face photos, apart from the players so the ladder stays light.
CREATE TABLE IF NOT EXISTS photos (
  player_id   TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,                         -- small square JPEG as text
  updated_by  TEXT,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tournaments (
  id                TEXT PRIMARY KEY,
  ladder_id         TEXT NOT NULL DEFAULT 'main',
  name              TEXT NOT NULL,
  format            TEXT NOT NULL CHECK (format IN ('americano', 'mexicano', 'robin', 'knockout')),
  players_per_side  INTEGER NOT NULL CHECK (players_per_side IN (1, 2)),
  match_format      TEXT NOT NULL,                   -- g3 g5 g7 g9 = best of 3, 5, 7, 9 games
  courts            INTEGER NOT NULL DEFAULT 1,
  ranked            INTEGER NOT NULL DEFAULT 1,
  mode              TEXT,                            -- americano: mix or close
  fairness          TEXT,                            -- americano: total = closest matches overall (default), worst = no lopsided match
  seed              INTEGER,                         -- so the same draw can be made again
  total_rounds      INTEGER,
  top_group         INTEGER,                         -- two groups (saved with format 'mexicano'): the first so many players in the list are group 1
  star_matches      INTEGER,                         -- two groups: how many star matches
  started_at        TEXT NOT NULL,
  created_by        TEXT                             -- only this account and the admins enter its results
);

-- Who plays in a tournament.
CREATE TABLE IF NOT EXISTS tournament_players (
  tournament_id    TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id        TEXT NOT NULL REFERENCES players(id),
  position         INTEGER NOT NULL,                 -- order in the list
  joined_order     INTEGER,                          -- filled when the player arrived after the start
  withdrawn_order  INTEGER,                          -- filled when the player could not continue
  PRIMARY KEY (tournament_id, player_id)
);

-- Fixed pairs, for round robin and knockout.
CREATE TABLE IF NOT EXISTS tournament_teams (
  tournament_id  TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  team_no        INTEGER NOT NULL,
  seat           INTEGER NOT NULL,
  player_id      TEXT NOT NULL REFERENCES players(id),
  PRIMARY KEY (tournament_id, team_no, seat)
);

-- What happens in each round, in order: a match, a bye (a side that goes through without playing) or a player resting.
CREATE TABLE IF NOT EXISTS tournament_slots (
  tournament_id  TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round          INTEGER NOT NULL,                   -- 1 = first round
  slot           INTEGER NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('match', 'bye', 'rest', 'empty')),
  match_id       TEXT,
  player1_id     TEXT,
  player2_id     TEXT,
  PRIMARY KEY (tournament_id, round, slot)
);

CREATE TABLE IF NOT EXISTS matches (
  id                TEXT PRIMARY KEY,
  ladder_id         TEXT NOT NULL DEFAULT 'main',
  tournament_id     TEXT REFERENCES tournaments(id) ON DELETE CASCADE,
  round             INTEGER,
  court             INTEGER,
  format            TEXT NOT NULL,
  ranked            INTEGER NOT NULL DEFAULT 1,
  players_per_side  INTEGER NOT NULL CHECK (players_per_side IN (1, 2)),
  team_a_player1    TEXT REFERENCES players(id),
  team_a_player2    TEXT REFERENCES players(id),
  team_b_player1    TEXT REFERENCES players(id),
  team_b_player2    TEXT REFERENCES players(id),
  status            TEXT NOT NULL CHECK (status IN ('planned', 'playing', 'done')),
  result            TEXT,                            -- like 3-2
  winner            TEXT CHECK (winner IN ('A', 'B', 'draw')),
  planned_at        TEXT NOT NULL,
  finished_at       TEXT,
  play_order        INTEGER,                         -- results count for the ladder in this order
  point_log         TEXT NOT NULL DEFAULT '',        -- live scoring, point by point: 0 = team A, 1 = team B
  created_by        TEXT
);
CREATE INDEX IF NOT EXISTS matches_tournament ON matches(tournament_id);
CREATE INDEX IF NOT EXISTS matches_ladder ON matches(ladder_id);
CREATE INDEX IF NOT EXISTS tournaments_ladder ON tournaments(ladder_id);

-- The score of a finished match. One row for a best-of-games match, one row per set otherwise.
CREATE TABLE IF NOT EXISTS match_sets (
  match_id  TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  set_no    INTEGER NOT NULL,
  team_a    INTEGER NOT NULL,
  team_b    INTEGER NOT NULL,
  PRIMARY KEY (match_id, set_no)
);

-- What every player won or lost in every finished ranked match, and their rating before and after.
CREATE TABLE IF NOT EXISTS match_points (
  match_id       TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id      TEXT NOT NULL REFERENCES players(id),
  team           TEXT NOT NULL CHECK (team IN ('A', 'B')),
  points         INTEGER NOT NULL,
  rating_before  INTEGER,
  rating_after   INTEGER,
  rank_before    TEXT,
  rank_after     TEXT,
  PRIMARY KEY (match_id, player_id)
);
CREATE INDEX IF NOT EXISTS match_points_player ON match_points(player_id);

-- Ready-made tables to look at.
CREATE VIEW IF NOT EXISTS view_ladders AS
  SELECT l.name AS ladder, l.code, u.email AS created_by,
         (SELECT count(*) FROM members m WHERE m.ladder_id = l.id AND m.status = 'active') AS people,
         (SELECT count(*) FROM players p WHERE p.ladder_id = l.id) AS players,
         (SELECT count(*) FROM matches x WHERE x.ladder_id = l.id) AS matches, l.created_at
  FROM ladders l LEFT JOIN users u ON u.id = l.owner_user_id ORDER BY l.created_at;

CREATE VIEW IF NOT EXISTS view_members AS
  SELECT l.name AS ladder, u.email, m.role, m.status, p.name AS player, m.joined_at
  FROM members m JOIN ladders l ON l.id = m.ladder_id JOIN users u ON u.id = m.user_id
  LEFT JOIN players p ON p.ladder_id = m.ladder_id AND p.user_id = m.user_id
  ORDER BY l.name, m.role, u.email;

CREATE VIEW IF NOT EXISTS view_ladder AS
  SELECT l.name AS ladder, row_number() OVER (PARTITION BY p.ladder_id ORDER BY p.rating DESC, p.name) AS place,
         p.name, p.rating, p.rank, p.played, p.wins, p.draws, p.losses, p.start_level, p.side, p.away
  FROM players p JOIN ladders l ON l.id = p.ladder_id ORDER BY l.name, place;

CREATE VIEW IF NOT EXISTS view_matches AS
  SELECT l.name AS ladder, m.planned_at, t.name AS tournament, m.round, m.court, m.format,
         trim(coalesce(a1.name, '') || ' + ' || coalesce(a2.name, ''), ' +') AS team_a,
         trim(coalesce(b1.name, '') || ' + ' || coalesce(b2.name, ''), ' +') AS team_b,
         m.result, m.winner, m.status, m.ranked, m.finished_at, m.id
  FROM matches m
  JOIN ladders l ON l.id = m.ladder_id
  LEFT JOIN tournaments t ON t.id = m.tournament_id
  LEFT JOIN players a1 ON a1.id = m.team_a_player1 LEFT JOIN players a2 ON a2.id = m.team_a_player2
  LEFT JOIN players b1 ON b1.id = m.team_b_player1 LEFT JOIN players b2 ON b2.id = m.team_b_player2
  ORDER BY l.name, coalesce(m.play_order, 9e18), m.planned_at;

CREATE VIEW IF NOT EXISTS view_points AS
  SELECT l.name AS ladder, m.finished_at, t.name AS tournament, p.name AS player, mp.team, m.result, mp.points, mp.rating_before, mp.rating_after, mp.rank_after
  FROM match_points mp
  JOIN matches m ON m.id = mp.match_id
  JOIN ladders l ON l.id = m.ladder_id
  JOIN players p ON p.id = mp.player_id
  LEFT JOIN tournaments t ON t.id = m.tournament_id
  ORDER BY l.name, m.play_order, mp.team, p.name;
