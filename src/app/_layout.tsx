import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { SairaSemiCondensed_600SemiBold } from '@expo-google-fonts/saira-semi-condensed/600SemiBold';
import { SairaSemiCondensed_700Bold } from '@expo-google-fonts/saira-semi-condensed/700Bold';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Linking, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Alert } from '@/alert';
import { cloudAvailable } from '@/cloud';
import { CreateProfileScreen, LaddersScreen, LoginScreen, WaitingScreen } from '@/components/Gate';
import { Button, Screen, T } from '@/components/ui';
import { useStore } from '@/store';
import { useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const t = useTheme();
  const [fontsLoaded, fontError] = useFonts({
    SairaSemiCondensed_600SemiBold, SairaSemiCondensed_700Bold, Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold,
  });
  const ready = useStore((s) => s.ready);
  const loadError = useStore((s) => s.loadError);
  const load = useStore((s) => s.load);
  const startFresh = useStore((s) => s.startFresh);
  const account = useStore((s) => s.account);
  const sync = useStore((s) => s.sync);
  const updateNeeded = useStore((s) => s.updateNeeded);
  const updateUrl = useStore((s) => s.updateUrl);
  const hasProfile = useStore((s) => !!s.data.meId);
  const anyPlayers = useStore((s) => s.data.players.length > 0);
  const inLadder = useStore((s) => !!s.group);
  // Online: log in first, open one of your ladders, make your profile there, then the app.
  const gate = !cloudAvailable() ? null
    : !account ? <LoginScreen />
    : !inLadder ? <LaddersScreen />
    : hasProfile ? null
    : sync === 'live' ? <CreateProfileScreen />
    : anyPlayers && sync === 'connecting' ? null
    : <WaitingScreen />;
  const fontsDone = fontsLoaded || !!fontError;

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (fontsDone && ready) SplashScreen.hideAsync(); }, [fontsDone, ready]);

  if (!fontsDone || !ready) return null;

  const navTheme = t.dark
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: t.bg, card: t.bg, border: t.border, primary: t.accent, text: t.text } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: t.bg, card: t.bg, border: t.border, primary: t.accent, text: t.text } };

  return (
    <SafeAreaProvider>
      <ThemeProvider value={navTheme}>
        <StatusBar style={t.dark ? 'light' : 'dark'} />
        {loadError ? (
          <Screen edges={['top', 'bottom']}>
            <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 14 }}>
              <T v="title">Saved data can't be read</T>
              <T>Padel Elregala could not read what was saved on this phone, so nothing has been changed or deleted.</T>
              <T color={t.sub}>Reason: {loadError}</T>
              <Button title="Try again" kind="court" onPress={() => load()} />
              <Button
                title="Start with an empty ladder" kind="danger"
                onPress={() => Alert.alert('Start with an empty ladder?', 'The unreadable copy stays on the phone, but the app will start empty.', [
                  { text: 'Cancel', style: 'cancel' }, { text: 'Start empty', style: 'destructive', onPress: startFresh },
                ])}
              />
            </View>
          </Screen>
        ) : updateNeeded ? (
          <Screen edges={['top', 'bottom']}>
            <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 14 }}>
              <T v="title">Update the app</T>
              <T>Padel Elregala now needs a newer version of the app. Nothing is lost: your profile and results are saved online.</T>
              {updateUrl
                ? <Button title="Download the new version" kind="main" onPress={() => { Linking.openURL(updateUrl).catch(() => undefined); }} />
                : <T color={t.sub}>Ask the admin for the new app file and install it.</T>}
            </View>
          </Screen>
        ) : gate ? gate : (
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: 'slide_from_right' }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="live/[id]" options={{ animation: 'fade' }} />
          </Stack>
        )}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
