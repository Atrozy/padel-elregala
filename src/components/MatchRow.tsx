import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { FORMATS, isDone, winnerOf, type Match } from '@/engine';
import { useLadder, usePlayerMap } from '@/store';
import { fonts, useTheme } from '@/theme';
import { Avatar } from './Avatar';
import { Card, T, signed } from './ui';

export const useTeamName = () => {
  const players = usePlayerMap();
  return (ids: (string | null)[]): string => {
    const names = ids.map((i) => (i ? players[i]?.name ?? 'Gone' : null));
    return names.every((n) => n === null) ? (ids.length > 1 ? 'Open seats' : 'Open seat') : names.map((n) => n ?? 'Open').join(' & ');
  };
};

export const dayText = (at: number): string => {
  const d = new Date(at);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return same ? `Today ${time}` : `${d.getDate()} ${months[d.getMonth()]} ${time}`;
};

/** One match in a list: both sides with faces, the score or what is still to do. `forPlayer` adds that player's points. */
export function MatchRow({ match, forPlayer, label, onScore }: { match: Match; forPlayer?: string; label?: string; onScore?: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const players = usePlayerMap();
  const ladder = useLadder();
  const teamName = useTeamName();
  const done = isDone(match);
  const winner = done ? winnerOf(match.score, match.format) : null;
  const change = forPlayer && done ? ladder.rated[match.id]?.perPlayer[forPlayer]?.delta : undefined;
  const live = !done && match.history.length > 0;

  const side = (ids: (string | null)[], team: 0 | 1) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 }}>
      <View style={{ flexDirection: 'row' }}>
        {ids.map((id, i) => (
          <View key={i} style={{ marginLeft: i ? -10 : 0 }}>
            <Avatar player={id ? players[id] : undefined} tier={id ? ladder.ratings[id]?.tier : undefined} size={30} faded={!id} />
          </View>
        ))}
      </View>
      <T v="strong" numberOfLines={1} style={{ flex: 1, fontFamily: winner === team ? fonts.bold : fonts.medium }} color={winner !== null && winner !== team && winner !== -1 ? t.sub : t.text}>
        {teamName(ids)}
      </T>
      {done && (
        <T v="num" maxFontSizeMultiplier={1.3} style={{ fontSize: 19, letterSpacing: 2 }} color={winner === team ? t.text : t.sub}>
          {match.score.map((s) => s[team]).join(' ')}
        </T>
      )}
    </View>
  );

  return (
    <Card onPress={() => router.push(`/match/${match.id}`)} style={{ gap: 4, paddingVertical: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="small" color={t.sub} style={{ flex: 1 }} numberOfLines={1}>
          {label ? `${label} · ` : ''}{FORMATS[match.format].short}{match.ranked ? '' : ' · Friendly'}{done && match.doneAt ? ` · ${dayText(match.doneAt)}` : ''}
        </T>
        {live && <T v="small" color={t.bad} style={{ fontFamily: fonts.bold }}>Live</T>}
        {!done && !live && <T v="small" color={t.accent} style={{ fontFamily: fonts.bold }}>{match.a.concat(match.b).every(Boolean) ? 'Ready to play' : 'Needs players'}</T>}
        {change !== undefined && match.ranked && (
          <T v="strong" color={change > 0 ? t.good : change < 0 ? t.bad : t.sub} style={{ fontFamily: fonts.bold }}>{signed(change)}</T>
        )}
        {done && winner === -1 && <T v="small" color={t.sub}>Draw</T>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, gap: 4 }}>
          {side(match.a, 0)}
          {side(match.b, 1)}
        </View>
        {onScore && !done && !live && match.a.concat(match.b).every(Boolean) && (
          <Pressable
            onPress={onScore} accessibilityRole="button" accessibilityLabel="Enter the score" hitSlop={6} android_ripple={{ color: 'rgba(0,0,0,0.15)' }}
            style={{ minHeight: 56, minWidth: 72, paddingHorizontal: 12, borderRadius: 14, backgroundColor: t.ball, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <T v="strong" color={t.onBall} style={{ fontFamily: fonts.bold }}>Score</T>
          </Pressable>
        )}
      </View>
    </Card>
  );
}
