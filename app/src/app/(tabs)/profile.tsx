import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { LeaveSummary, ManagerSummary, MonthStats } from '../../components/ProfileExtras';
import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { Body, Button, Row, Screen, s as ui } from '../../components/ui';
import { useAuth, useMe } from '../../lib/auth';
import { tints } from '../../theme';

export default function MyProfile() {
  const me = useMe();
  const { signOut } = useAuth();
  return (
    <Screen hero={<ProfileHero employee={me} />}>
      <ProfileView employee={me} />
      <MonthStats employeeId={me.id} />
      <LeaveSummary />
      <ManagerSummary />
      <View style={[ui.card, { paddingVertical: 4, marginTop: 16 }]}>
        {(me.role === 'admin' || me.role === 'super_admin') && (
          <Row onPress={() => router.push('/finance')}>
            <Body>Finance desk</Body><Body muted>Pay claims</Body>
          </Row>
        )}
        <Row onPress={() => router.push('/holidays')} style={{ borderBottomWidth: 0 }}>
          <Body>Company holidays</Body><Body muted>View</Body>
        </Row>
      </View>
      <View style={{ height: 24 }} />
      <Button label="Sign out" variant="secondary" color={tints.danger.fg} onPress={() =>
        Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: signOut }])} />
    </Screen>
  );
}
