import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { TIERS, type Side, type StartTier } from '@/engine';
import { useStore } from '@/store';
import { useTheme } from '@/theme';
import { AccountForm } from './AccountForm';
import { Button, Card, Field, Screen, Segmented, T } from './ui';

/** First thing a new phone sees: log in or create an account. */
export function LoginScreen() {
  const t = useTheme();
  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 48, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ backgroundColor: t.court, borderRadius: 22, padding: 22, gap: 6 }}>
            <T v="title" color="#FFFFFF">Padel Elregala</T>
            <T color="#FFFFFF">Matches, live scoring, ranking and tournaments for your group.</T>
          </View>
          <AccountForm />
          <T v="small" color={t.sub} style={{ marginTop: 12, textAlign: 'center' }}>If the admin gave you an email and a password, choose Log in and type them.</T>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

/** Right after the first login: make your own profile. */
export function CreateProfileScreen() {
  const t = useTheme();
  const account = useStore((s) => s.account);
  const { createMyProfile, claimProfile, logOut } = useStore.getState();
  const players = useStore((s) => s.data.players);
  const free = players.filter((p) => !p.uid).sort((x, y) => x.name.localeCompare(y.name));
  const claim = (id: string, who: string) =>
    Alert.alert(`You are ${who}?`, 'This profile becomes yours. It can\'t be changed later without the admin.', [
      { text: 'No', style: 'cancel' },
      { text: 'Yes, that\'s me', onPress: () => { const problem = claimProfile(id); if (problem) Alert.alert('Not possible', problem); } },
    ]);
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartTier>(2);
  const [side, setSide] = useState<Side>('Both');
  const [error, setError] = useState<string | null>(null);
  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
          {free.length > 0 && (
            <View style={{ marginBottom: 22 }}>
              <T v="title">Which player are you?</T>
              <T color={t.sub} style={{ marginBottom: 8 }}>Tap your name if you are already on the ladder.</T>
              {free.map((p) => (
                <Pressable
                  key={p.id} onPress={() => claim(p.id, p.name)} accessibilityRole="button" android_ripple={{ color: t.border }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, borderBottomWidth: 1, borderBottomColor: t.border }}>
                  <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{p.name}</T>
                  <T v="small" color={t.sub}>{TIERS[p.start].name}</T>
                </Pressable>
              ))}
            </View>
          )}
          <T v="title">{free.length ? 'Not in the list?' : 'Create your profile'}</T>
          <T color={t.sub} style={{ marginBottom: 14 }}>{free.length ? 'Create a new profile.' : 'This is how the others see you on the ladder.'} You can add your face photo right after.</T>
          <Card style={{ gap: 10 }}>
            <T v="label" color={t.sub}>Name</T>
            <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} autoCapitalize="words" autoCorrect={false} placeholder="Your name" />
            {error && <T v="strong" color={t.bad}>{error}</T>}
            <T v="label" color={t.sub}>Your level</T>
            <Segmented value={start} onChange={setStart} options={([1, 2, 3] as StartTier[]).map((v) => ({ value: v, label: TIERS[v].name }))} />
            <T v="label" color={t.sub}>Court side</T>
            <Segmented value={side} onChange={setSide} options={[{ value: 'Left', label: 'Left' }, { value: 'Right', label: 'Right' }, { value: 'Both', label: 'Both' }]} />
            <Button title="Create my profile" kind="main" icon="check" onPress={() => setError(createMyProfile(name, start, side))} />
          </Card>
          <T v="small" color={t.sub} style={{ marginTop: 16, textAlign: 'center' }}>Logged in as {account?.email}</T>
          <Button small title="Log out" onPress={() => { logOut(); }} style={{ marginTop: 8 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

/** Shown while the ladder is being fetched, or when it can't be. */
export function WaitingScreen() {
  const t = useTheme();
  const sync = useStore((s) => s.sync);
  const syncError = useStore((s) => s.syncError);
  const { reconnect, logOut } = useStore.getState();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 12 }}>
        <T v="title" style={{ textAlign: 'center' }}>{sync === 'connecting' ? 'Getting the ladder…' : 'Can\'t reach the ladder'}</T>
        {sync !== 'connecting' && <T color={t.sub} style={{ textAlign: 'center' }}>{syncError ?? 'Check the internet connection.'}</T>}
        {sync !== 'connecting' && <Button title="Try again" kind="court" onPress={() => { reconnect(); }} />}
        {sync !== 'connecting' && <Button small title="Log out" onPress={() => { logOut(); }} />}
      </View>
    </Screen>
  );
}
