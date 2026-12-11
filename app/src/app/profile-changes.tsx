import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, Field, H2, Hero, Label, Screen, Segmented, StatusChip } from '../components/ui';
import { useAuth, useMe } from '../lib/auth';
import { dateLabel } from '../lib/format';
import {
  type ProfileChange, type ProfileField, useDecideProfileChange, useMyProfileChanges, useProfileChangesToReview, useRequestProfileChange,
} from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts, space, tints } from '../theme';

const FIELDS: { value: ProfileField; label: string; placeholder: string }[] = [
  { value: 'full_name', label: 'Name', placeholder: 'Your full name' },
  { value: 'designation', label: 'Job title', placeholder: 'e.g. Product Engineer' },
  { value: 'department', label: 'Department', placeholder: 'e.g. Engineering' },
  { value: 'birthday', label: 'Birthday', placeholder: 'MM-DD, e.g. 08-24' },
];
const labelOf = (f: string) => FIELDS.find((x) => x.value === f)?.label ?? f;
const show = (v: string | null) => v || '—';

// M0.5: ask HR to change your name, job title, department or birthday (0019). HR reviews others' requests here.
export default function ProfileChanges() {
  const me = useMe();
  const { refreshMe } = useAuth();
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  const mine = useMyProfileChanges();
  const ask = useRequestProfileChange();
  const [field, setField] = useState<ProfileField>('designation');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  // An approved change updates the employees row: reload the signed-in profile.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  useEffect(() => { refreshMe(); }, []);

  const f = FIELDS.find((x) => x.value === field)!;
  const submit = () => {
    setError('');
    ask.mutate({ field, value }, { onSuccess: () => setValue(''), onError: (e) => setError(errorMessage(e)) });
  };

  return (
    <Screen refreshing={mine.isRefetching} onRefresh={() => mine.refetch()}
      hero={<Hero underHeader eyebrow="Your profile" title="Profile changes" />}>
      <Stack.Screen options={{ title: '' }} />
      {isHr && <ToReview />}

      <Card>
        <H2>Ask HR to change</H2>
        <Segmented value={field} onChange={(v) => { setField(v); setValue(''); setError(''); }}
          options={FIELDS.map(({ value: v, label }) => ({ value: v, label }))} />
        <Label>Now</Label>
        <Body style={{ marginBottom: space.sm }}>{show(me[field])}</Body>
        <Field label={`New ${f.label.toLowerCase()}`} value={value} onChangeText={setValue} placeholder={f.placeholder} maxLength={100} />
        <ErrorText>{error}</ErrorText>
        <Button label="Send to HR" onPress={submit} loading={ask.isPending} disabled={!value.trim() && field === 'full_name'} />
      </Card>

      <Card>
        <H2>Your requests</H2>
        {!mine.data?.length ? <Empty text="No profile changes asked yet." /> : mine.data.map((c, i) => <ChangeRow key={c.id} c={c} first={i === 0} />)}
      </Card>
    </Screen>
  );
}

function ChangeRow({ c, first, who }: { c: ProfileChange; first: boolean; who?: string }) {
  return (
    <View style={[st.row, !first && st.border]}>
      <View style={{ flex: 1 }}>
        <Text style={st.what}>{who ? `${who} · ` : ''}{labelOf(c.field)}</Text>
        <Body muted>{show(c.old_value)} → {show(c.new_value)}</Body>
        <Text style={st.when}>{dateLabel(c.created_at.slice(0, 10))}</Text>
      </View>
      <StatusChip status={c.status} />
    </View>
  );
}

function ToReview() {
  const q = useProfileChangesToReview();
  const decide = useDecideProfileChange();
  const [error, setError] = useState('');
  if (!q.data?.length) return null;
  const onDecide = (id: string, approve: boolean) =>
    decide.mutate({ id, approve }, { onError: (e) => setError(errorMessage(e)) });
  return (
    <Card>
      <H2>To review ({q.data.length})</H2>
      <ErrorText>{error}</ErrorText>
      {q.data.map((c, i) => (
        <View key={c.id}>
          <ChangeRow c={c} first={i === 0} who={c.employee?.full_name} />
          <View style={st.actions}>
            <View style={{ flex: 1 }}><Button label="Approve" onPress={() => onDecide(c.id, true)} disabled={decide.isPending} /></View>
            <View style={{ flex: 1 }}>
              <Button label="Decline" variant="secondary" color={tints.danger.fg} onPress={() => onDecide(c.id, false)} disabled={decide.isPending} />
            </View>
          </View>
        </View>
      ))}
    </Card>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  border: { borderTopWidth: 1, borderTopColor: colors.divider },
  what: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
  when: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, paddingBottom: space.sm },
});
