import { TIERS, type Tier } from '@/engine';

/** How far a player is into their tier, and what comes next. */
export function tierProgress(rating: number, tier: Tier): { value: number; text: string } {
  if (tier === 4) return { value: 1, text: 'Top tier' };
  const from = TIERS[tier].from;
  const next = TIERS[tier + 1].from;
  return { value: (rating - from) / (next - from), text: `${Math.max(0, next - rating)} points to ${TIERS[tier + 1].name}` };
}
