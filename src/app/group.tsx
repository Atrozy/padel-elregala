import { ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { Button, Card, Header, Screen, SectionTitle, T } from '@/components/ui';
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
  const { reconnect, logOut } = useStore.getState();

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
    </Screen>
  );
}
