-- Padel Elregala database (Cloudflare D1, SQLite).
-- Dates are text in UTC, like 2026-12-31T18:20:11.000Z. Yes/no columns are 1/0.
-- Results are the truth. Ratings, ranks and points are worked out by the server from the results
-- every time something changes, and saved here so they can be read straight from the tables.

-- One row: the ladder itself and its ranking rules.
CREATE TABLE IF NOT EXISTS ladder (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  name                  TEXT    NOT NULL,
  owner_user_id         TEXT    NOT NULL,            -- the main admin
  version               INTEGER NOT NULL DEFAULT 1,  -- goes up by one with every change; phones ask "anything newer than N?"
  min_build             INTEGER NOT NULL DEFAULT 0,  -- apps older than this are told to update
  latest_build          INTEGER NOT NULL DEFAULT 0,  -- the newest Android app; older apps show "Update" with the link below
  app_download_url      TEXT,                        -- where the newest Android app file can be downloaded
  cushion               INTEGER NOT NULL DEFAULT 0,  -- points of protection before dropping a rank (0, 20 or 40)
  singles_count         INTEGER NOT NULL DEFAULT 1,
  golden_point          INTEGER NOT NULL DEFAULT 1,
  max_points_best_of_3  INTEGER NOT NULL DEFAULT 30, -- the most one player can win or lose in a match
  max_points_best_of_5  INTEGER NOT NULL DEFAULT 40,
  max_points_best_of_7  INTEGER NOT NULL DEFAULT 50,
  max_points_best_of_9  INTEGER NOT NULL DEFAULT 60,
  score_counts          INTEGER NOT NULL DEFAULT 0,  -- 1: a 3-0 win is worth more than a 3-2 win
  partner_split         INTEGER NOT NULL DEFAULT 1,  -- 1: the stronger partner takes more of a loss
  updated_at            TEXT    NOT NULL
);

-- Login accounts.
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,               -- small letters
  password_hash  TEXT,                               -- never the password itself. Empty: the account came from the old system and has not logged in here yet
  from_firebase  INTEGER NOT NULL DEFAULT 0,
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TEXT,
  created_at     TEXT NOT NULL,
  last_login_at  TEXT
);

-- Phones and browsers that are logged in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- Extra admins. Add a row with someone's login email (small letters) to make them an admin.
CREATE TABLE IF NOT EXISTS admins (
  email     TEXT PRIMARY KEY,
  added_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id           TEXT PRIMARY KEY,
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
CREATE UNIQUE INDEX IF NOT EXISTS players_user ON players(user_id) WHERE user_id IS NOT NULL;

-- Face photos, apart from the players so the ladder stays light.
CREATE TABLE IF NOT EXISTS photos (
  player_id   TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,                         -- small square JPEG as text
  updated_by  TEXT,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tournaments (
  id                TEXT PRIMARY KEY,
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
CREATE VIEW IF NOT EXISTS view_ladder AS
  SELECT row_number() OVER (ORDER BY rating DESC, name) AS place, name, rating, rank, played, wins, draws, losses, start_level, side, away
  FROM players;

CREATE VIEW IF NOT EXISTS view_matches AS
  SELECT m.planned_at, t.name AS tournament, m.round, m.court, m.format,
         trim(coalesce(a1.name, '') || ' + ' || coalesce(a2.name, ''), ' +') AS team_a,
         trim(coalesce(b1.name, '') || ' + ' || coalesce(b2.name, ''), ' +') AS team_b,
         m.result, m.winner, m.status, m.ranked, m.finished_at, m.id
  FROM matches m
  LEFT JOIN tournaments t ON t.id = m.tournament_id
  LEFT JOIN players a1 ON a1.id = m.team_a_player1 LEFT JOIN players a2 ON a2.id = m.team_a_player2
  LEFT JOIN players b1 ON b1.id = m.team_b_player1 LEFT JOIN players b2 ON b2.id = m.team_b_player2
  ORDER BY coalesce(m.play_order, 9e18), m.planned_at;

CREATE VIEW IF NOT EXISTS view_points AS
  SELECT m.finished_at, t.name AS tournament, p.name AS player, mp.team, m.result, mp.points, mp.rating_before, mp.rating_after, mp.rank_after
  FROM match_points mp
  JOIN matches m ON m.id = mp.match_id
  JOIN players p ON p.id = mp.player_id
  LEFT JOIN tournaments t ON t.id = m.tournament_id
  ORDER BY m.play_order, mp.team, p.name;
