import { TIERS } from '../../src/engine/constants';
import { computeLadder } from '../../src/engine/rating';
import { winnerOf } from '../../src/engine/scoring';
import type { Format, Match, Player, RoundEntry, Settings, Side, StartTier, Tournament } from '../../src/engine/types';

/** Everything on one ladder, in the shapes the app works with. */
export type PointRow = { player: string; team: 'A' | 'B'; points: number; from: number | null; to: number | null; rankFrom: string | null; rankTo: string | null };
export type Snapshot = {
  /** Which ladder this is. */
  id: string;
  /** What people type to join it. */
  code: string;
  /** true: an admin lets each new person in. */
  approval: boolean;
  /** How many people asked to join and are waiting. */
  pending: number;
  version: number;
  name: string;
  ownerUid: string;
  minBuild: number;
  latestBuild: number;
  appUrl: string | null;
  /** The accounts (ids) that are admins of this ladder, besides its owner. */
  admins: string[];
  /** Changes whenever a face photo changes, so phones know when to fetch the photos again. */
  photoStamp: string;
  settings: Settings;
  players: Player[];
  matches: Match[];
  tournaments: Tournament[];
  /** Per finished match: what each player won or lost, with the rating before and after. */
  detail: Record<string, PointRow[]>;
};

type Row = Record<string, unknown>;
const LEVELS: Record<StartTier, string> = { 1: 'Silver', 2: 'Gold', 3: 'Platinum' };
const levelOf = (name: unknown): StartTier => (name === 'Platinum' ? 3 : name === 'Gold' ? 2 : 1);
export const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (text: unknown): number => (typeof text === 'string' ? Date.parse(text) : 0);
const yes = (v: unknown): boolean => v === 1 || v === true;
const bit = (v: boolean | undefined): number => (v ? 1 : 0);

export async function load(db: D1Database, id: string): Promise<Snapshot | null> {
  const [ladder, app, members, players, tournaments, tPlayers, tTeams, tSlots, matches, sets, points, photos] = (await db.batch([
    db.prepare('SELECT * FROM ladders WHERE id = ?1').bind(id),
    db.prepare('SELECT * FROM app WHERE id = 1'),
    db.prepare('SELECT user_id, role, status FROM members WHERE ladder_id = ?1').bind(id),
    db.prepare('SELECT * FROM players WHERE ladder_id = ?1 ORDER BY name COLLATE NOCASE').bind(id),
    db.prepare('SELECT * FROM tournaments WHERE ladder_id = ?1 ORDER BY started_at').bind(id),
    db.prepare('SELECT x.* FROM tournament_players x JOIN tournaments t ON t.id = x.tournament_id WHERE t.ladder_id = ?1 ORDER BY x.tournament_id, x.position').bind(id),
    db.prepare('SELECT x.* FROM tournament_teams x JOIN tournaments t ON t.id = x.tournament_id WHERE t.ladder_id = ?1 ORDER BY x.tournament_id, x.team_no, x.seat').bind(id),
    db.prepare('SELECT x.* FROM tournament_slots x JOIN tournaments t ON t.id = x.tournament_id WHERE t.ladder_id = ?1 ORDER BY x.tournament_id, x.round, x.slot').bind(id),
    db.prepare('SELECT * FROM matches WHERE ladder_id = ?1 ORDER BY planned_at').bind(id),
    db.prepare('SELECT x.* FROM match_sets x JOIN matches m ON m.id = x.match_id WHERE m.ladder_id = ?1 ORDER BY x.match_id, x.set_no').bind(id),
    db.prepare('SELECT x.* FROM match_points x JOIN matches m ON m.id = x.match_id WHERE m.ladder_id = ?1 ORDER BY x.match_id, x.team, x.player_id').bind(id),
    db.prepare('SELECT count(*) AS n, max(x.updated_at) AS last FROM photos x JOIN players p ON p.id = x.player_id WHERE p.ladder_id = ?1').bind(id),
  ])).map((r) => r.results as Row[]);
  const l = ladder[0];
  if (!l) return null;

  const group = <T>(rows: Row[], key: string): Map<string, Row[]> => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const k = r[key] as string;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
    return map;
  };
  const setsOf = group(sets, 'match_id');
  const pointsOf = group(points, 'match_id');
  const playersOf = group(tPlayers, 'tournament_id');
  const teamsOf = group(tTeams, 'tournament_id');
  const slotsOf = group(tSlots, 'tournament_id');

  const detail: Snapshot['detail'] = {};
  const outMatches = matches.map((r): Match => {
    const per = r.players_per_side === 1 ? 1 : 2;
    const seat = (x: unknown) => (typeof x === 'string' && x ? x : null);
    const s = setsOf.get(r.id as string);
    const m: Match = {
      id: r.id as string,
      a: [seat(r.team_a_player1), seat(r.team_a_player2)].slice(0, per),
      b: [seat(r.team_b_player1), seat(r.team_b_player2)].slice(0, per),
      format: r.format as Format, ranked: yes(r.ranked), at: ms(r.planned_at), history: (r.point_log as string) ?? '',
      score: s ? s.map((x) => [x.team_a as number, x.team_b as number]) : null,
      doneSeq: (r.play_order as number | null) ?? null, doneAt: r.finished_at ? ms(r.finished_at) : null,
    };
    if (r.created_by) m.by = r.created_by as string;
    if (r.tournament_id) m.tournamentId = r.tournament_id as string;
    if (typeof r.round === 'number') m.round = r.round;
    if (typeof r.court === 'number') m.court = r.court;
    const p = pointsOf.get(m.id);
    if (p) {
      m.points = Object.fromEntries(p.map((x) => [x.player_id as string, x.points as number]));
      detail[m.id] = p.map((x) => ({
        player: x.player_id as string, team: x.team as 'A' | 'B', points: x.points as number,
        from: (x.rating_before as number | null) ?? null, to: (x.rating_after as number | null) ?? null,
        rankFrom: (x.rank_before as string | null) ?? null, rankTo: (x.rank_after as string | null) ?? null,
      }));
    }
    return m;
  });

  const outTournaments = tournaments.map((r): Tournament => {
    const id = r.id as string;
    const members = playersOf.get(id) ?? [];
    const rounds: Tournament['rounds'] = [];
    for (const s of slotsOf.get(id) ?? []) {
      const i = (s.round as number) - 1;
      while (rounds.length <= i) rounds.push({ matches: [], resting: [] });
      const ids = [s.player1_id, s.player2_id].filter((x): x is string => typeof x === 'string' && !!x);
      if (s.kind === 'match') rounds[i].matches.push({ matchId: s.match_id as string });
      else if (s.kind === 'bye') rounds[i].matches.push({ bye: ids });
      else if (s.kind === 'rest') rounds[i].resting.push(...ids);
    }
    const t: Tournament = {
      id, name: r.name as string, perSide: r.players_per_side === 1 ? 1 : 2, format: r.format as Tournament['format'],
      matchFormat: r.match_format as Format, courts: r.courts as number, playerIds: members.map((x) => x.player_id as string),
      ranked: yes(r.ranked), at: ms(r.started_at), rounds,
    };
    if (typeof r.total_rounds === 'number') t.totalRounds = r.total_rounds;
    if (r.mode) t.mode = r.mode as Tournament['mode'];
    if (r.fairness === 'worst') t.fair = 'worst';
    // Two groups is saved as format 'mexicano' with its group size: the format column only allows the four older names.
    if (typeof r.top_group === 'number') { t.format = 'stars'; t.top = r.top_group; t.stars = typeof r.star_matches === 'number' ? r.star_matches : 0; }
    if (typeof r.seed === 'number') t.seed = r.seed;
    if (r.created_by) t.by = r.created_by as string;
    const ordered = (key: string) => members.filter((x) => x[key] != null).sort((x, y) => (x[key] as number) - (y[key] as number)).map((x) => x.player_id as string);
    if (ordered('withdrawn_order').length) t.withdrawn = ordered('withdrawn_order');
    if (ordered('joined_order').length) t.joined = ordered('joined_order');
    const teams = teamsOf.get(id);
    if (teams) {
      t.teams = [];
      for (const x of teams) (t.teams[x.team_no as number] ??= []).push(x.player_id as string);
    }
    return t;
  });

  return {
    id, code: l.code as string, approval: yes(l.approval), pending: members.filter((m) => m.status === 'pending').length,
    version: l.version as number, name: l.name as string, ownerUid: l.owner_user_id as string,
    minBuild: (app[0]?.min_build as number) ?? 0, latestBuild: (app[0]?.latest_build as number) ?? 0, appUrl: (app[0]?.app_download_url as string | null) ?? null,
    admins: members.filter((m) => m.role === 'admin' && m.status === 'active').map((m) => m.user_id as string),
    photoStamp: `${id}:${photos[0]?.n ?? 0}/${photos[0]?.last ?? ''}`,
    settings: {
      cushion: l.cushion as Settings['cushion'], singlesCount: yes(l.singles_count), goldenPoint: yes(l.golden_point),
      maxPoints: { g3: l.max_points_best_of_3 as number, g5: l.max_points_best_of_5 as number, g7: l.max_points_best_of_7 as number, g9: l.max_points_best_of_9 as number },
      scoreCounts: yes(l.score_counts), partnerSplit: yes(l.partner_split),
    },
    players: players.map((r): Player => {
      const p: Player = { id: r.id as string, name: r.name as string, start: levelOf(r.start_level), side: r.side as Side, away: yes(r.away) };
      if (r.created_by) p.by = r.created_by as string;
      if (r.user_id) p.uid = r.user_id as string;
      p.stats = { rating: r.rating as number, rank: r.rank as string, played: r.played as number, wins: r.wins as number, draws: r.draws as number, losses: r.losses as number };
      return p;
    }),
    matches: outMatches, tournaments: outTournaments, detail,
  };
}

/** Replay every result and put the outcome on the players and matches. */
export function withOutcome(s: Snapshot): Snapshot {
  const ladder = computeLadder(s);
  const detail: Snapshot['detail'] = {};
  const players = s.players.map((p): Player => {
    const r = ladder.ratings[p.id];
    return { ...p, stats: { rating: r.rating, rank: TIERS[r.tier].name, played: r.wins + r.draws + r.losses, wins: r.wins, draws: r.draws, losses: r.losses } };
  });
  const matches = s.matches.map((m): Match => {
    const { points: _old, ...rest } = m;
    const rated = ladder.rated[m.id];
    if (!rated) return rest;
    const rows: PointRow[] = [];
    for (const [ids, team] of [[m.a, 'A'], [m.b, 'B']] as const)
      for (const id of ids) {
        const c = id ? rated.perPlayer[id] : undefined;
        if (!id || !c) continue;
        rows.push({
          player: id, team, points: c.delta, from: c.from ?? null, to: c.to ?? null,
          rankFrom: c.tierFrom === undefined ? null : TIERS[c.tierFrom].name, rankTo: c.tierTo === undefined ? null : TIERS[c.tierTo].name,
        });
      }
    detail[m.id] = rows;
    return { ...rest, points: Object.fromEntries(rows.map((r) => [r.player, r.points])) };
  });
  return { ...s, players, matches, detail };
}

const same = (x: unknown, y: unknown): boolean => JSON.stringify(x) === JSON.stringify(y);
const bare = <T extends { stats?: unknown; points?: unknown }>(x: T): string => {
  const { stats: _s, points: _p, ...rest } = x;
  return JSON.stringify(rest);
};

/**
 * The statements that turn what is saved (`before`) into `after`. Only what changed is written.
 * Rows travel as one JSON text per table, so a save is a handful of statements however much changed.
 * The first statement fails when someone else saved in between, which undoes the whole save: the caller tries again.
 */
export function saveStatements(db: D1Database, before: Snapshot, after: Snapshot, now: number): D1PreparedStatement[] {
  const at = iso(now);
  const nil = (v: unknown) => (v === undefined ? null : v);
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const rows: Record<string, unknown[][]> = { players: [], tournaments: [], tournament_players: [], tournament_teams: [], tournament_slots: [], matches: [], match_sets: [], match_points: [] };
  const gone: Record<string, string[]> = { tournament_children: [], match_sets: [], match_points: [], matches: [], tournaments: [], players: [] };

  const oldPlayers = byId(before.players);
  for (const p of after.players) {
    const was = oldPlayers.get(p.id);
    const st = p.stats ?? { rating: 0, rank: '', played: 0, wins: 0, draws: 0, losses: 0 };
    if (was && same(was, p)) continue;
    rows.players.push([p.id, after.id, p.name, LEVELS[p.start], p.side, bit(p.away), nil(p.uid), nil(p.by), st.rating, st.rank, st.played, st.wins, st.draws, st.losses, at, at]);
  }

  const oldTournaments = byId(before.tournaments);
  for (const t of after.tournaments) {
    const was = oldTournaments.get(t.id);
    oldTournaments.delete(t.id);
    if (was && same(was, t)) continue;
    rows.tournaments.push([t.id, after.id, t.name, t.format === 'stars' ? 'mexicano' : t.format, t.perSide, t.matchFormat, t.courts, bit(t.ranked), nil(t.mode), nil(t.seed), nil(t.totalRounds), iso(t.at), nil(t.by), t.fair === 'worst' ? 'worst' : null, t.format === 'stars' ? t.top ?? 0 : null, t.format === 'stars' ? t.stars ?? 0 : null]);
    if (was) gone.tournament_children.push(t.id);
    const order = (list: string[] | undefined, id: string) => { const i = (list ?? []).indexOf(id); return i < 0 ? null : i + 1; };
    [...new Set(t.playerIds)].forEach((id, i) => rows.tournament_players.push([t.id, id, i + 1, order(t.joined, id), order(t.withdrawn, id)]));
    (t.teams ?? []).forEach((team, n) => team.forEach((id, seat) => rows.tournament_teams.push([t.id, n, seat, id])));
    t.rounds.forEach((round, r) => {
      let slot = 0;
      const add = (kind: string, matchId: string | null, ids: string[]) => rows.tournament_slots.push([t.id, r + 1, ++slot, kind, matchId, ids[0] ?? null, ids[1] ?? null]);
      for (const e of round.matches as RoundEntry[]) {
        if ('matchId' in e) add('match', e.matchId, []);
        else add(e.bye.length ? 'bye' : 'empty', null, e.bye);
      }
      for (const id of round.resting) add('rest', null, [id]);
      // A round with nothing in it still has to come back as a round.
      if (!slot) add('empty', null, []);
    });
  }

  const oldMatches = byId(before.matches);
  for (const m of after.matches) {
    const was = oldMatches.get(m.id);
    oldMatches.delete(m.id);
    const detail = after.detail[m.id] ?? [];
    if (!was || bare(was) !== bare(m)) {
      const w = m.score ? winnerOf(m.score, m.format) : null;
      rows.matches.push([
        m.id, after.id, nil(m.tournamentId), nil(m.round), nil(m.court), m.format, bit(m.ranked), m.a.length === 1 ? 1 : 2, nil(m.a[0]), nil(m.a[1]), nil(m.b[0]), nil(m.b[1]),
        m.score && m.doneSeq !== null ? 'done' : m.history ? 'playing' : 'planned',
        m.score ? m.score.map(([a, b]) => `${a}-${b}`).join(' ') : null,
        w === null || w === undefined ? null : w === 0 ? 'A' : w === 1 ? 'B' : 'draw',
        iso(m.at), m.doneAt === null ? null : iso(m.doneAt), m.doneSeq, m.history, nil(m.by),
      ]);
      if (!was || !same(was.score, m.score)) {
        if (was?.score) gone.match_sets.push(m.id);
        (m.score ?? []).forEach(([a, b], i) => rows.match_sets.push([m.id, i + 1, a, b]));
      }
    }
    if (!same(before.detail[m.id] ?? [], detail)) {
      if (before.detail[m.id]) gone.match_points.push(m.id);
      for (const r of detail) rows.match_points.push([m.id, r.player, r.team, r.points, r.from, r.to, r.rankFrom, r.rankTo]);
    }
  }
  gone.matches = [...oldMatches.keys()];
  gone.tournaments = [...oldTournaments.keys()];
  const kept = new Set(after.players.map((p) => p.id));
  gone.players = [...oldPlayers.keys()].filter((id) => !kept.has(id));

  const out: D1PreparedStatement[] = [];
  const insert = (table: string, columns: string[], conflict = '') => {
    if (!rows[table].length) return;
    const picks = columns.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ');
    out.push(db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) SELECT ${picks} FROM json_each(?1) WHERE true ${conflict}`).bind(JSON.stringify(rows[table])));
  };
  const upsert = (table: string, columns: string[], keep: string[] = []) =>
    // A row of another ladder is never touched, whatever id a phone sends.
    insert(table, columns, `ON CONFLICT(id) DO UPDATE SET ${columns.filter((c) => c !== 'id' && c !== 'ladder_id' && !keep.includes(c)).map((c) => `${c} = excluded.${c}`).join(', ')} WHERE ${table}.ladder_id = excluded.ladder_id`);
  const remove = (table: string, column: string, ids: string[]) => {
    if (!ids.length) return;
    const own = ['players', 'tournaments', 'matches'].includes(table) ? ' AND ladder_id = ?2' : '';
    const st = db.prepare(`DELETE FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?1))${own}`);
    out.push(own ? st.bind(JSON.stringify(ids), after.id) : st.bind(JSON.stringify(ids)));
  };

  // Players first: matches and tournaments point at them.
  upsert('players', ['id', 'ladder_id', 'name', 'start_level', 'side', 'away', 'user_id', 'created_by', 'rating', 'rank', 'played', 'wins', 'draws', 'losses', 'created_at', 'updated_at'], ['created_at']);
  upsert('tournaments', ['id', 'ladder_id', 'name', 'format', 'players_per_side', 'match_format', 'courts', 'ranked', 'mode', 'seed', 'total_rounds', 'started_at', 'created_by', 'fairness', 'top_group', 'star_matches']);
  for (const table of ['tournament_players', 'tournament_teams', 'tournament_slots']) remove(table, 'tournament_id', gone.tournament_children);
  insert('tournament_players', ['tournament_id', 'player_id', 'position', 'joined_order', 'withdrawn_order']);
  insert('tournament_teams', ['tournament_id', 'team_no', 'seat', 'player_id']);
  insert('tournament_slots', ['tournament_id', 'round', 'slot', 'kind', 'match_id', 'player1_id', 'player2_id']);
  upsert('matches', ['id', 'ladder_id', 'tournament_id', 'round', 'court', 'format', 'ranked', 'players_per_side', 'team_a_player1', 'team_a_player2', 'team_b_player1', 'team_b_player2',
    'status', 'result', 'winner', 'planned_at', 'finished_at', 'play_order', 'point_log', 'created_by']);
  remove('match_sets', 'match_id', gone.match_sets);
  insert('match_sets', ['match_id', 'set_no', 'team_a', 'team_b']);
  remove('match_points', 'match_id', gone.match_points);
  insert('match_points', ['match_id', 'player_id', 'team', 'points', 'rating_before', 'rating_after', 'rank_before', 'rank_after']);
  // What is gone. Sets, points and the rows of a tournament go with their match or tournament.
  remove('matches', 'id', gone.matches);
  remove('tournaments', 'id', gone.tournaments);
  remove('players', 'id', gone.players);

  if (!same(before.settings, after.settings)) {
    const s = after.settings;
    const max = { g3: 30, g5: 40, g7: 50, g9: 60, ...(s.maxPoints ?? {}) };
    out.push(db.prepare(
      'UPDATE ladders SET cushion = ?, singles_count = ?, golden_point = ?, max_points_best_of_3 = ?, max_points_best_of_5 = ?, max_points_best_of_7 = ?, max_points_best_of_9 = ?, score_counts = ?, partner_split = ? WHERE id = ?',
    ).bind(s.cushion, bit(s.singlesCount), bit(s.goldenPoint), max.g3, max.g5, max.g7, max.g9, bit(s.scoreCounts), bit(s.partnerSplit ?? true), after.id));
  }
  if (!out.length) return out;
  // version is NOT NULL: when the saved version is no longer the one this save started from, this fails and nothing is written.
  out.unshift(db.prepare('UPDATE ladders SET version = CASE WHEN version = ?1 THEN version + 1 ELSE NULL END, updated_at = ?2 WHERE id = ?3').bind(before.version, at, after.id));
  return out;
}
