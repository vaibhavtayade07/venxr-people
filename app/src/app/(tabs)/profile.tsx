import { router } from 'expo-router';
import { Alert, View } from 'react-native';

import { LeaveSummary, ManagerSummary, MonthStats } from '../../components/ProfileExtras';
import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { Body, Button, Row, Screen, s as ui } from '../../components/ui';
import { isManagerOrAdmin, useAuth, useMe } from '../../lib/auth';
import { useHasReports } from '../../lib/queries';
import { tints } from '../../theme';

export default function MyProfile() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  const { signOut } = useAuth();
  return (
    <Screen hero={<ProfileHero employee={me} />}>
      <ProfileView employee={me} />
      <MonthStats employeeId={me.id} />
      <LeaveSummary />
      <ManagerSummary />
      <View style={[ui.card, { paddingVertical: 4, marginTop: 16 }]}>
        {isManagerOrAdmin(me, Boolean(hasReports)) && (
          <Row onPress={() => router.push('/finance')}>
            <Body style={ui.rowLabel}>Finance desk</Body><Body muted>Team claims</Body>
          </Row>
        )}
        <Row onPress={() => router.push('/appraisals')}>
          <Body style={ui.rowLabel}>Goals & appraisals</Body><Body muted>Performance</Body>
        </Row>
        <Row onPress={() => router.push('/holidays')}>
          <Body style={ui.rowLabel}>Company holidays</Body><Body muted>View</Body>
        </Row>
        {(me.role === 'super_admin' || me.role === 'admin') && (
          <Row onPress={() => router.push('/leave-types')}>
            <Body style={ui.rowLabel}>Leave types</Body><Body muted>Yearly balances</Body>
          </Row>
        )}
        {(me.role === 'super_admin' || me.role === 'admin') && (
          <Row onPress={() => router.push('/offices')}>
            <Body style={ui.rowLabel}>Office locations</Body><Body muted>{me.role === 'super_admin' ? 'Check-in radius' : 'View'}</Body>
          </Row>
        )}
        <Row onPress={() => router.push('/org')}>
          <Body style={ui.rowLabel}>Org chart</Body><Body muted>Who reports to whom</Body>
        </Row>
        <Row onPress={() => router.push('/policies')}>
          <Body style={ui.rowLabel}>Policies</Body><Body muted>HR documents</Body>
        </Row>
        <Row onPress={() => router.push('/policy-bot')} style={{ borderBottomWidth: 0 }}>
          <Body style={ui.rowLabel}>Ask Pipo</Body><Body muted>HR policy chat</Body>
        </Row>
      </View>
      <View style={{ height: 24 }} />
      <Button label="Sign out" variant="secondary" color={tints.danger.fg} onPress={() =>
        Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: signOut }])} />
    </Screen>
  );
}
