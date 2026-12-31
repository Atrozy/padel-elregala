import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { Profile } from '@/components/Profile';
import { Header, Screen } from '@/components/ui';

export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="Player" back />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 32 }}>
        <Profile playerId={id} />
      </ScrollView>
    </Screen>
  );
}
