import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { LadderCard } from '@/components/GroupBar';
import { TierBadge } from '@/components/TierBadge';
import { Button, Empty, Field, Header, IconButton, Screen, Sheet, T, Tag, signed } from '@/components/ui';
import { TIERS, recentChange, type Tier } from '@/engine';
import { useData, useLadder, useStore } from '@/store';
import { usePermissions } from '@/store';
import { TIER_COLORS, fonts, useTheme } from '@/theme';

const ORDER: Tier[] = [4, 3, 2, 1, 0];

export default function LadderScreen() {
  const t = useTheme();
  const router = useRouter();
  const perms = usePermissions();
  const data = useData();
  const ladder = useLadder();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const ladderName = useStore((s) => s.group?.name ?? '');
  const addPlayer = () => { setAdding(false); router.push('/add-players'); };
  const addLadder = () => { setAdding(false); useStore.getState().closeLadder(); };

  const ranked = useMemo(
    () => data.players
      .map((p) => ({ p, s: ladder.ratings[p.id] }))
      .sort((x, y) => y.s.rating - x.s.rating || x.p.name.localeCompare(y.p.name))
      .map((row, i) => ({ ...row, place: i + 1 })),
    [data.players, ladder],
  );
  const q = query.trim().toLowerCase();
  const shown = q ? ranked.filter((r) => r.p.name.toLowerCase().includes(q)) : ranked;

  return (
    <Screen>
      <Header title="Ladder" right={<IconButton icon="plus" label="Add" onPress={() => (perms.shared ? setAdding(true) : router.push('/add-players'))} />} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        <LadderCard />
        {!data.players.length ? (
          <Empty title="The ladder is empty" text="Add your players to start. Everyone begins in Silver, Gold or Platinum.">
            <Button title="Add players" kind="main" icon="plus" onPress={() => router.push('/add-players')} />
          </Empty>
        ) : (
          <>
            <Field value={query} onChangeText={setQuery} placeholder="Search players" autoCorrect={false} />
            {!shown.length && <Empty title="No player found" text={`Nobody on the ladder is called "${query.trim()}".`} />}
            {ORDER.map((tier) => {
              const rows = shown.filter((r) => r.s.tier === tier);
              if (!rows.length) return null;
              return (
                <View key={tier} style={{ marginTop: 18 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 6, borderBottomWidth: 3, borderBottomColor: TIER_COLORS[tier] }}>
                    <TierBadge tier={tier} size={28} />
                    <T v="h1" style={{ flex: 1 }}>{TIERS[tier].name}</T>
                    <T v="small" color={t.sub}>{rows.length} player{rows.length === 1 ? '' : 's'}</T>
                  </View>
                  {rows.map(({ p, s, place }) => {
                    const change = recentChange(s);
                    return (
                      <Pressable
                        key={p.id} onPress={() => router.push(`/player/${p.id}`)} accessibilityRole="button" android_ripple={{ color: t.border }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, borderBottomWidth: 1, borderBottomColor: t.border }}>
                        <T v="strong" color={t.sub} style={{ width: 26, textAlign: 'center' }} maxFontSizeMultiplier={1.2}>{place}</T>
                        <Avatar player={p} tier={s.tier} size={46} faded={p.away} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="h3" numberOfLines={1}>{p.name}{data.meId === p.id ? ' (me)' : ''}</T>
                          {p.away ? <Tag text="Away" color={t.sub} /> : <T v="small" color={t.sub}>{s.wins}W {s.losses}L{s.draws ? ` ${s.draws}D` : ''}</T>}
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <T v="num" maxFontSizeMultiplier={1.3}>{s.rating}</T>
                          <T v="small" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold }} color={change > 0 ? t.good : change < 0 ? t.bad : t.sub}>
                            {s.ranked ? `${signed(change)} last 5` : 'New'}
                          </T>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
      <Sheet visible={adding} onClose={() => setAdding(false)} title="Add">
        <Button title={`Add a player to ${ladderName || 'this ladder'}`} kind="main" icon="person" disabled={!perms.canAddPlayers} onPress={addPlayer} />
        {!perms.canAddPlayers && <T v="small" color={t.sub}>Only an admin of {ladderName || 'this ladder'} adds players. Friends can join by themselves with the ladder code.</T>}
        <Button title="Add a ladder" icon="ladder" onPress={addLadder} />
        <T v="small" color={t.sub}>Opens your list of ladders, where you create a new ladder or join one with a code. {ladderName || 'This ladder'} stays as it is.</T>
      </Sheet>
    </Screen>
  );
}
