/**
 * Saved data. The ladder is always replayed from starting tiers and results; on a shared ladder the outcome
 * (each player's `stats`, each match's `points`) is also written to the database, see `withStats`.
 */
export type Tier = 0 | 1 | 2 | 3 | 4; // Bronze to Diamond
export type StartTier = 1 | 2 | 3; // Silver, Gold, Platinum
export type Format = 'g3' | 'g5' | 'g7' | 'g9' | 'bo3' | 'set' | 'p32' | 'p24' | 'p16';
export type Side = 'Left' | 'Right' | 'Both';
export type SetScore = [number, number];
export type Team = 0 | 1; // 0 = team A, 1 = team B

/** A player's place on the ladder as written to the database. */
export type SavedStats = { rating: number; rank: string; played: number; wins: number; draws: number; losses: number };

export type Player = {
  id: string;
  name: string;
  start: StartTier;
  side: Side;
  away: boolean;

  /** Shared ladders: who created this profile, and who said "this is me". */
  by?: string;
  uid?: string;
  /** Shared ladders: the result of the replay, as saved in the database. */
  stats?: SavedStats;
};

export type Match = {
  id: string;
  a: (string | null)[];
  b: (string | null)[];
  format: Format;
  ranked: boolean;
  at: number; // planned time
  history: string; // live points, '0' = team A, '1' = team B
  score: SetScore[] | null;
  doneSeq: number | null; // replay order
  doneAt: number | null;
  tournamentId?: string;
  round?: number;
  court?: number;
  /** Shared ladders: who created the match. Only they (and the organiser) can score it. */
  by?: string;
  /** Shared ladders: what each player won or lost in this match, as saved in the database. */
  points?: Record<string, number>;
};

/** 'stars': two groups by level, one set of courts each, and star matches where the best of group 2 plays up. */
export type TournamentFormat = 'americano' | 'mexicano' | 'stars' | 'robin' | 'knockout';
/** 'half' and 'little': you partner only the players near your own level (see `nearPlan`). */
export type AmericanoMode = 'mix' | 'close' | 'half' | 'little';
export type Pairing = 'balanced' | 'close' | 'pick';
/** How an Americano picks opponents: the smallest gaps added up, or the biggest single gap kept as small as possible. */
export type Fairness = 'total' | 'worst';

export type RoundEntry = { matchId: string } | { bye: string[] };
export type TournamentRound = { matches: RoundEntry[]; resting: string[] };

export type Tournament = {
  id: string;
  name: string;
  perSide: 1 | 2;
  format: TournamentFormat;
  matchFormat: Format;
  courts: number;
  playerIds: string[];
  ranked: boolean;
  at: number;
  totalRounds?: number;
  rounds: TournamentRound[];
  /** Americano: everyone mixes, or close ranks play together. */
  mode?: AmericanoMode;
  /** Americano: how opponents are picked. Missing means 'total'. */
  fair?: Fairness;
  /** Two groups: the first `top` players of `playerIds` are group 1. */
  top?: number;
  /** Two groups: how many star matches are played. */
  stars?: number;
  /** Fixed sides for round robin and knockout. */
  teams?: string[][];
  /** Seed of the draw, so the same draw can be made again. */
  seed?: number;
  /** Players who left during the tournament (injury). Their finished matches stay; they are in no later match. */
  withdrawn?: string[];
  /** Players who arrived after the start. They are in `playerIds` too. */
  joined?: string[];
  /** Shared ladders: who created the tournament. Only they (and the organiser) can score it. */
  by?: string;
};

/** The most points one player can win or lose in a match, by match length. */
export type MaxPoints = { g3: number; g5: number; g7: number; g9: number };
export type Settings = {
  cushion: 0 | 20 | 40; singlesCount: boolean; goldenPoint: boolean;
  /** Missing in ladders saved before these existed: read them through `pointRules`. */
  maxPoints?: MaxPoints;
  /** The score changes the points: the closest win is worth 60% of a whitewash. */
  scoreCounts?: boolean;
  /** The higher-rated partner takes more of a loss and less of a win. */
  partnerSplit?: boolean;
};

export type AppData = {
  version: 1;
  players: Player[];
  matches: Match[];
  tournaments: Tournament[];
  settings: Settings;
  meId: string | null;
  seq: number;
};

export const emptyData = (): AppData => ({
  version: 1,
  players: [],
  matches: [],
  tournaments: [],
  settings: { cushion: 20, singlesCount: true, goldenPoint: true, maxPoints: { g3: 30, g5: 40, g7: 50, g9: 60 }, scoreCounts: false, partnerSplit: true },
  meId: null,
  seq: 0,
});
