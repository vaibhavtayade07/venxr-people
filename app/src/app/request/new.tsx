import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { DateField } from '../../components/DateField';
import { Body, Button, Card, ErrorText, Field, Label, Loading, Screen, Segmented } from '../../components/ui';
import { todayIst, weekdays } from '../../lib/format';
import { useCreateRequest, useLeaveTypes, useRequestMenstrualWfh, useWfhBalance } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { DayPart, ReqKind } from '../../lib/types';

type FormKind = ReqKind | 'menstrual';
import { space } from '../../theme';

function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default function NewRequest() {
  const params = useLocalSearchParams<{ kind?: ReqKind }>();
  const types = useLeaveTypes();
  const create = useCreateRequest();
  const menstrual = useRequestMenstrualWfh();
  const wfh = useWfhBalance();
  const eligible = wfh.data?.menstrual_limit != null;
  const today = todayIst();

  const [kind, setKind] = useState<FormKind>(params.kind === 'leave' ? 'leave' : 'wfh');
  const [leaveTypeId, setLeaveTypeId] = useState<string | null>(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [dayPart, setDayPart] = useState<DayPart>('full');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!leaveTypeId && types.data?.length) setLeaveTypeId(types.data[0].id);
  }, [types.data, leaveTypeId]);

  const single = start === end;
  const days = kind === 'menstrual' ? weekdays(start, start)
    : !single || dayPart === 'full' ? weekdays(start, end) : weekdays(start, end) > 0 ? 0.5 : 0;

  async function submit() {
    setError(null);
    if (kind === 'menstrual') {
      try {
        const r = await menstrual.mutateAsync(start);
        return router.replace(`/request/${r.id}`);
      } catch (e) {
        return setError(errorMessage(e));
      }
    }
    if (!reason.trim()) return setError('Please add a reason.');
    if (kind === 'leave' && !leaveTypeId) return setError('Please choose a leave type.');
    try {
      const r = await create.mutateAsync({
        kind, start, end, dayPart: single ? dayPart : 'full', leaveTypeId: kind === 'leave' ? leaveTypeId : null, reason: reason.trim(),
      });
      router.replace(`/request/${r.id}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Screen>
      <Card>
        <Label>Type</Label>
        <Segmented value={kind} onChange={setKind} options={[
          { value: 'wfh', label: 'WFH' }, { value: 'leave', label: 'Leave' },
          ...(eligible ? [{ value: 'menstrual' as const, label: 'Menstrual WFH' }] : []),
        ]} />

        {kind === 'wfh' && wfh.data && (
          <Body muted>WFH this month: {Number(wfh.data.wfh_used)} of {wfh.data.wfh_limit} used</Body>
        )}

        {kind === 'menstrual' && (
          <>
            <DateField label="Date" value={start} minimumDate={addDays(today, -7)} onChange={(v) => { setStart(v); setEnd(v); }} />
            <Body muted>
              Approved automatically, one day at a time. Your manager and team see it only as WFH.
              {wfh.data ? ` This month: ${Number(wfh.data.menstrual_used)} of ${wfh.data.menstrual_limit} used.` : ''}
            </Body>
            <ErrorText>{error}</ErrorText>
            <View style={{ height: space.xs }} />
            <Button label="Mark menstrual WFH" onPress={submit} loading={menstrual.isPending} disabled={days === 0} />
          </>
        )}

        {kind === 'leave' && (
          types.isLoading ? <Loading /> : (
            <>
              <Label>Leave type</Label>
              <Segmented value={leaveTypeId ?? ''} onChange={setLeaveTypeId}
                options={(types.data ?? []).map((t) => ({ value: t.id, label: t.name }))} />
            </>
          )
        )}

        {kind !== 'menstrual' && (<>
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <DateField label="From" value={start} minimumDate={addDays(today, -7)}
            onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} />
          <DateField label="To" value={end} minimumDate={start} onChange={setEnd} />
        </View>

        {single && (
          <>
            <Label>Duration</Label>
            <Segmented value={dayPart} onChange={setDayPart} options={[
              { value: 'full', label: 'Full day' }, { value: 'first_half', label: '1st half' }, { value: 'second_half', label: '2nd half' },
            ]} />
          </>
        )}

        <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={500} placeholder="A short note for your manager" />

        <Body muted>{days === 0 ? 'Selected dates are only weekends.' : `${days} working day${days === 1 ? '' : 's'} (Sat & Sun not counted)`}</Body>
        <ErrorText>{error}</ErrorText>
        <View style={{ height: space.xs }} />
        <Button label="Submit request" onPress={submit} loading={create.isPending} disabled={days === 0} />
        </>)}
      </Card>
    </Screen>
  );
}
