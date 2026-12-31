import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Profile } from '@/components/Profile';
import { Button, Empty, Field, Header, IconButton, Screen, Segmented, Sheet, T } from '@/components/ui';
import { TIERS, type Side, type StartTier } from '@/engine';
import { useData, useLadder, useStore } from '@/store';
import { useTheme } from '@/theme';

export default function ProfileTab() {
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const ladder = useLadder();
  const setMe = useStore((s) => s.setMe);
  const addPlayers = useStore((s) => s.addPlayers);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartTier>(2);
  const [side, setSide] = useState<Side>('Both');
  const [error, setError] = useState<string | null>(null);
  const create = () => {
    if (!name.trim()) return setError('Type your name.');
    const result = addPlayers([{ name, start, side }]);
    if (!result.ids.length) return setError(`There is already a player called ${name.trim()}. Close this and tap that name in the list.`);
    setMe(result.ids[0]);
    setCreating(false);
  };
  const me = data.players.find((p) => p.id === data.meId);
  return (
    <Screen>
      <Header title={me ? 'My profile' : 'Profile'} right={<IconButton icon="gear" label="Settings" onPress={() => router.push('/settings')} />} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        {me ? (
          <Profile playerId={me.id} />
        ) : !data.players.length ? (
          <Empty title="No players yet" text="Add your players first, then choose which one is you.">
            <Button title="Create my profile" kind="main" icon="person" onPress={() => setCreating(true)} />
            <Button title="Add several players" icon="plus" onPress={() => router.push('/add-players')} />
          </Empty>
        ) : (
          <View>
            <T v="h2">Which player are you?</T>
            <T color={t.sub} style={{ marginBottom: 8 }}>Tap your name. You can change it later from any profile.</T>
            <Button title="I'm not in the list: create my profile" kind="main" icon="plus" onPress={() => setCreating(true)} style={{ marginBottom: 8 }} />
            {data.players.slice().sort((x, y) => x.name.localeCompare(y.name)).map((p) => (
              <Pressable
                key={p.id} onPress={() => setMe(p.id)} accessibilityRole="button" android_ripple={{ color: t.border }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, borderBottomWidth: 1, borderBottomColor: t.border }}>
                <Avatar player={p} tier={ladder.ratings[p.id].tier} size={46} />
                <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{p.name}</T>
                <T v="small" color={t.sub}>{TIERS[ladder.ratings[p.id].tier].name} · {ladder.ratings[p.id].rating}</T>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      <Sheet visible={creating} onClose={() => setCreating(false)} title="Create my profile">
        <T v="label" color={t.sub}>Name</T>
        <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} autoCapitalize="words" autoCorrect={false} placeholder="Your name" />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <T v="label" color={t.sub}>Your level</T>
        <Segmented value={start} onChange={setStart} options={([1, 2, 3] as StartTier[]).map((v) => ({ value: v, label: TIERS[v].name }))} />
        <T v="label" color={t.sub}>Court side</T>
        <Segmented value={side} onChange={setSide} options={[{ value: 'Left', label: 'Left' }, { value: 'Right', label: 'Right' }, { value: 'Both', label: 'Both' }]} />
        <T v="small" color={t.sub}>You can add your face photo right after.</T>
        <Button title="Create" kind="main" icon="check" onPress={create} />
      </Sheet>
    </Screen>
  );
}
