import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { Avatar } from '@/components/Avatar';
import { Court } from '@/components/Court';
import { useTeamName } from '@/components/MatchRow';
import { PlayerPicker } from '@/components/PlayerPicker';
import { ResultEntry } from '@/components/ResultEntry';
import { TierLabel } from '@/components/TierBadge';
import { Button, Card, Empty, Header, IconButton, Screen, SectionTitle, Segmented, T, Tag, signed } from '@/components/ui';
import {
  FORMATS, FORMAT_ORDER, TIERS, average, fillMatch, isDone, matchLevel, recentMeetings, splitTeams, stakes,
  undoBlocked, type Format, type Match, type MatchRating, type Team,
} from '@/engine';
import { useData, useLadder, usePlayerMap, usePermissions, useStore } from '@/store';
import { fonts, useTheme } from '@/theme';

export default function MatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const ladder = useLadder();
  const players = usePlayerMap();
  const teamName = useTeamName();
  const { updateMatch, deleteMatch, undoResult } = useStore.getState();
  const perms = usePermissions();
  const [seat, setSeat] = useState<{ team: Team; index: number } | null>(null);
  const [entering, setEntering] = useState(false);
  const match = data.matches.find((m) => m.id === id);

  if (!match) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="Match" back />
        <Empty title="This match is gone" text="It was deleted. Go back to make a new one." />
      </Screen>
    );
  }

  const tournament = data.tournaments.find((x) => x.id === match.tournamentId);
  const ids = [...match.a, ...match.b].filter((i): i is string => !!i);
  const full = ids.length === match.a.length + match.b.length;
  const done = isDone(match);
  const live = !done && match.history.length > 0;
  const can = perms.canScore(match); // in a shared group: only whoever created it, or the organiser
  const fixed = !!tournament || !can; // tournament matches keep their players and format
  const doubles = match.a.length === 2;
  const counts = match.ranked && (doubles || data.settings.singlesCount);
  const level = ids.length ? matchLevel(ids, ladder.ratings) : undefined;
  const stake = full ? stakes(match.a as string[], match.b as string[], ladder.ratings, counts, match.format, data.settings) : null;
  const names: [string, string] = [teamName(match.a), teamName(match.b)];

  const setPlayer = (playerId: string | null) => {
    if (!seat) return;
    const side = seat.team ? 'b' : 'a';
    const next = match[side].slice();
    next[seat.index] = playerId;
    updateMatch(match.id, { [side]: next });
    setSeat(null);
  };

  const fill = () => {
    const pool = data.players.filter((p) => !p.away && !ids.includes(p.id)).map((p) => p.id);
    const best = fillMatch(ids, match.a.length * 2, pool, ladder.ratings, players, recentMeetings(data.matches));
    if (!best) return Alert.alert('Not enough players', 'There are not enough players who are free and not away. Add players on the Ladder tab.');
    updateMatch(match.id, { a: best.a, b: best.b });
  };
  const balance = () => {
    const best = splitTeams(ids, ladder.ratings, players);
    updateMatch(match.id, { a: best.a, b: best.b });
  };
  const remove = () =>
    Alert.alert('Delete this match?', done ? 'Its result is removed and the ladder is worked out again without it.' : 'This match has not been played.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { router.back(); deleteMatch(match.id); } },
    ]);
  const undo = () => {
    const blocked = undoBlocked(data, match);
    if (blocked) return Alert.alert("Can't undo", blocked);
    Alert.alert('Undo this result?', 'Every rating goes back to what it was before this match.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Undo result', style: 'destructive', onPress: () => { const problem = undoResult(match.id); if (problem) Alert.alert("Can't undo", problem); } },
    ]);
  };
  const edit = () => {
    const blocked = undoBlocked(data, match);
    if (blocked) return Alert.alert("Can't edit", blocked);
    setEntering(true);
  };

  const rated = done ? ladder.rated[match.id] : undefined;
  const title = tournament ? tournament.name : doubles ? 'Doubles match' : '1 v 1 match';

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={title} back right={!fixed && can ? <IconButton icon="trash" label="Delete match" onPress={remove} color={t.bad} /> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <Tag text={FORMATS[match.format].name} color={t.accent} />
          <Tag text={match.ranked ? 'Ranked' : 'Friendly'} color={match.ranked ? t.good : t.sub} />
          {tournament && match.court !== undefined && <Tag text={`Court ${match.court}`} color={t.sub} />}
          {level !== undefined && <TierLabel tier={level} size={18} color={t.sub} />}
        </View>

        <Court
          a={match.a} b={match.b} level={level}
          onSeat={!done && !live && !fixed ? (team, index) => setSeat({ team, index }) : undefined}
          chances={!done && stake ? [stake.chanceA, stake.chanceB] : null}
          winner={rated ? rated.winner : null}
        />

        {done && rated ? (
          <Result match={match} rated={rated} names={names} onUndo={undo} onEdit={edit} can={can} />
        ) : (
          <>
            {!fixed && !live && <T v="small" color={t.sub} style={{ textAlign: 'center', marginTop: 8 }}>Tap a seat to choose or change a player. A seat can stay open.</T>}
            {live && <T v="strong" color={t.bad} style={{ textAlign: 'center', marginTop: 8 }}>Live scoring has started. Open it to carry on.</T>}

            {stake && (
              <Card style={{ marginTop: 12, gap: 6 }}>
                <T v="label" color={t.sub}>Before the match</T>
                {([0, 1] as const).map((team) => {
                  const win = team ? stake.bWins : stake.aWins;
                  const lose = team ? stake.aWins : stake.bWins;
                  return (
                    <View key={team} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <T v="num" style={{ width: 56 }} maxFontSizeMultiplier={1.2}>{Math.round((team ? stake.chanceB : stake.chanceA) * 100)}%</T>
                      <View style={{ flex: 1 }}>
                        <T v="strong" numberOfLines={1}>{names[team]}</T>
                        {counts ? (
                          <T v="small" color={t.sub}>
                            Win <T v="small" color={t.good} style={{ fontFamily: fonts.bold }}>{win[0] === win[1] ? `+${win[1]}` : `+${win[0]} to +${win[1]}`}</T> · lose{' '}
                            <T v="small" color={t.bad} style={{ fontFamily: fonts.bold }}>{lose[0] === lose[1] ? `−${lose[1]}` : `−${lose[0]} to −${lose[1]}`}</T>
                          </T>
                        ) : (
                          <T v="small" color={t.sub}>No points move</T>
                        )}
                      </View>
                    </View>
                  );
                })}
                {!counts && <T v="small" color={t.sub}>{match.ranked ? '1 v 1 is set not to count for ranking.' : 'Friendly match: it shows in the history only.'}</T>}
              </Card>
            )}

            {!can && (
              <Card style={{ marginTop: 12 }}>
                <T v="strong">Only {perms.scorerName(match)} can score this match</T>
                <T v="small" color={t.sub}>{tournament ? 'The person who created the tournament enters its results.' : 'The person who created a match enters its result.'} The organiser can too.</T>
              </Card>
            )}
            <View style={{ gap: 10, marginTop: 14, display: can ? 'flex' : 'none' }}>
              {full && <Button title={live ? 'Carry on scoring' : 'Score live'} kind="main" icon="play" onPress={() => router.push(`/live/${match.id}`)} />}
              {full && !live && <Button title="Enter result" kind="court" icon="edit" onPress={() => setEntering(true)} />}
              {!fixed && !live && !full && <Button title="Fill with best fit" kind="main" icon="bolt" onPress={fill} />}
              {!fixed && !live && full && doubles && <Button title="Balance teams" icon="swap" onPress={balance} />}
            </View>

            {!fixed && !live && (
              <>
                <SectionTitle>Format</SectionTitle>
                <Segmented
                  wrap value={match.format} onChange={(format: Format) => updateMatch(match.id, { format })}
                  options={FORMAT_ORDER.map((f) => ({ value: f, label: FORMATS[f].short }))}
                />
                <T v="small" color={t.sub} style={{ marginTop: 6 }}>About {FORMATS[match.format].minutes} minutes.</T>
                <SectionTitle>Counts for the ladder</SectionTitle>
                <Segmented
                  value={match.ranked} onChange={(ranked) => updateMatch(match.id, { ranked })}
                  options={[{ value: true, label: 'Ranked' }, { value: false, label: 'Friendly' }]}
                />
              </>
            )}
          </>
        )}
      </ScrollView>

      <PlayerPicker
        visible={!!seat} title={seat ? `Team ${seat.team ? 'B' : 'A'}, seat ${seat.index + 1}` : ''} onClose={() => setSeat(null)} onPick={setPlayer}
        exclude={ids.filter((i) => !seat || i !== match[seat.team ? 'b' : 'a'][seat.index])}
        near={ids.length ? average(ids.map((i) => ladder.ratings[i].rating)) : undefined} level={level}
        canClear={!!seat && !!match[seat.team ? 'b' : 'a'][seat.index]}
      />
      <ResultEntry match={match} visible={entering} onClose={() => setEntering(false)} names={names} />
    </Screen>
  );
}

function Result({ match, rated, names, onUndo, onEdit, can }: { match: Match; rated: MatchRating; names: [string, string]; onUndo: () => void; onEdit: () => void; can: boolean }) {
  const t = useTheme();
  const players = usePlayerMap();
  const ladder = useLadder();
  const [why, setWhy] = useState(false);
  const score = match.score ?? [];
  const winnerChance = rated.winner === 1 ? 1 - rated.winChanceA : rated.winChanceA;
  const pairTotal = Math.round(rated.each * 2);
  const one = (n: number) => String(Math.round(n * 10) / 10);
  const unit = FORMATS[match.format].points ? 'points' : 'games';

  return (
    <View style={{ marginTop: 12, gap: 12 }}>
      <Card style={{ alignItems: 'center', gap: 2 }}>
        <T v="label" color={t.sub}>{rated.winner === -1 ? 'Draw' : `${names[rated.winner]} won`}</T>
        <T maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.head, fontSize: 44, lineHeight: 50, letterSpacing: 2 }}>
          {score.map((s) => `${s[0]}-${s[1]}`).join('  ')}
        </T>
      </Card>

      <Card style={{ gap: 10 }}>
        <T v="label" color={t.sub}>Points</T>
        {[...match.a, ...match.b].map((pid) => {
          if (!pid) return null;
          const change = rated.perPlayer[pid];
          const moved = change.tierFrom !== undefined && change.tierTo !== undefined && change.tierFrom !== change.tierTo;
          return (
            <View key={pid} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar player={players[pid]} tier={ladder.ratings[pid]?.tier} size={40} />
              <View style={{ flex: 1 }}>
                <T v="h3" numberOfLines={1}>{players[pid]?.name ?? 'Gone'}</T>
                {change.from !== undefined && <T v="small" color={t.sub}>{change.from} → {change.to}</T>}
                {moved && (
                  <Tag
                    filled text={`${change.tierTo! > change.tierFrom! ? 'Up' : 'Down'} to ${TIERS[change.tierTo!].name}`}
                    color={change.tierTo! > change.tierFrom! ? t.good : t.bad}
                  />
                )}
              </View>
              <T v="num" maxFontSizeMultiplier={1.3} color={change.delta > 0 ? t.good : change.delta < 0 ? t.bad : t.sub}>{signed(change.delta)}</T>
            </View>
          );
        })}
      </Card>

      <Button title={why ? 'Hide the sums' : 'Why this many?'} onPress={() => setWhy((v) => !v)} />
      {why && (
        <Card style={{ gap: 6 }}>
          {!match.ranked ? (
            <T>This was a friendly match, so no points moved. It still counts in the win and loss record.</T>
          ) : !rated.counts ? (
            <T>1 v 1 is set not to count for ranking, so no points moved.</T>
          ) : rated.winner === -1 ? (
            <>
              <T>A draw has no winner. Even teams stay put, and the outsiders take points from the favourites.</T>
              <T v="strong">{names[0]} had a {Math.round(rated.winChanceA * 100)}% win chance, so they {rated.perPlayer[match.a[0] as string].delta >= 0 ? 'gain' : 'lose'} {Math.abs(rated.perPlayer[match.a[0] as string].delta)}.</T>
            </>
          ) : (
            <>
              <T>Points = the match maximum × the losers' chance of winning.</T>
              <Sum label={`Maximum for ${FORMATS[match.format].name.toLowerCase()}`} value={rated.max} />
              <T v="small" color={t.sub}>
                The winners had a {Math.round(winnerChance * 100)}% chance, from the two sides' points added together. {rated.max} × {Math.round((1 - winnerChance) * 100)}% = {one(rated.max * (1 - winnerChance))}.
              </T>
              {rated.scoreFactor !== 1 && (
                <T v="small" color={t.sub}>
                  Score {rated.totalA}-{rated.totalB} in {unit}: × {one(rated.scoreFactor)} (the closest win counts 0.6, a whitewash 1).
                </T>
              )}
              <View style={{ height: 1, backgroundColor: t.border }} />
              <Sum label={match.a.length === 2 ? 'Per player, before sharing between partners' : 'The winner gains, the loser loses'} value={Math.round(rated.each * 10) / 10} bold />
              {match.a.length === 2 && (
                <T v="small" color={t.sub}>
                  Partners share the pair's {pairTotal} points by rating: the higher-rated partner takes more of a loss and less of a win (50/50 when equal, at most 70/30). Nobody moves more than the maximum.
                  {[match.a, match.b].map((ids) => ` ${ids.map((i) => `${players[i as string]?.name ?? 'Gone'} ${Math.round((rated.winner === (ids === match.a ? 0 : 1) ? 1 - rated.lossShare[i as string] : rated.lossShare[i as string]) * 100)}%`).join(' / ')}.`).join('')}
                </T>
              )}
            </>
          )}
        </Card>
      )}

      {can && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Undo result" icon="undo" onPress={onUndo} style={{ flex: 1 }} />
          <Button title="Edit result" icon="edit" onPress={onEdit} style={{ flex: 1 }} />
        </View>
      )}
    </View>
  );
}

function Sum({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <T v={bold ? 'strong' : 'body'} style={{ flex: 1 }}>{label}</T>
      <T v="num" maxFontSizeMultiplier={1.3}>{bold ? value : `+${value}`}</T>
    </View>
  );
}
