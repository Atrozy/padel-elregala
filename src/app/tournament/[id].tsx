import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/icons';
import { MatchRow, useTeamName } from '@/components/MatchRow';
import { ResultEntry } from '@/components/ResultEntry';
import { Button, Card, Empty, Header, IconButton, ProgressBar, Screen, SectionTitle, Segmented, Sheet, T, Tag, signed } from '@/components/ui';
import { FORMATS, TOURNAMENT_FORMATS, activePlayers, addPlayer, isDone, isNear, isPointsFormat, isStarMatch, stageName, standings, tournamentProgress, tournamentWinner } from '@/engine';
import { useData, useLadder, usePlayerMap, usePermissions, useStore } from '@/store';
import { fonts, useTheme } from '@/theme';

export default function TournamentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const players = usePlayerMap();
  const ladder = useLadder();
  const deleteTournament = useStore((s) => s.deleteTournament);
  const withdrawFromTournament = useStore((s) => s.withdrawFromTournament);
  const endTournament = useStore((s) => s.endTournament);
  const [leaving, setLeaving] = useState(false);
  const addToTournament = useStore((s) => s.addToTournament);
  const [adding, setAdding] = useState(false);
  const perms = usePermissions();
  const [tab, setTab] = useState<'matches' | 'standings'>('matches');
  const [scoringId, setScoringId] = useState<string | null>(null);
  const teamName = useTeamName();
  const x = data.tournaments.find((y) => y.id === id);

  if (!x) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="Tournament" back />
        <Empty title="This tournament is gone" text="It was deleted. Go back to make a new one." />
      </Screen>
    );
  }

  const byId = new Map(data.matches.map((m) => [m.id, m]));
  const { done, total } = tournamentProgress(x, data.matches);
  const winner = tournamentWinner(x, data.matches, ladder.ratings);
  const knockout = x.format === 'knockout';
  const mixing = x.format === 'americano' || x.format === 'mexicano' || x.format === 'stars';
  const groups = x.format === 'stars';
  const rows = knockout ? [] : standings(x, data.matches, ladder.ratings);
  const names = (ids: string[]) => ids.map((i) => players[i]?.name ?? 'Gone').join(' & ');
  const unit = isPointsFormat(x.matchFormat) ? 'Pts' : 'Games';
  const roundsLeft = x.format === 'mexicano' || groups ? (x.totalRounds ?? 0) - x.rounds.length : 0;

  const canScore = perms.canEditTournament(x);
  const scoring = scoringId ? byId.get(scoringId) : undefined;
  const stillIn = activePlayers(x);
  const withdraw = (pid: string) => {
    const name = players[pid]?.name ?? 'This player';
    const left = data.matches.filter((m) => m.tournamentId === x.id && !isDone(m));
    const theirs = left.filter((m) => m.a.includes(pid) || m.b.includes(pid)).length;
    const after = x.format === 'americano'
      ? `The ${left.length} match${left.length === 1 ? '' : 'es'} not played yet are drawn again for the ${stillIn.length - 1} players still in.`
      : `${name}'s ${theirs} unplayed match${theirs === 1 ? ' is' : 'es are'} removed and the next rounds are drawn without them.`;
    Alert.alert(`${name} can't continue?`, `Finished matches stay and keep their points. ${after} Nobody wins or loses points for a match that was not finished. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Take out', style: 'destructive', onPress: () => {
        setLeaving(false);
        const problem = withdrawFromTournament(x.id, pid);
        if (problem) Alert.alert('Not possible', problem);
      } },
    ]);
  };
  const canJoin = data.players.filter((p) => !stillIn.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const join = (pid: string) => {
    const name = players[pid]?.name ?? 'This player';
    // Work out the new draw first, so the numbers in the question are the real ones.
    const made = addPlayer(data, x.id, pid, ladder.ratings, () => 'preview' + Math.random(), Date.now());
    if (typeof made === 'string') { Alert.alert('Not possible', made); return; }
    const open = made.matches.filter((m) => m.tournamentId === x.id && !isDone(m));
    const theirs = open.filter((m) => m.a.includes(pid) || m.b.includes(pid)).length;
    const after = x.format === 'americano'
      ? `The matches not played yet are drawn again: ${open.length} to play, ${theirs} of them with ${name}, who partners everyone once.${theirs > open.length - theirs ? ' Some players will partner each other a second time so that ' + name + ' has opponents.' : ''}`
      : groups ? `${name} plays from the next round, in group 2.` : `${name} plays from the next round.`;
    Alert.alert(`Add ${name}?`, `Finished matches stay and keep their points. ${after} The table goes by the average per match, so joining late costs nothing.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Add', onPress: () => {
        setAdding(false);
        const problem = addToTournament(x.id, pid);
        if (problem) Alert.alert('Not possible', problem);
      } },
    ]);
  };
  const endNow = () => {
    const left = total - done;
    Alert.alert(`End ${x.name} now?`, `The ${done} match${done === 1 ? '' : 'es'} played so far stay and keep their points, and the table as it stands gives the winner. The ${left} match${left === 1 ? '' : 'es'} not played ${left === 1 ? 'is' : 'are'} removed and count${left === 1 ? 's' : ''} for nobody. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End the tournament', style: 'destructive', onPress: () => { const problem = endTournament(x.id); if (problem) Alert.alert('Not possible', problem); } },
    ]);
  };
  const remove = () =>
    Alert.alert(`Delete ${x.name}?`, done ? `Its ${done} result${done === 1 ? '' : 's'} are removed and the ladder is worked out again without them.` : 'No match has been played yet.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { router.back(); deleteTournament(x.id); } },
    ]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={x.name} back right={perms.canEditTournament(x) ? <IconButton icon="trash" label="Delete tournament" onPress={remove} color={t.bad} /> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <Tag text={TOURNAMENT_FORMATS[x.format].name} color={t.accent} />
          <Tag text={x.perSide === 2 ? 'Doubles' : '1 v 1'} color={t.sub} />
          <Tag text={FORMATS[x.matchFormat].short} color={t.sub} />
          <Tag text={`${x.courts} court${x.courts === 1 ? '' : 's'}`} color={t.sub} />
          <Tag text={x.ranked ? 'Ranked' : 'Friendly'} color={x.ranked ? t.good : t.sub} />
        </View>

        {perms.shared && !perms.canEditTournament(x) && (
          <T v="small" color={t.sub} style={{ marginBottom: 10 }}>Only {perms.nameOf(x.by)} enters the results of this tournament. The organiser can too.</T>
        )}
        {winner ? (
          <View style={{ backgroundColor: t.court, borderRadius: 22, padding: 18, alignItems: 'center', gap: 8 }}>
            <Icon name="trophy" color={t.ball} size={40} />
            <T v="label" color="#FFFFFF">Winner</T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {winner.map((pid) => (
                <View key={pid} style={{ borderRadius: 50, borderWidth: 3, borderColor: t.ball }}>
                  <Avatar player={players[pid]} tier={ladder.ratings[pid]?.tier} size={84} ring={false} />
                </View>
              ))}
            </View>
            <T v="title" color="#FFFFFF" style={{ textAlign: 'center' }}>{names(winner)}</T>
          </View>
        ) : (
          <Card style={{ gap: 6 }}>
            <ProgressBar value={total ? done / total : 0} color={t.court} />
            <T v="small" color={t.sub}>{done} of {total} matches played</T>
          </Card>
        )}
        {!winner && mixing && canScore && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {stillIn.length > 0 && <Button title="A player can't continue" onPress={() => setLeaving(true)} small />}
            {canJoin.length > 0 && <Button title="Add a player" onPress={() => setAdding(true)} small />}
            {done > 0 && done < total && <Button title="End the tournament now" kind="danger" onPress={endNow} small />}
          </View>
        )}
        {(x.joined?.length ?? 0) > 0 && (
          <T v="small" color={t.sub} style={{ marginTop: 8 }}>Joined after the start: {x.joined!.map((pid) => players[pid]?.name ?? 'Gone').join(', ')}.</T>
        )}
        {(x.withdrawn?.length ?? 0) > 0 && (
          <T v="small" color={t.sub} style={{ marginTop: 8 }}>Left the tournament: {x.withdrawn!.map((pid) => players[pid]?.name ?? 'Gone').join(', ')}. Their finished matches still count.</T>
        )}

        {!knockout && (
          <View style={{ marginTop: 14 }}>
            <Segmented value={tab} onChange={setTab} options={[{ value: 'matches', label: 'Matches' }, { value: 'standings', label: 'Standings' }]} />
          </View>
        )}

        {(knockout || tab === 'matches') && (
          <>
            {x.rounds.map((round, r) => (
              <View key={r}>
                <SectionTitle>{stageName(x, r)}</SectionTitle>
                <View style={{ gap: 10 }}>
                  {round.matches.map((entry, i) => {
                    if ('bye' in entry) {
                      return (
                        <Card key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
                          <View style={{ flexDirection: 'row' }}>
                            {entry.bye.map((pid, n) => <View key={pid} style={{ marginLeft: n ? -10 : 0 }}><Avatar player={players[pid]} tier={ladder.ratings[pid]?.tier} size={30} /></View>)}
                          </View>
                          <T v="strong" style={{ flex: 1 }} numberOfLines={1}>{names(entry.bye)}</T>
                          <T v="small" color={t.sub}>Bye, goes straight through</T>
                        </Card>
                      );
                    }
                    const m = byId.get(entry.matchId);
                    return m ? <MatchRow key={m.id} match={m} label={isStarMatch(x, m) ? `Court ${m.court} · Star match` : `Court ${m.court}`} onScore={canScore ? () => setScoringId(m.id) : undefined} /> : null;
                  })}
                </View>
                {round.resting.length > 0 && (
                  <T v="small" color={t.sub} style={{ marginTop: 8 }}>Resting: {round.resting.map((pid) => players[pid]?.name ?? 'Gone').join(', ')}</T>
                )}
              </View>
            ))}
            {roundsLeft > 0 && (
              <T color={t.sub} style={{ marginTop: 14 }}>
                {roundsLeft} more round{roundsLeft === 1 ? '' : 's'} to come. The next one is drawn {groups ? 'inside each group' : 'from the standings'} when every match in this round has a result.
              </T>
            )}
          </>
        )}

        {!knockout && tab === 'standings' && (
          <View style={{ marginTop: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 6, borderBottomWidth: 2, borderBottomColor: t.border }}>
              <T v="label" color={t.sub} style={{ flex: 1 }}>{mixing ? 'Player' : 'Side'}</T>
              <T v="label" color={t.sub} style={{ width: 34, textAlign: 'center' }}>P</T>
              <T v="label" color={t.sub} style={{ width: 34, textAlign: 'center' }}>W</T>
              <T v="label" color={t.sub} style={{ width: 46, textAlign: 'center' }}>+/−</T>
              <T v="label" color={t.sub} style={{ width: 52, textAlign: 'right' }}>{isNear(x) ? 'Level' : mixing ? 'Avg' : unit}</T>
            </View>
            {(groups ? [rows.filter((r) => x.playerIds.indexOf(r.ids[0]) < (x.top ?? 0)), rows.filter((r) => x.playerIds.indexOf(r.ids[0]) >= (x.top ?? 0))] : [rows]).map((list, g) => (
              <View key={g}>
                {groups && <T v="label" color={t.accent} style={{ marginTop: 14 }}>Group {g + 1}</T>}
            {list.map((row, i) => (
              <View key={row.ids[0]} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.border }}>
                <T v="strong" color={t.sub} style={{ width: 22, textAlign: 'center' }} maxFontSizeMultiplier={1.2}>{i + 1}</T>
                <View style={{ flexDirection: 'row' }}>
                  {row.ids.map((pid, n) => <View key={pid} style={{ marginLeft: n ? -10 : 0 }}><Avatar player={players[pid]} tier={ladder.ratings[pid]?.tier} size={34} /></View>)}
                </View>
                <View style={{ flex: 1 }}>
                  <T v="strong" numberOfLines={2}>{names(row.ids)}</T>
                  {x.withdrawn?.includes(row.ids[0]) && <T v="small" color={t.sub}>Left the tournament</T>}
                </View>
                <T style={{ width: 34, textAlign: 'center' }} maxFontSizeMultiplier={1.2}>{row.played}</T>
                <T style={{ width: 34, textAlign: 'center' }} maxFontSizeMultiplier={1.2}>{row.wins}</T>
                <T style={{ width: 46, textAlign: 'center' }} maxFontSizeMultiplier={1.2} color={row.diff > 0 ? t.good : row.diff < 0 ? t.bad : t.sub}>{signed(row.diff)}</T>
                <T maxFontSizeMultiplier={1.2} style={{ width: 52, textAlign: 'right', fontFamily: fonts.head, fontSize: 19 }}>
                  {isNear(x) ? (row.played ? String(row.level ?? 0) : '–') : mixing ? (row.played ? row.average.toFixed(1) : '–') : row.pointsFor}
                </T>
              </View>
            ))}
              </View>
            ))}
            <T v="small" color={t.sub} style={{ marginTop: 10 }}>
              {groups ? 'Each group has its own table. A star match counts in the table of everyone who played it. ' : ''}{isNear(x) ? 'Sorted by level: your rating, moved up or down by how much better or worse than expected you did in each match. Winning matches you were expected to win changes little. ' : mixing ? 'Sorted by average points per match, so resting costs nothing.' : 'Sorted by wins, then by the difference.'}
            </T>
          </View>
        )}
      </ScrollView>
      <Sheet visible={leaving} onClose={() => setLeaving(false)} title="Who can't continue?">
        <View style={{ gap: 8 }}>
          {stillIn.map((pid) => <Button key={pid} title={players[pid]?.name ?? 'Gone'} onPress={() => withdraw(pid)} />)}
        </View>
      </Sheet>
      <Sheet visible={adding} onClose={() => setAdding(false)} title="Who is joining?">
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
          {canJoin.map((p) => <Button key={p.id} title={x.withdrawn?.includes(p.id) ? `${p.name} (back in)` : p.name} onPress={() => join(p.id)} />)}
        </ScrollView>
      </Sheet>
      {scoring && <ResultEntry match={scoring} visible onClose={() => setScoringId(null)} names={[teamName(scoring.a), teamName(scoring.b)]} />}
    </Screen>
  );
}
