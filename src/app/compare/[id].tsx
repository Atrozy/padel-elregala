import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { MatchRow } from '@/components/MatchRow';
import { Card, Header, Screen, Segmented, T, signed } from '@/components/ui';
import { TIERS, headToHead, type Record2 } from '@/engine';
import { useData, useLadder, usePlayerMap } from '@/store';
import { useTheme } from '@/theme';

/** Me and one other player: every match against each other and every match as partners. */
export default function CompareScreen() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useData();
  const ladder = useLadder();
  const players = usePlayerMap();
  const [tab, setTab] = useState<'against' | 'together'>('against');
  const me = data.meId ? players[data.meId] : undefined;
  const other = players[id];
  const h = useMemo(() => (me && other ? headToHead(me.id, other.id, data.matches, ladder) : null), [me, other, data.matches, ladder]);

  if (!me || !other || !h || me.id === other.id)
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="Compare" back />
        <T style={{ padding: 16 }} color={t.sub}>{!me ? 'Create your profile first: then you can compare yourself with anyone.' : 'Pick another player to compare with.'}</T>
      </Screen>
    );

  const face = (p: typeof me, label: string) => (
    <Pressable onPress={() => router.push(`/player/${p.id}`)} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', gap: 4 }}>
      <Avatar player={p} tier={ladder.ratings[p.id]?.tier} size={72} />
      <T v="h3" numberOfLines={1}>{label}</T>
      <T v="small" color={t.sub}>{TIERS[ladder.ratings[p.id]?.tier ?? 1].name} · {ladder.ratings[p.id]?.rating}</T>
    </Pressable>
  );
  const summary = (title: string, r: Record2, none: string, wonWord: string) => (
    <Card style={{ flex: 1, gap: 2 }}>
      <T v="label" color={t.sub}>{title}</T>
      {r.matches.length ? (
        <>
          <T v="num" maxFontSizeMultiplier={1.3}>{r.wins}–{r.losses}{r.draws ? `–${r.draws}` : ''}</T>
          <T v="small" color={t.sub}>{wonWord} {r.wins} of {r.matches.length}</T>
          <T v="small" color={t.sub}>Games {r.gamesFor}–{r.gamesAgainst}</T>
          <T v="small" color={r.points > 0 ? t.good : r.points < 0 ? t.bad : t.sub}>{signed(r.points)} rating points for you</T>
        </>
      ) : (
        <T v="small" color={t.sub}>{none}</T>
      )}
    </Card>
  );
  const list = h[tab].matches;
  const gap = (ladder.ratings[me.id]?.rating ?? 0) - (ladder.ratings[other.id]?.rating ?? 0);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="You and them" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32, gap: 12 }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {face(me, 'You')}
          <T v="h2" color={t.sub}>vs</T>
          {face(other, other.name)}
        </Card>
        <T v="small" color={t.sub} style={{ textAlign: 'center' }}>
          {gap === 0 ? 'You have the same rating.' : gap > 0 ? `You are ${gap} points ahead of ${other.name}.` : `${other.name} is ${-gap} points ahead of you.`}
        </T>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {summary('Against each other', h.against, 'You have not played against each other yet.', 'You won')}
          {summary('As partners', h.together, 'You have not played together yet.', 'Together you won')}
        </View>
        <Segmented
          value={tab} onChange={setTab}
          options={[{ value: 'against', label: `Against (${h.against.matches.length})` }, { value: 'together', label: `Together (${h.together.matches.length})` }]}
        />
        {list.length ? (
          <View style={{ gap: 10 }}>
            {list.map((m) => <MatchRow key={m.id} match={m} forPlayer={me.id} label={data.tournaments.find((x) => x.id === m.tournamentId)?.name} />)}
          </View>
        ) : (
          <T color={t.sub}>{tab === 'against' ? 'No finished match against each other yet.' : 'No finished match as partners yet.'}</T>
        )}
      </ScrollView>
    </Screen>
  );
}
