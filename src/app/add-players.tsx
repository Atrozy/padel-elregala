import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView } from 'react-native';

import { AddPlayers } from '@/components/AddPlayers';
import { Button, Card, Field, Header, Screen, Segmented, T } from '@/components/ui';
import { TIERS, type Side, type StartTier } from '@/engine';
import { usePermissions, useStore } from '@/store';
import { useTheme } from '@/theme';

export default function AddPlayersScreen() {
  const router = useRouter();
  const t = useTheme();
  const perms = usePermissions();
  const createPlayerAccount = useStore((s) => s.createPlayerAccount);
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartTier>(2);
  const [side, setSide] = useState<Side>('Both');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const add = async () => {
    setBusy(true); setError(null); setDone(null);
    const problem = await createPlayerAccount(name, start, side, email, password);
    setBusy(false);
    if (problem) return setError(problem);
    setDone(`${name.trim()} is on the ladder. They log in with ${email.trim()} and the password you typed.`);
    setName(''); setEmail(''); setPassword('');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={perms.shared ? 'Add a player' : 'Add players'} back />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          {!perms.shared ? (
            <AddPlayers onDone={() => router.back()} />
          ) : !perms.canAddPlayers ? (
            <T color={t.sub}>Only the admin adds other players. Everyone else creates their own profile when they first log in.</T>
          ) : (
            <Card style={{ gap: 10 }}>
              <T v="small" color={t.sub}>This makes the player's profile and the account they log in with. Tell them the email and the password.</T>
              <T v="label" color={t.sub}>Name</T>
              <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} autoCapitalize="words" autoCorrect={false} placeholder="Player's name" />
              <T v="label" color={t.sub}>Level</T>
              <Segmented value={start} onChange={setStart} options={([1, 2, 3] as StartTier[]).map((v) => ({ value: v, label: TIERS[v].name }))} />
              <T v="label" color={t.sub}>Court side</T>
              <Segmented value={side} onChange={setSide} options={[{ value: 'Left', label: 'Left' }, { value: 'Right', label: 'Right' }, { value: 'Both', label: 'Both' }]} />
              <T v="label" color={t.sub}>Their email</T>
              <Field value={email} onChangeText={(v) => { setEmail(v); setError(null); }} placeholder="friend@example.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
              <T v="label" color={t.sub}>Their password</T>
              <Field value={password} onChangeText={(v) => { setPassword(v); setError(null); }} placeholder="At least 6 characters" autoCapitalize="none" autoCorrect={false} />
              <T v="small" color={t.sub}>Use their real email if you can: "Forgot password" sends the reset link there.</T>
              {error && <T v="strong" color={t.bad}>{error}</T>}
              {done && <T v="strong" color={t.good}>{done}</T>}
              <Button title={busy ? 'Please wait…' : 'Add player'} kind="main" icon="plus" disabled={busy || !name.trim() || !email.trim() || !password} onPress={add} />
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
