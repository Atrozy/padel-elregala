import { Pressable, View } from 'react-native';

import type { Team, Tier } from '@/engine';
import { useLadder, usePlayerMap } from '@/store';
import { fonts, useTheme } from '@/theme';
import { Avatar } from './Avatar';
import { Icon } from './icons';
import { TierBadge } from './TierBadge';
import { T } from './ui';

type Props = {
  a: (string | null)[];
  b: (string | null)[];
  /** Tap a seat to choose or change a player. */
  onSeat?: (team: Team, index: number) => void;
  /** Win chance of each side, 0 to 1. */
  chances?: [number, number] | null;
  /** The side that won, to light it up. */
  winner?: Team | -1 | null;
  /** Who serves now. */
  server?: { team: Team; player: number } | null;
  compact?: boolean;
  /** Tier of the match level, to mark players with a big gap. */
  level?: Tier;
};

const LINE = 'rgba(255,255,255,0.95)';

/** A padel court from above, with a seat for each player. Team A is at the top, team B at the bottom. */
export function Court({ a, b, onSeat, chances, winner, server, compact, level }: Props) {
  const t = useTheme();
  const players = usePlayerMap();
  const ladder = useLadder();
  const size = compact ? 54 : a.length === 1 ? 76 : 66;

  const seat = (id: string | null, team: Team, index: number) => {
    const player = id ? players[id] : undefined;
    const state = id ? ladder.ratings[id] : undefined;
    const gap = state && level !== undefined && Math.abs(state.tier - level) > 1;
    const serving = server && server.team === team && server.player === index;
    const body = (
      <View style={{ alignItems: 'center', width: compact ? 92 : 118, gap: 4 }}>
        <View>
          {player ? (
            <View style={{ borderRadius: size, borderWidth: 3, borderColor: '#FFFFFF', elevation: 6, backgroundColor: '#FFFFFF' }}>
              <Avatar player={player} tier={state?.tier} size={size} />
            </View>
          ) : (
            <View style={{
              width: size + 6, height: size + 6, borderRadius: size, borderWidth: 2.5, borderColor: LINE, borderStyle: 'dashed',
              alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)',
            }}>
              <Icon name="plus" color="#FFFFFF" size={26} />
            </View>
          )}
          {player && state && (
            <View style={{ position: 'absolute', right: -8, bottom: -4, backgroundColor: '#FFFFFF', borderRadius: 12, padding: 2, elevation: 7 }}>
              <TierBadge tier={state.tier} size={compact ? 18 : 22} />
            </View>
          )}
          {serving && (
            <View style={{ position: 'absolute', left: -10, top: -6, elevation: 8 }}><Icon name="ball" color={t.ball} size={24} /></View>
          )}
        </View>
        <View style={{ backgroundColor: 'rgba(8,24,66,0.92)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, maxWidth: '100%', alignItems: 'center' }}>
          <T v="small" color="#FFFFFF" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold }}>
            {player ? player.name : 'Open seat'}
          </T>
          {player && state && !compact && (
            <T v="small" color={gap ? t.ball : 'rgba(255,255,255,0.85)'} maxFontSizeMultiplier={1.3} numberOfLines={1}>
              {gap ? `${state.rating} · Big gap` : state.rating}
            </T>
          )}
        </View>
      </View>
    );
    if (!onSeat) return <View key={index}>{body}</View>;
    return (
      <Pressable
        key={index} onPress={() => onSeat(team, index)} accessibilityRole="button" hitSlop={6}
        accessibilityLabel={player ? `Change ${player.name}` : `Choose a player for team ${team ? 'B' : 'A'}`}>
        {body}
      </Pressable>
    );
  };

  const half = (ids: (string | null)[], team: Team) => (
    <View style={{
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly',
      borderWidth: 4, borderColor: winner === team ? t.ball : 'transparent',
    }}>
      {ids.map((id, i) => seat(id, team, i))}
      {chances && (
        <View style={{ position: 'absolute', [team ? 'top' : 'bottom']: 8, left: 8, backgroundColor: t.ball, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 }}>
          <T v="small" color={t.onBall} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.head, fontSize: 15 }}>{Math.round(chances[team] * 100)}%</T>
        </View>
      )}
      {winner === team && (
        <View style={{ position: 'absolute', [team ? 'top' : 'bottom']: 8, right: 8, backgroundColor: t.ball, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 }}>
          <T v="small" color={t.onBall} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold }}>Winner</T>
        </View>
      )}
    </View>
  );

  return (
    <View style={{ backgroundColor: '#0E3A94', borderRadius: 22, padding: compact ? 8 : 10, aspectRatio: compact ? 1.25 : a.length === 1 ? 0.95 : 0.82 }}>
      <View style={{ flex: 1, backgroundColor: t.court, borderWidth: 2.5, borderColor: LINE, borderRadius: 4, overflow: 'hidden' }}>
        {/* Stripes, like a freshly brushed court. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <View key={i} style={{ flex: 1, backgroundColor: i % 2 ? t.courtDark : t.court, opacity: i % 2 ? 0.55 : 1 }} />)}
        </View>
        {/* Service lines and the centre line between them. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: '15%', height: 2.5, backgroundColor: LINE }} />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: '15%', height: 2.5, backgroundColor: LINE }} />
        <View style={{ position: 'absolute', left: '50%', marginLeft: -1.25, width: 2.5, top: '15%', bottom: '15%', backgroundColor: 'rgba(255,255,255,0.55)' }} />
        {half(a, 0)}
        {/* The net. */}
        <View style={{ height: 6, backgroundColor: '#0B1F4D', borderTopWidth: 2, borderBottomWidth: 2, borderColor: '#FFFFFF' }} />
        {half(b, 1)}
      </View>
    </View>
  );
}
