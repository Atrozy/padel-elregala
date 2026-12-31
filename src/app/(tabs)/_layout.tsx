import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icons';
import { fonts, useTheme } from '@/theme';

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Play', icon: 'play' },
  { name: 'tournaments', title: 'Tournaments', icon: 'trophy' },
  { name: 'ladder', title: 'Ladder', icon: 'ladder' },
  { name: 'profile', title: 'Profile', icon: 'person' },
];

export default function TabLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.sub,
        tabBarStyle: { backgroundColor: t.bg, borderTopColor: t.border, height: 68 + insets.bottom, paddingTop: 6, paddingBottom: insets.bottom + 8 },
        tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: 13 },
        tabBarAllowFontScaling: false,
        sceneStyle: { backgroundColor: t.bg },
      }}>
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name} name={tab.name}
          options={{ title: tab.title, tabBarIcon: ({ color }) => <Icon name={tab.icon} color={String(color)} size={26} /> }}
        />
      ))}
    </Tabs>
  );
}
