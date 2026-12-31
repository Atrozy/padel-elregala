import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/icons';
import { Button, Card, Field, Header, Screen, SectionTitle, Segmented, Stepper, T } from '@/components/ui';
import {
  FORMATS, FORMAT_ORDER, TIERS, TOURNAMENT_FORMATS, defaultRounds, groupSizes, nearPlan, planTournament, starRounds,
  type AmericanoMode, type Fairness, type Format, type Pairing, type TournamentConfig, type TournamentFormat,
} from '@/engine';
import { useData, useLadder, useStore } from '@/store';
import { fonts, useTheme } from '@/theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const timeText = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim());

export default function NewTournament() {
  const t = useTheme();
  const router = useRouter();
  const data = useData();
  const ladder = useLadder();
  const createTournament = useStore((s) => s.createTournament);

  const [format, setFormat] = useState<TournamentFormat>('americano');
  const [perSide, setPerSide] = useState<1 | 2>(2);
  const [matchFormat, setMatchFormat] = useState<Format>('g5');
  const [courts, setCourts] = useState(2);
  const [rounds, setRounds] = useState<number | null>(null);
  const [mode, setMode] = useState<AmericanoMode>('mix');
  const [pairing, setPairing] = useState<Pairing>('balanced');
  const [fair, setFair] = useState<Fairness>('total');
  const [stars, setStars] = useState(3);
  const [top, setTop] = useState<number | null>(null);
  const [ranked, setRanked] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [seed] = useState(() => Math.floor(Math.random() * 1e9));

  const mixing = format === 'americano' || format === 'mexicano' || format === 'stars';
  const groups = format === 'stars';
  const allowed: Format[] = FORMAT_ORDER;
  const side: 1 | 2 = mixing ? 2 : perSide;
  const length: Format = allowed.includes(matchFormat) ? matchFormat : allowed[0];
  const roundCount = rounds ?? (groups ? 6 : defaultRounds(picked.length));
  const starCount = Math.min(stars, roundCount >> 1);
  const sizes = groupSizes(picked.length, courts, top ?? undefined);
  const today = new Date();
  const autoName = `${TOURNAMENT_FORMATS[format].name} ${today.getDate()} ${MONTHS[today.getMonth()]}`;

  const config: TournamentConfig = {
    name: name.trim() || autoName, format, perSide: side, matchFormat: length, courts, playerIds: picked, ranked,
    rounds: roundCount, mode, fair, pairing, seed, stars: starCount, top: top ?? undefined,
  };
  const plan = useMemo(() => planTournament(config, ladder.ratings), [format, mode, side, length, courts, picked, roundCount, pairing, fair, starCount, top, ladder]); // eslint-disable-line react-hooks/exhaustive-deps

  const available = data.players.filter((p) => !p.away).sort((x, y) => ladder.ratings[y.id].rating - ladder.ratings[x.id].rating);
  const toggle = (id: string) => setPicked((old) => (old.includes(id) ? old.filter((i) => i !== id) : [...old, id]));
  const allPicked = picked.length === available.length;

  const create = () => {
    if (!plan.ok) return;
    const id = createTournament(config);
    router.replace(`/tournament/${id}`);
  };

  const planLine = (label: string, value: string) => (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <T color="#FFFFFF" style={{ flex: 1 }}>{label}</T>
      <T v="strong" color="#FFFFFF" style={{ fontFamily: fonts.bold, textAlign: 'right', flexShrink: 1 }}>{value}</T>
    </View>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="New tournament" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <SectionTitle>Format</SectionTitle>
        <Segmented
          wrap value={format} onChange={setFormat}
          options={(Object.keys(TOURNAMENT_FORMATS) as TournamentFormat[]).map((f) => ({ value: f, label: TOURNAMENT_FORMATS[f].name }))}
        />
        <T v="small" color={t.sub} style={{ marginTop: 6 }}>
          {TOURNAMENT_FORMATS[format].about} {mixing ? 'Doubles only.' : ''}
        </T>

        {!mixing && (
          <>
            <SectionTitle>Sides</SectionTitle>
            <Segmented value={perSide} onChange={setPerSide} options={[{ value: 2, label: 'Doubles' }, { value: 1, label: '1 v 1' }]} />
          </>
        )}

        <SectionTitle>Each match is</SectionTitle>
        <Segmented wrap value={length} onChange={setMatchFormat} options={allowed.map((f) => ({ value: f, label: FORMATS[f].short }))} />

        <T v="small" color={t.sub} style={{ marginTop: 6 }}>Best of {FORMATS[length].games! * 2 - 1} games: the first team to win {FORMATS[length].games} games wins the match.</T>

        <SectionTitle>Courts</SectionTitle>
        <View style={{ gap: 10 }}>
          <Stepper label="Courts" value={courts} min={1} max={8} onChange={setCourts} />
          {(format === 'mexicano' || groups) && <Stepper label="Rounds" value={roundCount} min={1} max={20} onChange={setRounds} />}
        </View>

        {groups && (
          <>
            <SectionTitle>Groups and star matches</SectionTitle>
            <View style={{ gap: 10 }}>
              {picked.length >= 8 && <Stepper label="Players in group 1" value={sizes.top} min={4} max={picked.length - 4} onChange={setTop} />}
              <Stepper label="Star matches" value={starCount} min={0} max={Math.max(0, roundCount >> 1)} onChange={setStars} />
            </View>
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              Group 1 is the strongest players by rating and plays on court{sizes.topCourts === 1 ? ' 1' : `s 1 to ${sizes.topCourts}`}. Group 2 plays on the other court{sizes.lowCourts === 1 ? '' : 's'}.
              {starCount > 0
                ? ` Star matches are in round${starCount === 1 ? '' : 's'} ${starRounds(roundCount, starCount).join(', ')}: the best player of group 2 so far, who has not had one yet, plays on court 1 with the strongest player there.`
                : ' No star matches: the groups never mix.'}
            </T>
          </>
        )}

        {format === 'americano' && (
          <>
            <SectionTitle>Mixing</SectionTitle>
            <Segmented
              value={mode} onChange={setMode}
              options={[{ value: 'mix', label: 'Everyone' }, { value: 'half', label: 'Half' }, { value: 'little', label: 'Little' }]}
            />
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              {mode === 'mix'
                ? 'You partner every other player once.'
                : `You partner only players near your own level: at most ${nearPlan(Math.max(4, picked.length), courts, mode).reach} places away on the ladder, about ${nearPlan(Math.max(4, picked.length), courts, mode).target} matches each. The table goes by level: your rating, moved by how much better or worse than expected you play.`}
            </T>
          </>
        )}

        {format === 'americano' && mode === 'mix' && (
          <>
            <SectionTitle>Fair matches</SectionTitle>
            <Segmented
              value={fair} onChange={setFair}
              options={[{ value: 'total', label: 'Closest overall' }, { value: 'worst', label: 'No lopsided match' }]}
            />
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              {fair === 'total'
                ? 'As many very even matches as possible. One match can be clearly lopsided.'
                : 'The most lopsided match is kept as small as possible. Fewer matches are perfectly even.'}
            </T>
          </>
        )}

        {!mixing && side === 2 && (
          <>
            <SectionTitle>Fixed pairs</SectionTitle>
            <Segmented
              value={pairing} onChange={setPairing}
              options={[{ value: 'balanced', label: 'Balanced' }, { value: 'close', label: 'Same level' }, { value: 'pick', label: 'My order' }]}
            />
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              {pairing === 'balanced' ? 'The strongest plays with the weakest.' : pairing === 'close' ? 'Neighbours on the ladder play together.' : 'The 1st and 2nd player you tick are a pair, then the 3rd and 4th, and so on.'}
            </T>
          </>
        )}

        <SectionTitle>Counts for the ladder</SectionTitle>
        <Segmented value={ranked} onChange={setRanked} options={[{ value: true, label: 'Ranked' }, { value: false, label: 'Friendly' }]} />

        <SectionTitle right={
          <Pressable onPress={() => setPicked(allPicked ? [] : available.map((p) => p.id))} hitSlop={10} accessibilityRole="button" style={{ minHeight: 28, justifyContent: 'center' }}>
            <T v="strong" color={t.accent}>{allPicked ? 'Clear all' : 'Pick all'}</T>
          </Pressable>
        }>{`Players · ${picked.length} picked`}</SectionTitle>
        <View>
          {available.map((p) => {
            const order = picked.indexOf(p.id);
            const on = order >= 0;
            const state = ladder.ratings[p.id];
            return (
              <Pressable
                key={p.id} onPress={() => toggle(p.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} android_ripple={{ color: t.border }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderBottomWidth: 1, borderBottomColor: t.border }}>
                <View style={{ width: 30, height: 30, borderRadius: 9, borderWidth: 2, borderColor: on ? t.court : t.sub, backgroundColor: on ? t.court : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {on && (pairing === 'pick' && !mixing && side === 2
                    ? <T maxFontSizeMultiplier={1} color="#FFFFFF" style={{ fontFamily: fonts.bold, fontSize: 14, lineHeight: 18 }}>{order + 1}</T>
                    : <Icon name="check" color="#FFFFFF" size={18} />)}
                </View>
                <Avatar player={p} tier={state.tier} size={40} />
                <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{p.name}</T>
                <T v="small" color={t.sub}>{TIERS[state.tier].name} · {state.rating}</T>
              </Pressable>
            );
          })}
          {!available.length && <T color={t.sub}>Nobody is available. Add players on the Ladder tab, or set players back to Playing.</T>}
        </View>

        <SectionTitle>Name</SectionTitle>
        <Field value={name} onChangeText={setName} placeholder={autoName} autoCapitalize="words" />

        <SectionTitle>The plan</SectionTitle>
        {plan.ok ? (
          <Card style={{ backgroundColor: t.court, borderColor: t.courtDark, gap: 6 }}>
            {planLine('Matches', String(plan.matches))}
            {format !== 'americano' && planLine('Rounds', String(plan.rounds))}
            {planLine('Courts in use', `${plan.courtsUsed} of ${courts}`)}
            {format === 'knockout'
              ? planLine('Byes in the first round', plan.byes ? `${plan.byes}, to the top seeds` : 'None')
              : planLine('Resting each round', plan.restingPerRound ? `${plan.restingPerRound} player${plan.restingPerRound === 1 ? '' : 's'}` : 'Nobody')}
            {planLine('Matches per player', plan.perPlayerMin === plan.perPlayerMax ? String(plan.perPlayerMin) : `${plan.perPlayerMin} to ${plan.perPlayerMax}`)}
            {format === 'americano' && planLine('Partners', mode === 'mix' ? 'Everyone with everyone' : 'Players near your level')}
            {groups && picked.length >= 8 && planLine('Group 1', available.filter((p) => picked.includes(p.id)).slice(0, sizes.top).map((p) => p.name).join(', '))}
            {groups && picked.length >= 8 && planLine('Group 2', `${picked.length - sizes.top} players`)}
            {planLine('About', timeText(plan.minutes))}
            {format === 'americano' && !!plan.extraMatches && <T v="small" color="rgba(255,255,255,0.85)">With {picked.length} players the pairs don't divide evenly, so {plan.extraMatches} extra match{plan.extraMatches === 1 ? ' is' : 'es are'} added at the end: two players play together a second time, so nobody misses a partner.</T>}
            {format === 'americano' && <T v="small" color="rgba(255,255,255,0.85)">The two pairs in each match are made as even as the ratings allow.</T>}
            <T v="small" color="rgba(255,255,255,0.85)">Time is {FORMATS[length].minutes} minutes a match plus 3 minutes to change over.</T>
          </Card>
        ) : (
          <Card><T v="strong" color={t.bad}>{plan.error}</T></Card>
        )}

        <Button title="Create tournament" kind="main" icon="trophy" disabled={!plan.ok} onPress={create} style={{ marginTop: 16 }} />
      </ScrollView>
    </Screen>
  );
}
