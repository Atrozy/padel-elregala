import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { Alert } from '@/alert';
import { Card, Header, Screen, SectionTitle, Segmented, Stepper, T, Button } from '@/components/ui';
import { DEFAULT_MAX, FORMATS, FORMAT_ORDER, MAX_LIMITS, pointRules, type MaxPoints } from '@/engine';
import { cloudAvailable } from '@/cloud';
import { useData, usePermissions, useStore } from '@/store';
import { useTheme } from '@/theme';

export default function SettingsScreen() {
  const t = useTheme();
  const { settings, players, matches } = useData();
  const router = useRouter();
  const perms = usePermissions();
  const group = useStore((s) => s.group);
  const account = useStore((s) => s.account);
  const change = useStore((s) => s.setSettings);
  const setSettings: typeof change = (patch) => { if (perms.canChangeSettings) change(patch); };
  const rules = pointRules(settings);
  const admin = perms.canChangeSettings;
  const maxKeys = FORMAT_ORDER as (keyof MaxPoints)[];
  const isDefault = maxKeys.every((k) => rules.maxPoints[k] === DEFAULT_MAX[k]) && !rules.scoreCounts && rules.partnerSplit;
  const clearAll = useStore((s) => s.clearAll);

  const clear = () =>
    Alert.alert('Clear all data?', `This deletes ${players.length} players, ${matches.length} matches, every tournament and every photo from this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Continue', style: 'destructive',
        onPress: () => Alert.alert('Are you sure?', 'There is no backup and this can\'t be undone.', [
          { text: 'Keep my data', style: 'cancel' }, { text: 'Delete everything', style: 'destructive', onPress: clearAll },
        ]),
      },
    ]);

  const line = (text: string) => (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <T color={t.accent}>•</T>
      <T style={{ flex: 1 }}>{text}</T>
    </View>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Settings" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        <SectionTitle>Account</SectionTitle>
        <Card onPress={() => router.push('/group')} style={{ gap: 4 }}>
          <T v="h3">{account?.email ?? 'Shared ladder'}</T>
          <T v="small" color={t.sub}>
            {group ? `${group.name}. Tap for the code to invite friends, to open another ladder, or to log out.`
              : cloudAvailable() ? 'Create a group or join one with a code, so everyone sees the same ladder on their own phone.'
              : 'Not set up in this version of the app.'}
          </T>
        </Card>

        <SectionTitle>How ranking works</SectionTitle>
        <Card style={{ gap: 8 }}>
          {line('The app adds the two partners\' points on each side and compares the totals. Points = the match maximum × the losers\' chance of winning.')}
          {line(`Maximum per player: ${maxKeys.map((k) => `${rules.maxPoints[k]} in a ${FORMATS[k].short.toLowerCase()}`).join(', ')}.`)}
          {line('Even pairs win half the maximum. Favourites win little and lose a lot; outsiders lose little and win a lot. The winners gain exactly what the losers lose.')}
          {line(rules.scoreCounts ? 'The score counts: the closest possible win is worth 60% of a whitewash.' : 'Only the winner matters, not the score.')}
          {line(rules.partnerSplit ? 'Partners don\'t move the same: the higher-rated partner takes more of a loss and less of a win. Equal partners share 50/50; 200 points apart is about 61/39; never more than 70/30.' : 'Both partners move the same.')}
          {line('Friendly matches move no points but stay in the history.')}
          {line('Tiers: Bronze under 1000, Silver from 1000, Gold from 1200, Platinum from 1400, Diamond from 1600.')}
          {line('You move up as soon as you reach the next tier. You drop only after falling below your tier by more than the cushion.')}
          {line('Ratings are worked out again from every result, so an undo or an edit always gives the right numbers.')}
        </Card>

        {!admin ? (
          <>
            <SectionTitle>Rules</SectionTitle>
            <Card style={{ gap: 6 }}>
              <T v="small" color={t.sub}>Set by the admins, the same for everyone.</T>
              <T>Drop cushion: {settings.cushion ? `${settings.cushion} points` : 'none'}</T>
              <T>At 40-40: {settings.goldenPoint ? 'golden point' : 'advantage'}</T>
              <T>1 v 1 matches: {settings.singlesCount ? 'count for ranking' : 'don\'t count'}</T>
            </Card>
          </>
        ) : (
          <>
            <SectionTitle>Maximum points per match</SectionTitle>
            <Card style={{ gap: 10 }}>
              {maxKeys.map((k) => (
                <Stepper
                  key={k} label={FORMATS[k].name} value={rules.maxPoints[k]} min={MAX_LIMITS.min} max={MAX_LIMITS.max}
                  onChange={(n) => {
                    const step = n > rules.maxPoints[k] ? MAX_LIMITS.step : -MAX_LIMITS.step;
                    const next = Math.min(MAX_LIMITS.max, Math.max(MAX_LIMITS.min, rules.maxPoints[k] + step));
                    setSettings({ maxPoints: { ...rules.maxPoints, [k]: next } });
                  }}
                />
              ))}
            </Card>
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              The most one player can win or lose. Changing a number works out every past match again, for everyone.
            </T>

            <SectionTitle>Score</SectionTitle>
            <Segmented
              value={rules.scoreCounts} onChange={(scoreCounts) => setSettings({ scoreCounts })}
              options={[{ value: false, label: 'Only who won' }, { value: true, label: 'Score counts' }]}
            />
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              {rules.scoreCounts ? 'A 2-1 is worth 60% of a 2-0. Scores in between fall in between.' : 'A 2-1 and a 2-0 are worth the same.'}
            </T>

            <SectionTitle>Partners</SectionTitle>
            <Segmented
              value={rules.partnerSplit} onChange={(partnerSplit) => setSettings({ partnerSplit })}
              options={[{ value: true, label: 'Stronger carries more' }, { value: false, label: 'Move the same' }]}
            />
            <T v="small" color={t.sub} style={{ marginTop: 6 }}>
              {rules.partnerSplit ? 'The higher-rated partner takes more of a loss and less of a win.' : 'Both partners win or lose the same points.'}
            </T>

            {!isDefault && (
              <Button
                title="Back to the standard points rules" style={{ marginTop: 12 }}
                onPress={() => setSettings({ maxPoints: { ...DEFAULT_MAX }, scoreCounts: false, partnerSplit: true })}
              />
            )}

          <SectionTitle>Drop cushion</SectionTitle>
          <Segmented
            value={settings.cushion} onChange={(cushion) => setSettings({ cushion })}
            options={[{ value: 0, label: 'None' }, { value: 20, label: '20 points' }, { value: 40, label: '40 points' }]}
          />
          <T v="small" color={t.sub} style={{ marginTop: 6 }}>
            {settings.cushion
              ? `A Platinum player drops to Gold at ${1399 - settings.cushion}, not at 1399.`
              : 'A player drops as soon as they fall below their tier.'}
          </T>

          <SectionTitle>At 40-40</SectionTitle>
          <Segmented
            value={settings.goldenPoint} onChange={(goldenPoint) => setSettings({ goldenPoint })}
            options={[{ value: true, label: 'Golden point' }, { value: false, label: 'Advantage' }]}
          />
          <T v="small" color={t.sub} style={{ marginTop: 6 }}>
            {settings.goldenPoint ? 'The next point wins the game.' : 'A side must win two points in a row.'}
          </T>

          <SectionTitle>1 v 1 matches</SectionTitle>
          <Segmented
            value={settings.singlesCount} onChange={(singlesCount) => setSettings({ singlesCount })}
            options={[{ value: true, label: 'Count for ranking' }, { value: false, label: 'Don\'t count' }]}
          />
          <T v="small" color={t.sub} style={{ marginTop: 6 }}>
            {settings.singlesCount ? '1 v 1 uses the same rating as doubles and counts in full.' : '1 v 1 results stay in the history but move no points.'}
          </T>
          </>
        )}

        <SectionTitle>Data</SectionTitle>
        {group ? (
          <T v="small" color={t.sub}>This ladder is shared: players, results and face photos are saved online, and everyone in the ladder sees them.</T>
        ) : (
          <>
            <T v="small" color={t.sub} style={{ marginBottom: 8 }}>Everything is saved on this phone only. Nothing is sent anywhere unless you create or join a group.</T>
            <Button title="Clear all data" kind="danger" icon="trash" onPress={clear} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
