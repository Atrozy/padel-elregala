import { useState } from 'react';
import { View } from 'react-native';

import { TIERS, type StartTier } from '@/engine';
import { SAMPLE_PLAYERS, useStore } from '@/store';
import { useTheme } from '@/theme';
import { TierBadge } from './TierBadge';
import { Button, Card, Field, T } from './ui';

const BOXES: StartTier[] = [3, 2, 1];

/** Add players in bulk: one text box per starting tier, one name per line. */
export function AddPlayers({ onDone }: { onDone?: () => void }) {
  const t = useTheme();
  const addPlayers = useStore((s) => s.addPlayers);
  const empty = useStore((s) => s.data.players.length === 0);
  const [text, setText] = useState<Record<StartTier, string>>({ 1: '', 2: '', 3: '' });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const count = BOXES.reduce((n, tier) => n + text[tier].split('\n').filter((l) => l.trim()).length, 0);

  const add = () => {
    const list = BOXES.flatMap((tier) => text[tier].split('\n').map((name) => ({ name, start: tier })));
    const { added, skipped } = addPlayers(list);
    if (!added && !skipped.length) return setNote({ ok: false, text: 'Type at least one name first.' });
    const skippedText = skipped.length ? ` Skipped ${skipped.length} already on the ladder: ${skipped.join(', ')}.` : '';
    setNote({ ok: added > 0, text: `Added ${added} player${added === 1 ? '' : 's'}.${skippedText}` });
    setText({ 1: '', 2: '', 3: '' });
    if (added && !skipped.length) onDone?.();
  };

  return (
    <View style={{ gap: 12 }}>
      <T color={t.sub}>Type one name per line in the box for the tier each player starts in. Bronze and Diamond can only be reached by playing.</T>
      {BOXES.map((tier) => (
        <Card key={tier} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TierBadge tier={tier} size={26} />
            <T v="h2" style={{ flex: 1 }}>{TIERS[tier].name}</T>
            <T v="small" color={t.sub}>starts at {[0, 1100, 1300, 1500][tier]}</T>
          </View>
          <Field
            value={text[tier]} onChangeText={(v) => { setNote(null); setText((old) => ({ ...old, [tier]: v })); }}
            placeholder={'One name per line'} multiline autoCapitalize="words" autoCorrect={false}
            style={{ minHeight: 96, textAlignVertical: 'top' }} accessibilityLabel={`${TIERS[tier].name} players, one name per line`}
          />
        </Card>
      ))}
      {note && <T v="strong" color={note.ok ? t.good : t.bad}>{note.text}</T>}
      <Button title={count ? `Add ${count} player${count === 1 ? '' : 's'}` : 'Add players'} kind="main" icon="plus" onPress={add} />
      {empty && (
        <Button
          title="Try with sample players" icon="bolt"
          onPress={() => { addPlayers(SAMPLE_PLAYERS); onDone?.(); }}
        />
      )}
    </View>
  );
}
