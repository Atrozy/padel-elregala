import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { TIERS, isBigGap, type Tier } from '@/engine';
import { useData, useLadder } from '@/store';
import { useTheme } from '@/theme';
import { Avatar } from './Avatar';
import { TierBadge } from './TierBadge';
import { Button, Empty, Field, Sheet, T, Tag } from './ui';

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  onPick: (id: string | null) => void;
  exclude: string[];
  /** Sort players by how close they are to this rating. */
  near?: number;
  level?: Tier;
  /** Show "Leave open" when the seat is taken now. */
  canClear?: boolean;
};

/** Choose a player for a seat. Players who are away or already in the match are left out. */
export function PlayerPicker({ visible, title, onClose, onPick, exclude, near, level, canClear }: Props) {
  const t = useTheme();
  const data = useData();
  const ladder = useLadder();
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.players
      .filter((p) => !p.away && !exclude.includes(p.id) && (!q || p.name.toLowerCase().includes(q)))
      .sort((x, y) => {
        const rx = ladder.ratings[x.id].rating;
        const ry = ladder.ratings[y.id].rating;
        return near === undefined ? ry - rx : Math.abs(rx - near) - Math.abs(ry - near);
      });
  }, [data.players, exclude, ladder, near, query]);
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Field value={query} onChangeText={setQuery} placeholder="Search players" autoCorrect={false} />
      {canClear && <Button title="Leave this seat open" onPress={() => onPick(null)} />}
      {!list.length && <Empty title="Nobody to choose" text={query ? 'No player matches that name.' : 'Everyone is in this match or away. Add players on the Ladder tab.'} />}
      {list.map((p) => {
        const state = ladder.ratings[p.id];
        return (
          <Pressable
            key={p.id} onPress={() => onPick(p.id)} accessibilityRole="button" android_ripple={{ color: t.border }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 6 }}>
            <Avatar player={p} tier={state.tier} size={46} />
            <View style={{ flex: 1 }}>
              <T v="h3" numberOfLines={1}>{p.name}</T>
              <T v="small" color={t.sub}>{TIERS[state.tier].name} · {state.rating} · {p.side === 'Both' ? 'Both sides' : p.side + ' side'}</T>
            </View>
            {level !== undefined && isBigGap(state.tier, level) && <Tag text="Big gap" color={t.bad} />}
            <TierBadge tier={state.tier} size={26} />
          </Pressable>
        );
      })}
    </Sheet>
  );
}
