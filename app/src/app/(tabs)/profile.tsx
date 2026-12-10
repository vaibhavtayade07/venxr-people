import { Alert } from 'react-native';

import { ProfileView } from '../../components/ProfileView';
import { Button, Screen } from '../../components/ui';
import { useAuth, useMe } from '../../lib/auth';

export default function MyProfile() {
  const me = useMe();
  const { signOut } = useAuth();
  return (
    <Screen title="Profile">
      <ProfileView employee={me} />
      <Button label="Sign out" variant="secondary" onPress={() =>
        Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: signOut }])} />
    </Screen>
  );
}
