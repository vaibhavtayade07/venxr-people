import DateTimePicker from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, H2, Label, Loading, Row, Screen, s as ui } from '../../components/ui';
import { dateLabel, longDateLabel, timeIst } from '../../lib/format';
import { useAttendanceRange, useRequestRegularisation } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts } from '../../theme';

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// Fix a missed (auto-closed) check-out; the manager approves it (0006 request_regularisation).
export default function Regularise() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const q = useAttendanceRange(date, date);
  const save = useRequestRegularisation();
  const [out, setOut] = useState(() => { const d = new Date(); d.setHours(18, 30, 0, 0); return d; });
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const a = q.data?.find((x) => x.auto_closed) ?? q.data?.[0]; // the day's auto-closed session (0027)

  async function submit() {
    setError(null);
    if (!reason.trim()) return setError('Please add a reason.');
    try {
      await save.mutateAsync({ workDate: date, out: hhmm(out), reason: reason.trim() });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (!a) return <Screen><ErrorText>No check-in on {dateLabel(date)}.</ErrorText></Screen>;

  return (
    <Screen>
      <Card>
        <H2>{longDateLabel(date)}</H2>
        <Row><Body muted>Checked in</Body><Body>{timeIst(a.check_in_at)}</Body></Row>
        <Row style={{ borderBottomWidth: 0 }}><Body muted>Checked out</Body><Body>{a.auto_closed ? 'Not recorded' : timeIst(a.check_out_at)}</Body></Row>
      </Card>

      <Label>When did you leave?</Label>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Out time ${hhmm(out)}. Change`}
        style={[ui.input, { marginBottom: 16 }]}>
        <Text style={{ fontFamily: fonts.body, fontSize: 16, color: colors.graphite }}>
          {out.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
        </Text>
      </Pressable>
      {open && (
        <DateTimePicker mode="time" value={out} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(e, d) => { setOpen(false); if (e.type === 'set' && d) setOut(d); }} />
      )}
      <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={300} placeholder="Phone died, forgot to tap Check out…" />
      <Body muted style={{ marginBottom: 12 }}>Your manager approves the fix. The day then counts with this out time.</Body>
      <ErrorText>{error}</ErrorText>
      <View style={{ height: 4 }} />
      <Button label="Send for approval" onPress={submit} loading={save.isPending} />
    </Screen>
  );
}
