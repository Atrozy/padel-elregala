import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Share, View } from 'react-native';

import { Alert } from '@/alert';
import { Button, Card, Field, Header, Screen, SectionTitle, Segmented, Sheet, T } from '@/components/ui';
import { useData, useStore } from '@/store';
import { useTheme } from '@/theme';

/** The account on this phone, and the ladder that is open: its code, its people, and changing to another ladder. */
export default function AccountScreen() {
  const t = useTheme();
  const data = useData();
  const sync = useStore((s) => s.sync);
  const syncError = useStore((s) => s.syncError);
  const isOrganiser = useStore((s) => s.isOrganiser);
  const account = useStore((s) => s.account);
  const group = useStore((s) => s.group);
  const router = useRouter();
  const { reconnect, logOut, changeEmail, closeLadder, leaveLadder, changeLadder, deleteLadder } = useStore.getState();
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const sameName = !!group && confirm.trim().replace(/\s+/g, ' ').toLowerCase() === group.name.toLowerCase();
  const removeLadder = async () => {
    setBusy(true); setError(null);
    const problem = await deleteLadder(confirm);
    setBusy(false);
    if (problem) return setError(problem);
    setDeleting(false);
  };
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [approval, setApproval] = useState(false);
  const edit = () => { setName(group?.name ?? ''); setCode(group?.code ?? ''); setApproval(group?.approval ?? false); setError(null); setEditing(true); };
  const saveLadder = async () => {
    if (!group) return;
    const patch: { name?: string; code?: string; approval?: boolean } = {};
    if (name.trim() !== group.name) patch.name = name.trim();
    if (code.trim().toLowerCase() !== group.code) patch.code = code.trim();
    if (approval !== group.approval) patch.approval = approval;
    if (!Object.keys(patch).length) return setEditing(false);
    setBusy(true); setError(null);
    const problem = await changeLadder(patch);
    setBusy(false);
    if (problem) return setError(problem);
    setEditing(false);
  };
  const share = () => {
    if (!group) return;
    Share.share({ message: `Join my padel ladder "${group.name}" on Padel Elregala.\nAndroid app or iPhone web app: https://padel-elregala.pages.dev\nCreate an account, tap "Join a ladder with a code" and type: ${group.code}` })
      .catch(() => Alert.alert('The code', `Send this code to your friends: ${group.code}`));
  };
  const leave = () =>
    Alert.alert(`Leave ${group?.name ?? 'this ladder'}?`, 'Your results stay in the ladder. You can join again later with the code.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: async () => { const problem = await leaveLadder(); if (problem) Alert.alert('Not possible', problem); } },
    ]);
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
          {isOrganiser && <T v="strong" color={t.good}>Admin of this ladder: you can change everything in it.</T>}
          {account && <Button small title="Change my email" icon="edit" onPress={() => { setError(null); setChanging(true); }} style={{ marginTop: 6 }} />}
        </Card>

        {group && (
          <>
            <SectionTitle>This ladder</SectionTitle>
            <Card style={{ gap: 6 }}>
              <T v="h3">{group.name}</T>
              {!!group.code && (
                <>
                  <T v="label" color={t.sub}>Code to join</T>
                  <T v="h1" selectable>{group.code}</T>
                  <T v="small" color={t.sub}>
                    Send this code to your friends. They create an account, tap "Join a ladder with a code" and type it.
                    {group.approval ? ' After that an admin lets them in.' : ' They are in straight away.'}
                  </T>
                  <Button small title="Share the code" icon="plus" onPress={share} />
                </>
              )}
              {isOrganiser && (
                <>
                  <Button small title={group.pending ? `People (${group.pending} waiting to join)` : 'People and admins'} icon="person" kind={group.pending ? 'main' : 'plain'} onPress={() => router.push('/people')} />
                  <Button small title="Change the name, the code or who gets in" icon="edit" onPress={edit} />
                </>
              )}
              <Button small title="Open another ladder, join or create one" icon="swap" onPress={() => { closeLadder(); }} />
              {!group.owner && <Button small title="Leave this ladder" kind="danger" onPress={leave} />}
              {group.owner && group.id !== 'main' && <Button small title="Delete this ladder" kind="danger" icon="trash" onPress={() => { setConfirm(''); setError(null); setDeleting(true); }} />}
            </Card>
          </>
        )}

        <Card style={{ marginTop: 12, gap: 4 }}>
          <T v="strong">{sync === 'live' ? 'Up to date' : sync === 'connecting' ? 'Connecting…' : 'No internet'}</T>
          <T v="small" color={t.sub}>{data.players.length} players · {data.matches.length} matches · {data.tournaments.length} tournaments</T>
          {syncError && <T v="small" color={t.bad}>{syncError}</T>}
          {sync === 'offline' && <Button small title="Try again" onPress={() => { reconnect(); }} style={{ marginTop: 6 }} />}
        </Card>

        <SectionTitle>Who can change what</SectionTitle>
        <Card style={{ gap: 6 }}>
          <T>• Anyone can create a ladder. Whoever creates it is its admin and can make other people admins.</T>
          <T>• Everyone creates their own profile in a ladder, and only that one.</T>
          <T>• Only an admin adds other players, changes levels (Silver, Gold, Platinum) and face photos, and removes people.</T>
          <T>• Everyone can create matches and tournaments.</T>
          <T>• Only the person who created a match or a tournament can enter, edit or undo its results.</T>
          <T>• An admin can change everything in the ladder, and sets its ranking rules.</T>
        </Card>

        <View style={{ marginTop: 24 }}>
          <Button title="Log out" kind="danger" onPress={logout} />
        </View>
      </ScrollView>
      <Sheet visible={editing} onClose={() => setEditing(false)} title="Change the ladder">
        <T v="label" color={t.sub}>Name</T>
        <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} autoCapitalize="words" autoCorrect={false} />
        <T v="label" color={t.sub}>Code to join</T>
        <Field value={code} onChangeText={(v) => { setCode(v); setError(null); }} autoCapitalize="none" autoCorrect={false} />
        <T v="small" color={t.sub}>3 to 20 letters or numbers, no spaces. After a change, the old code no longer works. People already in the ladder stay in.</T>
        <T v="label" color={t.sub}>Who gets in</T>
        <Segmented value={approval} onChange={setApproval} options={[{ value: false, label: 'Anyone with the code' }, { value: true, label: 'An admin lets each one in' }]} />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <Button title={busy ? 'Please wait…' : 'Save'} kind="main" icon="check" disabled={busy || !name.trim() || !code.trim()} onPress={saveLadder} />
      </Sheet>
      <Sheet visible={deleting} onClose={() => setDeleting(false)} title="Delete this ladder">
        <T>This deletes {group?.name} for everyone: its {data.players.length} players, {data.matches.length} matches, {data.tournaments.length} tournaments, photos and ranking. It can't be undone.</T>
        <T color={t.sub}>People keep their accounts and their other ladders.</T>
        <T v="label" color={t.sub}>Type the ladder's name to confirm: {group?.name}</T>
        <Field value={confirm} onChangeText={(v) => { setConfirm(v); setError(null); }} placeholder={group?.name ?? ''} autoCapitalize="none" autoCorrect={false} />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <Button title={busy ? 'Please wait…' : 'Delete the ladder for everyone'} kind="danger" icon="trash" disabled={busy || !sameName} onPress={removeLadder} />
      </Sheet>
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
