import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { changePerson, people as fetchPeople, type Person } from '@/cloud';
import { Button, Card, Header, Row, Screen, SectionTitle, T, Tag } from '@/components/ui';
import { useStore } from '@/store';
import { useTheme } from '@/theme';

/** Admins only: who is in the ladder, who is waiting to be let in, and who is an admin. */
export default function PeopleScreen() {
  const t = useTheme();
  const group = useStore((s) => s.group);
  const uid = useStore((s) => s.uid);
  const pending = group?.pending ?? 0;
  const id = group?.id;
  const [list, setList] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try { setList(await fetchPeople(id)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [id]);
  // Also again when someone new asks to join.
  useEffect(() => { load(); }, [load, pending]);

  const act = async (p: Person, action: 'approve' | 'remove' | 'admin' | 'member') => {
    if (!id || busy) return;
    setBusy(true);
    try { await changePerson(id, p.uid, action); } catch (e) { Alert.alert('Not possible', e instanceof Error ? e.message : String(e)); }
    setBusy(false);
    await load();
    useStore.getState().reconnect();
  };
  const who = (p: Person) => p.player ?? p.email;
  const remove = (p: Person) =>
    Alert.alert(`Remove ${who(p)}?`, 'They can no longer open this ladder. Their results stay. They can ask to join again with the code.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { act(p, 'remove'); } },
    ]);
  const makeAdmin = (p: Person) =>
    Alert.alert(`Make ${who(p)} an admin?`, 'An admin can change everything in this ladder: players, results, rules and who is in it.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Make admin', onPress: () => { act(p, 'admin'); } },
    ]);

  const waiting = (list ?? []).filter((p) => p.status === 'pending');
  const inside = (list ?? []).filter((p) => p.status === 'active');
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="People" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        {error && <T v="strong" color={t.bad}>{error}</T>}
        {list === null && !error && <T color={t.sub}>Getting the list…</T>}
        {waiting.length > 0 && (
          <>
            <SectionTitle>Waiting to join</SectionTitle>
            {waiting.map((p) => (
              <Card key={p.uid} style={{ gap: 8, marginBottom: 8 }}>
                <T v="h3" selectable numberOfLines={1}>{p.email}</T>
                <Row>
                  <Button small title="Let in" kind="main" icon="check" disabled={busy} onPress={() => { act(p, 'approve'); }} style={{ flex: 1 }} />
                  <Button small title="Decline" kind="danger" disabled={busy} onPress={() => { act(p, 'remove'); }} style={{ flex: 1 }} />
                </Row>
              </Card>
            ))}
          </>
        )}
        {list !== null && (
          <>
            <SectionTitle>{`In the ladder (${inside.length})`}</SectionTitle>
            {inside.map((p) => (
              <Card key={p.uid} style={{ gap: 6, marginBottom: 8 }}>
                <Row>
                  <View style={{ flex: 1 }}>
                    <T v="h3" numberOfLines={1}>{p.player ?? 'No profile yet'}</T>
                    <T v="small" color={t.sub} selectable numberOfLines={1}>{p.email}</T>
                  </View>
                  {p.owner ? <Tag text="Created the ladder" color={t.accent} /> : p.role === 'admin' ? <Tag text="Admin" color={t.accent} /> : null}
                </Row>
                {!p.owner && p.uid !== uid && (p.role !== 'admin' || group?.owner) && (
                  <Row>
                    {p.role === 'admin'
                      ? <Button small title="Remove as admin" disabled={busy} onPress={() => { act(p, 'member'); }} style={{ flex: 1 }} />
                      : <Button small title="Make admin" disabled={busy} onPress={() => makeAdmin(p)} style={{ flex: 1 }} />}
                    <Button small title="Remove" kind="danger" disabled={busy} onPress={() => remove(p)} style={{ flex: 1 }} />
                  </Row>
                )}
              </Card>
            ))}
            <T v="small" color={t.sub} style={{ marginTop: 8 }}>Players you added yourself who have no account are not in this list: they are on the Ladder tab.</T>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
