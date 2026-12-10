import { Alert, View } from 'react-native';

import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { Button, Screen } from '../../components/ui';
import { useAuth, useMe } from '../../lib/auth';
import { tints } from '../../theme';

export default function MyProfile() {
  const me = useMe();
  const { signOut } = useAuth();
  return (
    <Screen hero={<ProfileHero employee={me} />}>
      <ProfileView employee={me} />
      <View style={{ height: 24 }} />
      <Button label="Sign out" variant="secondary" color={tints.danger.fg} onPress={() =>
        Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: signOut }])} />
    </Screen>
  );
}
