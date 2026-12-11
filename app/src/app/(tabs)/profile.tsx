import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera } from 'lucide-react-native';
import { Alert, type AlertButton, View } from 'react-native';

import { LeaveSummary, ManagerSummary, MonthStats } from '../../components/ProfileExtras';
import { PasswordCard } from '../../components/PasswordCard';
import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { Body, Button, HeroButton, Row, Screen, s as ui } from '../../components/ui';
import { isManagerOrAdmin, useAuth, useMe } from '../../lib/auth';
import { useHasReports, useSetMyPhoto } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { tints } from '../../theme';

export default function MyProfile() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  const { signOut } = useAuth();
  return (
    <Screen hero={<ProfileHero employee={me} right={<PhotoButton />} />}>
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
        {(me.role === 'super_admin' || me.role === 'admin') && (
          <Row onPress={() => router.push('/audit')}>
            <Body style={ui.rowLabel}>Audit log</Body><Body muted>Who changed what</Body>
          </Row>
        )}
        <Row onPress={() => router.push('/profile-changes')}>
          <Body style={ui.rowLabel}>Profile changes</Body><Body muted>{me.role === 'super_admin' || me.role === 'admin' ? 'Ask or review' : 'Ask HR'}</Body>
        </Row>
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
      <PasswordCard />
      <View style={{ height: 12 }} />
      <Button label="Sign out" variant="secondary" color={tints.danger.fg} onPress={() =>
        Alert.alert('Sign out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: signOut }])} />
    </Screen>
  );
}

// M0.3: change or remove your own photo (square crop). Android alerts hold at most three buttons.
function PhotoButton() {
  const me = useMe();
  const { refreshMe } = useAuth();
  const setPhoto = useSetMyPhoto();
  const save = (uri: string | null) =>
    setPhoto.mutate(uri, { onSuccess: () => refreshMe(), onError: (e) => Alert.alert('Could not update your photo', errorMessage(e)) });
  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5 });
    if (!res.canceled) save(res.assets[0].uri);
  };
  const buttons: AlertButton[] = [{ text: me.photo_url ? 'Choose a new photo' : 'Choose a photo', onPress: pick }];
  if (me.photo_url) buttons.push({ text: 'Remove photo', style: 'destructive', onPress: () => save(null) });
  buttons.push({ text: 'Cancel', style: 'cancel' });
  return (
    <HeroButton icon={Camera} label={setPhoto.isPending ? 'Saving your photo' : 'Change profile photo'}
      onPress={() => !setPhoto.isPending && Alert.alert('Profile photo', 'Colleagues see it on your profile.', buttons)} />
  );
}
