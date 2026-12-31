import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { AddPlayers } from '@/components/AddPlayers';
import { Avatar } from '@/components/Avatar';
import { Court } from '@/components/Court';
import { Icon } from '@/components/icons';
import { MatchRow } from '@/components/MatchRow';
import { TierLabel } from '@/components/TierBadge';
import { Button, Card, Empty, Header, IconButton, ProgressBar, Screen, SectionTitle, Sheet, T } from '@/components/ui';
import { fillMatch, isDone, makeRng, recentMeetings, stakes } from '@/engine';
import { tierProgress } from '@/tier';
import { useData, useLadder, usePlayerMap, useStore } from '@/store';
import { GroupBar, UpdateBar } from '@/components/GroupBar';
import { TIER_COLORS, fonts, useTheme } from '@/theme';

export default function PlayScreen() {
  const t = useTheme();
  const router = useRouter();
  const canAdd = useStore((x) => !x.group || x.isOrganiser);
  const data = useData();
  const ladder = useLadder();
  const players = usePlayerMap();
  const createMatch = useStore((s) => s.createMatch);
  const [shuffle, setShuffle] = useState(0);
  const [creating, setCreating] = useState(false);

  const me = data.meId ? players[data.meId] : undefined;
  const meState = me ? ladder.ratings[me.id] : undefined;

  const suggestion = useMemo(() => {
    const pool = data.players.filter((p) => !p.away && p.id !== me?.id).map((p) => p.id);
    const rnd = makeRng(shuffle * 7919 + 13);
    return fillMatch(me && !me.away ? [me.id] : [], 4, pool, ladder.ratings, players, recentMeetings(data.matches), shuffle ? rnd : undefined);
  }, [data.players, data.matches, ladder, players, me, shuffle]);

  const open = data.matches.filter((m) => !isDone(m) && !m.tournamentId).sort((x, y) => y.at - x.at);
  const results = data.matches.filter(isDone).sort((x, y) => y.doneSeq - x.doneSeq).slice(0, 5);
  const tournamentName = (id?: string) => (id ? data.tournaments.find((x) => x.id === id)?.name : undefined);

  const start = (perSide: 1 | 2) => {
    setCreating(false);
    router.push(`/match/${createMatch(perSide)}`);
  };

  if (!data.players.length) {
    return (
      <Screen>
        <Header title="Padel Elregala" right={<IconButton icon="gear" label="Settings" onPress={() => router.push('/settings')} />} />
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0 }} keyboardShouldPersistTaps="handled">
          <GroupBar invite />
          <T v="h2" style={{ marginBottom: 4 }}>Start by adding your players</T>
          <AddPlayers />
        </ScrollView>
      </Screen>
    );
  }

  const stake = suggestion ? stakes(suggestion.a, suggestion.b, ladder.ratings, true, 'g5', data.settings) : null;

  return (
    <Screen>
      <Header title="Padel Elregala" right={<IconButton icon="gear" label="Settings" onPress={() => router.push('/settings')} />} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 110 }}>
        <UpdateBar />
        <GroupBar />
        {me && meState ? (
          <Card onPress={() => router.push('/profile')} style={{ backgroundColor: t.court, borderColor: t.courtDark, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={{ borderRadius: 40, borderWidth: 3, borderColor: '#FFFFFF' }}><Avatar player={me} tier={meState.tier} size={64} /></View>
              <View style={{ flex: 1 }}>
                <T v="h2" color="#FFFFFF" numberOfLines={1}>{me.name}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginTop: 4 }}>
                  <TierLabel tier={meState.tier} size={20} color={TIER_COLORS[meState.tier]} />
                </View>
              </View>
              <T maxFontSizeMultiplier={1.3} color="#FFFFFF" style={{ fontFamily: fonts.head, fontSize: 40, lineHeight: 44 }}>{meState.rating}</T>
            </View>
            <ProgressBar value={tierProgress(meState.rating, meState.tier).value} color={t.ball} track="rgba(255,255,255,0.25)" />
            <T v="small" color="#FFFFFF">{tierProgress(meState.rating, meState.tier).text}</T>
          </Card>
        ) : (
          <Card onPress={() => router.push('/profile')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name="person" color={t.accent} size={28} />
            <View style={{ flex: 1 }}>
              <T v="h3">Which player are you?</T>
              <T v="small" color={t.sub}>Choose your profile to see your tier, rating and best match here.</T>
            </View>
            <Icon name="chevron" color={t.sub} />
          </Card>
        )}

        <SectionTitle>{me ? 'Best match for you' : 'Best match right now'}</SectionTitle>
        {suggestion && stake ? (
          <View style={{ gap: 10 }}>
            <Court a={suggestion.a} b={suggestion.b} chances={[stake.chanceA, stake.chanceB]} compact />
            <T v="small" color={t.sub} style={{ textAlign: 'center' }}>
              Best of 5: top side wins {stake.aWins[0] === stake.aWins[1] ? stake.aWins[1] : `${stake.aWins[0]} to ${stake.aWins[1]}`} points each · bottom side wins {stake.bWins[0] === stake.bWins[1] ? stake.bWins[1] : `${stake.bWins[0]} to ${stake.bWins[1]}`}
            </T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Show another" icon="swap" onPress={() => setShuffle((n) => n + 1)} style={{ flex: 1 }} />
              <Button
                title="Play this" kind="main" icon="check" style={{ flex: 1 }}
                onPress={() => router.push(`/match/${createMatch(2, { a: suggestion.a, b: suggestion.b })}`)}
              />
            </View>
          </View>
        ) : (
          <Card>
            <Empty title="Not enough players" text="A doubles match needs 4 players who are not away. Add more on the Ladder tab.">
              {canAdd && <Button title="Add players" kind="court" icon="plus" onPress={() => router.push('/add-players')} />}
            </Empty>
          </Card>
        )}

        <SectionTitle>Upcoming matches</SectionTitle>
        {open.length ? (
          <View style={{ gap: 10 }}>{open.map((m) => <MatchRow key={m.id} match={m} />)}</View>
        ) : (
          <T color={t.sub}>No matches waiting. Tap + to make one.</T>
        )}

        <SectionTitle>Latest results</SectionTitle>
        {results.length ? (
          <View style={{ gap: 10 }}>{results.map((m) => <MatchRow key={m.id} match={m} label={tournamentName(m.tournamentId)} />)}</View>
        ) : (
          <T color={t.sub}>No results yet. Play a match and its score shows here.</T>
        )}
      </ScrollView>

      <Pressable
        onPress={() => setCreating(true)} accessibilityRole="button" accessibilityLabel="New match"
        android_ripple={{ color: 'rgba(0,0,0,0.2)', borderless: true }}
        style={{ position: 'absolute', right: 18, bottom: 18, width: 64, height: 64, borderRadius: 32, backgroundColor: t.ball, alignItems: 'center', justifyContent: 'center', elevation: 6 }}>
        <Icon name="plus" color={t.onBall} size={32} />
      </Pressable>

      <Sheet visible={creating} onClose={() => setCreating(false)} title="New match">
        <Button title="Doubles · 2 v 2" kind="court" onPress={() => start(2)} />
        <Button title="1 v 1" kind="court" onPress={() => start(1)} />
        <T v="small" color={t.sub}>You choose the players, the format and ranked or friendly on the next screen.</T>
      </Sheet>
    </Screen>
  );
}
