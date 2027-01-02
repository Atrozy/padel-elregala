import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { TIERS, type Side, type StartTier } from '@/engine';
import { useStore } from '@/store';
import { useTheme } from '@/theme';
import { AccountForm } from './AccountForm';
import { Button, Card, Field, Screen, Segmented, Sheet, T } from './ui';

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
          <T v="small" color={t.sub} style={{ marginTop: 12, textAlign: 'center' }}>New here? Create an account, then join a ladder with the code a friend gave you, or create your own ladder.</T>
          <T v="small" color={t.sub} style={{ marginTop: 6, textAlign: 'center' }}>If an admin gave you an email and a password, choose Log in and type them.</T>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

/** After logging in: the ladders I am in. Open one, join one with its code, or create my own. */
export function LaddersScreen() {
  const t = useTheme();
  const account = useStore((s) => s.account);
  const ladders = useStore((s) => s.ladders);
  const ladderError = useStore((s) => s.ladderError);
  const { openLadder, refreshLadders, createLadder, joinLadder, logOut } = useStore.getState();
  const [sheet, setSheet] = useState<'create' | 'join' | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [approval, setApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const open = (which: 'create' | 'join') => { setName(''); setCode(''); setApproval(false); setError(null); setSheet(which); };
  const join = async () => {
    setBusy(true); setError(null);
    const out = await joinLadder(code);
    setBusy(false);
    if (out.error) return setError(out.error);
    setSheet(null);
    if (out.waiting) setNote(`You asked to join ${out.name}. You get in as soon as one of its admins lets you in.`);
  };
  const create = async () => {
    setBusy(true); setError(null);
    const problem = await createLadder(name, code, approval);
    setBusy(false);
    if (problem) return setError(problem);
    setSheet(null);
  };
  return (
    <Screen edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 36, gap: 12 }}>
        <View style={{ backgroundColor: t.court, borderRadius: 22, padding: 22, gap: 6 }}>
          <T v="title" color="#FFFFFF">Your ladders</T>
          <T color="#FFFFFF">A ladder is one group of players with its own ranking, matches and tournaments.</T>
        </View>
        {note && <T v="strong" color={t.good}>{note}</T>}
        {ladderError && <T v="strong" color={t.bad}>{ladderError}</T>}
        {ladders === null && !ladderError && <T color={t.sub}>Getting your ladders…</T>}
        {ladders !== null && ladders.length === 0 && (
          <T color={t.sub}>You are not in a ladder yet. Join one with the code a friend gave you, or create your own and invite your friends.</T>
        )}
        {(ladders ?? []).map((l) => (l.status === 'active' ? (
          <Card key={l.id} onPress={() => { openLadder(l.id); }} style={{ gap: 2 }}>
            <T v="h3" numberOfLines={1}>{l.name}</T>
            <T v="small" color={t.sub}>{l.players} player{l.players === 1 ? '' : 's'}{l.role === 'admin' ? ' · You are an admin' : ''}</T>
          </Card>
        ) : (
          <Card key={l.id} style={{ gap: 2, opacity: 0.7 }}>
            <T v="h3" numberOfLines={1}>{l.name}</T>
            <T v="small" color={t.sub}>Waiting for an admin of this ladder to let you in.</T>
          </Card>
        )))}
        <Button title="Join a ladder with a code" kind="main" icon="plus" onPress={() => open('join')} />
        <Button title="Create a ladder" icon="ladder" onPress={() => open('create')} />
        {(ladders === null || ladders.some((l) => l.status !== 'active')) && <Button small title="Check again" onPress={() => { refreshLadders(); }} />}
        <T v="small" color={t.sub} style={{ marginTop: 10, textAlign: 'center' }}>Logged in as {account?.email}</T>
        <Button small title="Log out" onPress={() => { logOut(); }} />
      </ScrollView>
      <Sheet visible={sheet === 'join'} onClose={() => setSheet(null)} title="Join a ladder">
        <T color={t.sub}>Type the code you got from someone in the ladder.</T>
        <Field value={code} onChangeText={(v) => { setCode(v); setError(null); }} placeholder="Ladder code" autoCapitalize="none" autoCorrect={false} />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <Button title={busy ? 'Please wait…' : 'Join'} kind="main" icon="check" disabled={busy || !code.trim()} onPress={join} />
      </Sheet>
      <Sheet visible={sheet === 'create'} onClose={() => setSheet(null)} title="Create a ladder">
        <T color={t.sub}>You become the admin of this ladder. You can change all of this later.</T>
        <T v="label" color={t.sub}>Name</T>
        <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} placeholder="Friday padel" autoCapitalize="words" autoCorrect={false} />
        <T v="label" color={t.sub}>Code your friends type to join</T>
        <Field value={code} onChangeText={(v) => { setCode(v); setError(null); }} placeholder="fridaypadel" autoCapitalize="none" autoCorrect={false} />
        <T v="small" color={t.sub}>3 to 20 letters or numbers, no spaces. Capital letters don't matter.</T>
        <T v="label" color={t.sub}>Who gets in</T>
        <Segmented value={approval} onChange={setApproval} options={[{ value: false, label: 'Anyone with the code' }, { value: true, label: 'I let each one in' }]} />
        {error && <T v="strong" color={t.bad}>{error}</T>}
        <Button title={busy ? 'Please wait…' : 'Create the ladder'} kind="main" icon="check" disabled={busy || !name.trim() || !code.trim()} onPress={create} />
      </Sheet>
    </Screen>
  );
}

/** Right after joining a ladder: make your own profile in it. */
export function CreateProfileScreen() {
  const t = useTheme();
  const account = useStore((s) => s.account);
  const { createMyProfile, claimProfile, closeLadder } = useStore.getState();
  const hint = useStore.getState().profileHint;
  const ladderName = useStore((s) => s.group?.name ?? '');
  const players = useStore((s) => s.data.players);
  const free = players.filter((p) => !p.uid).sort((x, y) => x.name.localeCompare(y.name));
  const claim = (id: string, who: string) =>
    Alert.alert(`You are ${who}?`, 'This profile becomes yours. It can\'t be changed later without the admin.', [
      { text: 'No', style: 'cancel' },
      { text: 'Yes, that\'s me', onPress: () => { const problem = claimProfile(id); if (problem) Alert.alert('Not possible', problem); } },
    ]);
  const [name, setName] = useState(hint?.name ?? '');
  const [start, setStart] = useState<StartTier>(hint?.start ?? 2);
  const [side, setSide] = useState<Side>(hint?.side ?? 'Both');
  const [error, setError] = useState<string | null>(null);
  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 48 }} keyboardShouldPersistTaps="handled">
          {!!ladderName && <T v="label" color={t.sub} style={{ marginBottom: 6 }}>{ladderName}</T>}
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
          <T color={t.sub} style={{ marginBottom: 14 }}>{free.length ? 'Create a new profile.' : 'This is how the others see you on this ladder.'}{hint ? ' Your face photo from your other ladder comes along.' : ''}</T>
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
          <Button small title="Back to my ladders" onPress={() => { closeLadder(); }} style={{ marginTop: 8 }} />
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
  const { reconnect, closeLadder } = useStore.getState();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 12 }}>
        <T v="title" style={{ textAlign: 'center' }}>{sync === 'connecting' ? 'Getting the ladder…' : 'Can\'t reach the ladder'}</T>
        {sync !== 'connecting' && <T color={t.sub} style={{ textAlign: 'center' }}>{syncError ?? 'Check the internet connection.'}</T>}
        {sync !== 'connecting' && <Button title="Try again" kind="court" onPress={() => { reconnect(); }} />}
        {sync !== 'connecting' && <Button small title="Back to my ladders" onPress={() => { closeLadder(); }} />}
      </View>
    </Screen>
  );
}
