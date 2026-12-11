import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { PasswordCard } from '../../components/PasswordCard';
import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { Body, Button, Card, ErrorText, H2, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { useEmployee, useMenstrualEligible, useSetMenstrualEligible } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts } from '../../theme';

export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const q = useEmployee(id);
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  if (q.isLoading || q.error || !q.data) {
    return <Screen>{q.isLoading ? <Loading /> : <ErrorText>{errorMessage(q.error)}</ErrorText>}</Screen>;
  }
  return (
    <Screen hero={<ProfileHero employee={q.data} underHeader />}>
      <ProfileView employee={q.data} />
      <Button label="See in org chart" variant="secondary" onPress={() => router.push({ pathname: '/org', params: { id } })} />
      {isHr && <MenstrualWfh employeeId={id} />}
      {me.role === 'super_admin' && <PasswordCard employeeId={id} />}
    </Screen>
  );
}

// HR only (RLS on employee_private). Turns on the 2 extra Menstrual WFH days a month (0004), auto-approved.
function MenstrualWfh({ employeeId }: { employeeId: string }) {
  const q = useMenstrualEligible(employeeId);
  const set = useSetMenstrualEligible();
  const [error, setError] = useState<string | null>(null);
  return (
    <Card style={{ marginTop: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <H2>Menstrual WFH</H2>
          <Body muted style={{ fontSize: 13 }}>2 extra WFH days a month for women, no manager approval.</Body>
        </View>
        <Switch value={q.data ?? false} disabled={q.isLoading || set.isPending}
          onValueChange={(on) => { setError(null); set.mutate({ employeeId, on }, { onError: (e) => setError(errorMessage(e)) }); }}
          trackColor={{ true: colors.navy, false: colors.periwinkle }} thumbColor={colors.white}
          accessibilityLabel="Menstrual WFH" />
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 8 }}>
        Private: only HR and this person see it. Their manager sees ordinary WFH.
      </Text>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
