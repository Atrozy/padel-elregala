import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/icons';
import { Button, Card, Empty, Header, IconButton, ProgressBar, Screen, T, Tag } from '@/components/ui';
import { FORMATS, TOURNAMENT_FORMATS, tournamentProgress, tournamentWinner } from '@/engine';
import { useData, useLadder, usePlayerMap } from '@/store';
import { useTheme } from '@/theme';

export default function TournamentsScreen() {
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const players = usePlayerMap();
  const ladder = useLadder();
  const list = data.tournaments.slice().sort((x, y) => y.at - x.at);
  const enough = data.players.filter((p) => !p.away).length >= 2;

  return (
    <Screen>
      <Header title="Tournaments" right={enough ? <IconButton icon="plus" label="New tournament" onPress={() => router.push('/tournament/new')} /> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32, gap: 12 }}>
        {!list.length && (
          <Empty
            title="No tournaments yet"
            text={enough ? 'Pick the players, courts and format. The app makes every match and keeps the standings.' : 'Add players on the Ladder tab first, then come back to make a tournament.'}>
            {enough
              ? <Button title="New tournament" kind="main" icon="trophy" onPress={() => router.push('/tournament/new')} />
              : <Button title="Add players" kind="main" icon="plus" onPress={() => router.push('/add-players')} />}
          </Empty>
        )}
        {list.map((x) => {
          const { done, total } = tournamentProgress(x, data.matches);
          const winner = tournamentWinner(x, data.matches, ladder.ratings);
          return (
            <Card key={x.id} onPress={() => router.push(`/tournament/${x.id}`)} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="h2" style={{ flex: 1 }} numberOfLines={1}>{x.name}</T>
                <Icon name="chevron" color={t.sub} />
              </View>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Tag text={TOURNAMENT_FORMATS[x.format].name} color={t.accent} />
                <Tag text={x.perSide === 2 ? 'Doubles' : '1 v 1'} color={t.sub} />
                <Tag text={FORMATS[x.matchFormat].short} color={t.sub} />
                <Tag text={x.ranked ? 'Ranked' : 'Friendly'} color={x.ranked ? t.good : t.sub} />
              </View>
              {winner ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name="trophy" color={t.accent} />
                  <View style={{ flexDirection: 'row' }}>
                    {winner.map((id, i) => <View key={id} style={{ marginLeft: i ? -8 : 0 }}><Avatar player={players[id]} tier={ladder.ratings[id]?.tier} size={32} /></View>)}
                  </View>
                  <T v="strong" style={{ flex: 1 }} numberOfLines={1}>{winner.map((id) => players[id]?.name ?? 'Gone').join(' & ')} won</T>
                </View>
              ) : (
                <>
                  <ProgressBar value={total ? done / total : 0} color={t.court} />
                  <T v="small" color={t.sub}>{done} of {total} matches played · {x.playerIds.length} players</T>
                </>
              )}
            </Card>
          );
        })}
      </ScrollView>
    </Screen>
  );
}
