import { ScrollView, View } from 'react-native';

import { useState } from 'react';

import { Alert } from '@/alert';
import { Button, Card, Field, Header, Screen, SectionTitle, Sheet, T } from '@/components/ui';
import { useData, useStore } from '@/store';
import { useTheme } from '@/theme';

/** The account on this phone and the state of the shared ladder. */
export default function AccountScreen() {
  const t = useTheme();
  const data = useData();
  const sync = useStore((s) => s.sync);
  const syncError = useStore((s) => s.syncError);
  const isOrganiser = useStore((s) => s.isOrganiser);
  const account = useStore((s) => s.account);
  const { reconnect, logOut, changeEmail } = useStore.getState();
  const [changing, setChanging] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    const problem = await changeEmail(email, password);
    setBusy(false);
    if (problem) return setError(problem);
    setChanging(false); setEmail(''); setPassword('');
    Alert.alert('Email changed', 'From now on, log in with the new email. Your password stays the same.');
  };

  const logout = () =>
    Alert.alert('Log out?', 'Nothing is deleted. Log in again with your email and password to come back.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: () => { logOut(); } },
    ]);

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Account" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        <Card style={{ gap: 4 }}>
          <T v="label" color={t.sub}>Logged in as</T>
          <T v="h3" selectable>{account?.email ?? 'Nobody'}</T>
          {isOrganiser && <T v="strong" color={t.good}>Admin: you can change everything.</T>}
          {account && <Button small title="Change my email" icon="edit" onPress={() => { setError(null); setChanging(true); }} style={{ marginTop: 6 }} />}
        </Card>

        <Card style={{ marginTop: 12, gap: 4 }}>
          <T v="strong">{sync === 'live' ? 'Up to date' : sync === 'connecting' ? 'Connecting…' : 'No internet'}</T>
          <T v="small" color={t.sub}>{data.players.length} players · {data.matches.length} matches · {data.tournaments.length} tournaments</T>
          {syncError && <T v="small" color={t.bad}>{syncError}</T>}
          {sync === 'offline' && <Button small title="Try again" onPress={() => { reconnect(); }} style={{ marginTop: 6 }} />}
        </Card>

        <SectionTitle>Who can change what</SectionTitle>
        <Card style={{ gap: 6 }}>
          <T>• Everyone creates their own profile, and only that one.</T>
          <T>• Only the admin adds other players, with the email and password they log in with.</T>
          <T>• Everyone can create matches and tournaments.</T>
          <T>• Only the person who created a match or a tournament can enter, edit or undo its results.</T>
          <T>• The admin can change everything, and sets the ranking rules.</T>
        </Card>

        <View style={{ marginTop: 24 }}>
          <Button title="Log out" kind="danger" onPress={logout} />
        </View>
      </ScrollView>
      <Sheet visible={changing} onClose={() => setChanging(false)} title="Change my email">
        <T color={t.sub}>You will log in with the new email. Your profile, results and password stay the same.</T>
        <T v="label" color={t.sub}>New email</T>
        <Field value={email} onChangeText={(v) => { setEmail(v); setError(null); }} placeholder="you@example.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
        <T v="label" color={t.sub}>Your password</T>
        <Field value={password} onChangeText={(v) => { setPassword(v); setError(null); }} placeholder="Password" secureTextEntry autoCapitalize="none" autoCorrect={false} />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <Button title={busy ? 'Please wait…' : 'Save new email'} kind="main" icon="check" disabled={busy || !email.trim() || !password} onPress={save} />
      </Sheet>
    </Screen>
  );
}
