import { View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import { TIERS, type Tier } from '@/engine';
import { TIER_COLORS, fonts } from '@/theme';
import { T } from './ui';

const HOLES: Record<Tier, [number, number][]> = {
  0: [[12, 11]],
  1: [[8.5, 11], [15.5, 11]],
  2: [[12, 7], [8, 13.5], [16, 13.5]],
  3: [[8.5, 7.5], [15.5, 7.5], [8.5, 14.5], [15.5, 14.5]],
  4: [[7.8, 7], [16.2, 7], [12, 11], [7.8, 15], [16.2, 15]],
};

/** A padel racket in the tier colour with 1 hole for Bronze up to 5 for Diamond, so tiers can be told apart without colour. */
export function TierBadge({ tier, size = 28 }: { tier: Tier; size?: number }) {
  const color = TIER_COLORS[tier];
  return (
    <Svg width={(size * 24) / 32} height={size} viewBox="0 0 24 32" accessibilityLabel={`${TIERS[tier].name} tier`}>
      <Path d="M8.500 19.5 10.500 24h3l2-4.5Z" fill={color} />
      <Rect x="10" y="22.5" width="4" height="9" rx="1.6" fill={color} />
      <Ellipse cx="12" cy="11" rx="10.5" ry="10.8" fill={color} />
      <Ellipse cx="12" cy="11" rx="10.5" ry="10.8" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth={1} />
      {HOLES[tier].map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={2} fill="#FFFFFF" />)}
    </Svg>
  );
}

/** Badge with the tier name next to it. */
export function TierLabel({ tier, size = 22, color }: { tier: Tier; size?: number; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TierBadge tier={tier} size={size} />
      <T v="strong" color={color} style={{ fontFamily: fonts.bold }}>{TIERS[tier].name}</T>
    </View>
  );
}
