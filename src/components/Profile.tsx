import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Alert } from '@/alert';
import { TIERS, everyoneMet, headToHead, insights, playerStats, winRate, type Met, type Player, type Side, type StartTier, type Versus } from '@/engine';
import { pickPhoto, usePhoto } from '@/photos';
import { useData, useLadder, usePlayerMap, usePermissions, useStore } from '@/store';
import { tierProgress } from '@/tier';
import { TIER_COLORS, fonts, useTheme } from '@/theme';
import { Avatar } from './Avatar';
import { Icon } from './icons';
import { MatchRow } from './MatchRow';
import { RatingGraph } from './RatingGraph';
import { TierLabel } from './TierBadge';
import { Button, Card, Field, ProgressBar, SectionTitle, Segmented, Sheet, T, Tag, signed } from './ui';

const FORM_COLORS = { w: 'good', l: 'bad', d: 'sub' } as const;

/** For admins, on someone else's profile: make this player an admin of the ladder, or take that away. */
function AdminOfLadder({ player }: { player: Player }) {
  const t = useTheme();
  const group = useStore((s) => s.group);
  const uid = useStore((s) => s.uid);
  const iAmAdmin = useStore((s) => s.isOrganiser);
  const [busy, setBusy] = useState(false);
  if (!group || !iAmAdmin || player.uid === uid) return null;
  const ladder = group.name || 'this ladder';
  if (!player.uid) return <T v="small" color={t.sub}>{player.name} has no account yet, so they can't be an admin of {ladder}. They join with the ladder code first.</T>;
  const target = player.uid;
  const isAdmin = group.admins.includes(target);
  if (target === group.ownerUid) return <T v="small" color={t.sub}>{player.name} created {ladder} and is its admin.</T>;
  if (isAdmin && !group.owner) return <T v="small" color={t.sub}>{player.name} is an admin of {ladder}. Only the person who created the ladder can change that.</T>;
  const change = async () => {
    setBusy(true);
    const problem = await useStore.getState().setAdmin(target, !isAdmin);
    setBusy(false);
    if (problem) Alert.alert('Not possible', problem);
  };
  const ask = () =>
    isAdmin
      ? Alert.alert(`Remove ${player.name} as admin?`, `${player.name} stays in ${ladder} as a normal player.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove as admin', style: 'destructive', onPress: () => { change(); } }])
      : Alert.alert(`Make ${player.name} an admin of ${ladder}?`, 'An admin can change everything in this ladder: players, results, rules and who is in it.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Make admin', onPress: () => { change(); } }]);
  return (
    <View style={{ gap: 6 }}>
      {isAdmin && <T v="strong" color={t.good}>{player.name} is an admin of {ladder}.</T>}
      <Button title={busy ? 'Please wait…' : isAdmin ? `Remove as admin of ${ladder}` : `Make admin of ${ladder}`} icon="person" kind={isAdmin ? 'plain' : 'court'} disabled={busy} onPress={ask} />
    </View>
  );
}

/** Everything about one player: tier, rating, graph, record, partner, opponent, history, photo and editing. */
export function Profile({ playerId }: { playerId: string }) {
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const ladder = useLadder();
  const players = usePlayerMap();
  const { deletePlayer, setMe, setPhoto } = useStore.getState();
  const perms = usePermissions();
  const photo = usePhoto(playerId);
  const player = players[playerId];
  const state = ladder.ratings[playerId];
  const [editing, setEditing] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [allHistory, setAllHistory] = useState(false);
  const [allMet, setAllMet] = useState(false);
  const stats = useMemo(() => playerStats(playerId, data.matches, ladder), [playerId, data.matches, ladder]);
  const more = useMemo(() => insights(playerId, data.matches, ladder), [playerId, data.matches, ladder]);
  const met = useMemo(() => everyoneMet(playerId, data.matches, ladder), [playerId, data.matches, ladder]);
  const meId = data.meId;
  const withMe = useMemo(() => (meId && meId !== playerId ? headToHead(meId, playerId, data.matches, ladder) : null), [meId, playerId, data.matches, ladder]);
  if (!player || !state) return <T style={{ padding: 16 }}>This player no longer exists.</T>;

  const progress = tierProgress(state.rating, state.tier);
  const rate = winRate(state);
  const total = state.wins + state.losses + state.draws;
  const lastFive = state.form.slice(-5);
  const isMe = data.meId === playerId;
  const canEdit = perms.canEditPlayer(player);
  const noEdit = () => Alert.alert('Not your profile', 'Only this player, the person who added them, or the organiser can change this profile. If this is you, tap "This is me" first.');

  const choosePhoto = async (from: 'camera' | 'library') => {
    setPhotoSheet(false);
    const picked = await pickPhoto(from);
    if (picked) await setPhoto(playerId, picked);
  };

  const versus = (title: string, v: Versus | null, text: (v: Versus) => string, none: string) => (
    <Card style={{ flex: 1, gap: 6 }} onPress={v ? () => router.push(`/player/${v.id}`) : undefined}>
      <T v="label" color={t.sub}>{title}</T>
      {v && players[v.id] ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Avatar player={players[v.id]} tier={ladder.ratings[v.id]?.tier} size={40} />
          <View style={{ flex: 1 }}>
            <T v="h3" numberOfLines={1}>{players[v.id].name}</T>
            <T v="small" color={t.sub}>{text(v)}</T>
          </View>
        </View>
      ) : (
        <T v="small" color={t.sub}>{none}</T>
      )}
    </Card>
  );

  const stat = (label: string, value: string) => (
    <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6 }}>
      <T v="num" maxFontSizeMultiplier={1.3}>{value}</T>
      <T v="small" color={t.sub} style={{ textAlign: 'center' }}>{label}</T>
    </Card>
  );

  const fact = (label: string, value: string, note?: string, color?: string) => (
    <Card key={label} style={{ width: '48%', flexGrow: 1, paddingVertical: 10, gap: 2 }}>
      <T v="label" color={t.sub}>{label}</T>
      <T v="h2" color={color} numberOfLines={1}>{value}</T>
      {note ? <T v="small" color={t.sub} numberOfLines={2}>{note}</T> : null}
    </Card>
  );
  const who = (m: Met | null): string => (m && players[m.id] ? players[m.id].name : '–');
  const record = (m: Met | null, key: 'against' | 'together'): string | undefined =>
    m ? `${key === 'together' ? 'Won' : 'Beat them'} ${m[key].wins} of ${m[key].matches.length}` : undefined;
  const metRow = (m: Met) => {
    const p = players[m.id];
    if (!p) return null;
    return (
      <Pressable
        key={m.id} onPress={() => router.push(isMe ? `/compare/${m.id}` : `/player/${m.id}`)} accessibilityRole="button" android_ripple={{ color: t.border }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.border }}>
        <Avatar player={p} tier={ladder.ratings[m.id]?.tier} size={40} />
        <View style={{ flex: 1 }}>
          <T v="strong" numberOfLines={1}>{p.name}</T>
          <T v="small" color={t.sub}>
            {m.against.matches.length ? `Against: ${m.against.wins}–${m.against.losses}` : 'Never against'}{'  ·  '}{m.together.matches.length ? `Together: ${m.together.wins}–${m.together.losses}` : 'Never together'}
          </T>
        </View>
        <Icon name="chevron" color={t.sub} size={20} />
      </Pressable>
    );
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ backgroundColor: t.court, borderRadius: 22, padding: 18, alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => (perms.canEditPhoto ? setPhotoSheet(true) : Alert.alert('Photos are set by the admin', 'Only the admin can add or change face photos.'))} accessibilityRole="button" accessibilityLabel={photo ? 'Change face photo' : 'Add face photo'}>
          <View style={{ borderRadius: 70, borderWidth: 4, borderColor: '#FFFFFF', elevation: 8, backgroundColor: '#FFFFFF' }}>
            <Avatar player={player} tier={state.tier} size={124} />
          </View>
          {canEdit && (
            <View style={{ position: 'absolute', right: -4, bottom: 0, width: 48, height: 48, borderRadius: 24, backgroundColor: t.ball, alignItems: 'center', justifyContent: 'center', elevation: 9 }}>
              <Icon name="camera" color={t.onBall} />
            </View>
          )}
        </Pressable>
        <T v="title" color="#FFFFFF" style={{ textAlign: 'center' }}>{player.name}</T>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 }}>
            <TierLabel tier={state.tier} color={TIER_COLORS[state.tier]} />
          </View>
          {player.away && <Tag text="Away" color="#FFFFFF" />}
          {isMe && <Tag text="Me" color="#FFFFFF" />}
        </View>
        <T maxFontSizeMultiplier={1.3} color="#FFFFFF" style={{ fontFamily: fonts.head, fontSize: 52, lineHeight: 56 }}>{state.rating}</T>
        <View style={{ alignSelf: 'stretch', gap: 4 }}>
          <ProgressBar value={progress.value} color={t.ball} track="rgba(255,255,255,0.25)" />
          <T v="small" color="#FFFFFF" style={{ textAlign: 'center' }}>{progress.text}</T>
        </View>
      </View>

      {withMe && (
        <Card onPress={() => router.push(`/compare/${playerId}`)} style={{ gap: 8, borderWidth: 2, borderColor: t.accent }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T v="h3" style={{ flex: 1 }}>You and {player.name}</T>
            <Icon name="chevron" color={t.sub} size={20} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <T v="label" color={t.sub}>Against each other</T>
              <T v="num" maxFontSizeMultiplier={1.3}>{withMe.against.matches.length ? `${withMe.against.wins}–${withMe.against.losses}` : '–'}</T>
              <T v="small" color={t.sub}>{withMe.against.matches.length ? `You won ${withMe.against.wins} of ${withMe.against.matches.length} · ${signed(withMe.against.points)} pts` : 'Not played yet'}</T>
            </View>
            <View style={{ flex: 1 }}>
              <T v="label" color={t.sub}>As partners</T>
              <T v="num" maxFontSizeMultiplier={1.3}>{withMe.together.matches.length ? `${withMe.together.wins}–${withMe.together.losses}` : '–'}</T>
              <T v="small" color={t.sub}>{withMe.together.matches.length ? `Won ${withMe.together.wins} of ${withMe.together.matches.length} · ${signed(withMe.together.points)} pts` : 'Not played yet'}</T>
            </View>
          </View>
          <T v="small" color={t.accent}>See every match between you</T>
        </Card>
      )}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {stat('Matches', String(total))}
        {stat('Win rate', rate === null ? '–' : `${rate}%`)}
        <Card style={{ flex: 1.3, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 4, minHeight: 26, alignItems: 'center' }}>
            {lastFive.length ? lastFive.map((r, i) => (
              <View key={i} style={{ width: 24, height: 24, borderRadius: 7, backgroundColor: t[FORM_COLORS[r]], alignItems: 'center', justifyContent: 'center' }}>
                <T maxFontSizeMultiplier={1} style={{ fontFamily: fonts.bold, fontSize: 13, lineHeight: 16 }} color={t.bg}>{r.toUpperCase()}</T>
              </View>
            )) : <T v="num">–</T>}
          </View>
          <T v="small" color={t.sub}>Last 5</T>
        </Card>
      </View>

      <Card style={{ gap: 6 }}>
        <T v="label" color={t.sub}>Rating</T>
        {state.line.length > 1 ? <RatingGraph line={state.line} tier={state.tier} /> : <T color={t.sub}>The graph starts after the first ranked match.</T>}
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {versus('Best partner', stats.bestPartner, (v) => `${v.wins} win${v.wins === 1 ? '' : 's'} in ${v.matches}`, 'No doubles win yet.')}
        {versus('Toughest opponent', stats.toughestOpponent, (v) => `${v.losses} loss${v.losses === 1 ? '' : 'es'} in ${v.matches}`, 'No losses yet.')}
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {canEdit && <Button title="Edit" icon="edit" onPress={() => setEditing(true)} style={{ flex: 1 }} />}
        {!perms.shared && <Button title={isMe ? 'Not me' : 'This is me'} icon="person" kind={isMe ? 'plain' : 'court'} onPress={() => setMe(isMe ? null : playerId)} style={{ flex: 1 }} />}
      </View>
      <AdminOfLadder player={player} />

      {more && total > 0 && (
        <>
          <SectionTitle>Insights</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {fact('Place on the ladder', `#${more.place}`, `of ${more.of} players`)}
            {fact('Right now', more.streak.kind === 'w' ? `${more.streak.length} win${more.streak.length === 1 ? '' : 's'} in a row` : more.streak.kind === 'l' ? `${more.streak.length} loss${more.streak.length === 1 ? '' : 'es'} in a row` : 'Level', `Longest winning run: ${more.longestWinStreak}`, more.streak.kind === 'w' ? t.good : more.streak.kind === 'l' ? t.bad : undefined)}
            {fact('Last 5 matches', `${signed(more.last5)} pts`, undefined, more.last5 > 0 ? t.good : more.last5 < 0 ? t.bad : undefined)}
            {fact('Highest rating', String(more.best), `Lowest: ${more.lowest}`)}
            {fact('Games won – lost', `${more.gamesFor}–${more.gamesAgainst}`, more.gamesFor + more.gamesAgainst ? `${Math.round((100 * more.gamesFor) / (more.gamesFor + more.gamesAgainst))}% of all games` : undefined)}
            {fact('Close matches', `${more.closeWins}–${more.closeLosses}`, 'Won – lost when it went to the last game')}
            {fact('Biggest win', more.biggestWin ? `${signed(more.biggestWin.points)} pts` : '–', `Wins as the underdog: ${more.upsets}`, more.biggestWin ? t.good : undefined)}
            {fact('Heaviest loss', more.worstLoss ? `${signed(more.worstLoss.points)} pts` : '–', `Losses as the favourite: ${more.slips}`, more.worstLoss ? t.bad : undefined)}
            {more.bestPartner && fact('Wins most with', who(more.bestPartner), record(more.bestPartner, 'together'))}
            {more.hardestPartner && fact('Wins least with', who(more.hardestPartner), record(more.hardestPartner, 'together'))}
            {more.favouriteOpponent && fact('Beats most often', who(more.favouriteOpponent), record(more.favouriteOpponent, 'against'))}
            {more.toughestOpponent && fact('Struggles against', who(more.toughestOpponent), record(more.toughestOpponent, 'against'))}
          </View>
        </>
      )}

      {met.length > 0 && (
        <>
          <SectionTitle>{isMe ? 'Compare yourself with' : 'Played with and against'}</SectionTitle>
          <Card style={{ paddingVertical: 4 }}>
            {(allMet ? met : met.slice(0, 5)).map(metRow)}
            {!allMet && met.length > 5 && <Button small title={`Show all ${met.length} players`} onPress={() => setAllMet(true)} style={{ marginVertical: 8 }} />}
          </Card>
        </>
      )}

      <SectionTitle>Match history</SectionTitle>
      {stats.history.length ? (
        <View style={{ gap: 10 }}>
          {(allHistory ? stats.history : stats.history.slice(0, 8)).map((m) => (
            <MatchRow key={m.id} match={m} forPlayer={playerId} label={data.tournaments.find((x) => x.id === m.tournamentId)?.name} />
          ))}
          {!allHistory && stats.history.length > 8 && <Button title={`Show all ${stats.history.length} matches`} onPress={() => setAllHistory(true)} />}
        </View>
      ) : (
        <T color={t.sub}>No matches yet. Finished matches show here, friendly ones too.</T>
      )}

      <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Face photo">
        <T color={t.sub}>The photo shows on the ladder, in matches and on the court.</T>
        <Button title="Take a photo" kind="court" icon="camera" onPress={() => choosePhoto('camera')} />
        <Button title="Choose from gallery" kind="court" icon="image" onPress={() => choosePhoto('library')} />
        {photo && <Button title="Remove photo" kind="danger" icon="trash" onPress={() => { setPhotoSheet(false); setPhoto(playerId, null); }} />}
      </Sheet>

      {editing && (
        <EditSheet
          player={player} onClose={() => setEditing(false)} canDelete={perms.canDeletePlayer(player)} canSetLevel={perms.isOrganiser}
          onDelete={() => {
            const problem = deletePlayer(playerId);
            if (problem) return Alert.alert("Can't delete", problem);
            setEditing(false);
            if (router.canGoBack()) router.back();
          }}
        />
      )}
    </View>
  );
}

function EditSheet({ player, onClose, onDelete, canDelete, canSetLevel }: { player: Player; onClose: () => void; onDelete: () => void; canDelete: boolean; canSetLevel: boolean }) {
  const t = useTheme();
  const updatePlayer = useStore((s) => s.updatePlayer);
  const [name, setName] = useState(player.name);
  const [side, setSide] = useState<Side>(player.side);
  const [start, setStart] = useState<StartTier>(player.start);
  const [away, setAway] = useState(player.away);
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const problem = updatePlayer(player.id, canSetLevel ? { name, side, start, away } : { name, side, away });
    if (problem) return setError(problem);
    onClose();
  };
  return (
    <Sheet visible onClose={onClose} title="Edit player">
      <T v="label" color={t.sub}>Name</T>
      <Field value={name} onChangeText={(v) => { setName(v); setError(null); }} autoCapitalize="words" autoCorrect={false} />
      {error && <T v="strong" color={t.bad}>{error}</T>}
      <T v="label" color={t.sub}>Court side</T>
      <Segmented value={side} onChange={setSide} options={[{ value: 'Left', label: 'Left' }, { value: 'Right', label: 'Right' }, { value: 'Both', label: 'Both' }]} />
      {canSetLevel ? (
        <>
          <T v="label" color={t.sub}>Starting tier</T>
          <Segmented value={start} onChange={setStart} options={([1, 2, 3] as StartTier[]).map((v) => ({ value: v, label: TIERS[v].name }))} />
          {start !== player.start && <T v="small" color={t.sub}>Changing the starting tier replays every result from the new start, so this player's rating and others' can shift.</T>}
        </>
      ) : (
        <T v="small" color={t.sub}>Starting tier: {TIERS[player.start].name}. Only an admin can change it.</T>
      )}
      <T v="label" color={t.sub}>Status</T>
      <Segmented value={away} onChange={setAway} options={[{ value: false, label: 'Playing' }, { value: true, label: 'Away' }]} />
      <T v="small" color={t.sub}>Away keeps the history and leaves the player out of matchmaking.</T>
      <Button title="Save" kind="main" icon="check" onPress={save} />
      {canDelete && (
        <Button
          title="Delete player" kind="danger" icon="trash"
          onPress={() => Alert.alert(`Delete ${player.name}?`, 'This can\'t be undone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onDelete }])}
        />
      )}
    </Sheet>
  );
}
