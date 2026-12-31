import { useColorScheme } from 'react-native';
import type { Tier } from '@/engine';

export const TIER_COLORS: Record<Tier, string> = { 0: '#A8622F', 1: '#7F8B9A', 2: '#C98F0A', 3: '#1F938D', 4: '#7352E6' };

export const fonts = {
  head: 'SairaSemiCondensed_700Bold',
  headSemi: 'SairaSemiCondensed_600SemiBold',
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
};

const shared = {
  court: '#1C5BD8',
  courtDark: '#164BB6',
  ball: '#E9F04E',
  onBall: '#1B1E00',
  onCourt: '#FFFFFF',
};

const light = {
  ...shared,
  dark: false,
  bg: '#FFFFFF',
  card: '#F2F5FA',
  cardAlt: '#E7ECF4',
  border: '#D9E0EB',
  text: '#0E1420',
  sub: '#4D5868',
  accent: '#1C5BD8', // text and icons in court blue
  good: '#14763F',
  bad: '#BE2E24',
  overlay: 'rgba(10,14,22,0.55)',
};

const dark: typeof light = {
  ...shared,
  dark: true,
  bg: '#12151C',
  card: '#1B202B',
  cardAlt: '#252C3A',
  border: '#2E3646',
  text: '#F3F6FB',
  sub: '#A3AEBF',
  accent: '#8FB4FF',
  good: '#4FD18B',
  bad: '#FF7A6E',
  overlay: 'rgba(0,0,0,0.65)',
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
