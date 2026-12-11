import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { PasswordCard } from '../../components/PasswordCard';
import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { DateField } from '../../components/DateField';
import { Body, Button, Card, ErrorText, Field, H2, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { useEmployee, useMenstrualEligible, useSaveEmployeeDetails, useSetMenstrualEligible } from '../../lib/queries';
import { todayIst } from '../../lib/format';
import type { Employee } from '../../lib/types';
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
      {isHr && <EditDetails employee={q.data} />}
      {isHr && <MenstrualWfh employeeId={id} />}
      {me.role === 'super_admin' && <PasswordCard employeeId={id} />}
    </Screen>
  );
}

// HR only (RLS employees_update): job title, department and joining date (M0.3).
function EditDetails({ employee: e }: { employee: Employee }) {
  const save = useSaveEmployeeDetails();
  const [open, setOpen] = useState(false);
  const [designation, setDesignation] = useState(e.designation ?? '');
  const [department, setDepartment] = useState(e.department ?? '');
  const [joined, setJoined] = useState(e.joined_on ?? '');
  if (!open) return <Button label="Edit details" variant="secondary" onPress={() => setOpen(true)} />;
  const submit = () => save.mutate(
    { id: e.id, designation: designation.trim() || null, department: department.trim() || null, joined_on: joined || null },
    { onSuccess: () => setOpen(false), onError: (err) => Alert.alert('Could not save', errorMessage(err)) },
  );
  return (
    <Card>
      <H2>Edit details</H2>
      <Field label="Job title" value={designation} onChangeText={setDesignation} placeholder="e.g. Product Engineer" />
      <Field label="Department" value={department} onChangeText={setDepartment} placeholder="e.g. Engineering" />
      {joined
        ? <DateField label="Joining date" value={joined} onChange={setJoined} maximumDate={todayIst()} />
        : <View style={{ marginBottom: 16 }}><Button label="Set joining date" variant="secondary" onPress={() => setJoined(todayIst())} /></View>}
      <View style={{ gap: 8 }}>
        <Button label="Save details" onPress={submit} loading={save.isPending} />
        <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} />
      </View>
    </Card>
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
