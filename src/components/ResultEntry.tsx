import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { FORMATS, type Match, type SetScore } from '@/engine';
import { useStore } from '@/store';
import { useTheme } from '@/theme';
import { Button, Field, Sheet, T } from './ui';

const clean = (s: string) => s.replace(/[^0-9]/g, '').slice(0, 2);

/** Type in a finished result. Impossible scores are refused with the reason. */
export function ResultEntry({ match, visible, onClose, names }: { match: Match; visible: boolean; onClose: () => void; names: [string, string] }) {
  const t = useTheme();
  const enterResult = useStore((s) => s.enterResult);
  const info = FORMATS[match.format];
  const rows = info.points ? 1 : info.sets === 2 ? 3 : 1;
  const [cells, setCells] = useState<[string, string][]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setCells(Array.from({ length: rows }, (_, i) => {
      const s = match.score?.[i];
      return s ? [String(s[0]), String(s[1])] : ['', ''];
    }));
  }, [visible, rows, match.score]);

  const change = (row: number, side: 0 | 1, text: string) => {
    const value = clean(text);
    setError(null);
    setCells((old) => old.map((c, i) => {
      if (i !== row) return c;
      const next: [string, string] = [c[0], c[1]];
      next[side] = value;
      // In points matches the other side is whatever is left.
      if (info.points && value !== '' && Number(value) <= info.points) next[1 - side] = String(info.points - Number(value));
      return next;
    }));
  };

  const save = () => {
    const filled = cells.filter((c) => c[0] !== '' || c[1] !== '');
    if (filled.some((c) => c[0] === '' || c[1] === '')) return setError('Fill in both sides of each set you played.');
    if (!filled.length) return setError('Type the score first.');
    const score = filled.map((c) => [Number(c[0]), Number(c[1])] as SetScore);
    const problem = enterResult(match.id, score);
    if (problem) return setError(problem);
    onClose();
  };

  // Best of N games has only a few possible results: one tap each, no keyboard.
  if (info.games) {
    const need = info.games;
    const pick = (score: SetScore) => {
      const problem = enterResult(match.id, [score]);
      if (problem) return setError(problem);
      onClose();
    };
    return (
      <Sheet visible={visible} onClose={onClose} title="Who won?">
        <T color={t.sub}>{info.name}. Tap the result.</T>
        {([0, 1] as const).map((side) => (
          <View key={side} style={{ gap: 8 }}>
            <T v="h3" numberOfLines={2}>{names[side]} won</T>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {Array.from({ length: need }, (_, low) => {
                const score: SetScore = side ? [low, need] : [need, low];
                const on = match.score?.[0]?.[0] === score[0] && match.score?.[0]?.[1] === score[1];
                return (
                  <Pressable
                    key={low} onPress={() => pick(score)} accessibilityRole="button" accessibilityLabel={`${names[side]} won ${need} games to ${low}`}
                    android_ripple={{ color: 'rgba(0,0,0,0.15)' }}
                    style={{ flexGrow: 1, minWidth: 64, minHeight: 60, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.ball : side ? t.cardAlt : t.court, borderWidth: 1.5, borderColor: on ? t.ball : side ? t.border : t.court, overflow: 'hidden' }}>
                    <T v="num" maxFontSizeMultiplier={1.2} color={on ? t.onBall : side ? t.text : t.onCourt}>{score[0]}-{score[1]}</T>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
        {error && <T v="strong" color={t.bad}>{error}</T>}
      </Sheet>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Enter result">
      <T color={t.sub}>
        {info.games ? `${info.name}: type the games each team won. The winners have ${info.games}.` : info.points ? `${info.name}: the two scores add up to ${info.points}.` : info.sets === 2 ? 'Best of 3 sets. Leave set 3 empty if it was not played.' : 'One set.'}
      </T>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
        <View style={{ width: 54 }} />
        <T v="strong" style={{ flex: 1, textAlign: 'center' }} numberOfLines={2}>{names[0]}</T>
        <T v="strong" style={{ flex: 1, textAlign: 'center' }} numberOfLines={2}>{names[1]}</T>
      </View>
      {cells.map((c, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <T v="strong" color={t.sub} style={{ width: 54 }}>{info.games ? 'Games' : info.points ? 'Points' : `Set ${i + 1}`}</T>
          {([0, 1] as const).map((side) => (
            <View key={side} style={{ flex: 1 }}>
              <Field
                big value={c[side]} onChangeText={(text) => change(i, side, text)} keyboardType="number-pad" maxLength={2}
                selectTextOnFocus style={{ textAlign: 'center', minHeight: 58, width: '100%' }}
                accessibilityLabel={`${info.games ? 'Games' : info.points ? 'Points' : `Set ${i + 1}`} for ${names[side]}`}
              />
            </View>
          ))}
        </View>
      ))}
      {error && <T v="strong" color={t.bad}>{error}</T>}
      <Button title="Save result" kind="main" icon="check" onPress={save} />
    </Sheet>
  );
}
