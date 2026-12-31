import { Image } from 'expo-image';
import { View } from 'react-native';

import type { Player, Tier } from '@/engine';
import { usePhoto } from '@/photos';
import { TIER_COLORS, fonts } from '@/theme';
import { T } from './ui';

const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

/** A player's face photo in a ring of their tier colour. Shows initials until a photo is added. */
export function Avatar({ player, tier, size = 44, ring = true, faded }: { player: Player | undefined; tier?: Tier; size?: number; ring?: boolean; faded?: boolean }) {
  const color = tier === undefined ? '#7F8B9A' : TIER_COLORS[tier];
  const border = ring ? Math.max(2, Math.round(size / 16)) : 0;
  const uri = usePhoto(player?.id);
  return (
    <View
      style={{
        width: size, height: size, borderRadius: size / 2, borderWidth: border, borderColor: color, backgroundColor: color,
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: faded ? 0.5 : 1,
      }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size - border * 2, height: size - border * 2, borderRadius: size / 2 }} contentFit="cover" transition={120} />
      ) : (
        <T maxFontSizeMultiplier={1} style={{ fontFamily: fonts.head, fontSize: size * 0.4, lineHeight: size * 0.5 }} color="#FFFFFF">
          {player ? initials(player.name) : '?'}
        </T>
      )}
    </View>
  );
}
