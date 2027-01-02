import { useRouter } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';

import { cloudAvailable } from '@/cloud';
import { useStore } from '@/store';
import { useTheme } from '@/theme';
import { Icon } from './icons';
import { T } from './ui';

/** One line that says which shared group this phone is in and whether it is up to date. */
export function GroupBar({ invite }: { invite?: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const group = useStore((s) => s.group);
  const sync = useStore((s) => s.sync);
  const syncError = useStore((s) => s.syncError);
  const waiting = useStore((s) => (s.isOrganiser ? s.group?.pending ?? 0 : 0));
  if (!group && (!invite || !cloudAvailable())) return null;

  const dot = sync === 'live' ? t.good : sync === 'connecting' ? t.sub : t.bad;
  const state = sync === 'live' ? (waiting ? `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting to join. Tap to let them in.` : 'Up to date') : sync === 'connecting' ? 'Connecting…' : 'No internet: showing the last copy';
  return (
    <Pressable
      onPress={() => router.push('/group')} accessibilityRole="button" android_ripple={{ color: t.border }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: t.cardAlt, marginBottom: 12 }}>
      {group ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} /> : <Icon name="person" color={t.accent} size={20} />}
      <View style={{ flex: 1 }}>
        <T v="strong" numberOfLines={1}>{group ? group.name : 'Got a group code from a friend?'}</T>
        <T v="small" color={syncError ? t.bad : waiting && sync === 'live' ? t.accent : t.sub} numberOfLines={3}>{group ? syncError ?? state : 'Join their ladder instead of starting a new one.'}</T>
      </View>
      <Icon name="chevron" color={t.sub} size={20} />
    </Pressable>
  );
}

/** Android app: shown when a newer version is waiting. Tapping it downloads the new app file. */
export function UpdateBar() {
  const t = useTheme();
  const url = useStore((s) => s.updateUrl);
  if (!url) return null;
  return (
    <Pressable
      onPress={() => { Linking.openURL(url).catch(() => undefined); }} accessibilityRole="button" android_ripple={{ color: t.border }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: t.ball, marginBottom: 12 }}>
      <View style={{ flex: 1 }}>
        <T v="strong" color={t.onBall}>A new version is ready</T>
        <T v="small" color={t.onBall}>Tap to download it, then open the file and choose Install. Nothing is lost.</T>
      </View>
      <Icon name="chevron" color={t.onBall} size={20} />
    </Pressable>
  );
}
