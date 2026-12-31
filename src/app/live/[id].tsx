import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/icons';
import { useTeamName } from '@/components/MatchRow';
import { Button, Empty, Header, IconButton, Screen, T } from '@/components/ui';
import { FORMATS, finalScore, pointLabels, replayPoints, serverNow, winnerOf, type Team } from '@/engine';
import { useData, useLadder, usePlayerMap, usePermissions, useStore } from '@/store';
import { fonts, useTheme } from '@/theme';

const HALF = ['#1C5BD8', '#0C2F7C'] as const;

/** Live scoring: two large halves, one per team. Tap a half to give that team a point. */
export default function LiveScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useKeepAwake();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const data = useData();
  const players = usePlayerMap();
  const ladder = useLadder();
  const teamName = useTeamName();
  const { addPoint, undoPoint, saveLiveResult } = useStore.getState();
  const perms = usePermissions();
  const match = data.matches.find((m) => m.id === id);

  if (match && !perms.canScore(match)) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="Live scoring" back />
        <Empty title={`Only ${perms.scorerName(match)} can score this match`} text="The person who created it enters the result. The organiser can too." />
      </Screen>
    );
  }

  if (!match || match.score || match.a.some((i) => !i) || match.b.some((i) => !i)) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="Live scoring" back />
        <Empty title={match?.score ? 'This match is finished' : 'This match is not ready'} text={match?.score ? 'Its result is saved. Go back to see the points.' : 'Fill every seat before scoring.'} />
      </Screen>
    );
  }

  const golden = data.settings.goldenPoint;
  const state = replayPoints(match.history, match.format, golden);
  const info = FORMATS[match.format];
  const labels = pointLabels(state, match.format, golden);
  const server = serverNow(state, match.format, match.a.length);
  const score = finalScore(state, match.format);
  const winner = state.done ? winnerOf(score, match.format) : null;

  const point = (team: Team) => {
    if (state.done) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    addPoint(match.id, team);
  };

  const half = (team: Team) => {
    const ids = (team ? match.b : match.a) as string[];
    const big = team ? labels.b : labels.a;
    const serving = server.team === team && !state.done;
    return (
      <Pressable
        onPress={() => point(team)} accessibilityRole="button" accessibilityLabel={`Point for ${teamName(ids)}`}
        android_ripple={{ color: 'rgba(255,255,255,0.18)' }}
        style={{ flex: 1, backgroundColor: HALF[team], alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {ids.map((pid, i) => (
            <View key={pid} style={{ alignItems: 'center', gap: 4, maxWidth: 130 }}>
              <View style={{ borderRadius: 40, borderWidth: 3, borderColor: serving && server.player === i ? t.ball : '#FFFFFF' }}>
                <Avatar player={players[pid]} tier={ladder.ratings[pid]?.tier} size={58} ring={false} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {serving && server.player === i && <Icon name="ball" color={t.ball} size={18} />}
                <T v="strong" color="#FFFFFF" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold }}>{players[pid]?.name}</T>
              </View>
            </View>
          ))}
        </View>
        <T maxFontSizeMultiplier={1} color="#FFFFFF" style={{ fontFamily: fonts.head, fontSize: 124, lineHeight: 132 }}>{big || ' '}</T>
        <T v="small" color="rgba(255,255,255,0.85)" maxFontSizeMultiplier={1.2}>{serving ? 'Serving · tap for a point' : 'Tap for a point'}</T>
      </Pressable>
    );
  };

  const board = info.points
    ? `Point ${Math.min(state.pointsPlayed + 1, info.points)} of ${info.points}`
    : info.games ? `Games ${state.games[0]}-${state.games[1]} · first to ${info.games}`
    : [...state.sets, ...(state.done ? [] : [state.games])].map((s) => `${s[0]}-${s[1]}`).join('   ');

  return (
    <View style={{ flex: 1, backgroundColor: HALF[0], paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, minHeight: 52 }}>
        <IconButton icon="back" label="Back" color="#FFFFFF" onPress={() => router.back()} />
        <T v="h2" color="#FFFFFF" style={{ flex: 1 }} numberOfLines={1}>{info.name}{match.ranked ? '' : ' · Friendly'}</T>
        <Pressable
          onPress={() => undoPoint(match.id)} disabled={!match.history} accessibilityRole="button" accessibilityLabel="Undo point"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.16)', opacity: match.history ? 1 : 0.4 }}>
          <Icon name="undo" color="#FFFFFF" size={20} />
          <T v="strong" color="#FFFFFF" maxFontSizeMultiplier={1.2}>Undo point</T>
        </Pressable>
      </View>

      {half(0)}

      <View style={{ backgroundColor: t.ball, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center' }}>
        <T maxFontSizeMultiplier={1.2} color={t.onBall} style={{ fontFamily: fonts.head, fontSize: 30, lineHeight: 34, letterSpacing: 1 }}>{board || '0-0'}</T>
        <T v="small" color={t.onBall} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold }}>
          {info.points ? `${teamName(match.a)} ${state.points[0]} · ${state.points[1]} ${teamName(match.b)}` : labels.note || (state.sets.length ? `Set ${state.sets.length + 1} · games` : 'Games')}
        </T>
      </View>

      {half(1)}
      <View style={{ height: insets.bottom, backgroundColor: HALF[1] }} />

      {state.done && (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.overlay, justifyContent: 'center', padding: 22 }}>
          <View style={{ backgroundColor: t.bg, borderRadius: 24, padding: 20, gap: 12, alignItems: 'stretch' }}>
            <T v="label" color={t.sub} style={{ textAlign: 'center' }}>Match over</T>
            <T v="h1" style={{ textAlign: 'center' }}>{winner === -1 ? 'It is a draw' : `${teamName(winner ? match.b : match.a)} won`}</T>
            <T maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.head, fontSize: 46, lineHeight: 52, textAlign: 'center', letterSpacing: 2 }}>
              {score.map((s) => `${s[0]}-${s[1]}`).join('  ')}
            </T>
            <Button title="Save result" kind="main" icon="check" onPress={() => { saveLiveResult(match.id); router.back(); }} />
            <Button title="Undo last point" icon="undo" onPress={() => undoPoint(match.id)} />
          </View>
        </View>
      )}
    </View>
  );
}
